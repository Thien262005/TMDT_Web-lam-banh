// customerChatService.js – Chatbot AI tư vấn bánh cho khách hàng (POST /api/chat/customer).
// Luôn lấy dữ liệu thực tế từ MySQL (sản phẩm, biến thể, tồn kho, khuyến mãi, cài đặt cửa hàng),
// gửi cho Gemini API để trả lời tự nhiên bằng tiếng Việt và không bịa dữ liệu.
import { pool, query, queryOne } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { parseId, toApiId } from '../utils/ids.js';
import { removeAccents } from '../utils/text.js';
import { cleanText, isPlainObject, requiredText, assertValid } from '../utils/validate.js';
import { DEFAULT_PRODUCT_IMAGE } from './catalogService.js';
import { getPublicSettings } from './settingsService.js';
import { generateGemini } from './aiService.js';

function formatVnd(amount) {
  return `${Math.round(Number(amount) || 0).toLocaleString('vi-VN')}đ`;
}

function extractBudget(text) {
  const norm = removeAccents(text);
  const mTrieu = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:trieu|tr)\b/);
  if (mTrieu) return Math.round(Number(mTrieu[1].replace(',', '.')) * 1000000);
  const mK = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:k|nghin|ngan)\b/);
  if (mK) return Math.round(Number(mK[1].replace(',', '.')) * 1000);
  const mNum = norm.match(/(\d{3})[.\s]?(\d{3})/);
  if (mNum) return Number(mNum[1] + mNum[2]);
  return null;
}

function extractGuestCount(text) {
  const norm = removeAccents(text);
  const m = norm.match(/(\d{1,3})\s*(?:nguoi|khach|ban)\b/);
  return m ? Number(m[1]) : null;
}

function parseServingsRange(servingsText) {
  const nums = String(servingsText || '').match(/\d+/g);
  if (!nums || nums.length === 0) return null;
  const values = nums.map(Number);
  return { min: Math.min(...values), max: Math.max(...values) };
}

function getStockStatus(product) {
  if (!product.trackStock) {
    return { status: 'made_to_order', totalStock: null, label: 'Làm mới theo đơn (luôn nhận đặt)' };
  }
  const total = product.sizes.reduce((s, sz) => s + Math.max(0, Number(sz.stock) || 0), 0);
  if (total <= 0) return { status: 'out_of_stock', totalStock: 0, label: 'Tạm hết hàng' };
  if (total <= product.lowStockThreshold) {
    return { status: 'low_stock', totalStock: total, label: `Sắp hết (còn ${total})` };
  }
  return { status: 'in_stock', totalStock: total, label: `Còn hàng (${total})` };
}

