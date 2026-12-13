// inventoryAdminService.js – trang Kho hàng admin: danh sách tồn theo biến thể,
// điều chỉnh tồn (nhập/kiểm kê/hỏng) và nhật ký biến động.
// Hình dạng dữ liệu bám đúng services/inventory.js của Frontend (mock) để trang render được.
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId, parseId } from '../utils/ids.js';
import { recordAudit } from '../utils/audit.js';
import { toVnDateTimeString } from '../utils/time.js';

// Map lý do giữa enum DB (inventory_movements.reason) và khoá FE (INVENTORY_REASONS)
const REASON_DB_TO_FE = { restock: 'import', adjustment: 'audit', damaged: 'damaged', sale: 'sale', cancel_restore: 'cancel_return' };
const REASON_FE_TO_DB = { import: 'restock', restock: 'restock', audit: 'adjustment', adjustment: 'adjustment', damaged: 'damaged' };

const VARIANT_SELECT = `
  SELECT pv.id AS variant_id, pv.variant_code, pv.size_label, pv.price, pv.stock, pv.is_active AS variant_active,
         p.id AS product_id, p.slug, p.name, p.track_stock, p.low_stock_threshold, p.is_active,
         c.slug AS category_slug,
         (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id AND pi.is_primary = 1 LIMIT 1) AS image
  FROM product_variants pv
  INNER JOIN products p ON p.id = pv.product_id
  INNER JOIN categories c ON c.id = p.category_id
  WHERE p.track_stock = 1 AND pv.is_active = 1
  ORDER BY p.name ASC, pv.sort_order ASC`;

function rowDto(r) {
  const stock = Math.max(0, Number(r.stock) || 0);
  const threshold = Number(r.low_stock_threshold) || 5;
  const status = stock <= 0 ? 'out_of_stock' : stock <= threshold ? 'low_stock' : 'in_stock';
  return {
    productId: toApiId('p', r.product_id),
    productName: r.name,
    slug: r.slug,
    image: r.image || '/assets/images/banh-kem-dau-tay.jpg',
    categorySlug: r.category_slug,
    isActive: Boolean(r.is_active),
    sizeId: r.variant_code,
    sizeLabel: r.size_label,
    price: Number(r.price),
    stock,
    threshold,
    status,
  };
}

/* ---------- GET /admin/inventory ---------- */
export async function adminListInventory({ q = '', status = 'all', sort = 'stock-asc' } = {}) {
  const rows = (await query(VARIANT_SELECT)).map(rowDto);

  // Summary tính trên TOÀN BỘ biến thể (trước bộ lọc) — đúng logic mock FE
  const summary = {
    totalSkus: rows.length,
    outOfStock: rows.filter((r) => r.status === 'out_of_stock').length,
    lowStock: rows.filter((r) => r.status === 'low_stock').length,
    inStock: rows.filter((r) => r.status === 'in_stock').length,
    alertCount: rows.filter((r) => r.status === 'out_of_stock' || r.status === 'low_stock').length,
  };

  let items = rows.slice();
  if (status && status !== 'all') items = items.filter((r) => r.status === status);
  if (q) {
    const kw = q.toLowerCase();
    items = items.filter((r) =>
      r.productName.toLowerCase().includes(kw) || r.sizeLabel.toLowerCase().includes(kw));
  }

  const nameCmp = (a, b) => a.productName.localeCompare(b.productName, 'vi');
  if (sort === 'stock-desc') items.sort((a, b) => b.stock - a.stock || nameCmp(a, b));
  else if (sort === 'name-asc') items.sort(nameCmp);
  else items.sort((a, b) => a.stock - b.stock || nameCmp(a, b));

  return { items, summary };
}

