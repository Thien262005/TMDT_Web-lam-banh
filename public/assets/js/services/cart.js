// cart.js – giỏ hàng và mã giảm giá đang áp dụng (lưu nháp localStorage, tồn kho kiểm tra trực tiếp qua backend)
import { readStorage, writeStorage, removeStorage } from '../utils/storage.js';
import { checkCartStock } from './inventory.js';

const LEGACY_CART_KEY = 'tbm_cart';
const LEGACY_COUPON_KEY = 'tbm_cart_coupon';
const SESSION_KEY = 'tbm_session';

function getCartScope() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return 'guest';
    const user = JSON.parse(raw);
    const uid = user && user.id != null ? String(user.id).trim() : '';
    return uid || 'guest';
  } catch {
    return 'guest';
  }
}

export function getCartStorageKeys(scope = getCartScope()) {
  const clean = String(scope || 'guest').trim() || 'guest';
  return {
    scope: clean,
    cartKey: `${LEGACY_CART_KEY}:${clean}`,
    couponKey: `${LEGACY_COUPON_KEY}:${clean}`,
  };
}

export function clearLegacyCartCache() {
  try {
    removeStorage(LEGACY_CART_KEY);
    removeStorage(LEGACY_COUPON_KEY);
  } catch { /* bỏ qua */ }
}

function dispatchCartChanged() {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('cart:changed'));
    }
  } catch { /* bỏ qua */ }
}

// Khi khách vãng lai đã bỏ bánh vào giỏ rồi đăng nhập: gộp giỏ guest vào tài khoản và xoá giỏ guest
export function mergeGuestCartToUser(userId) {
  clearLegacyCartCache();
  clearCartStockSnapshot();
  const uid = userId != null ? String(userId).trim() : '';
  if (!uid || uid === 'guest') {
    dispatchCartChanged();
    return;
  }
  const guestKeys = getCartStorageKeys('guest');
  const userKeys = getCartStorageKeys(uid);
  const guestItems = readStorage(guestKeys.cartKey, []);
  const guestCoupon = readStorage(guestKeys.couponKey, '');

  if (Array.isArray(guestItems) && guestItems.length > 0) {
    const userItems = readStorage(userKeys.cartKey, []);
    const merged = Array.isArray(userItems) ? userItems.slice() : [];
    for (const item of guestItems) {
      if (!item || !item.key) continue;
      const idx = merged.findIndex((x) => x.key === item.key);
      if (idx !== -1) {
        merged[idx] = Object.assign({}, merged[idx], {
          quantity: Math.min(99, (Number(merged[idx].quantity) || 1) + (Number(item.quantity) || 1)),
        });
      } else {
        merged.push(item);
      }
    }
    writeStorage(userKeys.cartKey, merged);
    removeStorage(guestKeys.cartKey);
  }
  if (guestCoupon && !readStorage(userKeys.couponKey, '')) {
    writeStorage(userKeys.couponKey, guestCoupon);
  }
  removeStorage(guestKeys.couponKey);
  dispatchCartChanged();
}

export function onCartAuthChanged() {
  clearLegacyCartCache();
  clearCartStockSnapshot();
  dispatchCartChanged();
}

// Dọn khoá giỏ hàng cũ không tách tài khoản để tránh bị dính số lượng cũ giữa các phiên
clearLegacyCartCache();

// Bộ đệm tồn kho thực tế từ POST /api/inventory/check-cart trong phiên hiện tại
const stockSnapshot = new Map();

function variantLookupKey(productId, sizeId) {
  return `${String(productId || '').trim()}::${String(sizeId || '').trim()}`;
}

function getItemStockEntry(item) {
  if (!item || item.type === 'custom' || item.productId === 'custom' || !item.productId) return null;
  const exact = stockSnapshot.get(variantLookupKey(item.productId, item.sizeId));
  if (exact) return exact;
  return stockSnapshot.get(variantLookupKey(item.productId, '')) || null;
}

export function clearCartStockSnapshot() {
  stockSnapshot.clear();
}

