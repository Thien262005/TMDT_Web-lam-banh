// inventory.js – quản lý tồn kho theo kích thước, nhật ký nhập/xuất và giới hạn bánh làm theo đơn mỗi ngày
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait, newId } from './_mock.js';
import { getCurrentUser } from './auth.js';
import { removeAccents } from '../utils/format.js';
import { INVENTORY_REASONS } from '../utils/constants.js';
import { recordAuditLog } from './audit.js';
import { requirePermission, requireAnyPermission } from './roles.js';

export { INVENTORY_REASONS };

export const STOCK_STATUS = {
  OUT: 'out_of_stock',
  LOW: 'low_stock',
  IN: 'in_stock',
  MTO: 'made_to_order',
};

// Tìm biến thể size theo id hoặc label
export function findProductSize(product, sizeIdOrLabel) {
  if (!product || !Array.isArray(product.sizes) || product.sizes.length === 0) return null;
  if (!sizeIdOrLabel) return product.sizes[0];
  return (
    product.sizes.find((s) => s.id === sizeIdOrLabel || s.label === sizeIdOrLabel)
    || product.sizes[0]
  );
}

// Tính trạng thái tồn kho của 1 biến thể (size)
export function getSizeStockInfo(product, sizeOrId) {
  const threshold = Number.isFinite(Number(product?.lowStockThreshold)) ? Number(product.lowStockThreshold) : 5;
  if (!product || !product.trackStock) {
    return { trackStock: false, stock: Infinity, threshold, status: STOCK_STATUS.MTO };
  }
  const size = typeof sizeOrId === 'object' && sizeOrId !== null
    ? sizeOrId
    : findProductSize(product, sizeOrId);
  const stock = Math.max(0, Number(size?.stock) || 0);
  const status = stock <= 0
    ? STOCK_STATUS.OUT
    : stock <= threshold
      ? STOCK_STATUS.LOW
      : STOCK_STATUS.IN;
  return { trackStock: true, stock, threshold, status, sizeId: size?.id || '', sizeLabel: size?.label || '' };
}

// Tính tổng quan tồn kho cấp sản phẩm (gộp các size)
export function getProductStockSummary(product) {
  const threshold = Number.isFinite(Number(product?.lowStockThreshold)) ? Number(product.lowStockThreshold) : 5;
  if (!product || !product.trackStock) {
    return {
      trackStock: false,
      totalStock: Infinity,
      threshold,
      status: STOCK_STATUS.MTO,
      outSizes: [],
      lowSizes: [],
      availableSizes: product?.sizes || [],
    };
  }
  const sizes = Array.isArray(product.sizes) ? product.sizes : [];
  const totalStock = sizes.reduce((sum, s) => sum + Math.max(0, Number(s.stock) || 0), 0);
  const outSizes = sizes.filter((s) => (Number(s.stock) || 0) <= 0);
  const lowSizes = sizes.filter((s) => (Number(s.stock) || 0) > 0 && (Number(s.stock) || 0) <= threshold);
  const availableSizes = sizes.filter((s) => (Number(s.stock) || 0) > 0);
  let status = STOCK_STATUS.IN;
  if (totalStock <= 0) status = STOCK_STATUS.OUT;
  else if (totalStock <= threshold || sizes.every((s) => (Number(s.stock) || 0) <= threshold)) status = STOCK_STATUS.LOW;
  return { trackStock: true, totalStock, threshold, status, outSizes, lowSizes, availableSizes };
}

// Nhãn và class badge chuẩn cho trạng thái tồn
export function getStockBadgeMeta(status, stockCount = null) {
  if (status === STOCK_STATUS.MTO) return { label: 'Làm theo đơn', cls: 'badge-gray' };
  if (status === STOCK_STATUS.OUT) return { label: 'Hết hàng', cls: 'badge-red' };
  if (status === STOCK_STATUS.LOW) {
    const suffix = stockCount !== null && Number.isFinite(stockCount) ? ` (còn ${stockCount})` : '';
    return { label: `Sắp hết${suffix}`, cls: 'badge-amber' };
  }
  const suffix = stockCount !== null && Number.isFinite(stockCount) ? ` (${stockCount})` : '';
  return { label: `Còn hàng${suffix}`, cls: 'badge-green' };
}

