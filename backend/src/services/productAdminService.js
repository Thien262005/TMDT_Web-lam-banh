// productAdminService.js – thêm/sửa/ẩn/xoá bánh (quyền products.manage).
//
// Điểm đáng chú ý:
//  - PUT hoạt động kiểu "gộp": trường nào FE không gửi thì giữ nguyên giá trị cũ.
//  - Kích thước (product_variants) KHÔNG bao giờ bị xoá cứng (còn được đơn hàng / sổ kho tham chiếu):
//    kích thước bị bỏ chỉ chuyển is_active = 0.
//  - Mọi thay đổi tồn kho từ form đều ghi inventory_movements để tồn hiện tại luôn khớp sổ cái.
//  - Xoá bánh đã có đơn / có lịch sử kho => chỉ ẩn (is_active = 0) để giữ nguyên lịch sử.
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { parseId, toApiId } from '../utils/ids.js';
import { cleanupOrphanUploads, deleteUploadFile, resolveImageInput } from '../utils/images.js';
import { recordAudit } from '../utils/audit.js';
import { slugify } from '../utils/text.js';
import { cleanText, isPlainObject, toBool } from '../utils/validate.js';
import { DEFAULT_PRODUCT_IMAGE, getProductById } from './catalogService.js';

const bad = (code, message) => new HttpError(400, code, message);
const notFound = () => new HttpError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
const VARIANT_CODE_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/;
const FLAVOR_CODE_RE = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,59}$/u;
const MAX_MONEY = 1_000_000_000;

function parseProductId(raw) {
  const id = parseId('p', raw);
  if (!id) throw notFound();
  return id;
}

