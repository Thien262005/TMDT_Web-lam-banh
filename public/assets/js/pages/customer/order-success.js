// order-success.js – trang đặt hàng thành công
import { initLayout } from '../../components/layout.js';
import { getOrderById } from '../../services/orders.js';
import { escapeHtml, icon, qs, getPathSegment } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';

initLayout();

const PAYMENT_LABELS = {
  cod: 'Thanh toán khi nhận hàng (COD)',
  bank: 'Chuyển khoản ngân hàng',
  vietqr: 'VietQR (mô phỏng)',
};

const orderId = getPathSegment(1);
const root = qs('#success-root');

(async function start() {
  if (!orderId) {
    window.location.replace('/');
    return;
  }
  try {
    const order = await getOrderById(orderId);
    root.innerHTML = `
      <div class="card stack" style="max-width:40rem;margin-inline:auto">
        <div class="row">
          <span class="brand-mark" style="background:var(--success)">${icon('check')}</span>
          <div>
            <p class="eyebrow" style="margin:0;color:var(--success)">Đặt hàng thành công</p>
            <h1 style="font-size:1.75rem;margin:0">Cảm ơn ${escapeHtml(order.customer.fullName)}!</h1>
          </div>
        </div>
        <p class="muted" style="margin:0">Tiệm đã nhận được đơn <strong>#${escapeHtml(order.id)}</strong> và sẽ sớm liên hệ xác nhận trước khi làm bánh.</p>

        <ul class="breakdown-list" style="padding:1rem;background:var(--surface-soft);border-radius:var(--radius-field);margin:0">
          <li><span>Mã đơn hàng</span><strong>#${escapeHtml(order.id)}</strong></li>
          <li><span>Giao dự kiến</span><strong>${escapeHtml(order.deliverySlot)}, ${formatDate(order.deliveryDate)}</strong></li>
          <li><span>Địa chỉ</span><strong style="text-align:right">${escapeHtml(order.shippingAddress)}</strong></li>
          <li><span>Thanh toán</span><strong>${escapeHtml(PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod)} (${order.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán'})</strong></li>
          <li><span>Tổng tiền</span><strong class="price">${formatVND(order.total)}</strong></li>
        </ul>

        <div class="row">
          <a href="/don-hang/${escapeHtml(order.id)}" class="btn">${icon('receipt_long')}Theo dõi đơn hàng</a>
          <a href="/banh-kem" class="btn btn-secondary">Tiếp tục mua sắm</a>
        </div>
      </div>`;
  } catch (error) {
    root.innerHTML = `<div class="state-box">${icon('error')}<h1>Không tìm thấy đơn hàng</h1><a class="btn" href="/">Về trang chủ</a></div>`;
  }
})();