// Kiểm tra một dòng đơn/giỏ hàng có phải bánh làm theo đơn không
export function isMadeToOrderItem(item, productMap = null) {
  if (!item) return false;
  if (item.type === 'custom' || item.productId === 'custom' || !item.productId) return true;
  if (typeof item.trackStock === 'boolean') return !item.trackStock;
  if (productMap && productMap[item.productId]) return !productMap[item.productId].trackStock;
  if (USE_MOCK && db) {
    const prod = db.getTable('products').find((p) => p.id === item.productId);
    return prod ? !prod.trackStock : false;
  }
  return false;
}

// Lấy danh sách tồn kho phẳng theo từng biến thể size (chỉ sản phẩm bật trackStock)
export async function listInventory({ q = '', status = 'all', sort = 'stock-asc' } = {}) {
  if (!USE_MOCK) return http.get('/admin/inventory', { q, status, sort });
  requireAnyPermission(['inventory.view', 'inventory.adjust']);
  await wait(100);
  const products = db.getTable('products').filter((p) => p.trackStock);
  const allRows = [];
  products.forEach((p) => {
    const threshold = Number.isFinite(Number(p.lowStockThreshold)) ? Number(p.lowStockThreshold) : 5;
    (p.sizes || []).forEach((sz) => {
      const stock = Math.max(0, Number(sz.stock) || 0);
      const rowStatus = stock <= 0 ? STOCK_STATUS.OUT : stock <= threshold ? STOCK_STATUS.LOW : STOCK_STATUS.IN;
      allRows.push({
        productId: p.id,
        productName: p.name,
        slug: p.slug,
        image: p.image,
        categorySlug: p.categorySlug,
        isActive: p.isActive,
        sizeId: sz.id,
        sizeLabel: sz.label,
        price: p.price + (Number(sz.priceDelta) || 0),
        stock,
        threshold,
        status: rowStatus,
      });
    });
  });

  const summary = {
    totalSkus: allRows.length,
    outOfStock: allRows.filter((r) => r.status === STOCK_STATUS.OUT).length,
    lowStock: allRows.filter((r) => r.status === STOCK_STATUS.LOW).length,
    inStock: allRows.filter((r) => r.status === STOCK_STATUS.IN).length,
    alertCount: allRows.filter((r) => r.status === STOCK_STATUS.OUT || r.status === STOCK_STATUS.LOW).length,
  };

  let items = allRows.slice();
  if (status && status !== 'all') items = items.filter((r) => r.status === status);
  if (q) {
    const kw = removeAccents(q);
    items = items.filter((r) => removeAccents(`${r.productName} ${r.sizeLabel}`).includes(kw));
  }
  if (sort === 'stock-desc') items.sort((a, b) => b.stock - a.stock || a.productName.localeCompare(b.productName, 'vi'));
  else if (sort === 'name-asc') items.sort((a, b) => a.productName.localeCompare(b.productName, 'vi'));
  else items.sort((a, b) => a.stock - b.stock || a.productName.localeCompare(b.productName, 'vi'));

  return { items, summary };
}

