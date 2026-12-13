// auditService.js – tra cứu nhật ký hoạt động (GET /api/admin/audit-logs, quyền audit.view). queries.sql mục 10b.
import { query, queryOne } from '../config/db.js';
import { toApiId, parseId } from '../utils/ids.js';
import { clampInt, cleanText, validationError } from '../utils/validate.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(value, label) {
  const text = cleanText(value);
  if (!text) return null;
  const valid = DATE_RE.test(text) && !Number.isNaN(Date.parse(`${text}T00:00:00Z`))
    && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;
  if (!valid) throw validationError(`${label} không hợp lệ (định dạng YYYY-MM-DD).`, { [label]: 'YYYY-MM-DD' });
  return text;
}

const parseDetail = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string') return v;
  try { return JSON.parse(v); } catch (e) { return null; }
};

export async function listAuditLogs(params = {}) {
  const page = clampInt(params.page, 1, 1, 1_000_000);
  const pageSize = clampInt(params.pageSize, 12, 1, 100);
  const dateFrom = parseDate(params.dateFrom, 'dateFrom');
  const dateTo = parseDate(params.dateTo, 'dateTo');
  const action = cleanText(params.action);
  const actorRaw = cleanText(params.actorId);

  const where = [];
  const args = [];
  if (actorRaw) { where.push('a.user_id = ?'); args.push(parseId('u', actorRaw) || 0); } // id lạ -> không khớp dòng nào
  if (action && action !== 'all') { where.push('a.action = ?'); args.push(action); }
  if (dateFrom) { where.push('a.created_at >= ?'); args.push(dateFrom); }
  if (dateTo) { where.push('a.created_at < DATE_ADD(?, INTERVAL 1 DAY)'); args.push(dateTo); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const totalRow = await queryOne(`SELECT COUNT(*) AS n FROM audit_logs a ${clause}`, args);
  const total = Number(totalRow.n);

  const rows = await query(
    `SELECT a.id, a.created_at, a.user_id, u.full_name AS actor_name, u.role AS actor_role,
            a.action, a.target_type, a.target_id, a.detail, a.result, a.ip,
            COALESCE(tu.full_name, tr.name) AS target_label
     FROM audit_logs a
     LEFT JOIN users u ON u.id = a.user_id
     LEFT JOIN users tu ON a.target_type = 'user' AND a.target_id REGEXP '^u[0-9]+$'
                       AND tu.id = CAST(SUBSTRING(a.target_id, 2) AS UNSIGNED)
     LEFT JOIN roles tr ON a.target_type = 'role' AND tr.code = a.target_id
     ${clause}
     ORDER BY a.created_at DESC, a.id DESC
     LIMIT ? OFFSET ?`,
    [...args, pageSize, (page - 1) * pageSize],
  );

  const actorRows = await query(
    `SELECT DISTINCT u.id, u.full_name FROM audit_logs a INNER JOIN users u ON u.id = a.user_id ORDER BY u.full_name, u.id`,
  );

  return {
    items: rows.map((r) => ({
      id: `aud_${r.id}`,
      createdAt: String(r.created_at).replace(' ', 'T'),
      userId: r.user_id ? toApiId('u', r.user_id) : null,
      actorName: r.actor_name || 'Hệ thống',
      actorRole: r.actor_role || 'system',
      action: r.action,
      targetType: r.target_type,
      targetId: r.target_id,
      targetLabel: r.target_label || r.target_id || '',
      detail: parseDetail(r.detail),
      result: r.result,
      ip: r.ip,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    actors: actorRows.map((a) => ({ id: toApiId('u', a.id), name: a.full_name })),
  };
}