async function loadCatalogContext() {
  const [prodRows, imgRows, varRows, flavRows, occRows, couponRows, customRows, settings] = await Promise.all([
    query(
      `SELECT p.id, p.slug, p.name, p.short_description, p.description, p.base_price, p.original_price,
              p.is_bestseller, p.is_new, p.rating_avg, p.review_count, p.sold_count,
              p.track_stock, p.low_stock_threshold,
              c.slug AS category_slug, c.name AS category_name,
              f.slug AS flavor_slug, f.name AS flavor_name
       FROM products p
       INNER JOIN categories c ON c.id = p.category_id
       LEFT JOIN flavors f ON f.id = p.flavor_id
       WHERE p.is_active = 1 AND c.is_active = 1
       ORDER BY p.sold_count DESC, p.id ASC`,
    ),
    query('SELECT product_id, image_url FROM product_images ORDER BY is_primary DESC, sort_order ASC, id ASC'),
    query('SELECT product_id, variant_code, size_label, servings, price_delta, price, stock FROM product_variants WHERE is_active = 1 ORDER BY sort_order ASC, id ASC'),
    query('SELECT product_id, flavor_label FROM product_flavors ORDER BY sort_order ASC, id ASC'),
    query('SELECT po.product_id, o.slug, o.name FROM product_occasions po INNER JOIN occasions o ON o.id = po.occasion_id ORDER BY o.id ASC'),
    query(
      `SELECT code, description, type, value, max_discount, min_order, expires_at
       FROM coupons
       WHERE is_active = 1 AND starts_at <= CURDATE() AND expires_at >= CURDATE()
         AND (usage_limit IS NULL OR used_count < usage_limit)
       ORDER BY min_order ASC`,
    ),
    query('SELECT option_type, label, price_delta FROM custom_cake_options WHERE is_active = 1 ORDER BY option_type, sort_order ASC'),
    getPublicSettings(),
  ]);

  const group = (rows) => {
    const map = new Map();
    for (const r of rows) {
      if (!map.has(r.product_id)) map.set(r.product_id, []);
      map.get(r.product_id).push(r);
    }
    return map;
  };
  const imgMap = group(imgRows);
  const varMap = group(varRows);
  const flavMap = group(flavRows);
  const occMap = group(occRows);

  const products = prodRows.map((r) => {
    const images = (imgMap.get(r.id) || []).map((i) => i.image_url);
    const sizes = (varMap.get(r.id) || []).map((v) => ({
      id: v.variant_code,
      label: v.size_label,
      servings: v.servings || '',
      priceDelta: Number(v.price_delta),
      price: Number(v.price),
      stock: Number(v.stock),
    }));
    const item = {
      dbId: r.id,
      id: toApiId('p', r.id),
      slug: r.slug,
      name: r.name,
      categorySlug: r.category_slug,
      categoryName: r.category_name,
      flavorSlug: r.flavor_slug || '',
      flavorName: r.flavor_name || '',
      occasions: (occMap.get(r.id) || []).map((o) => o.slug),
      occasionNames: (occMap.get(r.id) || []).map((o) => o.name),
      flavorOptions: (flavMap.get(r.id) || []).map((f) => f.flavor_label),
      price: Number(r.base_price),
      originalPrice: r.original_price !== null ? Number(r.original_price) : null,
      image: images[0] || DEFAULT_PRODUCT_IMAGE,
      shortDescription: r.short_description,
      description: r.description,
      sizes,
      trackStock: Boolean(r.track_stock),
      lowStockThreshold: Number(r.low_stock_threshold),
      rating: Number(r.rating_avg),
      reviewCount: Number(r.review_count),
      sold: Number(r.sold_count),
      isBestseller: Boolean(r.is_bestseller),
      isNew: Boolean(r.is_new),
    };
    item.stockInfo = getStockStatus(item);
    return item;
  });

  const visibleProducts = settings.showOutOfStock
    ? products
    : products.filter((p) => p.stockInfo.status !== 'out_of_stock');

  return {
    products: visibleProducts,
    coupons: couponRows.map((c) => ({
      code: c.code,
      description: c.description,
      type: c.type,
      value: Number(c.value),
      maxDiscount: c.max_discount !== null ? Number(c.max_discount) : null,
      minOrder: Number(c.min_order),
      expiresAt: String(c.expires_at).slice(0, 10),
    })),
    customOptions: customRows.map((o) => ({
      type: o.option_type,
      label: o.label,
      priceDelta: Number(o.price_delta),
    })),
    settings,
  };
}

function scoreProductForQuery(p, message) {
  const norm = removeAccents(message);
  const budget = extractBudget(message);
  const guests = extractGuestCount(message);
  const haystack = removeAccents(
    `${p.name} ${p.categoryName} ${p.flavorName} ${p.occasionNames.join(' ')} ${p.flavorOptions.join(' ')} ${p.shortDescription} ${p.description}`,
  );

  let score = 0;

  if (budget !== null) {
    const fitsBase = p.price <= budget;
    const fitsAnySize = p.sizes.some((s) => s.price <= budget);
    if (!fitsBase && !fitsAnySize) return -100;
    score += fitsBase ? 15 : 8;
  }

  if (guests !== null) {
    const matchedSize = p.sizes.find((s) => {
      const range = parseServingsRange(s.servings || s.label);
      return range && guests >= range.min - 1 && guests <= range.max + 2;
    });
    if (matchedSize) score += 18;
  }

  // Từ khoá nhu cầu phổ biến
  if (norm.includes('sinh nhat') && (p.categorySlug === 'banh-sinh-nhat' || p.occasions.includes('sinh-nhat'))) score += 20;
  if (norm.includes('cuoi') && (p.categorySlug === 'banh-cuoi' || p.occasions.includes('cuoi-hoi'))) score += 22;
  if ((norm.includes('it ngot') || norm.includes('thanh') || norm.includes('khong ngot')) && (haystack.includes('it ngot') || haystack.includes('thanh') || haystack.includes('chua') || p.categorySlug === 'banh-lanh')) score += 18;
  if ((norm.includes('tre em') || norm.includes('be') || norm.includes('con nit')) && (p.categorySlug === 'cupcake' || ['dau-tay', 'vani', 'xoai', 'socola', 'bo-sua'].includes(p.flavorSlug))) score += 14;
  if ((norm.includes('ban chay') || norm.includes('mua nhieu') || norm.includes('noi bat')) && (p.isBestseller || p.sold > 200)) score += 16;

  // Khớp từ khoá trực tiếp trong thông tin bánh
  const tokens = norm.split(/\s+/).filter((t) => t.length >= 2 && !['banh', 'cho', 'toi', 'muon', 'mua', 'tim', 'co', 'nao', 'gia', 'duoi', 'tam', 'khoang', 'la', 'gi', 'nghin', 'dong'].includes(t));
  for (const tk of tokens) {
    if (haystack.includes(tk)) score += 10;
  }

  if (p.stockInfo.status === 'out_of_stock') score -= 25;
  return score + Math.min(8, Math.floor(p.sold / 100));
}