// Điều chỉnh tồn kho thủ công (nhập hàng / kiểm kê / hỏng huỷ) — bắt buộc có lý do, không cho âm
export async function adjustStock({ productId, sizeId, delta, reason, note = '', orderId = null, actor = '' }) {
  if (USE_MOCK) requirePermission('inventory.adjust');
  const numDelta = Number(delta);
  if (!Number.isInteger(numDelta) || numDelta === 0) {
    throw new ApiError(400, 'Số lượng thay đổi phải là số nguyên khác 0.', 'INVALID_DELTA');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason || !INVENTORY_REASONS[cleanReason]) {
    throw new ApiError(400, 'Vui lòng chọn lý do điều chỉnh tồn kho.', 'REASON_REQUIRED');
  }
  if (!USE_MOCK) {
    return http.post('/admin/inventory/adjust', { productId, sizeId, delta: numDelta, reason: cleanReason, note, orderId });
  }
  await wait(120);

  const products = db.getTable('products');
  const pIdx = products.findIndex((p) => p.id === productId);
  if (pIdx === -1) throw new ApiError(404, 'Không tìm thấy sản phẩm.', 'PRODUCT_NOT_FOUND');
  const product = products[pIdx];
  if (!product.trackStock) {
    throw new ApiError(400, 'Sản phẩm làm theo đơn không theo dõi tồn kho.', 'NOT_TRACKED');
  }
  const sIdx = (product.sizes || []).findIndex((s) => s.id === sizeId || s.label === sizeId);
  if (sIdx === -1) throw new ApiError(404, 'Không tìm thấy kích thước sản phẩm.', 'SIZE_NOT_FOUND');

  const currentStock = Math.max(0, Number(product.sizes[sIdx].stock) || 0);
  const nextStock = currentStock + numDelta;
  if (nextStock < 0) {
    throw new ApiError(
      400,
      `Không đủ tồn kho để trừ (hiện chỉ còn ${currentStock}, không thể trừ ${Math.abs(numDelta)}).`,
      'NEGATIVE_STOCK',
      { currentStock, requestedDelta: numDelta },
    );
  }

  product.sizes[sIdx].stock = nextStock;
  db.saveTable('products', products);

  const currentUser = getCurrentUser();
  const log = {
    id: newId('inv_'),
    createdAt: new Date().toISOString(),
    productId: product.id,
    productName: product.name,
    sizeId: product.sizes[sIdx].id,
    sizeLabel: product.sizes[sIdx].label,
    delta: numDelta,
    stockAfter: nextStock,
    reason: cleanReason,
    note: String(note || '').trim(),
    orderId: orderId || null,
    actor: actor || currentUser?.fullName || 'Quản trị Tiệm Bánh Mây',
  };
  const logs = db.getTable('inventoryLogs');
  logs.unshift(log);
  db.saveTable('inventoryLogs', logs);

  recordAuditLog({
    action: 'inventory.adjust',
    targetType: 'product_variant',
    targetId: `${product.id}:${product.sizes[sIdx].id}`,
    targetLabel: `${product.name} (${product.sizes[sIdx].label})`,
    detail: { before: currentStock, after: nextStock, delta: numDelta, reason: cleanReason },
  });

  return { product, size: product.sizes[sIdx], log };
}

// Lấy nhật ký biến động tồn kho (có lọc và phân trang)
export async function listInventoryLogs({ productId = '', reason = '', dateFrom = '', dateTo = '', page = 1, pageSize = 10 } = {}) {
  if (!USE_MOCK) return http.get('/admin/inventory/logs', { productId, reason, dateFrom, dateTo, page, pageSize });
  requireAnyPermission(['inventory.view', 'inventory.adjust']);
  await wait(100);
  let logs = db.getTable('inventoryLogs').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (productId) logs = logs.filter((l) => l.productId === productId);
  if (reason && reason !== 'all') logs = logs.filter((l) => l.reason === reason);
  if (dateFrom) logs = logs.filter((l) => l.createdAt.slice(0, 10) >= dateFrom);
  if (dateTo) logs = logs.filter((l) => l.createdAt.slice(0, 10) <= dateTo);

  const total = logs.length;
  const p = Number(page) || 1;
  const ps = Number(pageSize) || 10;
  const start = (p - 1) * ps;
  return { items: logs.slice(start, start + ps), total, page: p, pageSize: ps, totalPages: Math.max(1, Math.ceil(total / ps)) };
}

// Kiểm tra tồn kho toàn bộ giỏ hàng (gộp theo productId + sizeId)
export async function checkCartStock(items = []) {
  if (!USE_MOCK) return http.post('/inventory/check-cart', { items });
  await wait(60);
  return checkCartStockSync(items);
}

