// catalogService.js – đọc danh mục & sản phẩm (phía khách) + dùng chung cho trang quản trị.
// Quy ước: khách chỉ thấy sản phẩm đang bán (is_active = 1) thuộc danh mục đang hiển thị.
import { pool, query, queryOne } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { parseId, toApiId } from '../utils/ids.js';
import { escapeLike, removeAccents, sqlNoD } from '../utils/text.js';
import { assertValid, clampInt, cleanText, isPlainObject, requiredText } from '../utils/validate.js';

export const DEFAULT_PRODUCT_IMAGE = '/assets/images/banh-kem-dau-tay.jpg';

/* ---------- Tiện ích đọc tham số query an toàn ---------- */

// Express có thể cho ?a[x]=1 thành object hoặc ?a=1&a=2 thành mảng. Nếu đưa thẳng vào mysql2
// object sẽ bị "bung" thành mệnh đề SQL => luôn ép về chuỗi/số nguyên thuỷ trước khi dùng.
export function qstr(value) {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0].trim();
  return '';
}
function qnonNegInt(value) {
  const s = qstr(value);
  if (!/^\d{1,12}$/.test(s)) return null;
  return Number(s);
}

/* ---------- SQL dùng lại ---------- */

const FROM_SQL = `FROM products p
  INNER JOIN categories c ON c.id = p.category_id
  LEFT JOIN flavors f ON f.id = p.flavor_id`;

const SELECT_SQL = `SELECT p.id, p.slug, p.name, p.short_description, p.description, p.base_price, p.original_price,
  p.is_bestseller, p.is_new, p.is_active, p.rating_avg, p.review_count, p.sold_count, p.track_stock,
  p.low_stock_threshold, p.created_at, p.category_id,
  c.slug AS category_slug, c.name AS category_name, f.slug AS flavor_slug`;

// Còn ít nhất một kích thước đang bán còn tồn
const HAS_STOCK_SQL = `EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1 AND v.stock > 0)`;
const TOTAL_STOCK_SQL = `(SELECT COALESCE(SUM(v.stock), 0) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1)`;
const ABOVE_THRESHOLD_SQL = `EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1 AND v.stock > p.low_stock_threshold)`;

// Khớp logic getProductStockSummary() của Frontend
const STOCK_FILTERS = {
  made_to_order: 'p.track_stock = 0',
  out_of_stock: `(p.track_stock = 1 AND ${TOTAL_STOCK_SQL} = 0)`,
  low_stock: `(p.track_stock = 1 AND ${TOTAL_STOCK_SQL} > 0 AND (${TOTAL_STOCK_SQL} <= p.low_stock_threshold OR NOT ${ABOVE_THRESHOLD_SQL}))`,
  in_stock: `(p.track_stock = 1 AND ${TOTAL_STOCK_SQL} > p.low_stock_threshold AND ${ABOVE_THRESHOLD_SQL})`,
};

// Chỉ cho phép các kiểu sắp xếp trong danh sách trắng (không bao giờ nối chuỗi từ người dùng vào ORDER BY)
const SORT_SQL = {
  popular: 'p.sold_count DESC, p.id ASC',
  newest: 'p.created_at DESC, p.id DESC',
  'price-asc': 'p.base_price ASC, p.id ASC',
  'price-desc': 'p.base_price DESC, p.id ASC',
  rating: 'p.rating_avg DESC, p.review_count DESC, p.id ASC',
};

/* ---------- Chuyển dòng DB -> đối tượng API ---------- */

