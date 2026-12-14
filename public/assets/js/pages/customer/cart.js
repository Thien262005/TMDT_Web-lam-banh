// cart.js – trang giỏ hàng: chỉnh số lượng, xoá, xem tuỳ chọn bánh thiết kế riêng, áp mã giảm giá
import { initLayout } from '../../components/layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import {
  getCartItems,
  isCartItemSelected,
  isCartItemTracked,
  setCartQuantity,
  setCartItemSelected,
  setAllCartItemsSelected,
  removeCartItem,
  getSavedCouponCode,
  saveCouponCode,
  calculateCartTotals,
  getCartItemMaxStock,
  reconcileCartWithStock,
  syncCartStockWithServer,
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
let stockSyncTimer = null;
let stockSyncInFlight = false;

function scheduleStockSync() {
  if (stockSyncTimer) clearTimeout(stockSyncTimer);
  stockSyncTimer = setTimeout(async () => {
    stockSyncTimer = null;
    await runStockSync({ silentOk: true });
  }, 280);
}

async function runStockSync({ silentOk = false } = {}) {
  if (stockSyncInFlight) return null;
  stockSyncInFlight = true;
  try {
    const res = await syncCartStockWithServer();
    if (!res.checked) {
      if (!silentOk) {
        showToast('Không thể kết nối kiểm tra tồn kho. Vui lòng thử lại sau ít phút.', 'error');
      }
      return res;
    }
    if (res.adjustments.length) {
      stockNotices = res.adjustments;
      showToast(res.adjustments[0], 'error');
      render();
    } else if (!silentOk) {
      render();
    } else {
      // Vẫn cập nhật lại trạng thái nút + và nhãn tồn nếu tồn kho thay đổi nhẹ ở server
      render();
    }
    return res;
  } finally {
    stockSyncInFlight = false;
  }
}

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

  const outOfStockSet = new Set(outOfStockKeys);
  const selectableItems = items.filter((item) => !outOfStockSet.has(item.key));
  const selectedItems = selectableItems.filter(isCartItemSelected);
  const selectedQty = selectedItems.reduce((sum, item) => sum + item.quantity, 0);
  const selectedSubtotal = selectedItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0);

  // Kiểm tra lại điều kiện tối thiểu của mã đang áp nếu khách bỏ chọn hoặc giảm số lượng
  if (selectedItems.length > 0 && activeCoupon && selectedSubtotal < activeCoupon.minOrder) {
    couponError = `Mã ${activeCoupon.code} cần đơn tối thiểu ${formatVND(activeCoupon.minOrder)}.`;
    activeCoupon = null;
    saveCouponCode('');
  }

  const totals = calculateCartTotals(selectedItems, activeCoupon, shipping);
  const needMoreForFreeShip = selectedItems.length > 0 ? Math.max(0, shipping.freeFrom - totals.subtotal) : 0;
  const allSelectableChecked = selectableItems.length > 0 && selectedItems.length === selectableItems.length;
  const partiallyChecked = selectedItems.length > 0 && selectedItems.length < selectableItems.length;

  const itemsHtml = items.map((item) => {
    const href = item.type === 'custom' ? '/thiet-ke-banh' : '/san-pham/' + encodeURIComponent(item.slug);
    const tracked = isCartItemTracked(item);
    const maxStock = getCartItemMaxStock(item);
    const isOut = outOfStockSet.has(item.key) || (tracked && maxStock <= 0);
    const isChecked = !isOut && isCartItemSelected(item);
    const atMax = !isOut && tracked && item.quantity >= maxStock;
    const stockNote = isOut
      ? '<div style="margin-top:.375rem"><span class="badge badge-red">Hết hàng – vui lòng xoá</span></div>'
      : tracked
        ? `<div class="muted" style="font-size:.75rem;margin-top:.25rem">Chỉ còn ${maxStock} sản phẩm</div>`
        : '';
    return `
      <article class="cart-item ${isChecked ? 'is-selected' : 'is-unselected'}" data-key="${escapeHtml(item.key)}">
        <label class="cart-item-check" title="${isOut ? 'Sản phẩm đã hết hàng' : 'Chọn sản phẩm để đặt mua'}">
          <input type="checkbox" data-select="${escapeHtml(item.key)}" aria-label="Chọn mua ${escapeHtml(item.name)}" ${isChecked ? 'checked' : ''} ${isOut ? 'disabled' : ''}>
        </label>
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
      <section aria-label="Danh sách bánh trong giỏ" class="cart-list">
        <div class="cart-toolbar">
          <label class="check" style="cursor:pointer;font-weight:600">
            <input type="checkbox" id="cart-select-all" ${allSelectableChecked ? 'checked' : ''} ${selectableItems.length === 0 ? 'disabled' : ''}>
            <span>Chọn tất cả (${selectableItems.length} sản phẩm)</span>
          </label>
          <span class="muted" style="font-size:.875rem">Đã chọn <strong>${selectedItems.length}</strong> / ${items.length} món</span>
        </div>
        ${itemsHtml}
      </section>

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
          <li><span>Tạm tính (${selectedQty} sản phẩm)</span><strong>${formatVND(totals.subtotal)}</strong></li>
          <li><span>Phí giao hàng dự kiến</span><strong>${selectedItems.length === 0 ? '—' : (totals.shippingFee === 0 ? 'Miễn phí' : formatVND(totals.shippingFee))}</strong></li>
          ${totals.discount > 0 ? `<li><span>Giảm giá</span><strong style="color:var(--success)">-${formatVND(totals.discount)}</strong></li>` : ''}
        </ul>

        ${selectedItems.length === 0
          ? '<p class="muted" style="font-size:.875rem;margin:0">Đánh dấu chọn sản phẩm bạn muốn mua để tính tổng thanh toán.</p>'
          : (needMoreForFreeShip > 0 ? `<p class="muted" style="font-size:.875rem;margin:0">Mua thêm <strong>${formatVND(needMoreForFreeShip)}</strong> để được miễn phí giao hàng.</p>` : '')}

        <div class="row" style="justify-content:space-between;padding-top:.75rem;border-top:2px solid var(--border)">
          <strong>Tổng cộng</strong>
          <strong class="price" style="font-size:1.5rem">${formatVND(totals.total)}</strong>
        </div>

        ${selectedItems.length === 0
          ? `<button type="button" class="btn btn-secondary btn-lg btn-block" disabled aria-disabled="true">${icon(selectableItems.length === 0 ? 'production_quantity_limits' : 'check_box_outline_blank')}${selectableItems.length === 0 ? 'Xoá sản phẩm hết hàng để tiếp tục' : 'Chọn sản phẩm để thanh toán'}</button>`
          : `<a href="/thanh-toan" id="proceed-checkout-btn" class="btn btn-berry btn-lg btn-block">${icon('shopping_bag')}Tiến hành thanh toán (${selectedItems.length})</a>`}
        <a href="/banh-kem" class="btn btn-ghost btn-block">${icon('arrow_back')}Tiếp tục chọn bánh</a>
      </aside>
    </div>`;

  const selectAllEl = qs('#cart-select-all');
  if (selectAllEl) selectAllEl.indeterminate = partiallyChecked;

  bindEvents(outOfStockKeys);
}

async function applyCoupon(code) {
  const { items, outOfStockKeys } = reconcileCartWithStock();
  const outSet = new Set(outOfStockKeys);
  const selectedItems = items.filter((i) => !outSet.has(i.key) && isCartItemSelected(i));
  if (selectedItems.length === 0) {
    couponError = 'Vui lòng đánh dấu chọn ít nhất 1 sản phẩm trước khi áp mã giảm giá.';
    render();
    return;
  }
  const subtotal = selectedItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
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

function bindEvents(outOfStockKeys = []) {
  root.onchange = (event) => {
    if (event.target.id === 'cart-select-all') {
      couponError = '';
      setAllCartItemsSelected(event.target.checked, outOfStockKeys);
      render();
      return;
    }
    const sel = event.target.closest('[data-select]');
    if (sel) {
      couponError = '';
      setCartItemSelected(sel.dataset.select, sel.checked);
      render();
    }
  };
  root.onclick = async (event) => {
    const inc = event.target.closest('[data-inc]');
    if (inc) {
      const item = getCartItems().find((i) => i.key === inc.dataset.inc);
      if (item) {
        const tracked = isCartItemTracked(item);
        const maxStock = getCartItemMaxStock(item);
        if (tracked && item.quantity >= maxStock) {
          showToast(`Chỉ còn ${maxStock} sản phẩm trong kho.`, 'error');
          return;
        }
        stockNotices = [];
        setCartQuantity(item.key, item.quantity + 1);
        render();
        scheduleStockSync();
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
        scheduleStockSync();
      }
      return;
    }
    const checkoutBtn = event.target.closest('#proceed-checkout-btn');
    if (checkoutBtn) {
      event.preventDefault();
      if (stockSyncTimer) {
        clearTimeout(stockSyncTimer);
        stockSyncTimer = null;
      }
      checkoutBtn.setAttribute('aria-disabled', 'true');
      const res = await syncCartStockWithServer();
      checkoutBtn.removeAttribute('aria-disabled');
      if (!res.checked) {
        showToast('Không thể kiểm tra tồn kho do lỗi mạng. Vui lòng thử lại.', 'error');
        return;
      }
      if (res.adjustments.length) {
        stockNotices = res.adjustments;
        showToast(res.adjustments[0], 'error');
        render();
        return;
      }
      const outSet = new Set(res.outOfStockKeys);
      const stillSelected = res.items.filter((i) => !outSet.has(i.key) && isCartItemSelected(i));
      if (!stillSelected.length) {
        showToast('Sản phẩm bạn chọn hiện không còn hàng. Vui lòng kiểm tra lại giỏ.', 'error');
        render();
        return;
      }
      window.location.href = '/thanh-toan';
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
  const [pubSettings, coupons, stockRes] = await Promise.all([
    getPublicSettings(),
    listPublicCoupons(),
    syncCartStockWithServer(),
  ]);
  if (pubSettings && pubSettings.shipping) shipping = pubSettings.shipping;
  publicCoupons = coupons;

  if (stockRes && !stockRes.checked && getCartItems().length) {
    showToast('Chưa thể kiểm tra tồn kho trực tuyến, vui lòng kiểm tra lại trước khi đặt hàng.', 'error');
  } else if (stockRes && stockRes.adjustments.length) {
    stockNotices = stockRes.adjustments;
    showToast(stockRes.adjustments[0], 'error');
  }

  const savedCode = getSavedCouponCode();
  const { items, outOfStockKeys } = reconcileCartWithStock();
  const outSet = new Set(outOfStockKeys);
  const selectedItems = items.filter((i) => !outSet.has(i.key) && isCartItemSelected(i));
  if (savedCode && selectedItems.length) {
    const subtotal = selectedItems.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    try {
      activeCoupon = await validateCoupon(savedCode, subtotal);
    } catch (error) {
      saveCouponCode('');
    }
  }
  render();
})();

