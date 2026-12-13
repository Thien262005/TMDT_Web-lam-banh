// orders.js – tạo đơn hàng, tra cứu lịch sử đơn, huỷ đơn
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait } from '../mocks/db.js';
import { getCurrentUser } from './auth.js';
import { removeAccents } from '../utils/format.js';
import { validateAndDeductOrderStock, restoreOrderStock } from './inventory.js';
import { recordAuditLog } from './audit.js';
import { requirePermission, requireAnyPermission } from './roles.js';

function toIsoDateTime(value) {
  if (!value) return '';
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) return s.replace(' ', 'T');
  return s;
}

function toIntMoney(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function parseCustomDetails(raw) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch (e) { return null; }
  }
  if (!obj || typeof obj !== 'object') return null;
  const rawToppings = Array.isArray(obj.toppings) ? obj.toppings : [];
  const toppingLabels = rawToppings.map((t) => (typeof t === 'string' ? t : (t && (t.label || t.id)) || '')).filter(Boolean);
  const toppingIds = Array.isArray(obj.toppingIds)
    ? obj.toppingIds
    : rawToppings.map((t) => (t && typeof t === 'object' ? t.id : null)).filter(Boolean);
  return Object.assign({}, obj, { toppings: toppingLabels, toppingIds });
}

export function adaptOrderItemFromApi(i) {
  if (!i || typeof i !== 'object') return i;
  const unitPrice = toIntMoney(i.unitPrice);
  const quantity = Math.max(1, Math.round(Number(i.quantity) || 1));
  const customDetails = parseCustomDetails(i.customOptions ?? i.customDetails);
  return {
    id: i.id,
    type: i.itemType || i.type || 'product',
    itemType: i.itemType || i.type || 'product',
    productId: i.productId || null,
    variantId: i.variantId || null,
    name: i.productName || i.name || 'Sản phẩm',
    productName: i.productName || i.name || 'Sản phẩm',
    slug: i.productSlug || i.slug || '',
    image: i.productImage || i.image || '/assets/images/custom-cake.jpg',
    sizeLabel: i.sizeLabel || '',
    flavorLabel: i.flavorLabel || '',
    note: i.cakeNote ?? i.note ?? '',
    customDetails,
    customOptions: customDetails,
    isMadeToOrder: Boolean(i.isMadeToOrder),
    unitPrice,
    quantity,
    lineTotal: toIntMoney(i.lineTotal ?? (unitPrice * quantity)),
  };
}

export function adaptOrderFromApi(o) {
  if (!o || typeof o !== 'object') return o;
  const code = o.orderCode || o.id;
  const pay = o.payment
    ? Object.assign({}, o.payment, {
        amount: toIntMoney(o.payment.amount),
        expiresAt: o.payment.expiresAt ? toIsoDateTime(o.payment.expiresAt) : null,
        confirmedAt: o.payment.confirmedAt ? toIsoDateTime(o.payment.confirmedAt) : null,
      })
    : null;
  return {
    id: code,
    orderCode: code,
    rawId: o.id,
    userId: o.userId ?? null,
    couponCode: o.couponCode ?? null,
    customer: o.customer || { fullName: o.customerName || '', phone: o.customerPhone || '', email: '' },
    shippingAddress: o.shippingAddress || '',
    deliveryDate: o.deliveryDate ? String(o.deliveryDate).slice(0, 10) : '',
    deliverySlot: o.deliverySlot || '',
    note: o.note || '',
    subtotal: toIntMoney(o.subtotal),
    shippingFee: toIntMoney(o.shippingFee),
    discount: toIntMoney(o.discount),
    total: toIntMoney(o.total),
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    status: o.status,
    createdAt: toIsoDateTime(o.createdAt),
    updatedAt: toIsoDateTime(o.updatedAt),
    items: Array.isArray(o.items) ? o.items.map(adaptOrderItemFromApi) : [],
    timeline: Array.isArray(o.timeline)
      ? o.timeline.map((t) => Object.assign({}, t, { at: toIsoDateTime(t.at) }))
      : [],
    payment: pay,
    alreadyPaid: o.alreadyPaid,
  };
}

