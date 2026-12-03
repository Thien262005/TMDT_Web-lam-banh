// db.js – "CSDL giả" lưu trong localStorage để F5 không mất dữ liệu
import { categories, products } from './catalog.js';
import { users } from './users.js';
import { orders } from './orders.js';
import { coupons, banners, testimonials, settings } from './marketing.js';
import { monthlyRevenue } from './revenue.js';
import { reviews } from './reviews.js';

const DB_KEY = 'tbm_mock_db';

// Dữ liệu mẫu ban đầu. Bảng mới thêm sau này sẽ tự được bổ sung vào db cũ.
function createSeed() {
  return { categories, products, users, orders, coupons, banners, testimonials, settings, monthlyRevenue, reviews };
}

let cache = null;

function loadDb() {
  if (cache) return cache;
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(DB_KEY));
  } catch (error) {
    saved = null;
  }
  const seed = createSeed();
  cache = saved || {};
  Object.keys(seed).forEach((table) => {
    if (!cache[table]) cache[table] = seed[table]; // thiếu bảng thì lấy dữ liệu mẫu
  });
  saveDb();
  return cache;
}

function saveDb() {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(cache));
  } catch (error) {
    // bỏ qua nếu localStorage đầy
  }
}

export const db = {
  // Đọc cả bảng (trả bản sao để không sửa nhầm dữ liệu gốc)
  getTable(name) {
    return JSON.parse(JSON.stringify(loadDb()[name] || []));
  },
  getObject(name) {
    return JSON.parse(JSON.stringify(loadDb()[name] || {}));
  },
  saveTable(name, data) {
    loadDb()[name] = data;
    saveDb();
  },
  reset() {
    cache = createSeed();
    saveDb();
  },
};

// Giả lập độ trễ mạng
export function wait(ms = 250) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Sinh id đơn giản
export function newId(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}
