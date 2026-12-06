// audit.js – ghi nhận và tra cứu nhật ký hoạt động nhạy cảm (không bao giờ lưu mật khẩu hay dữ liệu bí mật)
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait, newId } from '../mocks/db.js';
import { AUDIT_ACTIONS } from '../mocks/audit.js';
import { getCurrentUser } from './auth.js';
import { hasPermission } from './roles.js';

export { AUDIT_ACTIONS };

const SENSITIVE_KEY_RE = /pass|secret|token|hash|otp|authorization|cookie/i;

// Loại bỏ đệ quy mọi trường nhạy cảm trước khi lưu nhật ký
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

// Ghi 1 dòng nhật ký vào mock DB (chỉ chạy ở nhánh mock; backend tự ghi khi gọi API thật)
export function recordAuditLog({
  action,
  targetType = 'system',
  targetId = null,
  targetLabel = '',
  detail = null,
  result = 'success',
  actor = null,
} = {}) {
  if (!USE_MOCK || !action) return null;
  const user = actor || getCurrentUser();
  const entry = {
    id: newId('aud_'),
    createdAt: new Date().toISOString(),
    userId: user ? user.id : null,
    actorName: user ? user.fullName : 'Hệ thống',
    actorRole: user ? user.role : 'system',
    action: String(action),
    targetType: String(targetType),
    targetId: targetId !== null && targetId !== undefined ? String(targetId) : null,
    targetLabel: String(targetLabel || targetId || ''),
    detail: sanitizeAuditDetail(detail),
    result: result === 'failed' ? 'failed' : 'success',
    ip: '127.0.0.1',
  };
  const logs = db.getTable('auditLogs');
  logs.unshift(entry);
  db.saveTable('auditLogs', logs.slice(0, 500));
  return entry;
}

// Tra cứu nhật ký hoạt động (chỉ dành cho người có quyền audit.view)
export async function adminListAuditLogs({ actorId = '', action = 'all', dateFrom = '', dateTo = '', page = 1, pageSize = 12 } = {}) {
  if (!USE_MOCK) return http.get('/admin/audit-logs', { actorId, action, dateFrom, dateTo, page, pageSize });
  const me = getCurrentUser();
  if (!me) throw new ApiError(401, 'Vui lòng đăng nhập.', 'UNAUTHORIZED');
  if (!hasPermission(me, 'audit.view')) {
    throw new ApiError(403, 'Bạn không có quyền xem nhật ký hoạt động.', 'FORBIDDEN', { required: 'audit.view' });
  }
  await wait(100);
  let logs = db.getTable('auditLogs').sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  // Tập danh sách người thực hiện cho dropdown lọc
  const actorMap = new Map();
  logs.forEach((l) => {
    if (l.userId && !actorMap.has(l.userId)) actorMap.set(l.userId, l.actorName || l.userId);
  });
  const actors = Array.from(actorMap.entries()).map(([id, name]) => ({ id, name }));

  if (actorId) logs = logs.filter((l) => l.userId === actorId);
  if (action && action !== 'all') logs = logs.filter((l) => l.action === action);
  if (dateFrom) logs = logs.filter((l) => l.createdAt.slice(0, 10) >= dateFrom);
  if (dateTo) logs = logs.filter((l) => l.createdAt.slice(0, 10) <= dateTo);

  const total = logs.length;
  const p = Number(page) || 1;
  const ps = Number(pageSize) || 12;
  const start = (p - 1) * ps;
  return {
    items: logs.slice(start, start + ps),
    total,
    page: p,
    pageSize: ps,
    totalPages: Math.max(1, Math.ceil(total / ps)),
    actors,
  };
}
