// coupons.js – mã giảm giá
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait, newId } from '../mocks/db.js';
import { formatVND } from '../utils/format.js';
import { requirePermission } from './roles.js';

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
  if (!USE_MOCK) {
    const rows = await http.get('/coupons/public');
    return Array.isArray(rows) ? rows.map(adaptCouponFromApi) : [];
  }
  await wait(80);
  const today = new Date().toISOString().slice(0, 10);
  return db.getTable('coupons').filter((c) => c.isActive && c.startsAt <= today && c.expiresAt >= today);
}

// Kiểm tra và áp dụng mã giảm giá theo tổng tiền tạm tính
export async function validateCoupon(code, subtotal) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) throw new ApiError(400, 'Vui lòng nhập mã giảm giá.', 'EMPTY_COUPON');
  if (!USE_MOCK) return adaptCouponFromApi(await http.post('/coupons/validate', { code: cleanCode, subtotal }));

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

/* ---------- Quản trị mã giảm giá (Admin) ---------- */
export async function adminListCoupons() {
  if (!USE_MOCK) {
    const rows = await http.get('/admin/coupons');
    return Array.isArray(rows) ? rows.map(adaptCouponFromApi) : [];
  }
  requirePermission('marketing.manage');
  await wait(100);
  return db.getTable('coupons');
}

export async function adminSaveCoupon(data) {
  if (!USE_MOCK) {
    const res = data.id ? await http.put('/admin/coupons/' + data.id, data) : await http.post('/admin/coupons', data);
    return adaptCouponFromApi(res);
  }
  requirePermission('marketing.manage');
  await wait(180);
  const list = db.getTable('coupons');
  const cleanCode = String(data.code || '').trim().toUpperCase();
  if (list.some((c) => c.code.toUpperCase() === cleanCode && c.id !== data.id)) {
    throw new ApiError(409, 'Mã giảm giá này đã tồn tại.', 'DUPLICATE_COUPON');
  }
  const item = {
    id: data.id || newId('cp_'),
    code: cleanCode,
    description: String(data.description || '').trim(),
    type: data.type,
    value: Number(data.value) || 0,
    maxDiscount: data.maxDiscount ? Number(data.maxDiscount) : null,
    minOrder: Number(data.minOrder) || 0,
    startsAt: data.startsAt,
    expiresAt: data.expiresAt,
    usageLimit: data.usageLimit ? Number(data.usageLimit) : null,
    used: data.used || 0,
    isActive: data.isActive !== false,
  };
  if (data.id) {
    const idx = list.findIndex((c) => c.id === data.id);
    if (idx === -1) throw new ApiError(404, 'Không tìm thấy mã.', 'COUPON_NOT_FOUND');
    item.used = list[idx].used;
    list[idx] = item;
  } else {
    list.unshift(item);
  }
  db.saveTable('coupons', list);
  return item;
}

export async function adminToggleCoupon(id) {
  if (!USE_MOCK) return adaptCouponFromApi(await http.patch('/admin/coupons/' + id + '/toggle'));
  requirePermission('marketing.manage');
  await wait(100);
  const list = db.getTable('coupons');
  const idx = list.findIndex((c) => c.id === id);
  if (idx !== -1) {
    list[idx].isActive = !list[idx].isActive;
    db.saveTable('coupons', list);
    return list[idx];
  }
  throw new ApiError(404, 'Không tìm thấy mã.', 'COUPON_NOT_FOUND');
}

export async function adminDeleteCoupon(id) {
  if (!USE_MOCK) return http.delete('/admin/coupons/' + id);
  requirePermission('marketing.manage');
  await wait(120);
  db.saveTable('coupons', db.getTable('coupons').filter((c) => c.id !== id));
  return { ok: true };
}
