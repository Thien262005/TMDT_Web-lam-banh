// couponService.js – kiểm tra và áp dụng mã giảm giá.
// Các lỗi theo api-contract: EMPTY_COUPON, COUPON_NOT_FOUND, COUPON_EXPIRED, COUPON_LIMIT, COUPON_MIN_ORDER.
import { pool, query, queryOne } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId } from '../utils/ids.js';
import { assertValid, cleanText, isPlainObject, toIntInRange } from '../utils/validate.js';
import { toVnDateString } from '../utils/time.js';

const COUPON_CODE_RE = /^[A-Z0-9_-]{3,32}$/;
const VALID_COUPON_TYPES = new Set(['percent', 'fixed', 'shipping']);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(val) {
  if (typeof val !== 'string' || !ISO_DATE_RE.test(val)) return false;
  const d = new Date(`${val}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
}

function validateCouponPayload(body, existingRow = null) {
  if (!isPlainObject(body)) throw new HttpError(400, 'VALIDATION_ERROR', 'Dữ liệu mã giảm giá không hợp lệ.');
  const errors = {};

  const rawCode = body.code !== undefined ? body.code : existingRow?.code;
  const code = cleanText(rawCode ?? '').toUpperCase();
  if (!code) errors.code = 'Vui lòng nhập mã giảm giá.';
  else if (!COUPON_CODE_RE.test(code)) errors.code = 'Mã giảm giá chỉ gồm 3–32 ký tự chữ không dấu, số, gạch ngang hoặc gạch dưới.';

  const description = cleanText(body.description !== undefined ? body.description : (existingRow?.description ?? ''));
  if (description.length > 200) errors.description = 'Mô tả mã giảm giá tối đa 200 ký tự.';

  const type = cleanText(body.type !== undefined ? body.type : (existingRow?.type ?? '')).toLowerCase();
  if (!VALID_COUPON_TYPES.has(type)) errors.type = 'Loại mã giảm giá chỉ nhận: percent, fixed hoặc shipping.';

  const rawValue = body.value !== undefined ? body.value : existingRow?.value;
  let value = null;
  if (type === 'percent') {
    value = toIntInRange(rawValue, 1, 100);
    if (value === null) errors.value = 'Phần trăm giảm phải là số nguyên từ 1 đến 100.';
  } else if (type === 'fixed') {
    value = toIntInRange(rawValue, 1, 100000000);
    if (value === null) errors.value = 'Số tiền giảm cố định phải lớn hơn 0.';
  } else if (type === 'shipping') {
    value = rawValue === undefined || rawValue === null || rawValue === '' ? 0 : toIntInRange(rawValue, 0, 100000000);
    if (value === null) errors.value = 'Giá trị mã miễn phí vận chuyển không hợp lệ.';
  }

  let maxDiscount = existingRow ? (existingRow.max_discount !== null ? Number(existingRow.max_discount) : null) : null;
  if (body.maxDiscount !== undefined) {
    if (body.maxDiscount === null || body.maxDiscount === '') {
      maxDiscount = null;
    } else {
      maxDiscount = toIntInRange(body.maxDiscount, 1, 100000000);
      if (maxDiscount === null) errors.maxDiscount = 'Mức giảm tối đa phải là số nguyên dương.';
    }
  }

  const rawMinOrder = body.minOrder !== undefined ? body.minOrder : (existingRow ? existingRow.min_order : 0);
  const minOrder = rawMinOrder === null || rawMinOrder === '' ? 0 : toIntInRange(rawMinOrder, 0, 100000000);
  if (minOrder === null) errors.minOrder = 'Đơn tối thiểu phải là số nguyên không âm.';

  let usageLimit = existingRow ? (existingRow.usage_limit !== null ? Number(existingRow.usage_limit) : null) : null;
  if (body.usageLimit !== undefined) {
    if (body.usageLimit === null || body.usageLimit === '') {
      usageLimit = null;
    } else {
      usageLimit = toIntInRange(body.usageLimit, 1, 1000000);
      if (usageLimit === null) errors.usageLimit = 'Giới hạn lượt dùng phải là số nguyên dương.';
    }
  }

  const startsAt = cleanText(body.startsAt !== undefined ? body.startsAt : (existingRow ? String(existingRow.starts_at).slice(0, 10) : ''));
  const expiresAt = cleanText(body.expiresAt !== undefined ? body.expiresAt : (existingRow ? String(existingRow.expires_at).slice(0, 10) : ''));
  if (!isValidIsoDate(startsAt)) errors.startsAt = 'Ngày bắt đầu phải có định dạng YYYY-MM-DD hợp lệ.';
  if (!isValidIsoDate(expiresAt)) errors.expiresAt = 'Ngày kết thúc phải có định dạng YYYY-MM-DD hợp lệ.';
  if (!errors.startsAt && !errors.expiresAt && startsAt > expiresAt) {
    errors.expiresAt = 'Ngày kết thúc phải lớn hơn hoặc bằng ngày bắt đầu.';
  }

  assertValid(errors);

  const isActive = body.isActive !== undefined ? Boolean(body.isActive) : (existingRow ? Boolean(existingRow.is_active) : true);
  return { code, description, type, value, maxDiscount, minOrder, usageLimit, startsAt, expiresAt, isActive };
}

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
  const today = toVnDateString();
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

  const today = toVnDateString();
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
  const data = validateCouponPayload(body, null);

  const existing = await queryOne('SELECT id FROM coupons WHERE code = ? LIMIT 1', [data.code]);
  if (existing) throw new HttpError(409, 'DUPLICATE_COUPON', 'Mã giảm giá đã tồn tại.');

  const [result] = await pool.query(
    `INSERT INTO coupons (code, description, type, value, max_discount, min_order, usage_limit, starts_at, expires_at, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.code, data.description, data.type, data.value,
      data.maxDiscount, data.minOrder, data.usageLimit,
      data.startsAt, data.expiresAt, data.isActive ? 1 : 0,
    ],
  );
  const row = await queryOne('SELECT * FROM coupons WHERE id = ? LIMIT 1', [result.insertId]);
  return toDto(row);
}

