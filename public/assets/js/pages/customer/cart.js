// cart.js – trang giỏ hàng: chỉnh số lượng, xoá, xem tuỳ chọn bánh thiết kế riêng, áp mã giảm giá
import { initLayout } from '../../components/layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import {
  getCartItems,
  setCartQuantity,
  removeCartItem,
  getSavedCouponCode,
  saveCouponCode,
  calculateCartTotals,
  getCartItemMaxStock,
  reconcileCartWithStock,
} from '../../services/cart.js';
import { listPublicCoupons, validateCoupon } from '../../services/coupons.js';
import { getPublicSettings } from '../../services/settings.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';

initLayout();

const root = qs('#cart-root');
let shipping = { baseFee: 30000, freeFrom: 500000 };
let publicCoupons = [];
let activeCoupon = null;
let couponError = '';
let stockNotices = [];

function renderCustomDetails(item) {
  if (!item.customDetails) {
    const parts = [];
    if (item.sizeLabel) parts.push(`Kích thước: ${escapeHtml(item.sizeLabel)}`);
    if (item.flavorLabel) parts.push(`Vị: ${escapeHtml(item.flavorLabel)}`);
    if (item.note) parts.push(`Lời chúc: “${escapeHtml(item.note)}”`);
    return parts.length ? `<p class="muted" style="font-size:.875rem;margin:.25rem 0 0">${parts.join(' • ')}</p>` : '';
  }
  const d = item.customDetails;
  return `
    <div class="custom-spec">
      <div><span class="badge badge-berry">Thiết kế riêng</span></div>
      <div><strong>Cốt &amp; Kem:</strong> ${escapeHtml(d.sponge)}, ${escapeHtml(d.cream)} (${escapeHtml(d.color)})</div>
      <div><strong>Nhân:</strong> ${escapeHtml(d.filling)}</div>
      ${d.toppings && d.toppings.length ? `<div><strong>Topping:</strong> ${escapeHtml(d.toppings.join(', '))}</div>` : ''}
      ${d.inscription ? `<div><strong>Chữ trên bánh:</strong> “${escapeHtml(d.inscription)}”</div>` : ''}
      ${d.deliveryDate ? `<div><strong>Nhận bánh:</strong> ${escapeHtml(d.deliverySlot)}, ${formatDate(d.deliveryDate)}</div>` : ''}
      ${d.notes ? `<div><strong>Ghi chú:</strong> ${escapeHtml(d.notes)}</div>` : ''}
    </div>`;
}

