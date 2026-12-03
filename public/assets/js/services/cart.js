// cart.js – giỏ hàng và mã giảm giá đang áp dụng (lưu localStorage)
import { readStorage, writeStorage, removeStorage } from '../utils/storage.js';

const CART_KEY = 'tbm_cart';
const COUPON_KEY = 'tbm_cart_coupon';

export function getCartItems() {
  return readStorage(CART_KEY, []);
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
  const index = items.findIndex((item) => item.key === newItem.key);
  if (index !== -1) {
    items[index].quantity = Math.min(99, items[index].quantity + qty);
  } else {
    items.push(Object.assign({}, newItem, { quantity: qty }));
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

export function removeCartItem(key) {
  const items = getCartItems().filter((item) => item.key !== key);
  saveCartItems(items);
  return items;
}

export function clearCart() {
  saveCartItems([]);
  removeStorage(COUPON_KEY);
}

export function getSavedCouponCode() {
  return readStorage(COUPON_KEY, '');
}

export function saveCouponCode(code) {
  if (code) writeStorage(COUPON_KEY, code);
  else removeStorage(COUPON_KEY);
}

// Tính tiền hàng, phí ship, giảm giá và tổng thanh toán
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
      discount = shippingFee; // miễn phí ship
    }
  }
  const total = Math.max(0, subtotal + shippingFee - discount);
  return { subtotal, shippingFee, discount, total };
}