/* ---------- POST /admin/inventory/adjust ---------- */
export async function adminAdjustStock(body, actorId, req = null) {
  const { productId: rawPid, sizeId, delta, reason, note = '' } = body;
  const pid = parseId('p', rawPid);
  if (!pid) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Không tìm thấy sản phẩm.');

  const numDelta = Number(delta);
  if (!Number.isInteger(numDelta) || numDelta === 0) {
    throw new HttpError(400, 'INVALID_DELTA', 'Số lượng thay đổi phải là số nguyên khác 0.');
  }
  const reasonKey = String(reason || '').trim();
  const dbReason = REASON_FE_TO_DB[reasonKey];
  if (!dbReason) throw new HttpError(400, 'REASON_REQUIRED', 'Vui lòng chọn lý do điều chỉnh tồn kho.');

  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      `SELECT pv.id AS vid, pv.stock, pv.variant_code, pv.size_label, pv.price,
              p.id AS pid, p.name, p.slug, p.track_stock, p.low_stock_threshold,
              (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id AND pi.is_primary = 1 LIMIT 1) AS image
       FROM product_variants pv
       INNER JOIN products p ON p.id = pv.product_id
       WHERE pv.product_id = ? AND pv.variant_code = ? AND pv.is_active = 1
       LIMIT 1 FOR UPDATE`,
      [pid, String(sizeId || '')],
    );
    const v = rows?.[0];
    if (!v) throw new HttpError(404, 'SIZE_NOT_FOUND', 'Không tìm thấy kích thước sản phẩm.');
    if (!v.track_stock) {
      throw new HttpError(400, 'NOT_TRACKED', 'Sản phẩm làm theo đơn không theo dõi tồn kho.');
    }

    const currentStock = Math.max(0, Number(v.stock) || 0);
    const nextStock = currentStock + numDelta;
    if (nextStock < 0) {
      throw new HttpError(400, 'NEGATIVE_STOCK',
        `Không đủ tồn kho để trừ (hiện chỉ còn ${currentStock}, không thể trừ ${Math.abs(numDelta)}).`,
        { currentStock, requestedDelta: numDelta });
    }

    await conn.query('UPDATE product_variants SET stock = ? WHERE id = ?', [nextStock, v.vid]);
    const [ins] = await conn.query(
      `INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, note, created_by)
       VALUES (?, ?, ?, ?, NULL, ?, ?)`,
      [v.vid, numDelta, nextStock, dbReason, String(note || '').trim() || null, actorId ?? null],
    );

    recordAudit({
      userId: actorId, action: 'inventory.adjust', targetType: 'product_variant',
      targetId: `${toApiId('p', v.pid)}:${v.variant_code}`,
      detail: { before: currentStock, after: nextStock, delta: numDelta, reason: reasonKey },
    }, req);

    const log = {
      id: toApiId('inv', ins.insertId),
      createdAt: toVnDateTimeString(),
      productId: toApiId('p', v.pid),
      productName: v.name,
      sizeId: v.variant_code,
      sizeLabel: v.size_label,
      delta: numDelta,
      stockAfter: nextStock,
      reason: REASON_DB_TO_FE[dbReason],
      note: String(note || '').trim(),
      orderId: null,
      actor: req?.user?.fullName || 'Quản trị Tiệm Bánh Mây',
    };
    return {
      product: { id: toApiId('p', v.pid), name: v.name, slug: v.slug, image: v.image, trackStock: true, lowStockThreshold: v.low_stock_threshold },
      size: { id: v.variant_code, label: v.size_label, price: Number(v.price), stock: nextStock },
      log,
    };
  });
}