function toPublicChatProduct(p) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    categoryName: p.categoryName,
    categorySlug: p.categorySlug,
    price: p.price,
    originalPrice: p.originalPrice,
    image: p.image,
    shortDescription: p.shortDescription,
    rating: p.rating,
    sold: p.sold,
    trackStock: p.trackStock,
    stockStatus: p.stockInfo.status,
    sizes: p.sizes,
  };
}

function sanitizeActions(actions) {
  if (!Array.isArray(actions)) return [];
  const allowedPrefixes = ['/banh-kem', '/san-pham/', '/thiet-ke-banh', '/gio-hang'];
  return actions
    .filter((a) => a && typeof a.label === 'string' && typeof a.href === 'string')
    .filter((a) => allowedPrefixes.some((p) => a.href.startsWith(p)))
    .slice(0, 3)
    .map((a) => ({ label: cleanText(a.label).slice(0, 60), href: a.href.trim() }));
}

function buildFallbackReply(message, ctx) {
  const norm = removeAccents(message);
  const { products, coupons, settings } = ctx;
  const budget = extractBudget(message);
  const guests = extractGuestCount(message);

  // 1. Thiết kế bánh theo yêu cầu
  if (norm.includes('thiet ke') || norm.includes('tuy chinh') || norm.includes('tu lam') || norm.includes('theo yeu cau') || norm.includes('viet chu')) {
    return {
      reply: `Tiệm có dịch vụ Thiết kế bánh theo yêu cầu: bạn có thể chọn kích thước/số tầng, cốt bánh, loại kem, màu sắc, nhân, topping và ghi chữ miễn phí (hiện tiệm nhận tối đa ${settings.maxCustomCakesPerDay} bánh làm theo đơn mỗi ngày, đặt trước tối thiểu ${settings.shipping.minLeadHours} giờ).`,
      products: [],
      actions: [{ label: 'Mở xưởng thiết kế bánh', href: '/thiet-ke-banh' }],
    };
  }

  // 2. Giao hàng / giờ mở cửa / phí ship
  if (norm.includes('giao') || norm.includes('ship') || norm.includes('gio mo cua') || norm.includes('dia chi') || norm.includes('hotline')) {
    const hoursText = settings.openingHours.map((h) => `${h.day}: ${h.hours}`).join(' | ') || '07:00 – 21:00';
    return {
      reply: `Tiệm Bánh Mây (${settings.address}, Hotline ${settings.phone}) mở cửa ${hoursText}. Phí giao nội thành ${formatVnd(settings.shipping.baseFee)}, miễn phí cho đơn từ ${formatVnd(settings.shipping.freeFrom)}. Bạn vui lòng đặt trước tối thiểu ${settings.shipping.minLeadHours} giờ nhé!`,
      products: [],
      actions: [{ label: 'Xem thực đơn bánh', href: '/banh-kem' }],
    };
  }

  // 3. Mã giảm giá
  if (norm.includes('giam gia') || norm.includes('khuyen mai') || norm.includes('voucher') || norm.includes('ma ')) {
    if (coupons.length === 0) {
      return {
        reply: 'Hiện tại cửa hàng chưa có mã giảm giá công khai nào đang áp dụng.',
        products: [],
        actions: [{ label: 'Xem tất cả bánh', href: '/banh-kem' }],
      };
    }
    const listText = coupons.slice(0, 3).map((c) => `${c.code} (${c.description})`).join('; ');
    return {
      reply: `Hiện tiệm đang có các ưu đãi: ${listText}. Bạn có thể nhập mã tại trang Giỏ hàng trước khi thanh toán.`,
      products: [],
      actions: [{ label: 'Xem giỏ hàng', href: '/gio-hang' }],
    };
  }

  // 4. Tình trạng tồn kho
  if (norm.includes('con hang') || norm.includes('het hang') || norm.includes('ton kho') || norm.includes('co san')) {
    const specific = products.find((p) => {
      const tokens = removeAccents(p.name).split(/\s+/).filter((t) => t.length >= 4 && !['banh', 'tuoi', 'ngot'].includes(t));
      return tokens.some((tk) => norm.includes(tk));
    });
    if (specific) {
      if (!specific.trackStock) {
        return {
          reply: `"${specific.name}" (${formatVnd(specific.price)}) là bánh làm mới theo đơn nên luôn nhận đặt (đặt trước tối thiểu ${settings.shipping.minLeadHours} giờ).`,
          products: [toPublicChatProduct(specific)],
          actions: [{ label: 'Xem chi tiết bánh', href: `/san-pham/${encodeURIComponent(specific.slug)}` }],
        };
      }
      if (specific.stockInfo.status === 'out_of_stock') {
        const alts = products.filter((p) => p.id !== specific.id && p.stockInfo.status !== 'out_of_stock').slice(0, 2);
        return {
          reply: `Hiện tại "${specific.name}" đang tạm hết hàng. Bạn có thể tham khảo các mẫu bánh khác đang sẵn hàng bên dưới nhé!`,
          products: alts.map(toPublicChatProduct),
          actions: [{ label: 'Xem bánh còn hàng', href: '/banh-kem?inStock=1' }],
        };
      }
      const sizeNotes = specific.sizes.map((s) => `${s.label}: ${s.stock > 0 ? `còn ${s.stock}` : 'hết'}`).join('; ');
      return {
        reply: `"${specific.name}" hiện còn hàng (${sizeNotes}).`,
        products: [toPublicChatProduct(specific)],
        actions: [{ label: 'Đặt ngay', href: `/san-pham/${encodeURIComponent(specific.slug)}` }],
      };
    }
  }

  // 4b. Hỏi chung về thực đơn / các loại bánh của tiệm
  if (
    norm.includes('loai banh') || norm.includes('nhung banh') || norm.includes('banh gi')
    || norm.includes('thuc don') || norm.includes('menu') || norm.includes('danh muc')
  ) {
    const categories = Array.from(new Set(products.map((p) => p.categoryName))).join(', ');
    const bestsellers = products.slice(0, 3);
    return {
      reply: `Tiệm Bánh Mây hiện phục vụ các dòng bánh: ${categories}. Bạn có thể tham khảo một số mẫu được yêu thích nhất bên dưới hoặc cho mình biết dịp tặng & ngân sách nhé!`,
      products: bestsellers.map(toPublicChatProduct),
      actions: [{ label: 'Xem tất cả bánh', href: '/banh-kem' }],
    };
  }

  // 5. Lọc & xếp hạng sản phẩm từ DB
  const scored = products
    .map((p) => ({ product: p, score: scoreProductForQuery(p, message) }))
    .filter((x) => x.score > 5)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    const picked = scored.slice(0, 3).map((x) => x.product);
    const introParts = [];
    if (budget) introParts.push(`ngân sách từ ${formatVnd(budget)} trở xuống`);
    if (guests) introParts.push(`phù hợp khoảng ${guests} người`);
    const intro = introParts.length ? ` (${introParts.join(', ')})` : '';
    const details = picked
      .map((p) => `${p.name} (${formatVnd(p.price)} – ${p.shortDescription})`)
      .join('; ');
    return {
      reply: `Mình gợi ý cho bạn ${picked.length} mẫu bánh phù hợp nhất${intro}: ${details}.`,
      products: picked.map(toPublicChatProduct),
      actions: [{ label: 'Xem thêm bánh', href: '/banh-kem' }],
    };
  }

  // Nếu có ngân sách hoặc từ khoá cụ thể mà không tìm thấy mẫu nào khớp
  return {
    reply: 'Hiện thực đơn của Tiệm Bánh Mây chưa có mẫu nào khớp hoàn toàn với yêu cầu này. Bạn có thể xem toàn bộ danh mục bánh hoặc tự thiết kế mẫu bánh theo ý thích và ngân sách riêng nhé!',
    products: [],
    actions: [
      { label: 'Xem thực đơn bánh', href: '/banh-kem' },
      { label: 'Thiết kế bánh riêng', href: '/thiet-ke-banh' },
    ],
  };
}