function render() {
  const { items, adjustments, outOfStockKeys } = reconcileCartWithStock();
  if (adjustments.length) stockNotices = adjustments;
  if (items.length === 0) {
    saveCouponCode('');
    activeCoupon = null;
    stockNotices = [];
    root.innerHTML = `
      <div class="state-box">
        ${icon('shopping_cart')}
        <h2>Giỏ hàng của bạn đang trống</h2>
        <p class="muted">Hãy chọn chiếc bánh kem yêu thích hoặc tự tay thiết kế một chiếc bánh riêng nhé.</p>
        <div class="row" style="justify-content:center;margin-top:1rem">
          <a class="btn" href="/banh-kem">${icon('cake')}Xem bánh kem</a>
          <a class="btn btn-berry" href="/thiet-ke-banh">${icon('brush')}Thiết kế bánh</a>
        </div>
      </div>`;
    return;
  }

  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  // Kiểm tra lại điều kiện tối thiểu của mã đang áp nếu khách giảm số lượng
  if (activeCoupon && subtotal < activeCoupon.minOrder) {
    couponError = `Mã ${activeCoupon.code} cần đơn tối thiểu ${formatVND(activeCoupon.minOrder)}.`;
    activeCoupon = null;
    saveCouponCode('');
  }

  const totals = calculateCartTotals(items, activeCoupon, shipping);
  const needMoreForFreeShip = Math.max(0, shipping.freeFrom - totals.subtotal);
  const hasOutOfStock = outOfStockKeys.length > 0;

  const itemsHtml = items.map((item) => {
    const href = item.type === 'custom' ? '/thiet-ke-banh' : '/san-pham/' + encodeURIComponent(item.slug);
    const maxStock = getCartItemMaxStock(item);
    const isOut = outOfStockKeys.includes(item.key);
    const atMax = !isOut && maxStock < 99 && item.quantity >= maxStock;
    const stockNote = isOut
      ? '<div style="margin-top:.375rem"><span class="badge badge-red">Hết hàng – vui lòng xoá</span></div>'
      : maxStock < 99
        ? `<div class="muted" style="font-size:.75rem;margin-top:.25rem">Tồn kho hiện có: ${maxStock}</div>`
        : '';
    return `
      <article class="cart-item" data-key="${escapeHtml(item.key)}">
        <a href="${href}">
          <img class="cart-item-img" src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" width="176" height="220" style="${isOut ? 'opacity:.55;filter:grayscale(30%)' : ''}">
        </a>
        <div>
          <div class="cart-item-head">
            <div>
              <a href="${href}" class="cart-item-title">${escapeHtml(item.name)}</a>
              ${renderCustomDetails(item)}
              ${stockNote}
            </div>
            <button type="button" class="icon-btn" data-remove="${escapeHtml(item.key)}" aria-label="Xoá ${escapeHtml(item.name)} khỏi giỏ">
              ${icon('delete')}
            </button>
          </div>
          <div class="cart-item-foot">
            <div class="qty">
              <button type="button" data-dec="${escapeHtml(item.key)}" aria-label="Giảm số lượng ${escapeHtml(item.name)}" ${isOut || item.quantity <= 1 ? 'disabled' : ''}>${icon('remove')}</button>
              <output aria-live="polite">${item.quantity}</output>
              <button type="button" data-inc="${escapeHtml(item.key)}" aria-label="Tăng số lượng ${escapeHtml(item.name)}" ${isOut || atMax ? 'disabled' : ''}>${icon('add')}</button>
            </div>
            <div>
              <span class="muted" style="font-size:.875rem">${formatVND(item.unitPrice)} × ${item.quantity} = </span>
              <strong class="price">${formatVND(item.unitPrice * item.quantity)}</strong>
            </div>
          </div>
        </div>
      </article>`;
  }).join('');

  const noticeHtml = stockNotices.length
    ? `<div class="alert alert-error" role="alert" style="margin-bottom:1rem;display:grid;gap:.25rem">
        <strong>Cập nhật tồn kho giỏ hàng:</strong>
        <ul style="margin:.25rem 0 0 1.25rem;list-style:disc">${stockNotices.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}</ul>
      </div>`
    : '';

  const quickCoupons = publicCoupons.slice(0, 3).map((c) =>
    `<button type="button" class="coupon-chip" data-pick-coupon="${escapeHtml(c.code)}">${escapeHtml(c.code)}</button>`,
  ).join('');

  root.innerHTML = `
    ${noticeHtml}
    <div class="cart-layout">
      <section aria-label="Danh sách bánh trong giỏ" class="cart-list">${itemsHtml}</section>

      <aside class="card stack" aria-labelledby="summary-head">
        <h2 id="summary-head" style="font-size:1.375rem">Tóm tắt đơn hàng</h2>

        <form id="coupon-form" novalidate>
          <div class="field" style="margin-bottom:.5rem">
            <label for="coupon-input">Mã giảm giá</label>
            <div class="search-inline">
              <input class="input" id="coupon-input" name="code" type="text" maxlength="20" placeholder="Nhập mã (vd CHAOBAN10)" value="${escapeHtml(activeCoupon ? activeCoupon.code : '')}">
              <button type="submit" class="btn btn-secondary">Áp dụng</button>
            </div>
          </div>
          ${couponError ? `<p class="field-error" style="display:block" role="alert">${escapeHtml(couponError)}</p>` : ''}
          ${activeCoupon ? `
            <div class="alert alert-success" style="margin-top:.5rem;align-items:center;justify-content:space-between">
              <span style="font-size:.875rem">Đang áp mã <strong>${escapeHtml(activeCoupon.code)}</strong>: ${escapeHtml(activeCoupon.description)}</span>
              <button type="button" class="icon-btn" id="remove-coupon-btn" aria-label="Gỡ mã giảm giá">${icon('close', 'icon-sm')}</button>
            </div>` : ''}
          ${quickCoupons ? `<div class="coupon-chips" aria-label="Mã gợi ý">${quickCoupons}</div>` : ''}
        </form>

        <ul class="breakdown-list" style="margin:0;padding-top:.75rem;border-top:1px solid var(--border)">
          <li><span>Tạm tính</span><strong>${formatVND(totals.subtotal)}</strong></li>
          <li><span>Phí giao hàng dự kiến</span><strong>${totals.shippingFee === 0 ? 'Miễn phí' : formatVND(totals.shippingFee)}</strong></li>
          ${totals.discount > 0 ? `<li><span>Giảm giá</span><strong style="color:var(--success)">-${formatVND(totals.discount)}</strong></li>` : ''}
        </ul>

        ${needMoreForFreeShip > 0 ? `<p class="muted" style="font-size:.875rem;margin:0">Mua thêm <strong>${formatVND(needMoreForFreeShip)}</strong> để được miễn phí giao hàng.</p>` : ''}

        <div class="row" style="justify-content:space-between;padding-top:.75rem;border-top:2px solid var(--border)">
          <strong>Tổng cộng</strong>
          <strong class="price" style="font-size:1.5rem">${formatVND(totals.total)}</strong>
        </div>

        ${hasOutOfStock
          ? `<button type="button" class="btn btn-secondary btn-lg btn-block" disabled aria-disabled="true">${icon('production_quantity_limits')}Xoá sản phẩm hết hàng để tiếp tục</button>`
          : `<a href="/thanh-toan" class="btn btn-berry btn-lg btn-block">${icon('shopping_bag')}Tiến hành thanh toán</a>`}
        <a href="/banh-kem" class="btn btn-ghost btn-block">${icon('arrow_back')}Tiếp tục chọn bánh</a>
      </aside>
    </div>`;

  bindEvents();
}