export function updateCartStockSnapshot(checkResult) {
  stockSnapshot.clear();
  if (!checkResult || typeof checkResult !== 'object') return;
  const list = Array.isArray(checkResult.variants)
    ? checkResult.variants
    : Array.isArray(checkResult.shortages)
      ? checkResult.shortages
      : [];
  for (const entry of list) {
    if (!entry || !entry.productId) continue;
    const normalized = {
      productId: String(entry.productId),
      sizeId: String(entry.sizeId || ''),
      productName: entry.productName || '',
      sizeLabel: entry.sizeLabel || '',
      available: Math.max(0, Number(entry.available) || 0),
      trackStock: entry.trackStock !== false,
    };
    stockSnapshot.set(variantLookupKey(normalized.productId, normalized.sizeId), normalized);
  }
}

export function getCartItems() {
  return readStorage(getCartStorageKeys().cartKey, []);
}

export function isCartItemSelected(item) {
  return Boolean(item) && item.selected !== false;
}

export function getSelectedCartItems() {
  return getCartItems().filter(isCartItemSelected);
}

export function saveCartItems(items) {
  writeStorage(getCartStorageKeys().cartKey, items);
  dispatchCartChanged();
}

export function getCartCount() {
  return getCartItems().reduce((sum, item) => sum + item.quantity, 0);
}

export function addToCart(newItem) {
  const items = getCartItems();
  const qty = Math.max(1, Math.min(99, Number(newItem.quantity) || 1));
  const selected = newItem.selected !== false;
  const index = items.findIndex((item) => item.key === newItem.key);
  if (index !== -1) {
    items[index].quantity = Math.min(99, items[index].quantity + qty);
    items[index].selected = selected;
  } else {
    items.push(Object.assign({}, newItem, { quantity: qty, selected }));
  }
  saveCartItems(items);
  return items;
}

export function setCartQuantity(key, quantity) {
  const qty = Math.max(1, Math.min(99, Number(quantity) || 1));
  const items = getCartItems().map((item) => (item.key === key ? Object.assign({}, item, { quantity: qty }) : item));
  saveCartItems(items);
  return items;
}

export function setCartItemSelected(key, selected) {
  const items = getCartItems().map((item) => (item.key === key ? Object.assign({}, item, { selected: Boolean(selected) }) : item));
  saveCartItems(items);
  return items;
}

export function setAllCartItemsSelected(selected, excludedKeys = []) {
  const excluded = new Set(excludedKeys);
  const items = getCartItems().map((item) =>
    Object.assign({}, item, { selected: excluded.has(item.key) ? false : Boolean(selected) }),
  );
  saveCartItems(items);
  return items;
}

export function removeCartItem(key) {
  const items = getCartItems().filter((item) => item.key !== key);
  saveCartItems(items);
  return items;
}

export function removeCartItemsByKeys(keys) {
  const keySet = new Set(keys || []);
  const items = getCartItems().filter((item) => !keySet.has(item.key));
  saveCartItems(items);
  return items;
}

export function clearCart() {
  const keys = getCartStorageKeys();
  writeStorage(keys.cartKey, []);
  removeStorage(keys.couponKey);
  dispatchCartChanged();
}

// Kiểm tra một dòng giỏ hàng có theo dõi tồn kho hay không
export function isCartItemTracked(item) {
  if (!item || item.type === 'custom' || item.productId === 'custom' || !item.productId) return false;
  const entry = getItemStockEntry(item);
  if (entry) return Boolean(entry.trackStock);
  return item.trackStock === true;
}

// Trả về tồn kho tối đa hiện có của dòng giỏ hàng (bánh làm theo đơn trả 99)
export function getCartItemMaxStock(item) {
  if (!item || item.type === 'custom' || item.productId === 'custom' || !item.productId) return 99;
  const entry = getItemStockEntry(item);
  if (entry && entry.trackStock) return Math.max(0, Number(entry.available) || 0);
  if (item.trackStock === true && Number.isFinite(Number(item.availableStock))) {
    return Math.max(0, Number(item.availableStock));
  }
  return 99;
}

