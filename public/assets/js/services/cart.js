// cart.js – giỏ hàng lưu trong localStorage (chức năng đầy đủ làm ở bước giỏ hàng)
// Giỏ hàng nằm ở trình duyệt nên không cần nhánh API; khi đặt hàng mới gửi lên server (orders.js).
import { readStorage, writeStorage } from '../utils/storage.js';

const CART_KEY = 'tbm_cart';

export function getCartItems() {
  return readStorage(CART_KEY, []);
}

export function saveCartItems(items) {
  writeStorage(CART_KEY, items);
  // Báo cho header cập nhật số lượng
  window.dispatchEvent(new CustomEvent('cart:changed'));
}

export function getCartCount() {
  return getCartItems().reduce((sum, item) => sum + item.quantity, 0);
}

// Thêm sản phẩm (hoặc bánh thiết kế riêng) vào giỏ hàng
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
