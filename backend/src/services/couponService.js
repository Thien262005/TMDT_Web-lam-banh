// couponService.js – kiểm tra và áp dụng mã giảm giá.
// Các lỗi theo api-contract: EMPTY_COUPON, COUPON_NOT_FOUND, COUPON_EXPIRED, COUPON_LIMIT, COUPON_MIN_ORDER.
import { pool, query, queryOne } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId } from '../utils/ids.js';

/* ---------- Ánh xạ DB → DTO ---------- */
function toDto(row) {
  return {
    id: toApiId('cp', row.id),
    code: row.code,
    description: row.description,
    type: row.type,
    value: Number(row.value),
    maxDiscount: row.max_discount !== null ? Number(row.max_discount) : null,
    minOrder: Number(row.min_order),
    usageLimit: row.usage_limit !== null ? Number(row.usage_limit) : null,
    usedCount: Number(row.used_count),
    startsAt: String(row.starts_at).slice(0, 10),
    expiresAt: String(row.expires_at).slice(0, 10),
    isActive: Boolean(row.is_active),
  };
}

/* ---------- Danh sách mã giảm giá hiển thị công khai (đang hoạt động) ---------- */
export async function getPublicCoupons() {
  const today = new Date().toISOString().slice(0, 10);
  const rows = await query(
    `SELECT * FROM coupons
     WHERE is_active = 1 AND starts_at <= ? AND expires_at >= ?
     ORDER BY expires_at ASC`,
    [today, today],
  );
  return rows.map(toDto);
}

/* ---------- Kiểm tra và trả về chi tiết mã giảm giá ---------- */
export async function validateCoupon(code, subtotal, conn = pool, { forUpdate = false } = {}) {
  const trimmed = String(code ?? '').trim().toUpperCase();
  if (!trimmed) throw new HttpError(400, 'EMPTY_COUPON', 'Vui lòng nhập mã giảm giá.');

  const sql = forUpdate
    ? 'SELECT * FROM coupons WHERE code = ? LIMIT 1 FOR UPDATE'
    : 'SELECT * FROM coupons WHERE code = ? LIMIT 1';
  const row = await queryOne(sql, [trimmed], conn);
  if (!row) throw new HttpError(404, 'COUPON_NOT_FOUND', 'Mã giảm giá không tồn tại.');

  const today = new Date().toISOString().slice(0, 10);
  if (!row.is_active || today < String(row.starts_at).slice(0, 10) || today > String(row.expires_at).slice(0, 10)) {
    throw new HttpError(400, 'COUPON_EXPIRED', 'Mã giảm giá đã hết hạn hoặc chưa đến ngày áp dụng.');
  }
  if (row.usage_limit !== null && row.used_count >= row.usage_limit) {
    throw new HttpError(400, 'COUPON_LIMIT', 'Mã giảm giá đã được sử dụng hết lượt.');
  }
  if (Number(subtotal) < Number(row.min_order)) {
    throw new HttpError(400, 'COUPON_MIN_ORDER',
      `Đơn hàng tối thiểu ${Number(row.min_order).toLocaleString('vi-VN')} ₫ để áp mã này.`);
  }
  return toDto(row);
}

/* ---------- Tính số tiền giảm ---------- */
export function calcDiscount(coupon, subtotal, shippingFee = 0) {
  if (!coupon) return 0;
  const sub = Number(subtotal);
  if (coupon.type === 'percent') {
    let d = Math.round((sub * coupon.value) / 100);
    if (coupon.maxDiscount !== null) d = Math.min(d, coupon.maxDiscount);
    return d;
  }
  if (coupon.type === 'fixed') return Math.min(sub, coupon.value);
  if (coupon.type === 'shipping') return Number(shippingFee);
  return 0;
}

/* ---------- Tăng lượt dùng (gọi trong transaction tạo đơn) ---------- */
export async function incrementCouponUsage(couponId, conn = pool) {
  if (!couponId) return;
  await conn.query('UPDATE coupons SET used_count = used_count + 1 WHERE id = ?', [couponId]);
}

/* ---------- Admin: CRUD mã giảm giá ---------- */

export async function adminListCoupons() {
  const rows = await query('SELECT * FROM coupons ORDER BY created_at DESC');
  return rows.map(toDto);
}

export async function adminCreateCoupon(body) {
  const { code, description, type, value, maxDiscount, minOrder, usageLimit, startsAt, expiresAt, isActive = 1 } = body;

  const existing = await queryOne('SELECT id FROM coupons WHERE code = ? LIMIT 1', [code.toUpperCase()]);
  if (existing) throw new HttpError(409, 'DUPLICATE_COUPON', 'Mã giảm giá đã tồn tại.');

  const [result] = await pool.query(
    `INSERT INTO coupons (code, description, type, value, max_discount, min_order, usage_limit, starts_at, expires_at, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [code.toUpperCase(), description, type, value,
     maxDiscount ?? null, minOrder ?? 0, usageLimit ?? null, startsAt, expiresAt, isActive ? 1 : 0],
  );
  const row = await queryOne('SELECT * FROM coupons WHERE id = ? LIMIT 1', [result.insertId]);
  return toDto(row);
}

export async function adminUpdateCoupon(id, body) {
  const row = await queryOne('SELECT * FROM coupons WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'COUPON_NOT_FOUND', 'Không tìm thấy mã giảm giá.');

  const { code, description, type, value, maxDiscount, minOrder, usageLimit, startsAt, expiresAt } = body;

  // Kiểm tra trùng code (nếu đổi code)
  if (code && code.toUpperCase() !== row.code) {
    const dup = await queryOne('SELECT id FROM coupons WHERE code = ? AND id <> ? LIMIT 1', [code.toUpperCase(), id]);
    if (dup) throw new HttpError(409, 'DUPLICATE_COUPON', 'Mã giảm giá đã tồn tại.');
  }

  await pool.query(
    `UPDATE coupons SET code = ?, description = ?, type = ?, value = ?, max_discount = ?,
       min_order = ?, usage_limit = ?, starts_at = ?, expires_at = ?, updated_at = NOW()
     WHERE id = ?`,
    [
      (code ?? row.code).toUpperCase(), description ?? row.description,
      type ?? row.type, value ?? row.value,
      maxDiscount !== undefined ? maxDiscount : row.max_discount,
      minOrder !== undefined ? minOrder : row.min_order,
      usageLimit !== undefined ? usageLimit : row.usage_limit,
      startsAt ?? row.starts_at, expiresAt ?? row.expires_at, id,
    ],
  );
  const updated = await queryOne('SELECT * FROM coupons WHERE id = ? LIMIT 1', [id]);
  return toDto(updated);
}

export async function adminToggleCoupon(id) {
  const row = await queryOne('SELECT id, is_active FROM coupons WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'COUPON_NOT_FOUND', 'Không tìm thấy mã giảm giá.');
  await pool.query('UPDATE coupons SET is_active = ?, updated_at = NOW() WHERE id = ?', [row.is_active ? 0 : 1, id]);
  const updated = await queryOne('SELECT * FROM coupons WHERE id = ? LIMIT 1', [id]);
  return toDto(updated);
}

export async function adminDeleteCoupon(id) {
  const row = await queryOne('SELECT id FROM coupons WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'COUPON_NOT_FOUND', 'Không tìm thấy mã giảm giá.');
  await pool.query('DELETE FROM coupons WHERE id = ?', [id]);
}