/* ---------- GET /admin/inventory/logs ---------- */
export async function adminListInventoryLogs({ productId = '', reason = '', dateFrom = '', dateTo = '', page = 1, pageSize = 10 } = {}) {
  const p = Math.max(1, Number(page) || 1);
  const ps = Math.min(50, Math.max(1, Number(pageSize) || 10));

  const wheres = [];
  const params = [];
  if (productId) {
    const pid = parseId('p', productId);
    if (pid) { wheres.push('p.id = ?'); params.push(pid); }
  }
  if (reason && reason !== 'all') {
    const mapped = Object.entries(REASON_DB_TO_FE).find(([, fe]) => fe === reason)?.[0];
    if (mapped) { wheres.push('im.reason = ?'); params.push(mapped); }
  }
  if (dateFrom) { wheres.push('DATE(im.created_at) >= ?'); params.push(dateFrom); }
  if (dateTo)   { wheres.push('DATE(im.created_at) <= ?'); params.push(dateTo); }
  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

  const countRow = await queryOne(
    `SELECT COUNT(*) AS cnt
     FROM inventory_movements im
     INNER JOIN product_variants pv ON pv.id = im.variant_id
     INNER JOIN products p ON p.id = pv.product_id
     ${where}`, params,
  );
  const total = Number(countRow?.cnt ?? 0);

  const rows = await query(
    `SELECT im.id, im.created_at, im.change_qty, im.stock_after, im.reason, im.note,
            p.id AS product_id, p.name AS product_name,
            pv.variant_code, pv.size_label,
            o.order_code AS order_code,
            u.full_name AS actor_name
     FROM inventory_movements im
     INNER JOIN product_variants pv ON pv.id = im.variant_id
     INNER JOIN products p ON p.id = pv.product_id
     LEFT JOIN orders o ON o.id = im.order_id
     LEFT JOIN users u ON u.id = im.created_by
     ${where}
     ORDER BY im.created_at DESC, im.id DESC
     LIMIT ? OFFSET ?`,
    [...params, ps, (p - 1) * ps],
  );

  const items = rows.map((r) => ({
    id: toApiId('inv', r.id),
    createdAt: String(r.created_at),
    productId: toApiId('p', r.product_id),
    productName: r.product_name,
    sizeId: r.variant_code,
    sizeLabel: r.size_label,
    delta: Number(r.change_qty),
    stockAfter: Number(r.stock_after),
    reason: REASON_DB_TO_FE[r.reason] || r.reason,
    note: r.note || '',
    orderId: r.order_code || null,
    actor: r.actor_name || 'Hệ thống',
  }));

  return { items, total, page: p, pageSize: ps, totalPages: Math.max(1, Math.ceil(total / ps)) };
}

/* ---------- Hàm dùng chung: kiểm tra tồn kho giỏ hàng (cộng dồn các dòng cùng biến thể) ---------- */
export async function checkCartStock(rawItems = []) {
  const items = Array.isArray(rawItems) ? rawItems : [];
  const grouped = new Map();

  for (const item of items) {
    if (!item || item.type === 'custom' || item.productId === 'custom') continue;
    const pid = parseId('p', item.productId);
    if (!pid) continue;

    const variantCode = typeof item.sizeId === 'string' && item.sizeId.trim() ? item.sizeId.trim() : null;
    const pv = variantCode
      ? await queryOne(
          `SELECT pv.id AS variant_id, pv.stock, pv.variant_code, pv.size_label, p.track_stock, p.name AS product_name
           FROM product_variants pv
           INNER JOIN products p ON p.id = pv.product_id
           WHERE pv.product_id = ? AND pv.variant_code = ? AND pv.is_active = 1 LIMIT 1`,
          [pid, variantCode],
        )
      : await queryOne(
          `SELECT pv.id AS variant_id, pv.stock, pv.variant_code, pv.size_label, p.track_stock, p.name AS product_name
           FROM product_variants pv
           INNER JOIN products p ON p.id = pv.product_id
           WHERE pv.product_id = ? AND pv.is_active = 1 ORDER BY pv.sort_order ASC LIMIT 1`,
          [pid],
        );

    if (!pv || !pv.track_stock) continue;

    const qty = Math.max(1, Number.parseInt(item.quantity, 10) || 1);
    const prev = grouped.get(pv.variant_id) || {
      productId: toApiId('p', pid),
      productName: pv.product_name,
      sizeId: pv.variant_code,
      sizeLabel: pv.size_label,
      available: Math.max(0, Number(pv.stock) || 0),
      requested: 0,
      keys: [],
    };
    prev.requested += qty;
    if (item.key) prev.keys.push(String(item.key));
    grouped.set(pv.variant_id, prev);
  }

  const shortages = [];
  const variants = [];
  for (const entry of grouped.values()) {
    variants.push({ ...entry, trackStock: true });
    if (entry.requested > entry.available) {
      shortages.push(entry);
    }
  }
  return { ok: shortages.length === 0, shortages, variants };
}