// Đối chiếu giỏ hàng với snapshot tồn kho từ backend: tự hạ số lượng vượt tồn và bỏ chọn món hết hàng
export function reconcileCartWithStock(checkResult = null) {
  if (checkResult) updateCartStockSnapshot(checkResult);
  const current = getCartItems();
  const adjustments = [];
  const outOfStockKeys = [];
  const usedByVariant = new Map();
  let changed = false;

  const nextItems = current.map((item) => {
    if (!item || item.type === 'custom' || item.productId === 'custom' || !item.productId) {
      return item;
    }
    const entry = getItemStockEntry(item);
    if (!entry || !entry.trackStock) return item;

    const vKey = variantLookupKey(entry.productId, entry.sizeId);
    const totalAvailable = Math.max(0, Number(entry.available) || 0);
    const alreadyAllocated = usedByVariant.get(vKey) || 0;
    const remaining = Math.max(0, totalAvailable - alreadyAllocated);
    const label = item.sizeLabel ? `${item.name} (${item.sizeLabel})` : item.name;

    if (totalAvailable <= 0) {
      outOfStockKeys.push(item.key);
      if (item.selected !== false) {
        changed = true;
      }
      adjustments.push(`"${label}" đã hết hàng và không thể chọn thanh toán.`);
      return Object.assign({}, item, { selected: false, trackStock: true, availableStock: 0 });
    }

    if (remaining <= 0) {
      outOfStockKeys.push(item.key);
      if (item.selected !== false) changed = true;
      adjustments.push(`"${label}" đã vượt tổng tồn kho (${totalAvailable} sản phẩm) ở các dòng trong giỏ.`);
      return Object.assign({}, item, { selected: false, trackStock: true, availableStock: totalAvailable });
    }

    const nextQty = Math.min(Math.max(1, Number(item.quantity) || 1), remaining);
    usedByVariant.set(vKey, alreadyAllocated + nextQty);
    if (nextQty !== item.quantity) {
      changed = true;
      adjustments.push(`"${label}" chỉ còn ${totalAvailable} sản phẩm, đã tự điều chỉnh số lượng từ ${item.quantity} xuống ${nextQty}.`);
    }
    if (item.trackStock !== true || item.availableStock !== totalAvailable) {
      changed = true;
    }
    return Object.assign({}, item, { quantity: nextQty, trackStock: true, availableStock: totalAvailable });
  });

  if (changed) {
    saveCartItems(nextItems);
  }
  return { items: nextItems, adjustments, outOfStockKeys };
}

// Đồng bộ tồn kho giỏ hàng với backend (POST /api/inventory/check-cart)
export async function syncCartStockWithServer(checkerFn = checkCartStock) {
  const items = getCartItems();
  if (!items.length) {
    clearCartStockSnapshot();
    return { items: [], adjustments: [], outOfStockKeys: [], checked: true, error: null };
  }
  const payload = items
    .filter((i) => i && i.type !== 'custom' && i.productId && i.productId !== 'custom')
    .map((i) => ({
      productId: i.productId,
      sizeId: i.sizeId || '',
      quantity: Math.max(1, Number(i.quantity) || 1),
      key: i.key,
    }));

  if (!payload.length) {
    clearCartStockSnapshot();
    return { items, adjustments: [], outOfStockKeys: [], checked: true, error: null };
  }

  try {
    const result = await checkerFn(payload);
    const reconciled = reconcileCartWithStock(result);
    return Object.assign({}, reconciled, { checked: true, error: null });
  } catch (error) {
    return {
      items: getCartItems(),
      adjustments: [],
      outOfStockKeys: [],
      checked: false,
      error,
    };
  }
}

export function getSavedCouponCode() {
  return readStorage(getCartStorageKeys().couponKey, '');
}

export function saveCouponCode(code) {
  const { couponKey } = getCartStorageKeys();
  if (code) writeStorage(couponKey, code);
  else removeStorage(couponKey);
}

// Tính tiền hàng, phí ship, giảm giá và tổng thanh toán (tạm tính trên UI; server tính lại khi tạo đơn)
export function calculateCartTotals(items, coupon, shipping = { baseFee: 30000, freeFrom: 500000 }) {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  if (subtotal === 0) {
    return { subtotal: 0, shippingFee: 0, discount: 0, total: 0 };
  }
  const baseFee = Number(shipping.baseFee) || 30000;
  const freeFrom = Number(shipping.freeFrom) || 500000;
  let shippingFee = subtotal >= freeFrom ? 0 : baseFee;

  let discount = 0;
  if (coupon && subtotal >= (coupon.minOrder || 0)) {
    if (coupon.type === 'percent') {
      discount = Math.round((subtotal * coupon.value) / 100);
      if (coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
    } else if (coupon.type === 'fixed') {
      discount = Math.min(subtotal, coupon.value);
    } else if (coupon.type === 'shipping') {
      discount = shippingFee;
    }
  }
  const total = Math.max(0, subtotal + shippingFee - discount);
  return { subtotal, shippingFee, discount, total };
}
