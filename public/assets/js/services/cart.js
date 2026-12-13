// cart.js – giỏ hàng và mã giảm giá đang áp dụng (lưu nháp localStorage, tồn kho kiểm tra trực tiếp qua backend)
import { readStorage, writeStorage, removeStorage } from '../utils/storage.js';

const CART_KEY = 'tbm_cart';
const COUPON_KEY = 'tbm_cart_coupon';

export function getCartItems() {
  return readStorage(CART_KEY, []);
}

export function isCartItemSelected(item) {
  return Boolean(item) && item.selected !== false;
}

export function getSelectedCartItems() {
  return getCartItems().filter(isCartItemSelected);
}

export function saveCartItems(items) {
  writeStorage(CART_KEY, items);
  window.dispatchEvent(new CustomEvent('cart:changed'));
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
  saveCartItems([]);
  removeStorage(COUPON_KEY);
}

// Giới hạn mặc định trên UI giỏ hàng (tồn kho thực tế được kiểm tra tại server khi đặt hàng)
export function getCartItemMaxStock() {
  return 99;
}

export function reconcileCartWithStock() {
  return { items: getCartItems(), adjustments: [], outOfStockKeys: [] };
}

export function getSavedCouponCode() {
  return readStorage(COUPON_KEY, '');
}

export function saveCouponCode(code) {
  if (code) writeStorage(COUPON_KEY, code);
  else removeStorage(COUPON_KEY);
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