const intIn = (value, min, max) => {
  if (value === '' || value === null || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/* ---------- Kiểm tra & chuẩn hoá payload ---------- */

function normalizeProductInput(body, existing) {
  const has = (key) => body[key] !== undefined;

  const name = cleanText(has('name') ? body.name : existing?.name);
  if (!name) throw bad('INVALID_NAME', 'Vui lòng nhập tên bánh.');
  if (name.length > 160) throw bad('INVALID_NAME', 'Tên bánh không được dài quá 160 ký tự.');

  const price = intIn(has('price') ? body.price : existing?.price, 1, MAX_MONEY);
  if (price === null) throw bad('INVALID_PRICE', 'Giá bán phải là số nguyên dương (VND).');

  const originalRaw = has('originalPrice') ? body.originalPrice : existing?.originalPrice;
  let originalPrice = null;
  if (originalRaw) {
    originalPrice = intIn(originalRaw, 1, MAX_MONEY);
    if (originalPrice === null || originalPrice < price) {
      throw bad('INVALID_ORIGINAL_PRICE', 'Giá gốc phải là số nguyên và không nhỏ hơn giá bán.');
    }
  }

  const shortDescription = cleanText(has('shortDescription') ? body.shortDescription : existing?.shortDescription);
  if (!shortDescription) throw bad('INVALID_DESCRIPTION', 'Vui lòng nhập mô tả ngắn.');
  if (shortDescription.length > 300) throw bad('INVALID_DESCRIPTION', 'Mô tả ngắn không được dài quá 300 ký tự.');
  const description = cleanText(has('description') ? body.description : existing?.description) || shortDescription;
  if (description.length > 5000) throw bad('INVALID_DESCRIPTION', 'Mô tả chi tiết không được dài quá 5000 ký tự.');

  const categorySlug = cleanText(has('categorySlug') ? body.categorySlug : existing?.categorySlug);
  if (!categorySlug) throw bad('INVALID_CATEGORY', 'Vui lòng chọn danh mục.');
  const flavorSlug = cleanText(has('flavor') ? body.flavor : existing?.flavor);

  // Sửa bánh: slug để trống => giữ slug cũ (không tự đổi theo tên để không gãy link/SEO)
  const slug = slugify(cleanText(body.slug) || existing?.slug || name);
  if (!slug || slug.length > 140) throw bad('INVALID_SLUG', 'Slug không hợp lệ.');

  const trackStock = has('trackStock') ? toBool(body.trackStock) : Boolean(existing?.trackStock);
  let lowStockThreshold = existing ? existing.lowStockThreshold : 5;
  if (trackStock && has('lowStockThreshold') && body.lowStockThreshold !== '' && body.lowStockThreshold !== null) {
    lowStockThreshold = intIn(body.lowStockThreshold, 0, 100000);
    if (lowStockThreshold === null) throw bad('INVALID_THRESHOLD', 'Ngưỡng cảnh báo sắp hết phải là số nguyên không âm.');
  }

  let sizeStocks = null;
  if (trackStock && isPlainObject(body.sizeStocks)) {
    sizeStocks = {};
    Object.entries(body.sizeStocks).forEach(([code, value]) => {
      const n = intIn(value, 0, 1_000_000);
      if (n === null) throw bad('INVALID_STOCK', `Số lượng tồn của kích thước "${code}" phải là số nguyên không âm.`);
      sizeStocks[code] = n;
    });
  }

  let sizes = null;
  if (body.sizes !== undefined) {
    if (!Array.isArray(body.sizes) || body.sizes.length < 1 || body.sizes.length > 8) {
      throw bad('INVALID_SIZES', 'Sản phẩm cần từ 1 đến 8 kích thước.');
    }
    const seen = new Set();
    sizes = body.sizes.map((raw, i) => {
      const s = isPlainObject(raw) ? raw : {};
      const code = cleanText(s.id ?? s.code);
      if (!VARIANT_CODE_RE.test(code) || seen.has(code)) throw bad('INVALID_SIZES', `Mã kích thước #${i + 1} không hợp lệ hoặc bị trùng.`);
      seen.add(code);
      const label = cleanText(s.label);
      if (!label || label.length > 80) throw bad('INVALID_SIZES', `Tên kích thước #${i + 1} phải từ 1 đến 80 ký tự.`);
      const priceDelta = s.priceDelta === undefined || s.priceDelta === '' ? 0 : intIn(s.priceDelta, 0, MAX_MONEY);
      if (priceDelta === null) throw bad('INVALID_SIZES', `Giá cộng thêm của kích thước #${i + 1} không hợp lệ.`);
      const stock = s.stock === undefined || s.stock === '' ? null : intIn(s.stock, 0, 1_000_000);
      if (s.stock !== undefined && s.stock !== '' && stock === null) throw bad('INVALID_STOCK', `Tồn kho của kích thước #${i + 1} không hợp lệ.`);
      return { code, label, servings: cleanText(s.servings).slice(0, 40) || null, priceDelta, stock };
    });
  }

  let occasions = null;
  if (body.occasions !== undefined) {
    if (!Array.isArray(body.occasions) || body.occasions.length > 10) throw bad('INVALID_OCCASION', 'Danh sách dịp tặng không hợp lệ.');
    occasions = [...new Set(body.occasions.map((o) => cleanText(o)).filter(Boolean))];
  }

  let flavorOptions = null;
  if (body.flavorOptions !== undefined) {
    if (!Array.isArray(body.flavorOptions) || body.flavorOptions.length > 10) throw bad('INVALID_FLAVOR_OPTIONS', 'Danh sách tuỳ chọn hương vị không hợp lệ.');
    const seen = new Set();
    flavorOptions = body.flavorOptions.map((raw, i) => {
      const f = isPlainObject(raw) ? raw : {};
      const code = cleanText(f.id ?? f.code);
      const label = cleanText(f.label);
      if (!FLAVOR_CODE_RE.test(code) || seen.has(code) || !label || label.length > 80) {
        throw bad('INVALID_FLAVOR_OPTIONS', `Tuỳ chọn hương vị #${i + 1} không hợp lệ hoặc bị trùng.`);
      }
      seen.add(code);
      return { code, label };
    });
  }

  if (body.gallery !== undefined && (!Array.isArray(body.gallery) || body.gallery.length > 8)) {
    throw bad('INVALID_IMAGE', 'Thư viện ảnh tối đa 8 ảnh.');
  }

  return {
    name, slug, price, originalPrice, shortDescription, description, categorySlug, flavorSlug,
    trackStock, lowStockThreshold, sizeStocks, sizes, occasions, flavorOptions,
    flavorLabel: cleanText(body.flavorLabel).slice(0, 80),
    isBestseller: has('isBestseller') ? toBool(body.isBestseller) : Boolean(existing?.isBestseller),
    isNew: has('isNew') ? toBool(body.isNew) : Boolean(existing?.isNew),
    isActive: has('isActive') ? toBool(body.isActive) : existing ? Boolean(existing.isActive) : true,
  };
}

/* ---------- Các bước ghi DB (đều chạy trong 1 transaction) ---------- */

// Kích thước mặc định khi tạo bánh mới mà FE không gửi `sizes` (giống mock của FE)
const defaultSizes = (price) => [
  { code: 's16', label: '16 cm (4–6 người)', servings: '4–6 người', priceDelta: 0, stock: null },
  { code: 's20', label: '20 cm (8–10 người)', servings: '8–10 người', priceDelta: Math.round((price * 0.5) / 1000) * 1000, stock: null },
];

async function applyVariants(conn, { productId, input, wasTracked, isCreate, actorId }) {
  const existing = await query(
    'SELECT id, variant_code, is_active FROM product_variants WHERE product_id = ? FOR UPDATE',
    [productId], conn,
  );
  const byCode = new Map(existing.map((v) => [v.variant_code, v]));
  const plan = input.sizes || (isCreate ? defaultSizes(input.price) : null);

  if (plan) {
    for (let i = 0; i < plan.length; i += 1) {
      const s = plan[i];
      const price = input.price + s.priceDelta;
      const found = byCode.get(s.code);
      if (found) {
        await conn.query(
          `UPDATE product_variants SET size_label = ?, servings = ?, price_delta = ?, price = ?, sort_order = ?, is_active = 1
           WHERE id = ?`,
          [s.label, s.servings, s.priceDelta, price, i + 1, found.id],
        );
      } else {
        await conn.query(
          `INSERT INTO product_variants (product_id, variant_code, size_label, servings, price_delta, price, stock, sort_order, is_active)
           VALUES (?, ?, ?, ?, ?, ?, 0, ?, 1)`,
          [productId, s.code, s.label, s.servings, s.priceDelta, price, i + 1],
        );
      }
    }
    const keep = new Set(plan.map((s) => s.code));
    for (const v of existing) {
      if (!keep.has(v.variant_code) && v.is_active) await conn.query('UPDATE product_variants SET is_active = 0 WHERE id = ?', [v.id]);
    }
  } else {
    // Không đổi cấu trúc size nhưng giá gốc có thể đổi -> tính lại giá từng size
    await conn.query('UPDATE product_variants SET price = ? + price_delta WHERE product_id = ?', [input.price, productId]);
  }

  if (!input.trackStock) return;
  const current = await query(
    'SELECT id, variant_code, stock FROM product_variants WHERE product_id = ? AND is_active = 1 FOR UPDATE',
    [productId], conn,
  );
  for (const v of current) {
    const planned = plan ? plan.find((s) => s.code === v.variant_code) : null;
    let target = planned && planned.stock !== null ? planned.stock : null;
    if (target === null && input.sizeStocks && input.sizeStocks[v.variant_code] !== undefined) target = input.sizeStocks[v.variant_code];
    if (target === null || target === Number(v.stock)) continue;

    const delta = target - Number(v.stock);
    await conn.query('UPDATE product_variants SET stock = ? WHERE id = ?', [target, v.id]);
    let reason = 'adjustment';
    let note = 'Cập nhật tồn từ form sửa sản phẩm';
    if (isCreate) { reason = 'restock'; note = 'Nhập tồn ban đầu khi tạo sản phẩm'; }
    else if (!wasTracked) { reason = delta > 0 ? 'restock' : 'adjustment'; note = 'Khởi tạo tồn khi bật theo dõi kho'; }
    await conn.query(
      `INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, note, created_by)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`,
      [v.id, delta, target, reason, note, actorId],
    );
  }
}

async function applyOccasions(conn, productId, slugs, isCreate) {
  let wanted = slugs;
  if (wanted === null) {
    if (!isCreate) return;
    wanted = ['sinh-nhat']; // mặc định giống mock FE (form hiện chưa có ô chọn dịp)
  }
  const rows = wanted.length ? await query('SELECT id, slug FROM occasions WHERE slug IN (?)', [wanted], conn) : [];
  if (slugs !== null && rows.length !== wanted.length) throw bad('INVALID_OCCASION', 'Có dịp tặng không tồn tại.');
  await conn.query('DELETE FROM product_occasions WHERE product_id = ?', [productId]);
  if (rows.length) await conn.query('INSERT INTO product_occasions (product_id, occasion_id) VALUES ?', [rows.map((r) => [productId, r.id])]);
}

async function applyFlavorOptions(conn, productId, input, isCreate) {
  let options = input.flavorOptions;
  if (options === null) {
    if (!isCreate) return;
    const code = input.flavorSlug || 'vani';
    options = [{ code, label: input.flavorLabel || code }];
  }
  await conn.query('DELETE FROM product_flavors WHERE product_id = ?', [productId]);
  if (options.length) {
    await conn.query(
      'INSERT INTO product_flavors (product_id, flavor_code, flavor_label, sort_order) VALUES ?',
      [options.map((o, i) => [productId, o.code, o.label, i + 1])],
    );
  }
}

// Trả về danh sách URL ảnh bị thay thế để dọn file sau khi commit
async function applyImages(conn, { productId, name, isCreate, primaryUrl, galleryUrls }) {
  const current = await query(
    'SELECT id, image_url FROM product_images WHERE product_id = ? ORDER BY is_primary DESC, sort_order ASC, id ASC',
    [productId], conn,
  );
  const removed = [];
  let desired = null;
  if (galleryUrls) {
    desired = [...new Set([primaryUrl || galleryUrls[0], ...galleryUrls].filter(Boolean))].slice(0, 8);
    if (desired.length === 0) desired = [DEFAULT_PRODUCT_IMAGE];
  } else if (isCreate) {
    desired = [primaryUrl || DEFAULT_PRODUCT_IMAGE];
  }

  if (desired) {
    current.forEach((img) => { if (!desired.includes(img.image_url)) removed.push(img.image_url); });
    await conn.query('DELETE FROM product_images WHERE product_id = ?', [productId]);
    await conn.query(
      'INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order) VALUES ?',
      [desired.map((url, i) => [productId, url, name, i === 0 ? 1 : 0, i])],
    );
  } else if (primaryUrl) {
    if (current.length === 0) {
      await conn.query(
        'INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order) VALUES (?, ?, ?, 1, 0)',
        [productId, primaryUrl, name],
      );
    } else if (current[0].image_url !== primaryUrl) {
      await conn.query('UPDATE product_images SET image_url = ? WHERE id = ?', [primaryUrl, current[0].id]);
      removed.push(current[0].image_url);
    }
  }
  await conn.query('UPDATE product_images SET alt_text = ? WHERE product_id = ?', [name, productId]);
  return removed;
}

/* ---------- API của service ---------- */

export async function saveProduct(data, rawId = null, actorId = null) {
  const body = isPlainObject(data) ? data : {};
  const id = rawId === null ? null : parseProductId(rawId);
  const isCreate = id === null;
  const newFiles = [];

  try {
    // Ảnh data URL -> file trên đĩa (làm trước transaction để không giữ khoá lâu)
    const primaryRaw = await resolveImageInput(body.image, { newFiles });
    const primaryUrl = primaryRaw || undefined; // rỗng = không đổi ảnh
    let galleryUrls = null;
    if (Array.isArray(body.gallery)) {
      galleryUrls = [];
      for (const item of body.gallery.slice(0, 8)) {
        const url = await resolveImageInput(item, { newFiles });
        if (url) galleryUrls.push(url);
      }
    }

    const { productId, removedImages } = await withTransaction(async (conn) => {
      let existing = null;
      if (id) {
        // Khoá riêng dòng sản phẩm (tương thích cả MariaDB 10.4 và MySQL 8.0), rồi mới JOIN lấy slug
        const locked = await queryOne('SELECT id FROM products WHERE id = ? FOR UPDATE', [id], conn);
        if (!locked) throw notFound();
        const row = await queryOne(
          `SELECT p.*, c.slug AS category_slug, f.slug AS flavor_slug
           FROM products p INNER JOIN categories c ON c.id = p.category_id LEFT JOIN flavors f ON f.id = p.flavor_id
           WHERE p.id = ?`,
          [id], conn,
        );
        if (!row) throw notFound();
        existing = {
          name: row.name, slug: row.slug, shortDescription: row.short_description, description: row.description,
          price: Number(row.base_price), originalPrice: row.original_price === null ? null : Number(row.original_price),
          categorySlug: row.category_slug, flavor: row.flavor_slug || '', trackStock: Boolean(row.track_stock),
          lowStockThreshold: Number(row.low_stock_threshold), isBestseller: Boolean(row.is_bestseller),
          isNew: Boolean(row.is_new), isActive: Boolean(row.is_active),
        };
      }

      const input = normalizeProductInput(body, existing);

      const category = await queryOne('SELECT id FROM categories WHERE slug = ?', [input.categorySlug], conn);
      if (!category) throw bad('INVALID_CATEGORY', 'Danh mục đã chọn không tồn tại.');
      let flavorId = null;
      if (input.flavorSlug) {
        const flavor = await queryOne('SELECT id FROM flavors WHERE slug = ?', [input.flavorSlug], conn);
        if (!flavor) throw bad('INVALID_FLAVOR', 'Hương vị đã chọn không tồn tại.');
        flavorId = flavor.id;
      }
      const dup = await queryOne('SELECT id FROM products WHERE slug = ? AND id <> ? LIMIT 1', [input.slug, id || 0], conn);
      if (dup) throw new HttpError(409, 'DUPLICATE_SLUG', 'Đường dẫn (slug) này đã tồn tại.');

      const columns = [
        category.id, flavorId, input.slug, input.name, input.shortDescription, input.description,
        input.price, input.originalPrice, input.isBestseller ? 1 : 0, input.isNew ? 1 : 0,
        input.isActive ? 1 : 0, input.trackStock ? 1 : 0, input.lowStockThreshold,
      ];
      let productId = id;
      try {
        if (isCreate) {
          const [result] = await conn.query(
            `INSERT INTO products (category_id, flavor_id, slug, name, short_description, description, base_price,
               original_price, is_bestseller, is_new, is_active, track_stock, low_stock_threshold)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            columns,
          );
          productId = result.insertId;
        } else {
          await conn.query(
            `UPDATE products SET category_id = ?, flavor_id = ?, slug = ?, name = ?, short_description = ?, description = ?,
               base_price = ?, original_price = ?, is_bestseller = ?, is_new = ?, is_active = ?, track_stock = ?,
               low_stock_threshold = ? WHERE id = ?`,
            [...columns, id],
          );
        }
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'DUPLICATE_SLUG', 'Đường dẫn (slug) này đã tồn tại.');
        throw error;
      }

      await applyOccasions(conn, productId, input.occasions, isCreate);
      await applyFlavorOptions(conn, productId, input, isCreate);
      await applyVariants(conn, { productId, input, wasTracked: Boolean(existing?.trackStock), isCreate, actorId });
      const removedImages = await applyImages(conn, { productId, name: input.name, isCreate, primaryUrl, galleryUrls });
      return { productId, removedImages };
    });

    await cleanupOrphanUploads(removedImages);
    return getProductById(productId);
  } catch (error) {
    await Promise.all(newFiles.map(deleteUploadFile)); // giao dịch lỗi -> xoá ảnh vừa lưu
    throw error;
  }
}

export async function toggleProduct(rawId) {
  const id = parseProductId(rawId);
  const [result] = await pool.query('UPDATE products SET is_active = 1 - is_active WHERE id = ?', [id]);
  if (result.affectedRows === 0) throw notFound();
  return getProductById(id);
}

export async function deleteProduct(rawId, actorId, req) {
  const id = parseProductId(rawId);
  const outcome = await withTransaction(async (conn) => {
    const row = await queryOne('SELECT id, name, slug FROM products WHERE id = ? FOR UPDATE', [id], conn);
    if (!row) throw notFound();

    const inOrders = await queryOne('SELECT 1 AS x FROM order_items WHERE product_id = ? LIMIT 1', [id], conn);
    const hasLedger = await queryOne(
      `SELECT 1 AS x FROM inventory_movements m INNER JOIN product_variants v ON v.id = m.variant_id
       WHERE v.product_id = ? LIMIT 1`, [id], conn,
    );
    if (inOrders || hasLedger) {
      await conn.query('UPDATE products SET is_active = 0 WHERE id = ?', [id]);
      return {
        row, hiddenInstead: true, mode: inOrders ? 'soft_hide_in_orders' : 'soft_hide_has_history', urls: [],
        message: inOrders
          ? 'Bánh đã có trong đơn hàng nên đã chuyển sang trạng thái ẩn (ngừng bán).'
          : 'Bánh đã có lịch sử kho nên đã chuyển sang trạng thái ẩn (ngừng bán).',
      };
    }
    const images = await query('SELECT image_url FROM product_images WHERE product_id = ?', [id], conn);
    await conn.query('DELETE FROM products WHERE id = ?', [id]); // ảnh/size/vị/đánh giá xoá theo (ON DELETE CASCADE)
    return { row, hiddenInstead: false, mode: 'hard_delete', urls: images.map((i) => i.image_url), message: 'Đã xoá sản phẩm.' };
  });

  await recordAudit({
    userId: actorId, action: 'product.delete', targetType: 'product', targetId: toApiId('p', id),
    detail: { mode: outcome.mode, slug: outcome.row.slug, name: outcome.row.name },
  }, req);
  await cleanupOrphanUploads(outcome.urls);
  return { ok: true, hiddenInstead: outcome.hiddenInstead, message: outcome.message };
}