export async function hydrateProducts(rows, conn = pool) {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  // 4 truy vấn gộp theo danh sách id (tránh N+1)
  const [images, variants, flavors, occasions] = await Promise.all([
    query('SELECT product_id, image_url FROM product_images WHERE product_id IN (?) ORDER BY is_primary DESC, sort_order ASC, id ASC', [ids], conn),
    query('SELECT product_id, variant_code, size_label, servings, price_delta, price, stock FROM product_variants WHERE product_id IN (?) AND is_active = 1 ORDER BY sort_order ASC, id ASC', [ids], conn),
    query('SELECT product_id, flavor_code, flavor_label FROM product_flavors WHERE product_id IN (?) ORDER BY sort_order ASC, id ASC', [ids], conn),
    query('SELECT po.product_id, o.slug FROM product_occasions po INNER JOIN occasions o ON o.id = po.occasion_id WHERE po.product_id IN (?) ORDER BY o.id ASC', [ids], conn),
  ]);

  const group = (list) => {
    const map = new Map();
    list.forEach((item) => {
      if (!map.has(item.product_id)) map.set(item.product_id, []);
      map.get(item.product_id).push(item);
    });
    return map;
  };
  const imgMap = group(images);
  const varMap = group(variants);
  const flavMap = group(flavors);
  const occMap = group(occasions);

  return rows.map((row) => {
    const gallery = (imgMap.get(row.id) || []).map((i) => i.image_url);
    return {
      id: toApiId('p', row.id),
      slug: row.slug,
      name: row.name,
      categorySlug: row.category_slug,
      categoryName: row.category_name,
      occasions: (occMap.get(row.id) || []).map((o) => o.slug),
      flavor: row.flavor_slug || '',
      price: Number(row.base_price),
      originalPrice: row.original_price === null ? null : Number(row.original_price),
      image: gallery[0] || DEFAULT_PRODUCT_IMAGE,
      gallery: gallery.length ? gallery : [DEFAULT_PRODUCT_IMAGE],
      shortDescription: row.short_description,
      description: row.description,
      sizes: (varMap.get(row.id) || []).map((v) => ({
        id: v.variant_code,
        label: v.size_label,
        servings: v.servings,
        priceDelta: Number(v.price_delta),
        price: Number(v.price),
        stock: Number(v.stock),
      })),
      flavorOptions: (flavMap.get(row.id) || []).map((f) => ({ id: f.flavor_code, label: f.flavor_label })),
      trackStock: Boolean(row.track_stock),
      lowStockThreshold: Number(row.low_stock_threshold),
      rating: Number(row.rating_avg),
      reviewCount: Number(row.review_count),
      sold: Number(row.sold_count),
      isNew: Boolean(row.is_new),
      isBestseller: Boolean(row.is_bestseller),
      isActive: Boolean(row.is_active),
      createdAt: String(row.created_at).slice(0, 10),
    };
  });
}

export async function getProductById(id, conn = pool) {
  const rows = await query(`${SELECT_SQL} ${FROM_SQL} WHERE p.id = ? LIMIT 1`, [id], conn);
  const [product] = await hydrateProducts(rows, conn);
  return product || null;
}

/* ---------- Danh mục & bộ lọc ---------- */

export function toCategoryDto(row) {
  return {
    id: toApiId('c', row.id),
    slug: row.slug,
    name: row.name,
    description: row.description,
    image: row.image_url,
    sortOrder: Number(row.sort_order),
    isActive: Boolean(row.is_active),
  };
}

export async function listPublicCategories() {
  const rows = await query('SELECT * FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC');
  return rows.map(toCategoryDto);
}

export async function getFilterOptions() {
  const [occasions, flavors] = await Promise.all([
    query('SELECT slug, name FROM occasions ORDER BY id ASC'),
    query('SELECT slug, name FROM flavors ORDER BY id ASC'),
  ]);
  return { occasions, flavors };
}

/* ---------- Danh sách sản phẩm: tìm kiếm + lọc + sắp xếp + phân trang ---------- */

/**
 * @param params  query string đã parse (q, category, occasion, flavor, minPrice, maxPrice,
 *                inStockOnly, sort, page, pageSize, featured; riêng admin: status, stockStatus)
 * @param options { admin: true } -> thấy cả sản phẩm đang ẩn, mặc định pageSize 8
 */
