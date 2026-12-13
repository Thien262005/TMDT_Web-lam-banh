// checkout.js – thanh toán với COD, chuyển khoản, VietQR mô phỏng
import { USE_MOCK } from '../../config.js';
import { initLayout } from '../../components/layout.js';
import { showToast } from '../../components/toast.js';
import {
  getCartItems,
  getSelectedCartItems,
  removeCartItemsByKeys,
  saveCouponCode,
  getSavedCouponCode,
  calculateCartTotals,
} from '../../services/cart.js';
import { validateCoupon } from '../../services/coupons.js';
import { getPublicSettings } from '../../services/settings.js';
import { getCurrentUser } from '../../services/auth.js';
import { createOrder, previewNextOrderCode, getPaymentStatus, simulateOrderPayment } from '../../services/orders.js';
import { checkCartStock, getCustomCakeCountByDate, isMadeToOrderItem } from '../../services/inventory.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';
import { validateName, validatePhone, validateEmail, validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

initLayout();

const root = qs('#checkout-root');
let allCartItems = getCartItems();
let items = getSelectedCartItems();
let settings = { shipping: { baseFee: 30000, freeFrom: 500000, minLeadHours: 4 }, bank: { bankId: 'VCB', accountNo: '0123456789', accountName: 'TIEM BANH MAY' } };
let activeCoupon = null;
let totals = { subtotal: 0, shippingFee: 0, discount: 0, total: 0 };
let countdownId = null;
let pollTimerId = null;
let pendingPayload = null;
let createdOrder = null;
let isSubmitting = false;

function saveOrderSummaryForSuccess(order) {
  if (!order) return;
  const code = order.orderCode || order.id;
  try {
    sessionStorage.setItem('tbm_last_order_' + code, JSON.stringify({
      id: code,
      orderCode: code,
      customer: { fullName: order.customer?.fullName || '' },
      deliveryDate: order.deliveryDate,
      deliverySlot: order.deliverySlot,
      shippingAddress: order.shippingAddress,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      total: order.total,
      payment: order.payment || null,
      createdAt: order.createdAt,
    }));
  } catch (e) { /* bỏ qua nếu storage đầy */ }
}

function stopPaymentPolling() {
  clearInterval(countdownId);
  countdownId = null;
  clearTimeout(pollTimerId);
  pollTimerId = null;
}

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
    const hasUnselected = allCartItems.length > 0;
    root.innerHTML = `
      <div class="state-box">
        ${icon('shopping_cart')}
        <h2>${hasUnselected ? 'Bạn chưa chọn bánh nào để thanh toán' : 'Chưa có bánh nào trong giỏ'}</h2>
        <p class="muted">${hasUnselected ? 'Hãy quay lại giỏ hàng và đánh dấu tích những sản phẩm bạn muốn đặt mua nhé.' : 'Hãy chọn bánh trước khi thanh toán nhé.'}</p>
        <a class="btn" href="${hasUnselected ? '/gio-hang' : '/banh-kem'}">${hasUnselected ? 'Quay lại giỏ hàng' : 'Xem danh sách bánh'}</a>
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
    <div id="checkout-stock-alert" class="alert alert-error" role="alert" hidden style="margin-bottom:1rem"></div>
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
                ${(Array.isArray(settings.deliverySlots) && settings.deliverySlots.length
                  ? settings.deliverySlots
                  : ['08:00 – 10:00', '10:00 – 12:00', '14:00 – 16:00', '16:00 – 18:00', '18:00 – 20:00']).map((s) =>
                  `<option value="${escapeHtml(s)}" ${s === initSlot ? 'selected' : ''}>${escapeHtml(s)}</option>`).join('')}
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
  verifyCheckoutStock();
}

function showStockError(title, listItems = [], showCartLink = true) {
  const box = qs('#checkout-stock-alert');
  if (!box) return;
  const listHtml = listItems.length
    ? `<ul style="margin:.375rem 0 .5rem 1.25rem;list-style:disc">${listItems.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}</ul>`
    : '';
  const linkHtml = showCartLink
    ? `<div style="margin-top:.5rem"><a href="/gio-hang" class="btn btn-secondary btn-sm">${icon('arrow_back', 'icon-sm')}Quay lại giỏ hàng để sửa</a></div>`
    : '';
  box.innerHTML = `<div><strong>${escapeHtml(title)}</strong>${listHtml}${linkHtml}</div>`;
  box.hidden = false;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function clearStockError() {
  const box = qs('#checkout-stock-alert');
  if (box) {
    box.hidden = true;
    box.innerHTML = '';
  }
}

async function verifyCheckoutStock() {
  const res = await checkCartStock(items);
  if (!res.ok) {
    const lines = res.shortages.map((s) =>
      `${s.productName} (${s.sizeLabel}): bạn đặt ${s.requested}, kho hiện chỉ còn ${s.available}.`,
    );
    showStockError('Một số sản phẩm trong giỏ vượt quá tồn kho hiện tại:', lines, true);
    return false;
  }
  clearStockError();
  return true;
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
    if (isSubmitting) return;
    clearStockError();
    if (!validateForm(form, rules)) return;

    // Kiểm tra lại tồn kho trước khi đặt hàng hoặc mở VietQR
    const stockOk = await verifyCheckoutStock();
    if (!stockOk) return;

    // Kiểm tra giới hạn bánh làm theo đơn của ngày giao đã chọn
    const deliveryDate = form.elements.deliveryDate.value;
    const madeToOrderQty = items.reduce((sum, it) => (isMadeToOrderItem(it) ? sum + (Number(it.quantity) || 1) : sum), 0);
    if (madeToOrderQty > 0) {
      const cap = await getCustomCakeCountByDate(deliveryDate);
      if (cap.count + madeToOrderQty > cap.limit) {
        showStockError(
          `Ngày ${formatDate(deliveryDate)} đã kín lịch nhận bánh làm theo đơn (${cap.count}/${cap.limit} bánh).`,
          ['Vui lòng chọn ngày giao khác để tiệm đảm bảo chất lượng bánh tươi.'],
          false,
        );
        return;
      }
    }

    const method = form.elements.paymentMethod.value;
    const orderCode = USE_MOCK ? await previewNextOrderCode() : undefined;
    const payload = {
      orderCode,
      items: items.map((i) => ({
        type: i.type || 'product',
        productId: i.productId,
        slug: i.slug,
        name: i.name,
        image: i.image,
        sizeId: i.sizeId,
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

    if (USE_MOCK && method === 'vietqr') {
      pendingPayload = payload;
      openVietQrDialogMock(payload);
      return;
    }
    await submitFinalOrder(payload);
  });
}

function openVietQrDialogMock(payload) {
  const bank = settings.bank || { bankId: 'VCB', accountNo: '0123456789', accountName: 'TIEM BANH MAY' };
  const addInfo = `TBM ${payload.orderCode}`;
  const template = bank.qrTemplate || 'compact2';
  const qrUrl = `https://img.vietqr.io/image/${encodeURIComponent(bank.bankId)}-${encodeURIComponent(bank.accountNo)}-${encodeURIComponent(template)}.png?amount=${payload.total}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(bank.accountName)}`;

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

  const confirmBtn = qs('#vietqr-confirm');
  if (confirmBtn) confirmBtn.hidden = false;
  const cancelBtn = qs('#vietqr-cancel');
  if (cancelBtn) cancelBtn.textContent = 'Chọn cách khác';

  // Đếm ngược 15 phút
  stopPaymentPolling();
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

function openServerPaymentDialog(order) {
  createdOrder = order;
  const pay = order.payment || {};
  const bank = Object.assign(
    { bankId: 'VCB', accountNo: '0123456789', accountName: 'TIEM BANH MAY', qrTemplate: 'compact2' },
    settings.bank || {},
    pay.bank || {},
  );
  const amount = Number(pay.amount || order.total || 0);
  const refCode = pay.referenceCode || `TBM ${order.orderCode}`;
  const template = bank.qrTemplate || 'compact2';
  const qrUrl = `https://img.vietqr.io/image/${encodeURIComponent(bank.bankId)}-${encodeURIComponent(bank.accountNo)}-${encodeURIComponent(template)}.png?amount=${amount}&addInfo=${encodeURIComponent(refCode)}&accountName=${encodeURIComponent(bank.accountName || '')}`;

  const titleEl = qs('#vietqr-title');
  if (titleEl) {
    titleEl.textContent = order.paymentMethod === 'bank'
      ? `Chuyển khoản cho đơn #${order.orderCode}`
      : `Quét mã VietQR – Đơn #${order.orderCode}`;
  }

  const img = qs('#vietqr-img');
  const fallback = qs('#vietqr-img-fallback');
  fallback.hidden = true;
  img.hidden = false;
  img.onerror = () => {
    img.hidden = true;
    fallback.hidden = false;
  };
  img.src = qrUrl;

  qs('#vietqr-amount').textContent = formatVND(amount);
  qs('#vietqr-info').innerHTML = `
    <div><strong>Mã đơn hàng:</strong> #${escapeHtml(order.orderCode)}</div>
    <div><strong>Ngân hàng:</strong> ${escapeHtml(bank.bankName || bank.bankId)}</div>
    <div><strong>Số tài khoản:</strong> ${escapeHtml(bank.accountNo)}</div>
    <div><strong>Chủ tài khoản:</strong> ${escapeHtml(bank.accountName || 'TIEM BANH MAY')}</div>
    <div><strong>Nội dung CK (chính xác):</strong> <code>${escapeHtml(refCode)}</code></div>`;

  // Nút "Tôi đã chuyển khoản" CHỈ hiện khi server bật PAYMENT_SANDBOX=true
  const confirmBtn = qs('#vietqr-confirm');
  if (confirmBtn) {
    confirmBtn.hidden = !settings.paymentSandbox;
    confirmBtn.disabled = false;
  }
  const cancelBtn = qs('#vietqr-cancel');
  if (cancelBtn) cancelBtn.textContent = 'Thanh toán sau / Xem đơn';

  // Đếm ngược theo expiresAt từ server
  stopPaymentPolling();
  const timerEl = qs('#vietqr-timer');
  const expiresMs = pay.expiresAt ? new Date(pay.expiresAt).getTime() : (Date.now() + 15 * 60 * 1000);
  const updateTimer = () => {
    const leftSec = Math.max(0, Math.floor((expiresMs - Date.now()) / 1000));
    if (leftSec <= 0) {
      timerEl.textContent = 'Hết hạn thanh toán';
      if (confirmBtn) confirmBtn.disabled = true;
      stopPaymentPolling();
      return false;
    }
    const h = Math.floor(leftSec / 3600);
    const m = Math.floor((leftSec % 3600) / 60);
    const s = leftSec % 60;
    timerEl.textContent = h > 0
      ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return true;
  };
  updateTimer();
  countdownId = setInterval(updateTimer, 1000);

  // Polling GET /api/payments/:code/status với giãn nhịp (3s -> 4s -> 5s -> 7s -> 10s)
  const delays = [3000, 4000, 5000, 7000, 10000];
  let attempt = 0;
  const poll = async () => {
    if (!qrDialog.open || !createdOrder) return;
    try {
      const st = await getPaymentStatus(refCode);
      if (st.status === 'paid') {
        stopPaymentPolling();
        createdOrder.paymentStatus = 'paid';
        saveOrderSummaryForSuccess(createdOrder);
        showToast('Đã xác nhận thanh toán thành công!');
        window.location.href = '/dat-hang-thanh-cong/' + encodeURIComponent(createdOrder.orderCode);
        return;
      }
      if (st.status === 'expired' || st.status === 'failed') {
        stopPaymentPolling();
        timerEl.textContent = st.status === 'expired' ? 'Hết hạn thanh toán' : 'Giao dịch đã huỷ';
        if (confirmBtn) confirmBtn.disabled = true;
        return;
      }
    } catch (e) { /* bỏ qua lỗi mạng tạm khi polling */ }
    const waitMs = delays[Math.min(attempt, delays.length - 1)];
    attempt++;
    pollTimerId = setTimeout(poll, waitMs);
  };
  pollTimerId = setTimeout(poll, delays[0]);

  qrDialog.showModal();
}

async function submitFinalOrder(payload) {
  if (isSubmitting) return;
  isSubmitting = true;
  const btn = qs('#place-order-btn');
  const qrConfirm = qs('#vietqr-confirm');
  if (btn) btn.disabled = true;
  if (qrConfirm) qrConfirm.disabled = true;
  try {
    const order = await createOrder(payload);
    saveOrderSummaryForSuccess(order);
    removeCartItemsByKeys(items.map((i) => i.key));
    saveCouponCode('');

    if (!USE_MOCK && (order.paymentMethod === 'vietqr' || order.paymentMethod === 'bank')) {
      openServerPaymentDialog(order);
      return;
    }
    window.location.href = '/dat-hang-thanh-cong/' + encodeURIComponent(order.orderCode || order.id);
  } catch (error) {
    if (qrDialog.open) closeQr();
    if (error.code === 'OUT_OF_STOCK' && error.details?.shortages?.length) {
      const lines = error.details.shortages.map((s) =>
        `${s.productName} (${s.sizeLabel}): bạn đặt ${s.requested}, kho hiện chỉ còn ${s.available}.`,
      );
      showStockError('Không thể đặt hàng do thiếu tồn kho:', lines, true);
    } else if (error.code === 'DAILY_CAPACITY_FULL') {
      showStockError(error.message, ['Vui lòng đổi sang ngày giao khác.'], false);
    } else if (error.code === 'LEAD_TIME_TOO_SHORT') {
      showStockError(error.message, ['Vui lòng chọn ngày hoặc khung giờ giao muộn hơn.'], false);
    } else if (String(error.code || '').startsWith('COUPON_')) {
      showStockError(error.message, ['Bạn có thể quay lại giỏ hàng để gỡ hoặc đổi mã giảm giá.'], true);
    } else if (error.code === 'INVALID_CUSTOM_OPTION') {
      showStockError(error.message, ['Vui lòng quay lại giỏ hàng hoặc trang thiết kế bánh để chọn lại tuỳ chọn.'], true);
    } else {
      showStockError(error.message || 'Không thể tạo đơn hàng lúc này.', [], false);
    }
    showToast(error.message, 'error');
    if (btn) btn.disabled = false;
    if (qrConfirm) qrConfirm.disabled = false;
  } finally {
    isSubmitting = false;
  }
}

const qrDialog = qs('#vietqr-dialog');
const closeQr = () => {
  stopPaymentPolling();
  qrDialog.close();
  if (!USE_MOCK && createdOrder) {
    window.location.href = '/dat-hang-thanh-cong/' + encodeURIComponent(createdOrder.orderCode);
  }
};
qs('#vietqr-close').addEventListener('click', closeQr);
qs('#vietqr-cancel').addEventListener('click', closeQr);
qrDialog.addEventListener('close', stopPaymentPolling);
window.addEventListener('pagehide', stopPaymentPolling);
qs('#vietqr-confirm').addEventListener('click', async () => {
  if (!USE_MOCK) {
    if (!createdOrder || !createdOrder.payment) return;
    const confirmBtn = qs('#vietqr-confirm');
    if (confirmBtn) confirmBtn.disabled = true;
    try {
      const pay = createdOrder.payment;
      await simulateOrderPayment(pay.referenceCode, { amount: pay.amount, referenceCode: pay.referenceCode });
      stopPaymentPolling();
      createdOrder.paymentStatus = 'paid';
      saveOrderSummaryForSuccess(createdOrder);
      showToast('Đã xác nhận thanh toán mô phỏng!');
      window.location.href = '/dat-hang-thanh-cong/' + encodeURIComponent(createdOrder.orderCode);
    } catch (error) {
      showToast(error.message || 'Không thể xác nhận thanh toán lúc này.', 'error');
      if (confirmBtn) confirmBtn.disabled = false;
    }
    return;
  }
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