export function adaptPublicLookupOrder(o) {
  if (!o || typeof o !== 'object') return o;
  const code = o.orderCode || o.id;
  return {
    id: code,
    orderCode: code,
    isPublicLookup: true,
    status: o.status,
    items: Array.isArray(o.items) ? o.items.map(adaptOrderItemFromApi) : [],
    subtotal: toIntMoney(o.subtotal),
    shippingFee: toIntMoney(o.shippingFee),
    discount: toIntMoney(o.discount),
    total: toIntMoney(o.total),
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    deliveryDate: o.deliveryDate ? String(o.deliveryDate).slice(0, 10) : '',
    deliverySlot: o.deliverySlot || '',
    phoneMasked: o.phoneMasked || '',
    shippingArea: o.shippingArea || '',
    customer: { fullName: 'Khách hàng', phone: o.phoneMasked || '', email: '' },
    shippingAddress: o.shippingArea || '',
    createdAt: toIsoDateTime(o.createdAt),
    timeline: Array.isArray(o.timeline)
      ? o.timeline.map((t) => ({ status: t.status, at: toIsoDateTime(t.at) }))
      : [],
  };
}

function nextOrderId(orders) {
  const maxNum = orders.reduce((max, o) => {
    const m = /^DH(\d+)$/.exec(o.id);
    return m ? Math.max(max, Number(m[1])) : max;
  }, 260000);
  return 'DH' + (maxNum + 1);
}

// Chuẩn hoá payload gửi lên API thật: chỉ gửi mã tuỳ chọn / sản phẩm, KHÔNG gửi giá hay paymentStatus
function buildServerOrderPayload(payload) {
  const items = (payload.items || []).map((i) => {
    const isCustom = i.itemType === 'custom' || i.type === 'custom' || i.productId === 'custom';
    if (isCustom) {
      const d = i.customOptions || i.customDetails || {};
      return {
        itemType: 'custom',
        quantity: Number(i.quantity) || 1,
        customOptions: {
          sizeId: d.sizeId,
          spongeId: d.spongeId,
          creamId: d.creamId,
          colorId: d.colorId,
          fillingId: d.fillingId,
          toppingIds: Array.isArray(d.toppingIds) ? d.toppingIds : [],
          inscription: d.inscription || i.note || '',
          notes: d.notes || '',
          referenceImage: d.referenceImage || null,
          deliveryDate: d.deliveryDate || payload.deliveryDate,
          deliverySlot: d.deliverySlot || payload.deliverySlot,
        },
      };
    }
    return {
      itemType: 'product',
      productId: i.productId,
      sizeId: i.sizeId,
      flavorLabel: i.flavorLabel || null,
      cakeNote: i.note || i.cakeNote || null,
      quantity: Number(i.quantity) || 1,
    };
  });

  return {
    orderCode: payload.orderCode,
    items,
    couponCode: payload.couponCode || null,
    paymentMethod: payload.paymentMethod,
    customer: payload.customer,
    shippingAddress: payload.shippingAddress,
    note: payload.note || '',
    deliveryDate: payload.deliveryDate,
    deliverySlot: payload.deliverySlot,
  };
}

// Tạo đơn hàng mới từ giỏ hàng
export async function createOrder(payload) {
  if (!USE_MOCK) return adaptOrderFromApi(await http.post('/orders', buildServerOrderPayload(payload)));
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
  if (!USE_MOCK) return adaptOrderFromApi(await http.get('/orders/' + encodeURIComponent(id)));
  await wait(120);
  const order = db.getTable('orders').find((o) => o.id === id);
  if (!order) throw new ApiError(404, 'Không tìm thấy đơn hàng.', 'ORDER_NOT_FOUND');
  return order;
}