// Phiên bản đồng bộ dùng nội bộ cho giỏ hàng & tạo đơn (mock)
export function checkCartStockSync(items = []) {
  const products = db.getTable('products');
  const map = Object.fromEntries(products.map((p) => [p.id, p]));

  // Gom tổng số lượng yêu cầu theo từng cặp (productId, size.id)
  const grouped = new Map();
  items.forEach((item) => {
    if (item.type === 'custom' || item.productId === 'custom' || !item.productId) return;
    const prod = map[item.productId];
    if (!prod || !prod.trackStock) return;
    const sz = findProductSize(prod, item.sizeId || item.sizeLabel);
    if (!sz) return;
    const groupKey = `${prod.id}::${sz.id}`;
    const prev = grouped.get(groupKey) || {
      productId: prod.id,
      productName: prod.name,
      sizeId: sz.id,
      sizeLabel: sz.label,
      available: Math.max(0, Number(sz.stock) || 0),
      requested: 0,
      keys: [],
    };
    prev.requested += Math.max(1, Number(item.quantity) || 1);
    if (item.key) prev.keys.push(item.key);
    grouped.set(groupKey, prev);
  });

  const shortages = [];
  grouped.forEach((entry) => {
    if (entry.requested > entry.available) {
      shortages.push({
        productId: entry.productId,
        productName: entry.productName,
        sizeId: entry.sizeId,
        sizeLabel: entry.sizeLabel,
        requested: entry.requested,
        available: entry.available,
        keys: entry.keys,
      });
    }
  });

  return { ok: shortages.length === 0, shortages };
}

// Đếm số bánh làm theo đơn (bánh thiết kế riêng + sản phẩm trackStock = false) đã nhận theo ngày giao
export function countCustomCakesByDateSync(deliveryDate = '') {
  const settings = db.getObject('settings');
  const limit = Math.max(1, Number(settings.maxCustomCakesPerDay) || 10);
  const products = db.getTable('products');
  const prodMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const orders = db.getTable('orders').filter((o) => o.status !== 'cancelled' && o.deliveryDate);

  const counts = {};
  orders.forEach((o) => {
    const qty = (o.items || []).reduce((sum, it) => (
      isMadeToOrderItem(it, prodMap) ? sum + Math.max(1, Number(it.quantity) || 1) : sum
    ), 0);
    if (qty > 0) {
      counts[o.deliveryDate] = (counts[o.deliveryDate] || 0) + qty;
    }
  });

  if (deliveryDate) {
    const count = counts[deliveryDate] || 0;
    return { date: deliveryDate, count, limit, remaining: Math.max(0, limit - count), isFull: count >= limit };
  }
  const byDate = {};
  Object.keys(counts).forEach((d) => {
    byDate[d] = { date: d, count: counts[d], limit, remaining: Math.max(0, limit - counts[d]), isFull: counts[d] >= limit };
  });
  return { limit, byDate };
}

export async function getCustomCakeCountByDate(deliveryDate) {
  if (!USE_MOCK) return http.get('/inventory/custom-capacity', { date: deliveryDate });
  await wait(50);
  return countCustomCakesByDateSync(deliveryDate);
}

export async function listCustomCakeDailyCounts() {
  if (!USE_MOCK) return http.get('/inventory/custom-capacity');
  await wait(50);
  return countCustomCakesByDateSync();
}