async function ensureCustomerSession(rawSessionId, userId) {
  if (rawSessionId !== undefined && rawSessionId !== null && String(rawSessionId).trim() !== '') {
    const sid = parseId('cs', rawSessionId);
    if (sid) {
      const existing = await queryOne(
        'SELECT id, user_id, scope FROM chat_sessions WHERE id = ? AND scope = ? LIMIT 1',
        [sid, 'customer'],
      );
      if (existing && (!existing.user_id || existing.user_id === userId)) {
        return existing.id;
      }
    }
  }
  const [res] = await pool.query(
    'INSERT INTO chat_sessions (user_id, scope) VALUES (?, ?)',
    [userId ?? null, 'customer'],
  );
  return res.insertId;
}

export async function handleCustomerChat(body, user = null) {
  if (!isPlainObject(body)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Dữ liệu gửi lên không hợp lệ.');
  }
  const message = cleanText(body.message);
  assertValid({
    message: requiredText(message, 'câu hỏi', 500),
  });

  const userId = user?.id ?? null;
  const sessionId = await ensureCustomerSession(body.sessionId, userId);

  await pool.query(
    'INSERT INTO chat_messages (session_id, sender, content) VALUES (?, ?, ?)',
    [sessionId, 'user', message],
  );

  const ctx = await loadCatalogContext();

  // Sắp xếp sản phẩm ưu tiên những mẫu liên quan nhất để đưa vào context cho Gemini (giữ prompt gọn, chính xác)
  const rankedProducts = ctx.products
    .map((p) => ({ p, s: scoreProductForQuery(p, message) }))
    .sort((a, b) => b.s - a.s)
    .map((x) => x.p);

  const catalogForAi = rankedProducts.map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: p.categoryName,
    flavor: p.flavorName,
    flavorOptions: p.flavorOptions,
    occasions: p.occasionNames,
    basePrice: p.price,
    originalPrice: p.originalPrice,
    sizes: p.sizes.map((sz) => ({ label: sz.label, servings: sz.servings, price: sz.price, stock: p.trackStock ? sz.stock : 'made_to_order' })),
    shortDescription: p.shortDescription,
    description: p.description,
    rating: p.rating,
    soldCount: p.sold,
    isBestseller: p.isBestseller,
    stockStatus: p.stockInfo.label,
  }));

  const historyMsgs = Array.isArray(body.history)
    ? body.history
        .slice(-6)
        .filter((h) => h && (h.text || h.content))
        .map((h) => ({
          role: h.role === 'assistant' || h.sender === 'assistant' ? 'assistant' : 'user',
          text: String(h.text ?? h.content).slice(0, 500),
        }))
    : [];

  // Tránh lặp lại tin nhắn cuối cùng nếu FE đã push user message vào history trước khi gửi
  const lastHist = historyMsgs[historyMsgs.length - 1];
  const promptMessages = (lastHist && lastHist.role === 'user' && lastHist.text === message)
    ? historyMsgs
    : [...historyMsgs, { role: 'user', text: message }];

  const systemInstruction = [
    'Bạn là nhân viên tư vấn bán bánh thân thiện, chuyên nghiệp của website Tiệm Bánh Mây.',
    'Quy tắc bắt buộc:',
    '1. Chỉ trả lời bằng tiếng Việt tự nhiên, lịch sự, dễ hiểu.',
    '2. CHỈ được đề xuất sản phẩm, giá bán, kích thước, số người ăn, hương vị, mô tả, tình trạng còn hàng, mã giảm giá và chính sách giao hàng CÓ TRONG DỮ LIỆU CỬA HÀNG được cung cấp dưới đây. TUYỆT ĐỐI không tự bịa thêm tên bánh, giá tiền, nguyên liệu hay khuyến mãi.',
    '3. Khi tư vấn bánh, chọn tối đa 2-3 sản phẩm phù hợp nhất (trả ID vào mảng productIds) và giải thích ngắn gọn lý do phù hợp.',
    '4. Nếu không có sản phẩm nào trong dữ liệu đáp ứng đúng yêu cầu của khách (ví dụ vị không có, hoặc ngân sách quá thấp), phải nói rõ là hiện tiệm chưa có mẫu khớp hoàn toàn (để productIds là mảng rỗng []), có thể gợi ý đặt bánh thiết kế riêng tại /thiet-ke-banh nếu phù hợp.',
    '5. Luôn trả về JSON đúng cấu trúc: {"reply": "câu trả lời tiếng Việt", "productIds": ["p1", "p2"], "actions": [{"label": "Nhãn nút", "href": "/banh-kem"}]}.',
    '6. Các đường dẫn actions chỉ được phép dùng: /banh-kem, /san-pham/<slug>, /thiet-ke-banh, /gio-hang.',
    '',
    'DỮ LIỆU CỬA HÀNG THỰC TẾ (JSON):',
    JSON.stringify({
      shop: {
        name: ctx.settings.shopName,
        phone: ctx.settings.phone,
        address: ctx.settings.address,
        openingHours: ctx.settings.openingHours,
        shipping: ctx.settings.shipping,
        maxCustomCakesPerDay: ctx.settings.maxCustomCakesPerDay,
      },
      activeCoupons: ctx.coupons,
      customCakeStudioSummary: 'Khách có thể tự chọn số tầng/kích thước, cốt bánh, loại kem, màu sắc, nhân, topping, viết chữ miễn phí tại /thiet-ke-banh.',
      products: catalogForAi,
    }),
  ].join('\n');

  const aiResult = await generateGemini({
    systemInstruction,
    messages: promptMessages,
    temperature: 0.35,
    maxOutputTokens: 700,
    expectJson: true,
  });

  let reply;
  let suggestedProducts;
  let actions;
  let usedAi = false;

  if (aiResult.ok && aiResult.json && typeof aiResult.json.reply === 'string' && aiResult.json.reply.trim()) {
    usedAi = true;
    const byId = new Map(ctx.products.map((p) => [p.id, p]));
    const pickedIds = Array.isArray(aiResult.json.productIds) ? aiResult.json.productIds : [];
    suggestedProducts = pickedIds
      .map((id) => byId.get(String(id).trim()))
      .filter(Boolean)
      .slice(0, 3)
      .map(toPublicChatProduct);
    reply = cleanText(aiResult.json.reply);
    actions = sanitizeActions(aiResult.json.actions);
    if (actions.length === 0 && suggestedProducts.length > 0) {
      actions = [{ label: 'Xem chi tiết bánh', href: `/san-pham/${encodeURIComponent(suggestedProducts[0].slug)}` }];
    }
  } else {
    const fb = buildFallbackReply(message, ctx);
    reply = fb.reply;
    suggestedProducts = fb.products;
    actions = fb.actions;
  }

  const metadata = {
    suggestedProducts: suggestedProducts.map((p) => ({ id: p.id, slug: p.slug, name: p.name, price: p.price })),
    actions,
    usedAi,
  };
  await pool.query(
    'INSERT INTO chat_messages (session_id, sender, content, metadata_json) VALUES (?, ?, ?, ?)',
    [sessionId, 'assistant', reply, JSON.stringify(metadata)],
  );
  await pool.query('UPDATE chat_sessions SET updated_at = NOW() WHERE id = ?', [sessionId]);

  const aiStatus = usedAi ? 'ok' : (aiResult.reason || 'AI_PROVIDER_ERROR');
  return {
    sessionId: toApiId('cs', sessionId),
    reply,
    products: suggestedProducts,
    actions,
    usedAi,
    aiStatus,
  };
}