async function applyCoupon(code) {
  const items = getCartItems();
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
  couponError = '';
  try {
    activeCoupon = await validateCoupon(code, subtotal);
    saveCouponCode(activeCoupon.code);
    showToast(`Đã áp dụng mã ${activeCoupon.code}`);
  } catch (error) {
    activeCoupon = null;
    saveCouponCode('');
    couponError = error.message;
  }
  render();
}

function bindEvents() {
  root.onclick = async (event) => {
    const inc = event.target.closest('[data-inc]');
    if (inc) {
      const item = getCartItems().find((i) => i.key === inc.dataset.inc);
      if (item) {
        const maxStock = getCartItemMaxStock(item);
        if (item.quantity >= maxStock) {
          showToast(`Chỉ còn tối đa ${maxStock} sản phẩm trong kho.`, 'error');
          return;
        }
        stockNotices = [];
        setCartQuantity(item.key, item.quantity + 1);
        render();
      }
      return;
    }
    const dec = event.target.closest('[data-dec]');
    if (dec) {
      const item = getCartItems().find((i) => i.key === dec.dataset.dec);
      if (item && item.quantity > 1) {
        stockNotices = [];
        setCartQuantity(item.key, item.quantity - 1);
        render();
      }
      return;
    }
    const rem = event.target.closest('[data-remove]');
    if (rem) {
      const item = getCartItems().find((i) => i.key === rem.dataset.remove);
      if (!item) return;
      const ok = await confirmDialog({
        title: 'Xoá sản phẩm?',
        message: `Bạn muốn xoá "${item.name}" khỏi giỏ hàng?`,
        confirmText: 'Xoá',
        danger: true,
      });
      if (ok) {
        stockNotices = [];
        removeCartItem(item.key);
        showToast('Đã xoá khỏi giỏ hàng.');
        render();
      }
      return;
    }
    const pick = event.target.closest('[data-pick-coupon]');
    if (pick) {
      applyCoupon(pick.dataset.pickCoupon);
      return;
    }
    if (event.target.closest('#remove-coupon-btn')) {
      activeCoupon = null;
      couponError = '';
      saveCouponCode('');
      render();
    }
  };

  const couponForm = qs('#coupon-form');
  if (couponForm) {
    couponForm.addEventListener('submit', (event) => {
      event.preventDefault();
      applyCoupon(couponForm.elements.code.value);
    });
  }
}

(async function start() {
  const [pubSettings, coupons] = await Promise.all([getPublicSettings(), listPublicCoupons()]);
  if (pubSettings && pubSettings.shipping) shipping = pubSettings.shipping;
  publicCoupons = coupons;

  const savedCode = getSavedCouponCode();
  const items = getCartItems();
  if (savedCode && items.length) {
    const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    try {
      activeCoupon = await validateCoupon(savedCode, subtotal);
    } catch (error) {
      saveCouponCode('');
    }
  }
  render();
})();

