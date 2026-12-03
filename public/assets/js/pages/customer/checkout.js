// checkout.js – thanh toán với COD, chuyển khoản, VietQR mô phỏng
import { initLayout } from '../../components/layout.js';
import { showToast } from '../../components/toast.js';
import { getCartItems, clearCart, getSavedCouponCode, calculateCartTotals } from '../../services/cart.js';
import { validateCoupon } from '../../services/coupons.js';
import { getPublicSettings } from '../../services/settings.js';
import { getCurrentUser } from '../../services/auth.js';
import { createOrder, previewNextOrderCode } from '../../services/orders.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';
import { validateName, validatePhone, validateEmail, validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

initLayout();

const root = qs('#checkout-root');
let items = getCartItems();
let settings = { shipping: { baseFee: 30000, freeFrom: 500000, minLeadHours: 4 }, bank: { bankId: 'VCB', accountNo: '0123456789', accountName: 'TIEM BANH MAY' } };
let activeCoupon = null;
let totals = { subtotal: 0, shippingFee: 0, discount: 0, total: 0 };
let countdownId = null;
let pendingPayload = null;

function defaultDate() {
  const minHours = (settings.shipping && settings.shipping.minLeadHours) || 4;
  const d = new Date(Date.now() + minHours * 3600 * 1000);
  if (d.getHours() >= 19) d.setDate(d.getDate() + 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function renderCheckout() {
  if (items.length === 0) {
    root.innerHTML = `
      <div class="state-box">
        ${icon('shopping_cart')}
        <h2>Chưa có bánh nào trong giỏ</h2>
        <p class="muted">Hãy chọn bánh trước khi thanh toán nhé.</p>
        <a class="btn" href="/banh-kem">Xem danh sách bánh</a>
      </div>`;
    return;
  }

  const user = getCurrentUser();
  const addresses = (user && user.addresses) || [];
  const defAddr = addresses.find((a) => a.isDefault) || addresses[0];
  const customItem = items.find((i) => i.customDetails && i.customDetails.deliveryDate);
  const minDate = defaultDate();
  const initDate = customItem && customItem.customDetails.deliveryDate >= minDate ? customItem.customDetails.deliveryDate : minDate;
  const initSlot = (customItem && customItem.customDetails.deliverySlot) || '10:00 – 12:00';
  const bank = settings.bank || { bankId: 'VCB', accountNo: '0123456789', accountName: 'TIEM BANH MAY' };

  const savedAddrHtml = addresses.length
    ? `<div style="margin-bottom:1rem">
        <span style="font-size:.875rem;font-weight:600;display:block;margin-bottom:.5rem">Chọn nhanh từ sổ địa chỉ:</span>
        <div class="row">${addresses.map((a) => `
          <button type="button" class="coupon-chip" data-addr-id="${escapeHtml(a.id)}">${escapeHtml(a.label)}: ${escapeHtml(a.line)}</button>`).join('')}
        </div>
      </div>`
    : '';

  const itemsListHtml = items.map((i) => `
    <li class="row" style="justify-content:space-between;align-items:flex-start;padding-block:.5rem;border-bottom:1px solid var(--border)">
      <div style="flex:1">
        <strong>${escapeHtml(i.name)}</strong> <span class="muted">× ${i.quantity}</span>
        ${i.sizeLabel ? `<div class="muted" style="font-size:.8125rem">${escapeHtml(i.sizeLabel)}${i.flavorLabel ? ' • ' + escapeHtml(i.flavorLabel) : ''}</div>` : ''}
      </div>
      <strong>${formatVND(i.unitPrice * i.quantity)}</strong>
    </li>`).join('');

  root.innerHTML = `
    <form id="checkout-form" class="checkout-layout" novalidate>
      <div class="stack">
        <section class="card">
          <h2 style="font-size:1.375rem">1. Thông tin giao hàng</h2>
          ${savedAddrHtml}
          <div class="form-row cols-2">
            <div class="field">
              <label for="co-name">Người nhận</label>
              <input class="input" id="co-name" name="fullName" type="text" maxlength="60" value="${escapeHtml((defAddr && defAddr.fullName) || (user && user.fullName) || '')}">
              <p class="field-error" id="co-name-error" role="alert"></p>
            </div>
            <div class="field">
              <label for="co-phone">Số điện thoại</label>
              <input class="input" id="co-phone" name="phone" type="tel" maxlength="15" value="${escapeHtml((defAddr && defAddr.phone) || (user && user.phone) || '')}">
              <p class="field-error" id="co-phone-error" role="alert"></p>
            </div>
          </div>
          <div class="field">
            <label for="co-email">Email nhận thông báo đơn</label>
            <input class="input" id="co-email" name="email" type="email" maxlength="100" value="${escapeHtml((user && user.email) || '')}">
            <p class="field-error" id="co-email-error" role="alert"></p>
          </div>
          <div class="field">
            <label for="co-line">Địa chỉ (Số nhà, tên đường)</label>
            <input class="input" id="co-line" name="line" type="text" maxlength="120" value="${escapeHtml((defAddr && defAddr.line) || '')}" placeholder="12 Lê Lợi">
            <p class="field-error" id="co-line-error" role="alert"></p>
          </div>
          <div class="form-row cols-3">
            <div class="field">
              <label for="co-ward">Phường / Xã</label>
              <input class="input" id="co-ward" name="ward" type="text" maxlength="60" value="${escapeHtml((defAddr && defAddr.ward) || '')}">
              <p class="field-error" id="co-ward-error" role="alert"></p>
            </div>
            <div class="field">
              <label for="co-district">Quận / Huyện</label>
              <input class="input" id="co-district" name="district" type="text" maxlength="60" value="${escapeHtml((defAddr && defAddr.district) || '')}">
              <p class="field-error" id="co-district-error" role="alert"></p>
            </div>
            <div class="field">
              <label for="co-city">Tỉnh / Thành phố</label>
              <input class="input" id="co-city" name="city" type="text" maxlength="60" value="${escapeHtml((defAddr && defAddr.city) || 'TP. Hồ Chí Minh')}">
              <p class="field-error" id="co-city-error" role="alert"></p>
            </div>
          </div>
          <div class="form-row cols-2">
            <div class="field">
              <label for="co-date">Ngày giao dự kiến</label>
              <input class="input" id="co-date" name="deliveryDate" type="date" min="${minDate}" value="${initDate}">
              <p class="field-error" id="co-date-error" role="alert"></p>
            </div>
            <div class="field">
              <label for="co-slot">Khung giờ giao</label>
              <select class="select" id="co-slot" name="deliverySlot">
                ${['08:00 – 10:00', '10:00 – 12:00', '14:00 – 16:00', '16:00 – 18:00', '18:00 – 20:00'].map((s) =>
                  `<option value="${s}" ${s === initSlot ? 'selected' : ''}>${s}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="field" style="margin-bottom:0">
            <label for="co-note">Ghi chú giao hàng (tuỳ chọn)</label>
            <textarea class="textarea" id="co-note" name="note" maxlength="250" placeholder="Ví dụ: Gọi trước khi đến 15 phút, giao lễ tân..."></textarea>
          </div>
        </section>

        <section class="card stack" style="gap:.75rem">
          <h2 style="font-size:1.375rem;margin:0">2. Phương thức thanh toán</h2>
          <label class="pay-option">
            <input type="radio" name="paymentMethod" value="vietqr" checked>
            <div>
              <strong>Quét mã VietQR (mô phỏng)</strong>
              <p class="muted" style="margin:0;font-size:.875rem">Hiển thị mã QR tự động kèm số tiền và nội dung chuyển khoản.</p>
            </div>
          </label>
          <label class="pay-option">
            <input type="radio" name="paymentMethod" value="bank">
            <div>
              <strong>Chuyển khoản ngân hàng</strong>
              <p class="muted" style="margin:0;font-size:.875rem">Chuyển khoản thủ công theo thông tin tài khoản của tiệm.</p>
            </div>
          </label>
          <div class="bank-box" id="bank-detail" hidden>
            <div><strong>Ngân hàng:</strong> ${escapeHtml(bank.bankId)}</div>
            <div><strong>Số tài khoản:</strong> ${escapeHtml(bank.accountNo)}</div>
            <div><strong>Chủ tài khoản:</strong> ${escapeHtml(bank.accountName)}</div>
            <div><strong>Nội dung:</strong> TBM + Số điện thoại đặt hàng</div>
          </div>
          <label class="pay-option">
            <input type="radio" name="paymentMethod" value="cod">
            <div>
              <strong>Thanh toán khi nhận hàng (COD)</strong>
              <p class="muted" style="margin:0;font-size:.875rem">Kiểm tra bánh nguyên vẹn trước khi thanh toán cho shipper.</p>
            </div>
          </label>
        </section>
      </div>

      <aside class="card stack" style="position:sticky;top:calc(var(--header-h) + 3rem)">
        <h2 style="font-size:1.375rem;margin:0">Đơn hàng (${items.length} món)</h2>
        <ul>${itemsListHtml}</ul>
        <ul class="breakdown-list" style="margin:0">
          <li><span>Tạm tính</span><strong>${formatVND(totals.subtotal)}</strong></li>
          <li><span>Phí giao hàng</span><strong>${totals.shippingFee === 0 ? 'Miễn phí' : formatVND(totals.shippingFee)}</strong></li>
          ${totals.discount > 0 ? `<li><span>Giảm giá (${escapeHtml(activeCoupon.code)})</span><strong style="color:var(--success)">-${formatVND(totals.discount)}</strong></li>` : ''}
        </ul>
        <div class="row" style="justify-content:space-between;padding-top:.75rem;border-top:2px solid var(--border)">
          <strong>Tổng thanh toán</strong>
          <strong class="price" style="font-size:1.5rem">${formatVND(totals.total)}</strong>
        </div>
        <button type="submit" class="btn btn-berry btn-lg btn-block" id="place-order-btn">${icon('lock')}Đặt hàng ngay</button>
      </aside>
    </form>`;

  bindFormEvents(addresses, minDate);
}

function bindFormEvents(addresses, minDate) {
  const form = qs('#checkout-form');

  // Chọn nhanh địa chỉ đã lưu
  root.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-addr-id]');
    if (!btn) return;
    const addr = addresses.find((a) => a.id === btn.dataset.addrId);
    if (!addr) return;
    form.elements.fullName.value = addr.fullName;
    form.elements.phone.value = addr.phone;
    form.elements.line.value = addr.line;
    form.elements.ward.value = addr.ward;
    form.elements.district.value = addr.district;
    form.elements.city.value = addr.city;
    showToast(`Đã điền địa chỉ "${addr.label}"`);
  });

  // Hiện/ẩn thông tin tài khoản khi chọn chuyển khoản
  form.addEventListener('change', (event) => {
    if (event.target.name === 'paymentMethod') {
      qs('#bank-detail').hidden = event.target.value !== 'bank';
    }
  });

  const rules = {
    fullName: validateName,
    phone: validatePhone,
    email: validateEmail,
    line: (v) => validateRequired(v, 'địa chỉ', 120),
    ward: (v) => validateRequired(v, 'phường/xã', 60),
    district: (v) => validateRequired(v, 'quận/huyện', 60),
    city: (v) => validateRequired(v, 'tỉnh/thành phố', 60),
    deliveryDate: (v) => (!v || v < minDate ? `Ngày giao sớm nhất là ${formatDate(minDate)}.` : ''),
  };
  attachLiveValidation(form, rules);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!validateForm(form, rules)) return;

    const method = form.elements.paymentMethod.value;
    const orderCode = previewNextOrderCode();
    const payload = {
      orderCode,
      items: items.map((i) => ({
        productId: i.productId,
        slug: i.slug,
        name: i.name,
        image: i.image,
        sizeLabel: i.sizeLabel,
        flavorLabel: i.flavorLabel,
        note: i.note || '',
        customDetails: i.customDetails || null,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
      })),
      subtotal: totals.subtotal,
      discount: totals.discount,
      couponCode: activeCoupon ? activeCoupon.code : null,
      shippingFee: totals.shippingFee,
      total: totals.total,
      paymentMethod: method,
      paymentStatus: 'unpaid',
      customer: {
        fullName: form.elements.fullName.value.trim(),
        phone: form.elements.phone.value.trim(),
        email: form.elements.email.value.trim(),
      },
      shippingAddress: `${form.elements.line.value.trim()}, ${form.elements.ward.value.trim()}, ${form.elements.district.value.trim()}, ${form.elements.city.value.trim()}`,
      note: form.elements.note.value.trim(),
      deliveryDate: form.elements.deliveryDate.value,
      deliverySlot: form.elements.deliverySlot.value,
    };

    if (method === 'vietqr') {
      pendingPayload = payload;
      openVietQrDialog(payload);
      return;
    }
    await submitFinalOrder(payload);
  });
}

function openVietQrDialog(payload) {
  const bank = settings.bank || { bankId: 'VCB', accountNo: '0123456789', accountName: 'TIEM BANH MAY' };
  const addInfo = `TBM ${payload.orderCode}`;
  const qrUrl = `https://img.vietqr.io/image/${encodeURIComponent(bank.bankId)}-${encodeURIComponent(bank.accountNo)}-compact2.png?amount=${payload.total}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(bank.accountName)}`;

  const img = qs('#vietqr-img');
  const fallback = qs('#vietqr-img-fallback');
  fallback.hidden = true;
  img.hidden = false;
  img.onerror = () => {
    img.hidden = true;
    fallback.hidden = false;
  };
  img.src = qrUrl;

  qs('#vietqr-amount').textContent = formatVND(payload.total);
  qs('#vietqr-info').innerHTML = `
    <div><strong>Ngân hàng:</strong> ${escapeHtml(bank.bankId)}</div>
    <div><strong>Số tài khoản:</strong> ${escapeHtml(bank.accountNo)}</div>
    <div><strong>Chủ tài khoản:</strong> ${escapeHtml(bank.accountName)}</div>
    <div><strong>Nội dung CK:</strong> ${escapeHtml(addInfo)}</div>`;

  // Đếm ngược 15 phút
  clearInterval(countdownId);
  let seconds = 15 * 60;
  const timerEl = qs('#vietqr-timer');
  const tick = () => {
    const m = String(Math.floor(seconds / 60)).padStart(2, '0');
    const s = String(seconds % 60).padStart(2, '0');
    timerEl.textContent = `${m}:${s}`;
    if (seconds <= 0) {
      clearInterval(countdownId);
      timerEl.textContent = 'Hết hạn QR';
    }
    seconds--;
  };
  tick();
  countdownId = setInterval(tick, 1000);

  qs('#vietqr-dialog').showModal();
}

async function submitFinalOrder(payload) {
  const btn = qs('#place-order-btn');
  const qrConfirm = qs('#vietqr-confirm');
  if (btn) btn.disabled = true;
  if (qrConfirm) qrConfirm.disabled = true;
  try {
    const order = await createOrder(payload);
    clearCart();
    window.location.href = '/dat-hang-thanh-cong/' + encodeURIComponent(order.id);
  } catch (error) {
    showToast(error.message, 'error');
    if (btn) btn.disabled = false;
    if (qrConfirm) qrConfirm.disabled = false;
  }
}

const qrDialog = qs('#vietqr-dialog');
const closeQr = () => { clearInterval(countdownId); qrDialog.close(); };
qs('#vietqr-close').addEventListener('click', closeQr);
qs('#vietqr-cancel').addEventListener('click', closeQr);
qrDialog.addEventListener('close', () => clearInterval(countdownId));
qs('#vietqr-confirm').addEventListener('click', () => {
  if (!pendingPayload) return;
  pendingPayload.paymentStatus = 'paid';
  submitFinalOrder(pendingPayload);
});

(async function start() {
  settings = await getPublicSettings();
  const code = getSavedCouponCode();
  if (code && items.length) {
    const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    try { activeCoupon = await validateCoupon(code, subtotal); } catch (error) { activeCoupon = null; }
  }
  totals = calculateCartTotals(items, activeCoupon, settings.shipping);
  renderCheckout();
})();
