// coupons.js – mã giảm giá
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait } from '../mocks/db.js';
import { formatVND } from '../utils/format.js';

// Mã đang áp dụng, hiển thị công khai ở trang chủ / giỏ hàng
export async function listPublicCoupons() {
  if (!USE_MOCK) return http.get('/coupons/public');
  await wait(80);
  const today = new Date().toISOString().slice(0, 10);
  return db.getTable('coupons').filter((c) => c.isActive && c.startsAt <= today && c.expiresAt >= today);
}

// Kiểm tra và áp dụng mã giảm giá theo tổng tiền tạm tính
export async function validateCoupon(code, subtotal) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) throw new ApiError(400, 'Vui lòng nhập mã giảm giá.', 'EMPTY_COUPON');
  if (!USE_MOCK) return http.post('/coupons/validate', { code: cleanCode, subtotal });

  await wait(200);
  const coupon = db.getTable('coupons').find((c) => c.code.toUpperCase() === cleanCode);
  if (!coupon) throw new ApiError(404, 'Mã giảm giá không tồn tại.', 'COUPON_NOT_FOUND');

  const today = new Date().toISOString().slice(0, 10);
  if (!coupon.isActive || coupon.expiresAt < today || coupon.startsAt > today) {
    throw new ApiError(400, 'Mã giảm giá đã hết hạn hoặc tạm ngừng.', 'COUPON_EXPIRED');
  }
  if (coupon.usageLimit && coupon.used >= coupon.usageLimit) {
    throw new ApiError(400, 'Mã giảm giá đã hết lượt sử dụng.', 'COUPON_LIMIT');
  }
  if (subtotal < coupon.minOrder) {
    throw new ApiError(400, `Mã này áp dụng cho đơn từ ${formatVND(coupon.minOrder)}.`, 'COUPON_MIN_ORDER');
  }
  return coupon;
}
