// order-success.js – trang đặt hàng thành công (hỗ trợ cả khách vãng lai qua sessionStorage lẫn khách đã đăng nhập)
import { initLayout } from '../../components/layout.js';
import { getCurrentUser } from '../../services/auth.js';
import { getOrderById } from '../../services/orders.js';
import { escapeHtml, icon, qs, getPathSegment } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';

initLayout();

const PAYMENT_LABELS = {
  cod: 'Thanh toán khi nhận hàng (COD)',
  bank: 'Chuyển khoản ngân hàng',
  vietqr: 'VietQR',
};

const orderId = getPathSegment(1);
const root = qs('#success-root');

function readCachedOrder(id) {
  try {
    const raw = sessionStorage.getItem('tbm_last_order_' + id);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

(async function start() {
  if (!orderId) {
    window.location.replace('/');
    return;
  }

  let order = null;
  const user = getCurrentUser();
  if (user) {
    try {
      order = await getOrderById(orderId);
    } catch (error) {
      order = readCachedOrder(orderId);
    }
  } else {
    // Khách vãng lai không có token -> đọc tóm tắt đơn vừa lưu ở sessionStorage (tránh 401 từ GET /orders/:id)
    order = readCachedOrder(orderId);
  }

  if (!order) {
    root.innerHTML = `<div class="state-box">${icon('error')}<h1>Không tìm thấy đơn hàng</h1><p class="muted">Nếu bạn đặt đơn vãng lai, hãy dùng mã đơn và số điện thoại tại trang Tra cứu đơn hàng.</p><div class="row" style="justify-content:center"><a class="btn" href="/don-hang">Tra cứu đơn hàng</a><a class="btn btn-secondary" href="/">Về trang chủ</a></div></div>`;
    return;
  }

  const code = order.orderCode || order.id;
  const trackHref = user ? `/don-hang/${encodeURIComponent(code)}` : '/don-hang';
  const isAwaitingPayment = order.paymentMethod !== 'cod' && order.paymentStatus !== 'paid';
  const refNote = order.payment?.referenceCode && isAwaitingPayment
    ? `<li><span>Nội dung chuyển khoản</span><strong><code>${escapeHtml(order.payment.referenceCode)}</code></strong></li>`
    : '';

  root.innerHTML = `
    <div class="card stack" style="max-width:40rem;margin-inline:auto">
      <div class="row">
        <span class="brand-mark" style="background:${isAwaitingPayment ? 'var(--warning)' : 'var(--success)'}">${icon(isAwaitingPayment ? 'schedule' : 'check')}</span>
        <div>
          <p class="eyebrow" style="margin:0;color:${isAwaitingPayment ? 'var(--warning)' : 'var(--success)'}">${isAwaitingPayment ? 'Đơn hàng đã tạo – Chờ thanh toán' : 'Đặt hàng thành công'}</p>
          <h1 style="font-size:1.75rem;margin:0">Cảm ơn ${escapeHtml(order.customer?.fullName || 'bạn')}!</h1>
        </div>
      </div>
      <p class="muted" style="margin:0">${
        isAwaitingPayment
          ? `Đơn <strong>#${escapeHtml(code)}</strong> đã được ghi nhận nhưng <strong>chưa hoàn tất thanh toán</strong>. Vui lòng chuyển khoản đúng nội dung hoặc liên hệ tiệm nếu mã QR đã hết hạn.`
          : `Tiệm đã nhận được đơn <strong>#${escapeHtml(code)}</strong> và sẽ sớm liên hệ xác nhận trước khi làm bánh.`
      }</p>

      <ul class="breakdown-list" style="padding:1rem;background:var(--surface-soft);border-radius:var(--radius-field);margin:0">
        <li><span>Mã đơn hàng</span><strong>#${escapeHtml(code)}</strong></li>
        <li><span>Giao dự kiến</span><strong>${escapeHtml(order.deliverySlot)}, ${formatDate(order.deliveryDate)}</strong></li>
        <li><span>Địa chỉ</span><strong style="text-align:right">${escapeHtml(order.shippingAddress)}</strong></li>
        <li><span>Thanh toán</span><strong>${escapeHtml(PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod)} (${order.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán'})</strong></li>
        ${refNote}
        <li><span>Tổng tiền</span><strong class="price">${formatVND(order.total)}</strong></li>
      </ul>

      <div class="row">
        <a href="${trackHref}" class="btn">${icon('receipt_long')}${user ? 'Theo dõi đơn hàng' : 'Tra cứu đơn hàng'}</a>
        <a href="/banh-kem" class="btn btn-secondary">Tiếp tục mua sắm</a>
      </div>
    </div>`;
})();

