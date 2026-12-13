// orders.js – tạo đơn hàng, tra cứu lịch sử đơn, thanh toán VietQR, huỷ đơn (API thật)
import { http } from './http.js';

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

// Chuẩn hoá payload gửi lên API: chỉ gửi mã tuỳ chọn / sản phẩm, KHÔNG gửi giá hay paymentStatus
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
  return adaptOrderFromApi(await http.post('/orders', buildServerOrderPayload(payload)));
}

// Lấy chi tiết 1 đơn hàng (bắt buộc đăng nhập; chỉ chủ đơn hoặc nhân sự có quyền orders.view)
export async function getOrderById(id) {
  return adaptOrderFromApi(await http.get('/orders/' + encodeURIComponent(id)));
}

// Danh sách đơn của khách đang đăng nhập
export async function listMyOrders() {
  const rows = await http.get('/orders/my');
  return Array.isArray(rows) ? rows.map(adaptOrderFromApi) : [];
}

// Tra cứu đơn cho khách vãng lai: POST /orders/lookup với { orderCode, phone }
export async function lookupOrders(orderCodeOrKeyword, phone = '') {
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

// Xác nhận thanh toán thủ công phía quản trị
export async function adminConfirmPayment(id, { amount, referenceCode, note = '' }) {
  const res = await http.post('/admin/orders/' + encodeURIComponent(id) + '/confirm-payment', { amount, referenceCode, note });
  return adaptOrderFromApi(res);
}

// Kiểm tra trạng thái thanh toán công khai theo mã tham chiếu (dùng cho polling VietQR)
export async function getPaymentStatus(referenceCode) {
  const res = await http.get('/payments/' + encodeURIComponent(referenceCode) + '/status', undefined, { silentAuth: true, silentNetwork: true });
  return Object.assign({}, res, {
    amount: toIntMoney(res.amount),
    expiresAt: res.expiresAt ? toIsoDateTime(res.expiresAt) : null,
  });
}

// Mô phỏng "Tôi đã chuyển khoản" trong chế độ PAYMENT_SANDBOX (dev)
export async function simulateOrderPayment(code, { amount, referenceCode } = {}) {
  return http.post('/payments/' + encodeURIComponent(code) + '/simulate', { amount, referenceCode });
}

// Huỷ phiên thanh toán QR/chuyển khoản chưa thanh toán theo mã tham chiếu khó đoán (dùng được cho cả khách đăng nhập & vãng lai)
export async function cancelPaymentByCode(referenceCode, reason = '') {
  return http.post('/payments/' + encodeURIComponent(referenceCode) + '/cancel', { reason });
}

// Khách tự huỷ đơn (chỉ cho phép khi đang ở trạng thái 'pending')
export async function cancelOrder(id, reason = 'Khách hàng yêu cầu huỷ', phone = '') {
  const body = phone ? { reason, phone } : { reason };
  return adaptOrderFromApi(await http.post('/orders/' + encodeURIComponent(id) + '/cancel', body));
}

/* ---------- Quản trị đơn hàng (Admin) ---------- */
export async function adminListOrders({ q = '', status = 'all', dateFrom = '', dateTo = '', page = 1, pageSize = 10 } = {}) {
  const res = await http.get('/admin/orders', { q, status, dateFrom, dateTo, page, pageSize });
  return Object.assign({}, res, {
    items: Array.isArray(res.items) ? res.items.map(adaptOrderFromApi) : [],
  });
}

export async function adminUpdateOrder(id, { status, paymentStatus, note = '' }) {
  const body = { status, note };
  if (paymentStatus && paymentStatus !== 'paid') body.paymentStatus = paymentStatus;
  return adaptOrderFromApi(await http.patch('/admin/orders/' + encodeURIComponent(id), body));
}
