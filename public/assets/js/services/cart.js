// cart.js – giỏ hàng và mã giảm giá đang áp dụng (lưu localStorage)
import { readStorage, writeStorage, removeStorage } from '../utils/storage.js';
import { USE_MOCK } from '../config.js';
import { db } from './_mock.js';
import { findProductSize } from './inventory.js';

const CART_KEY = 'tbm_cart';
const COUPON_KEY = 'tbm_cart_coupon';

export function getCartItems() {
  const items = readStorage(CART_KEY, []);
  if (!USE_MOCK || items.length === 0) return items;
  // Đồng bộ tên, giá, ảnh mới nhất từ mock db (nếu admin vừa sửa hoặc ẩn sản phẩm)
  const products = db.getTable('products');
  const map = Object.fromEntries(products.map((p) => [p.id, p]));
  let changed = false;
  const synced = [];
  items.forEach((item) => {
    if (item.type === 'custom' || item.productId === 'custom') {
      synced.push(item);
      return;
    }
    const prod = map[item.productId];
    if (!prod || !prod.isActive) {
      changed = true; // sản phẩm đã bị ẩn/xoá -> gỡ khỏi giỏ
      return;
    }
    const sizeObj = findProductSize(prod, item.sizeId || item.sizeLabel);
    const nextPrice = prod.price + (sizeObj ? sizeObj.priceDelta : 0);
    const nextSizeId = sizeObj ? sizeObj.id : item.sizeId;
    const nextTrack = Boolean(prod.trackStock);
    if (item.name !== prod.name || item.image !== prod.image || item.unitPrice !== nextPrice || item.slug !== prod.slug || item.sizeId !== nextSizeId || item.trackStock !== nextTrack) {
      changed = true;
      synced.push(Object.assign({}, item, { name: prod.name, slug: prod.slug, image: prod.image, unitPrice: nextPrice, sizeId: nextSizeId, trackStock: nextTrack }));
    } else {
      synced.push(item);
    }
  });
  if (changed) writeStorage(CART_KEY, synced);
  return synced;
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

// Trả về mức tồn tối đa hiện có của 1 dòng giỏ hàng (Infinity nếu làm theo đơn)
export function getCartItemMaxStock(item) {
  if (!USE_MOCK || !item || item.type === 'custom' || item.productId === 'custom') return 99;
  const prod = db.getTable('products').find((p) => p.id === item.productId);
  if (!prod || !prod.trackStock) return 99;
  const sz = findProductSize(prod, item.sizeId || item.sizeLabel);
  return Math.max(0, Number(sz?.stock) || 0);
}

// Đối chiếu giỏ hàng với tồn kho hiện tại: tự chỉnh giảm về mức tối đa nếu vượt tồn, trả danh sách thông báo
export function reconcileCartWithStock() {
  const items = getCartItems();
  if (!USE_MOCK || items.length === 0) return { items, adjustments: [], outOfStockKeys: [] };
  const products = db.getTable('products');
  const prodMap = Object.fromEntries(products.map((p) => [p.id, p]));
  const remainingBySku = {};
  const adjustments = [];
  const outOfStockKeys = [];
  let changed = false;

  const updated = items.map((item) => {
    if (item.type === 'custom' || item.productId === 'custom') return item;
    const prod = prodMap[item.productId];
    if (!prod || !prod.trackStock) return item;
    const sz = findProductSize(prod, item.sizeId || item.sizeLabel);
    if (!sz) return item;
    const skuKey = `${prod.id}::${sz.id}`;
    if (remainingBySku[skuKey] === undefined) {
      remainingBySku[skuKey] = Math.max(0, Number(sz.stock) || 0);
    }
    const avail = remainingBySku[skuKey];
    if (avail <= 0) {
      outOfStockKeys.push(item.key);
      adjustments.push(`"${prod.name}" (${sz.label}) hiện đã hết hàng, vui lòng xoá khỏi giỏ trước khi thanh toán.`);
      if (item.selected !== false) {
        changed = true;
        return Object.assign({}, item, { selected: false });
      }
      return item;
    }
    if (item.quantity > avail) {
      changed = true;
      adjustments.push(`"${prod.name}" (${sz.label}) hiện chỉ còn ${avail} sản phẩm — đã tự động điều chỉnh từ ${item.quantity} xuống ${avail}.`);
      remainingBySku[skuKey] = 0;
      return Object.assign({}, item, { quantity: avail });
    }
    remainingBySku[skuKey] = avail - item.quantity;
    return item;
  });

  if (changed) saveCartItems(updated);
  return { items: updated, adjustments, outOfStockKeys };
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
