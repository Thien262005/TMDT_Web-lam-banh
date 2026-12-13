// audit.js – tra cứu nhật ký hoạt động nhạy cảm từ backend (backend tự ghi mọi thao tác nhạy cảm)
import { http } from './http.js';
import { AUDIT_ACTIONS } from '../utils/constants.js';

export { AUDIT_ACTIONS };

const SENSITIVE_KEY_RE = /pass|secret|token|hash|otp|authorization|cookie/i;

// Loại bỏ đệ quy mọi trường nhạy cảm khi hiển thị chi tiết nhật ký
export function sanitizeAuditDetail(value) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.slice(0, 20).map(sanitizeAuditDetail);
  if (typeof value === 'object') {
    const out = {};
    Object.entries(value).forEach(([k, v]) => {
      if (SENSITIVE_KEY_RE.test(k)) return;
      out[k] = sanitizeAuditDetail(v);
    });
    return out;
  }
  if (typeof value === 'string') return value.slice(0, 200);
  return value;
}

// Tra cứu nhật ký hoạt động (chỉ dành cho người có quyền audit.view)
export async function adminListAuditLogs({ actorId = '', action = 'all', dateFrom = '', dateTo = '', page = 1, pageSize = 12 } = {}) {
  return http.get('/admin/audit-logs', { actorId, action, dateFrom, dateTo, page, pageSize });
}