export async function adminUpdateCoupon(id, body) {
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID mã giảm giá không hợp lệ.');
  const row = await queryOne('SELECT * FROM coupons WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'COUPON_NOT_FOUND', 'Không tìm thấy mã giảm giá.');

  const data = validateCouponPayload(body, row);

  if (data.code !== row.code) {
    const dup = await queryOne('SELECT id FROM coupons WHERE code = ? AND id <> ? LIMIT 1', [data.code, id]);
    if (dup) throw new HttpError(409, 'DUPLICATE_COUPON', 'Mã giảm giá đã tồn tại.');
  }

  await pool.query(
    `UPDATE coupons SET code = ?, description = ?, type = ?, value = ?, max_discount = ?,
       min_order = ?, usage_limit = ?, starts_at = ?, expires_at = ?, is_active = ?, updated_at = NOW()
     WHERE id = ?`,
    [
      data.code, data.description, data.type, data.value,
      data.maxDiscount, data.minOrder, data.usageLimit,
      data.startsAt, data.expiresAt, data.isActive ? 1 : 0, id,
    ],
  );
  const updated = await queryOne('SELECT * FROM coupons WHERE id = ? LIMIT 1', [id]);
  return toDto(updated);
}

export async function adminToggleCoupon(id) {
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID mã giảm giá không hợp lệ.');
  const row = await queryOne('SELECT id, is_active FROM coupons WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'COUPON_NOT_FOUND', 'Không tìm thấy mã giảm giá.');
  await pool.query('UPDATE coupons SET is_active = ?, updated_at = NOW() WHERE id = ?', [row.is_active ? 0 : 1, id]);
  const updated = await queryOne('SELECT * FROM coupons WHERE id = ? LIMIT 1', [id]);
  return toDto(updated);
}

export async function adminDeleteCoupon(id) {
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID mã giảm giá không hợp lệ.');
  const row = await queryOne('SELECT id FROM coupons WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'COUPON_NOT_FOUND', 'Không tìm thấy mã giảm giá.');
  await pool.query('DELETE FROM coupons WHERE id = ?', [id]);
}
