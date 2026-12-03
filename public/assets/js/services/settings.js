// settings.js – cài đặt công khai, banner, đánh giá khách hàng
import { USE_MOCK } from '../config.js';
import { http } from './http.js';
import { db, wait } from '../mocks/db.js';

export async function getPublicSettings() {
  if (!USE_MOCK) return http.get('/settings/public');
  await wait(80);
  const s = db.getObject('settings');
  return { shopName: s.shopName, phone: s.phone, email: s.email, address: s.address, openingHours: s.openingHours, shipping: s.shipping, bank: s.bank, seo: s.seo };
}

export async function listBanners() {
  if (!USE_MOCK) return http.get('/banners');
  await wait(80);
  return db.getTable('banners').filter((b) => b.isActive).sort((a, b) => a.order - b.order);
}

export async function listTestimonials() {
  if (!USE_MOCK) return http.get('/testimonials');
  await wait(80);
  return db.getTable('testimonials');
}

// Đăng ký nhận bản tin. Mock: lưu danh sách email vào localStorage.
export async function subscribeNewsletter(email) {
  if (!USE_MOCK) return http.post('/newsletter', { email });
  await wait(300);
  const list = JSON.parse(localStorage.getItem('tbm_newsletter') || '[]');
  if (!list.includes(email)) list.push(email);
  localStorage.setItem('tbm_newsletter', JSON.stringify(list));
  return { ok: true };
}
