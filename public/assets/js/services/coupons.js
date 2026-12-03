// coupons.js – mã giảm giá
import { USE_MOCK } from '../config.js';
import { http } from './http.js';
import { db, wait } from '../mocks/db.js';

// Mã đang áp dụng, hiển thị công khai ở trang chủ
export async function listPublicCoupons() {
  if (!USE_MOCK) return http.get('/coupons/public');
  await wait(80);
  const today = new Date().toISOString().slice(0, 10);
  return db.getTable('coupons').filter((c) => c.isActive && c.startsAt <= today && c.expiresAt >= today);
}