// Nguyên tử: kiểm tra toàn bộ tồn + sức chứa ngày giao trước, đạt mới trừ tồn & ghi nhật ký
export function validateAndDeductOrderStock(orderItems = [], { orderId, deliveryDate, actor = 'Hệ thống' } = {}) {
  // 1. Kiểm tra tồn kho cho tất cả sản phẩm trackStock
  const stockCheck = checkCartStockSync(orderItems);
  if (!stockCheck.ok) {
    const detailText = stockCheck.shortages
      .map((s) => `${s.productName} (${s.sizeLabel}: còn ${s.available}, đặt ${s.requested})`)
      .join('; ');
    throw new ApiError(
      409,
      `Không đủ tồn kho cho: ${detailText}.`,
      'OUT_OF_STOCK',
      { shortages: stockCheck.shortages },
    );
  }

  // 2. Kiểm tra giới hạn số bánh làm theo đơn theo ngày giao
  const products = db.getTable('products');
  const prodMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const requestedMadeToOrder = orderItems.reduce((sum, it) => (
    isMadeToOrderItem(it, prodMap) ? sum + Math.max(1, Number(it.quantity) || 1) : sum
  ), 0);

  if (requestedMadeToOrder > 0 && deliveryDate) {
    const cap = countCustomCakesByDateSync(deliveryDate);
    if (cap.count + requestedMadeToOrder > cap.limit) {
      throw new ApiError(
        409,
        `Ngày ${deliveryDate} đã kín lịch bánh làm theo đơn (đã nhận ${cap.count}/${cap.limit} bánh, bạn đặt thêm ${requestedMadeToOrder}). Vui lòng chọn ngày giao khác.`,
        'DAILY_CAPACITY_FULL',
        { deliveryDate, current: cap.count, requested: requestedMadeToOrder, limit: cap.limit },
      );
    }
  }

  // 3. Đủ điều kiện -> trừ tồn một lượt và ghi nhật ký
  const logs = db.getTable('inventoryLogs');
  const now = new Date().toISOString();
  let modified = false;

  orderItems.forEach((it) => {
    if (it.type === 'custom' || it.productId === 'custom' || !it.productId) return;
    const prod = prodMap[it.productId];
    if (!prod || !prod.trackStock) return;
    const sz = findProductSize(prod, it.sizeId || it.sizeLabel);
    if (!sz) return;
    const qty = Math.max(1, Number(it.quantity) || 1);
    sz.stock = Math.max(0, (Number(sz.stock) || 0) - qty);
    modified = true;
    logs.unshift({
      id: newId('inv_'),
      createdAt: now,
      productId: prod.id,
      productName: prod.name,
      sizeId: sz.id,
      sizeLabel: sz.label,
      delta: -qty,
      stockAfter: sz.stock,
      reason: 'sale',
      note: orderId ? `Trừ tồn khi đặt đơn ${orderId}` : 'Trừ tồn đơn hàng',
      orderId: orderId || null,
      actor,
    });
  });

  if (modified) {
    db.saveTable('products', products);
    db.saveTable('inventoryLogs', logs);
  }
}

// Hoàn trả tồn kho khi đơn hàng bị huỷ
export function restoreOrderStock(order, { actor = 'Hệ thống', note = '' } = {}) {
  if (!order || !Array.isArray(order.items)) return;
  const products = db.getTable('products');
  const prodMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const logs = db.getTable('inventoryLogs');
  const now = new Date().toISOString();
  let modified = false;

  order.items.forEach((it) => {
    if (it.type === 'custom' || it.productId === 'custom' || !it.productId) return;
    const prod = prodMap[it.productId];
    if (!prod || !prod.trackStock) return;
    const sz = findProductSize(prod, it.sizeId || it.sizeLabel);
    if (!sz) return;
    const qty = Math.max(1, Number(it.quantity) || 1);
    sz.stock = Math.max(0, (Number(sz.stock) || 0) + qty);
    modified = true;
    logs.unshift({
      id: newId('inv_'),
      createdAt: now,
      productId: prod.id,
      productName: prod.name,
      sizeId: sz.id,
      sizeLabel: sz.label,
      delta: qty,
      stockAfter: sz.stock,
      reason: 'cancel_return',
      note: note || `Hoàn tồn do huỷ đơn ${order.id}`,
      orderId: order.id,
      actor,
    });
  });

  if (modified) {
    db.saveTable('products', products);
    db.saveTable('inventoryLogs', logs);
  }
}