export async function listProducts(params = {}, { admin = false } = {}) {
  const where = [admin ? '1 = 1' : 'p.is_active = 1 AND c.is_active = 1'];
  const args = [];

  if (admin) {
    const status = qstr(params.status);
    if (status === 'active') where.push('p.is_active = 1');
    if (status === 'hidden') where.push('p.is_active = 0');
    const stock = STOCK_FILTERS[qstr(params.stockStatus)];
    if (stock) where.push(stock);
  }

  // Tìm kiếm không dấu, không phân biệt hoa/thường; mọi từ khoá đều phải xuất hiện (AND)
  const tokens = removeAccents(qstr(params.q).slice(0, 100)).split(/\s+/).filter(Boolean).slice(0, 6);
  const searchText = admin ? "CONCAT_WS(' ', p.name, p.slug)" : "CONCAT_WS(' ', p.name, p.short_description)";
  tokens.forEach((token) => {
    where.push(`${sqlNoD(searchText)} LIKE ?`);
    args.push(`%${escapeLike(token)}%`);
  });

  const category = qstr(params.category);
  if (category) { where.push('c.slug = ?'); args.push(category); }
  const flavor = qstr(params.flavor);
  if (flavor) { where.push('f.slug = ?'); args.push(flavor); }
  const occasion = qstr(params.occasion);
  if (occasion) {
    where.push(`EXISTS (SELECT 1 FROM product_occasions po INNER JOIN occasions oc ON oc.id = po.occasion_id
                        WHERE po.product_id = p.id AND oc.slug = ?)`);
    args.push(occasion);
  }
  const minPrice = qnonNegInt(params.minPrice);
  if (minPrice !== null) { where.push('p.base_price >= ?'); args.push(minPrice); }
  const maxPrice = qnonNegInt(params.maxPrice);
  if (maxPrice !== null) { where.push('p.base_price <= ?'); args.push(maxPrice); }

  const featured = qstr(params.featured);
  if (featured === 'bestseller') where.push('p.is_bestseller = 1');
  if (featured === 'new') where.push('p.is_new = 1');

  // Ẩn bánh hết hàng khi khách bật "chỉ còn hàng" hoặc cửa hàng tắt show_out_of_stock trong cài đặt
  if (!admin) {
    const setting = await queryOne("SELECT setting_value FROM settings WHERE setting_key = 'show_out_of_stock'");
    const shopHidesOut = setting && String(setting.setting_value) === '0';
    const customerWantsInStock = ['1', 'true'].includes(qstr(params.inStockOnly).toLowerCase());
    if (shopHidesOut || customerWantsInStock) where.push(`(p.track_stock = 0 OR ${HAS_STOCK_SQL})`);
  }

  const sortKey = qstr(params.sort);
  const orderBy = SORT_SQL[sortKey] || (admin ? SORT_SQL.newest : SORT_SQL.popular);
  // Khách: bánh hết hàng luôn xếp cuối danh sách
  const outOfStockLast = admin ? '' : `(p.track_stock = 1 AND NOT ${HAS_STOCK_SQL}) ASC, `;

  const pageSize = clampInt(params.pageSize, admin ? 8 : 12, 1, admin ? 100 : 48);
  const page = clampInt(params.page, 1, 1, 100000);
  const whereSql = where.join(' AND ');

  const countRow = await queryOne(`SELECT COUNT(*) AS total ${FROM_SQL} WHERE ${whereSql}`, args);
  const total = Number(countRow.total);
  const rows = await query(
    `${SELECT_SQL} ${FROM_SQL} WHERE ${whereSql} ORDER BY ${outOfStockLast}${orderBy} LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize],
  );

  return {
    items: await hydrateProducts(rows),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/* ---------- Chi tiết, liên quan ---------- */

const PUBLIC_WHERE = 'p.is_active = 1 AND c.is_active = 1';

export async function getPublicProductBySlug(slug) {
  const rows = await query(`${SELECT_SQL} ${FROM_SQL} WHERE p.slug = ? AND ${PUBLIC_WHERE} LIMIT 1`, [String(slug).slice(0, 140)]);
  const [product] = await hydrateProducts(rows);
  if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
  return product;
}

// Bánh cùng danh mục (xếp theo bán chạy) rồi bổ sung bánh bán chạy ở danh mục khác nếu chưa đủ
export async function listRelatedProducts(slug, limitParam) {
  const limit = clampInt(limitParam, 4, 1, 12);
  const base = await queryOne(
    `SELECT p.id, p.category_id ${FROM_SQL} WHERE p.slug = ? AND ${PUBLIC_WHERE} LIMIT 1`,
    [String(slug).slice(0, 140)],
  );
  if (!base) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
  const rows = await query(
    `${SELECT_SQL} ${FROM_SQL} WHERE ${PUBLIC_WHERE} AND p.id <> ?
     ORDER BY (p.category_id = ?) DESC, p.sold_count DESC, p.id ASC LIMIT ?`,
    [base.id, base.category_id, limit],
  );
  return hydrateProducts(rows);
}

/* ---------- Đánh giá ---------- */

const reviewDto = (r) => ({
  id: toApiId('r', r.id),
  productId: toApiId('p', r.product_id),
  author: r.author_name,
  rating: Number(r.rating),
  comment: r.comment,
  createdAt: String(r.created_at).slice(0, 10),
});

async function assertPublicProduct(productIdRaw, conn = pool) {
  const productId = parseId('p', productIdRaw);
  const row = productId
    ? await queryOne(`SELECT p.id ${FROM_SQL} WHERE p.id = ? AND ${PUBLIC_WHERE} LIMIT 1`, [productId], conn)
    : null;
  if (!row) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');
  return row.id;
}

export async function listReviews(productIdRaw, limitParam) {
  const productId = await assertPublicProduct(productIdRaw);
  const rows = await query(
    `SELECT id, product_id, author_name, rating, comment, created_at FROM reviews
     WHERE product_id = ? AND is_visible = 1 ORDER BY created_at DESC, id DESC LIMIT ?`,
    [productId, clampInt(limitParam, 100, 1, 200)],
  );
  return rows.map(reviewDto);
}

export async function createReview(productIdRaw, input, user) {
  const body = isPlainObject(input) ? input : {};
  const author = cleanText(body.author) || (user ? user.fullName : '');
  const rating = Number(body.rating);
  const comment = cleanText(body.comment);
  assertValid({
    author: requiredText(author, 'tên của bạn', 100),
    rating: Number.isInteger(rating) && rating >= 1 && rating <= 5 ? '' : 'Vui lòng chọn số sao từ 1 đến 5.',
    comment: requiredText(comment, 'nội dung đánh giá', 1000),
  });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const productId = await assertPublicProduct(productIdRaw, conn);
    // Khoá dòng sản phẩm để các đánh giá đồng thời của cùng một bánh được tính điểm tuần tự
    await conn.query('SELECT id FROM products WHERE id = ? FOR UPDATE', [productId]);
    const [result] = await conn.query(
      'INSERT INTO reviews (product_id, user_id, author_name, rating, comment) VALUES (?, ?, ?, ?, ?)',
      [productId, user ? user.id : null, author, rating, comment],
    );
    // Điểm trung bình & số đánh giá luôn được tính lại từ các đánh giá đang hiển thị (đồng bộ với seed)
    await conn.query(
      `UPDATE products p SET
         p.rating_avg = COALESCE((SELECT ROUND(AVG(r.rating), 2) FROM reviews r WHERE r.product_id = p.id AND r.is_visible = 1), 0),
         p.review_count = (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id AND r.is_visible = 1)
       WHERE p.id = ?`,
      [productId],
    );
    const [rows] = await conn.query(
      'SELECT id, product_id, author_name, rating, comment, created_at FROM reviews WHERE id = ?',
      [result.insertId],
    );
    await conn.commit();
    return reviewDto(rows[0]);
  } catch (error) {
    try { await conn.rollback(); } catch (e) { /* bỏ qua */ }
    throw error;
  } finally {
    conn.release();
  }
}
