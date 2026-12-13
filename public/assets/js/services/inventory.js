// inventory.js – quản lý tồn kho theo kích thước, nhật ký nhập/xuất và giới hạn bánh làm theo đơn mỗi ngày (API thật)
import { http, ApiError } from './http.js';
import { INVENTORY_REASONS } from '../utils/constants.js';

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
  return false;
}

// Lấy danh sách tồn kho phẳng theo từng biến thể size (chỉ sản phẩm bật trackStock)
export async function listInventory({ q = '', status = 'all', sort = 'stock-asc' } = {}) {
  return http.get('/admin/inventory', { q, status, sort });
}

// Điều chỉnh tồn kho thủ công (nhập hàng / kiểm kê / hỏng huỷ) — bắt buộc có lý do, không cho âm
export async function adjustStock({ productId, sizeId, delta, reason, note = '', orderId = null }) {
  const numDelta = Number(delta);
  if (!Number.isInteger(numDelta) || numDelta === 0) {
    throw new ApiError(400, 'Số lượng thay đổi phải là số nguyên khác 0.', 'INVALID_DELTA');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason || !INVENTORY_REASONS[cleanReason]) {
    throw new ApiError(400, 'Vui lòng chọn lý do điều chỉnh tồn kho.', 'REASON_REQUIRED');
  }
  return http.post('/admin/inventory/adjust', { productId, sizeId, delta: numDelta, reason: cleanReason, note, orderId });
}

// Lấy nhật ký biến động tồn kho (có lọc và phân trang)
export async function listInventoryLogs({ productId = '', reason = '', dateFrom = '', dateTo = '', page = 1, pageSize = 10 } = {}) {
  return http.get('/admin/inventory/logs', { productId, reason, dateFrom, dateTo, page, pageSize });
}

// Kiểm tra tồn kho toàn bộ giỏ hàng (gộp theo productId + sizeId)
export async function checkCartStock(items = []) {
  return http.post('/inventory/check-cart', { items });
}

export async function getCustomCakeCountByDate(deliveryDate) {
  return http.get('/inventory/custom-capacity', { date: deliveryDate });
}

export async function listCustomCakeDailyCounts() {
  return http.get('/inventory/custom-capacity');
}
