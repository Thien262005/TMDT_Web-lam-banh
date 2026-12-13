// orders.js – tạo đơn hàng, tra cứu lịch sử đơn, huỷ đơn
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait } from '../mocks/db.js';
import { getCurrentUser } from './auth.js';
import { removeAccents } from '../utils/format.js';
import { validateAndDeductOrderStock, restoreOrderStock } from './inventory.js';
import { recordAuditLog } from './audit.js';
import { requirePermission, requireAnyPermission } from './roles.js';

function nextOrderId(orders) {
  const maxNum = orders.reduce((max, o) => {
    const m = /^DH(\d+)$/.exec(o.id);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 260000);
  return 'DH' + (maxNum + 1);
}

// Tạo đơn hàng mới từ giỏ hàng
export async function createOrder(payload) {
  if (!USE_MOCK) return http.post('/orders', payload);
  await wait(350);

  const orders = db.getTable('orders');
  const user = getCurrentUser();
  const id = payload.orderCode || nextOrderId(orders);
  const now = new Date().toISOString();

  // Kiểm tra tồn kho + giới hạn ngày giao trước khi trừ (thiếu thì ném lỗi, không trừ nửa chừng)
  validateAndDeductOrderStock(payload.items || [], {
    orderId: id,
    deliveryDate: payload.deliveryDate,
    actor: user?.fullName || payload.customer?.fullName || 'Khách hàng',
  });

  // Tăng lượt dùng nếu có áp mã giảm giá
  if (payload.couponCode) {
    const coupons = db.getTable('coupons');
    const cIdx = coupons.findIndex((c) => c.code.toUpperCase() === payload.couponCode.toUpperCase());
    if (cIdx !== -1) {
      coupons[cIdx].used = (coupons[cIdx].used || 0) + 1;
      db.saveTable('coupons', coupons);
    }
  }

  const order = {
    id,
    userId: user ? user.id : 'guest',
    status: 'pending',
    createdAt: now,
    items: payload.items,
    subtotal: payload.subtotal,
    discount: payload.discount || 0,
    couponCode: payload.couponCode || null,
    shippingFee: payload.shippingFee,
    total: payload.total,
    paymentMethod: payload.paymentMethod,
    paymentStatus: payload.paymentStatus || 'unpaid',
    customer: payload.customer,
    shippingAddress: payload.shippingAddress,
    note: payload.note || '',
    deliveryDate: payload.deliveryDate,
    deliverySlot: payload.deliverySlot,
    timeline: [{ status: 'pending', at: now }],
  };

  orders.unshift(order);
  db.saveTable('orders', orders);
  return order;
}

// Lấy chi tiết 1 đơn hàng (dùng cho trang thành công & chi tiết đơn)
export async function getOrderById(id) {
  if (!USE_MOCK) return http.get('/orders/' + encodeURIComponent(id));
  await wait(120);
  const order = db.getTable('orders').find((o) => o.id === id);
  if (!order) throw new ApiError(404, 'Không tìm thấy đơn hàng.', 'ORDER_NOT_FOUND');
  return order;
}

// Danh sách đơn của khách đang đăng nhập (hoặc lọc theo SĐT tra cứu)
export async function listMyOrders(phoneFilter = '') {
  if (!USE_MOCK) return http.get('/orders/my', phoneFilter ? { phone: phoneFilter } : undefined);
  await wait(150);
  const user = getCurrentUser();
  const orders = db.getTable('orders');
  if (user && !phoneFilter) {
    return orders.filter((o) => o.userId === user.id || (user.email && o.customer?.email === user.email));
  }
  if (phoneFilter) {
    const clean = phoneFilter.replace(/[\s.-]/g, '');
    return orders.filter((o) => (o.customer?.phone || '').replace(/[\s.-]/g, '') === clean);
  }
  return [];
}

// Tra cứu đơn theo số điện thoại hoặc mã đơn (dành cho khách chưa đăng nhập)
export async function lookupOrders(keyword) {
  const q = String(keyword || '').trim();
  if (!q) return [];
  if (!USE_MOCK) return http.get('/orders/lookup', { q });
  await wait(150);
  const cleanPhone = q.replace(/[\s.-]/g, '');
  const upperCode = q.toUpperCase();
  return db.getTable('orders').filter((o) =>
    o.id.toUpperCase() === upperCode || (o.customer?.phone || '').replace(/[\s.-]/g, '') === cleanPhone,
  );
}

// Khách tự huỷ đơn (chỉ cho phép khi đang ở trạng thái 'pending')
export async function cancelOrder(id, reason = 'Khách hàng yêu cầu huỷ') {
  if (!USE_MOCK) return http.post('/orders/' + encodeURIComponent(id) + '/cancel', { reason });
  await wait(250);
  const orders = db.getTable('orders');
  const idx = orders.findIndex((o) => o.id === id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy đơn hàng.', 'ORDER_NOT_FOUND');
  if (orders[idx].status !== 'pending') {
    throw new ApiError(400, 'Đơn hàng đang được làm hoặc giao, không thể tự huỷ.', 'CANNOT_CANCEL');
  }
  const now = new Date().toISOString();
  orders[idx].status = 'cancelled';
  orders[idx].timeline.push({ status: 'cancelled', at: now, note: reason });
  db.saveTable('orders', orders);
  const user = getCurrentUser();
  restoreOrderStock(orders[idx], {
    actor: user?.fullName || orders[idx].customer?.fullName || 'Khách hàng',
    note: `Hoàn tồn do khách huỷ đơn ${id}`,
  });
  recordAuditLog({
    action: 'order.cancel',
    targetType: 'order',
    targetId: id,
    targetLabel: `Đơn #${id}`,
    detail: { before: 'pending', after: 'cancelled', reason },
  });
  return orders[idx];
}

// Sinh mã đơn tạm cho nội dung VietQR trước khi lưu (mock) hoặc lấy mã dự kiến từ backend
export function previewNextOrderCode() {
  if (!USE_MOCK) return http.get('/orders/next-code').then((r) => r.orderCode);
  return nextOrderId(db.getTable('orders'));
}

/* ---------- Quản trị đơn hàng (Admin) ---------- */
export async function adminListOrders({ q = '', status = 'all', dateFrom = '', dateTo = '', page = 1, pageSize = 10 } = {}) {
  if (!USE_MOCK) return http.get('/admin/orders', { q, status, dateFrom, dateTo, page, pageSize });
  requireAnyPermission(['orders.view', 'orders.update']);
  await wait(120);
  let items = db.getTable('orders').sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  if (status && status !== 'all') items = items.filter((o) => o.status === status);
  if (dateFrom) items = items.filter((o) => o.createdAt.slice(0, 10) >= dateFrom);
  if (dateTo) items = items.filter((o) => o.createdAt.slice(0, 10) <= dateTo);
  if (q) {
    const kw = removeAccents(q);
    items = items.filter((o) =>
      removeAccents(`${o.id} ${o.customer?.fullName || ''} ${o.customer?.phone || ''}`).includes(kw),
    );
  }
  const total = items.length;
  const start = (page - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function adminUpdateOrder(id, { status, paymentStatus, note = '' }) {
  if (!USE_MOCK) return http.patch('/admin/orders/' + encodeURIComponent(id), { status, paymentStatus, note });
  requirePermission('orders.update');
  await wait(200);
  const orders = db.getTable('orders');
  const idx = orders.findIndex((o) => o.id === id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy đơn hàng.', 'ORDER_NOT_FOUND');

  const order = orders[idx];
  const prevStatus = order.status;
  const prevPay = order.paymentStatus;
  const now = new Date().toISOString();
  if (status && status !== order.status) {
    order.status = status;
    order.timeline = order.timeline || [];
    order.timeline.push({ status, at: now, note: note || undefined });
  }
  if (paymentStatus) order.paymentStatus = paymentStatus;
  db.saveTable('orders', orders);
  // Chỉ hoàn tồn khi chuyển sang trạng thái 'cancelled' từ trạng thái khác; các trạng thái khác không ảnh hưởng tồn
  if (status === 'cancelled' && prevStatus !== 'cancelled') {
    const admin = getCurrentUser();
    restoreOrderStock(order, {
      actor: admin?.fullName || 'Quản trị Tiệm Bánh Mây',
      note: note ? `Hoàn tồn đơn ${id} (${note})` : `Hoàn tồn do quản trị huỷ đơn ${id}`,
    });
  }
  if ((status && status !== prevStatus) || (paymentStatus && paymentStatus !== prevPay)) {
    recordAuditLog({
      action: status === 'cancelled' ? 'order.cancel' : 'order.status_change',
      targetType: 'order',
      targetId: id,
      targetLabel: `Đơn #${id}`,
      detail: {
        before: prevStatus,
        after: order.status,
        payment: prevPay !== order.paymentStatus ? `${prevPay} -> ${order.paymentStatus}` : undefined,
        note: note || undefined,
      },
    });
  }
  return order;
}
