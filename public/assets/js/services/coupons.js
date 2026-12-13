// coupons.js – mã giảm giá (API thật)
import { http, ApiError } from './http.js';

export function adaptCouponFromApi(c) {
  if (!c || typeof c !== 'object') return c;
  const used = Math.round(Number(c.used ?? c.usedCount ?? 0));
  return Object.assign({}, c, {
    value: Math.round(Number(c.value) || 0),
    maxDiscount: c.maxDiscount !== null && c.maxDiscount !== undefined ? Math.round(Number(c.maxDiscount)) : null,
    minOrder: Math.round(Number(c.minOrder) || 0),
    usageLimit: c.usageLimit !== null && c.usageLimit !== undefined ? Math.round(Number(c.usageLimit)) : null,
    used,
    usedCount: used,
    startsAt: c.startsAt ? String(c.startsAt).slice(0, 10) : '',
    expiresAt: c.expiresAt ? String(c.expiresAt).slice(0, 10) : '',
    isActive: Boolean(c.isActive),
  });
}

// Mã đang áp dụng, hiển thị công khai ở trang chủ / giỏ hàng
export async function listPublicCoupons() {
  const rows = await http.get('/coupons/public');
  return Array.isArray(rows) ? rows.map(adaptCouponFromApi) : [];
}

// Kiểm tra và áp dụng mã giảm giá theo tổng tiền tạm tính
export async function validateCoupon(code, subtotal) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) throw new ApiError(400, 'Vui lòng nhập mã giảm giá.', 'EMPTY_COUPON');
  return adaptCouponFromApi(await http.post('/coupons/validate', { code: cleanCode, subtotal }));
}

/* ---------- Quản trị mã giảm giá (Admin) ---------- */
export async function adminListCoupons() {
  const rows = await http.get('/admin/coupons');
  return Array.isArray(rows) ? rows.map(adaptCouponFromApi) : [];
}

export async function adminSaveCoupon(data) {
  const res = data.id ? await http.put('/admin/coupons/' + data.id, data) : await http.post('/admin/coupons', data);
  return adaptCouponFromApi(res);
}

export async function adminToggleCoupon(id) {
  return adaptCouponFromApi(await http.patch('/admin/coupons/' + id + '/toggle'));
}

export async function adminDeleteCoupon(id) {
  return http.delete('/admin/coupons/' + id);
}