// Danh sách đơn của khách đang đăng nhập (nhánh API thật bắt buộc đăng nhập, không gửi phone/email)
export async function listMyOrders(phoneFilter = '') {
  if (!USE_MOCK) {
    const rows = await http.get('/orders/my');
    return Array.isArray(rows) ? rows.map(adaptOrderFromApi) : [];
  }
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

// Tra cứu đơn cho khách vãng lai: nhánh API thật dùng POST /orders/lookup với { orderCode, phone }
export async function lookupOrders(orderCodeOrKeyword, phone = '') {
  if (!USE_MOCK) {
    const orderCode = typeof orderCodeOrKeyword === 'object' && orderCodeOrKeyword
      ? String(orderCodeOrKeyword.orderCode || '').trim()
      : String(orderCodeOrKeyword || '').trim();
    const cleanPhone = typeof orderCodeOrKeyword === 'object' && orderCodeOrKeyword
      ? String(orderCodeOrKeyword.phone || '').trim()
      : String(phone || '').trim();
    if (!orderCode || !cleanPhone) return [];
    try {
      const order = await http.post('/orders/lookup', { orderCode, phone: cleanPhone });
      return order ? [adaptPublicLookupOrder(order)] : [];
    } catch (error) {
      if (error.status === 404) return [];
      throw error;
    }
  }
  const q = typeof orderCodeOrKeyword === 'object' && orderCodeOrKeyword
    ? String(orderCodeOrKeyword.orderCode || orderCodeOrKeyword.phone || '').trim()
    : String(orderCodeOrKeyword || '').trim();
  if (!q) return [];
  await wait(150);
  const cleanPhone = q.replace(/[\s.-]/g, '');
  const upperCode = q.toUpperCase();
  const extraPhone = String(phone || '').replace(/[\s.-]/g, '');
  return db.getTable('orders').filter((o) => {
    const orderPhone = (o.customer?.phone || '').replace(/[\s.-]/g, '');
    if (extraPhone) {
      return o.id.toUpperCase() === upperCode && orderPhone === extraPhone;
    }
    return o.id.toUpperCase() === upperCode || orderPhone === cleanPhone;
  });
}

// Xác nhận thanh toán thủ công phía quản trị (API thật)
export async function adminConfirmPayment(id, { amount, referenceCode, note = '' }) {
  if (!USE_MOCK) {
    const res = await http.post('/admin/orders/' + encodeURIComponent(id) + '/confirm-payment', { amount, referenceCode, note });
    return adaptOrderFromApi(res);
  }
  return adminUpdateOrder(id, { paymentStatus: 'paid', note });
}

// Kiểm tra trạng thái thanh toán công khai theo mã tham chiếu (dùng cho polling VietQR)
export async function getPaymentStatus(referenceCode) {
  if (!USE_MOCK) {
    const res = await http.get('/payments/' + encodeURIComponent(referenceCode) + '/status', undefined, { silentAuth: true, silentNetwork: true });
    return Object.assign({}, res, {
      amount: toIntMoney(res.amount),
      expiresAt: res.expiresAt ? toIsoDateTime(res.expiresAt) : null,
    });
  }
  return { orderCode: referenceCode, status: 'pending', amount: 0, expiresAt: null };
}

// Mô phỏng "Tôi đã chuyển khoản" trong chế độ PAYMENT_SANDBOX (dev)
export async function simulateOrderPayment(code, { amount, referenceCode } = {}) {
  if (!USE_MOCK) {
    return http.post('/payments/' + encodeURIComponent(code) + '/simulate', { amount, referenceCode });
  }
  return { ok: true, alreadyPaid: false, orderCode: code, paymentStatus: 'paid' };
}

// Khách tự huỷ đơn (chỉ cho phép khi đang ở trạng thái 'pending')
export async function cancelOrder(id, reason = 'Khách hàng yêu cầu huỷ', phone = '') {
  if (!USE_MOCK) {
    const body = phone ? { reason, phone } : { reason };
    return adaptOrderFromApi(await http.post('/orders/' + encodeURIComponent(id) + '/cancel', body));
  }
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
  if (!USE_MOCK) {
    const res = await http.get('/admin/orders', { q, status, dateFrom, dateTo, page, pageSize });
    return Object.assign({}, res, {
      items: Array.isArray(res.items) ? res.items.map(adaptOrderFromApi) : [],
    });
  }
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
  if (!USE_MOCK) {
    const body = { status, note };
    if (paymentStatus && paymentStatus !== 'paid') body.paymentStatus = paymentStatus;
    return adaptOrderFromApi(await http.patch('/admin/orders/' + encodeURIComponent(id), body));
  }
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
