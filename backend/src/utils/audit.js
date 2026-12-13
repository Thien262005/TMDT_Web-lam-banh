// audit.js – ghi nhật ký hoạt động (bảng audit_logs) cho các thao tác nhạy cảm.
// Quy tắc bảo mật (api-contract): `detail` KHÔNG BAO GIỜ chứa password/token/secret/hash/otp.
// Hàm tự lọc đệ quy các khoá nhạy cảm; lỗi ghi log không bao giờ làm hỏng request chính.
import { pool } from '../config/db.js';

const SENSITIVE_KEY = /pass|token|secret|hash|otp|authorization|cookie/i;

export function sanitizeDetail(value, depth = 0) {
  if (value === null || value === undefined) return value ?? null;
  if (depth > 5) return '[ẩn]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => sanitizeDetail(v, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (SENSITIVE_KEY.test(key)) continue;
      out[key] = sanitizeDetail(val, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string') return value.slice(0, 500);
  return value;
}

export function clientIp(req) {
  const raw = (req && req.ip) || '';
  return raw.replace(/^::ffff:/, '').slice(0, 45) || null;
}

/**
 * @param {object} entry { userId, action, targetType, targetId, detail, result }
 * @param {object} req   Express request (để lấy IP); có thể bỏ trống
 */
export async function recordAudit(entry, req = null, conn = pool) {
  try {
    const detail = entry.detail === undefined || entry.detail === null ? null : JSON.stringify(sanitizeDetail(entry.detail));
    await conn.query(
      'INSERT INTO audit_logs (user_id, action, target_type, target_id, detail, result, ip) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        entry.userId ?? null,
        entry.action,
        entry.targetType,
        entry.targetId === undefined || entry.targetId === null ? null : String(entry.targetId).slice(0, 64),
        detail,
        entry.result === 'failed' ? 'failed' : 'success',
        clientIp(req),
      ],
    );
  } catch (error) {
    console.error('[audit] không ghi được nhật ký:', error.message);
  }
}
