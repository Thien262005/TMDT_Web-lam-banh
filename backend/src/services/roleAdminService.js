// roleAdminService.js – quản lý Vai trò & Ma trận phân quyền (/api/admin/roles*, quyền roles.manage).
// Đồ thị phụ thuộc quyền cha–con đọc từ bảng permission_dependencies (không hard-code).
// Mọi thao tác ghi nhiều bảng chạy trong TRANSACTION; vi phạm phụ thuộc -> ROLLBACK (queries.sql mục 9d).
import { query, queryOne, withTransaction } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { recordAudit } from '../utils/audit.js';
import { cleanText, isPlainObject, validationError } from '../utils/validate.js';

const asBody = (value) => (isPlainObject(value) ? value : {});
const ROLE_CODE_RE = /^[a-z][a-z0-9_]{1,39}$/;
const BADGE_RE = /^badge-[a-z]{2,20}$/;

/* ---------- Đồ thị phụ thuộc quyền ---------- */

export async function loadPermissionGraph(conn) {
  const perms = await query('SELECT perm_key, label FROM permissions ORDER BY sort_order, perm_key', [], conn);
  const deps = await query('SELECT perm_key, requires_perm_key FROM permission_dependencies', [], conn);
  const labels = new Map(perms.map((p) => [p.perm_key, p.label]));
  const parents = new Map(); // con -> Set(cha trực tiếp)
  for (const d of deps) {
    if (!parents.has(d.perm_key)) parents.set(d.perm_key, new Set());
    parents.get(d.perm_key).add(d.requires_perm_key);
  }
  return { labels, parents };
}

// Mọi quyền cha bắt buộc (đệ quy) của một quyền
export function requiredPermissions(graph, key) {
  const result = new Set();
  const stack = [...(graph.parents.get(key) || [])];
  while (stack.length) {
    const cur = stack.pop();
    if (!result.has(cur)) {
      result.add(cur);
      (graph.parents.get(cur) || []).forEach((p) => stack.push(p));
    }
  }
  return [...result];
}

// Mọi quyền con phụ thuộc (đệ quy) vào một quyền cha
export function dependentPermissions(graph, key) {
  const result = new Set();
  const queue = [key];
  while (queue.length) {
    const parent = queue.shift();
    for (const [child, reqs] of graph.parents) {
      if (reqs.has(parent) && !result.has(child)) {
        result.add(child);
        queue.push(child);
      }
    }
  }
  return [...result];
}

// Trả về danh sách vi phạm [{ permKey, permLabel, missing, missingLabels }]
export function findViolations(graph, keys) {
  const set = new Set(keys);
  const violations = [];
  for (const key of set) {
    const missing = requiredPermissions(graph, key).filter((req) => !set.has(req));
    if (missing.length) {
      violations.push({
        permKey: key,
        permLabel: graph.labels.get(key) || key,
        missing,
        missingLabels: missing.map((m) => graph.labels.get(m) || m),
      });
    }
  }
  return violations;
}

// Tính tập quyền mới khi bật/tắt 1 quyền: bật -> tự bật quyền cha; tắt -> tự gỡ quyền con
export function applyToggle(graph, currentKeys, permKey, checked) {
  const next = new Set(currentKeys);
  const addedParents = [];
  const removedChildren = [];
  if (checked) {
    next.add(permKey);
    for (const req of requiredPermissions(graph, permKey)) {
      if (!next.has(req)) { next.add(req); addedParents.push(req); }
    }
  } else {
    next.delete(permKey);
    for (const child of dependentPermissions(graph, permKey)) {
      if (next.has(child)) { next.delete(child); removedChildren.push(child); }
    }
  }
  return { permissions: [...next].sort(), addedParents, removedChildren };
}

function dependencyError(graph, violations) {
  const msg = violations
    .map((v) => `"${v.permLabel}" cần có quyền ${v.missingLabels.map((l) => `"${l}"`).join(', ')}`)
    .join('; ');
  return new HttpError(400, 'INVALID_PERMISSION_DEPENDENCY', `Tổ hợp quyền không hợp lệ: ${msg}.`, { violations });
}

// Chạy truy vấn kiểm tra 9d trên dữ liệu vừa ghi (trong transaction); có vi phạm -> ném lỗi để ROLLBACK
async function assertDependencies(conn, roleCode, graph) {
  const rows = await query(
    `SELECT pd.perm_key AS child_perm, pd.requires_perm_key AS missing_parent_perm
     FROM role_permissions rp
     INNER JOIN permission_dependencies pd ON pd.perm_key = rp.perm_key
     LEFT JOIN role_permissions req ON req.role_code = rp.role_code AND req.perm_key = pd.requires_perm_key
     WHERE rp.role_code = ? AND req.perm_key IS NULL`,
    [roleCode],
    conn,
  );
  if (rows.length === 0) return;
  const saved = (await query('SELECT perm_key FROM role_permissions WHERE role_code = ?', [roleCode], conn)).map((r) => r.perm_key);
  let violations = findViolations(graph, saved);
  if (violations.length === 0) {
    violations = rows.map((r) => ({
      permKey: r.child_perm,
      permLabel: graph.labels.get(r.child_perm) || r.child_perm,
      missing: [r.missing_parent_perm],
      missingLabels: [graph.labels.get(r.missing_parent_perm) || r.missing_parent_perm],
    }));
  }
  throw dependencyError(graph, violations);
}

/* ---------- DTO ---------- */

async function fetchRoles(conn, code = null) {
  const params = [];
  let where = 'WHERE r.is_staff = 1';
  if (code) { where += ' AND r.code = ?'; params.push(code); }
  const rows = await query(
    `SELECT r.code, r.name, r.description, r.badge, r.is_system,
            (SELECT COUNT(*) FROM users u WHERE u.role = r.code) AS user_count
     FROM roles r ${where}
     ORDER BY r.is_system DESC, r.created_at ASC, r.code ASC`,
    params,
    conn,
  );
  if (rows.length === 0) return [];
  const permRows = await query(
    'SELECT role_code, perm_key FROM role_permissions WHERE role_code IN (?) ORDER BY perm_key',
    [rows.map((r) => r.code)],
    conn,
  );
  const byRole = new Map();
  for (const p of permRows) {
    if (!byRole.has(p.role_code)) byRole.set(p.role_code, []);
    byRole.get(p.role_code).push(p.perm_key);
  }
  return rows.map((r) => ({
    code: r.code,
    name: r.name,
    description: r.description,
    badge: r.badge,
    isSystem: Boolean(r.is_system),
    permissions: byRole.get(r.code) || [],
    userCount: Number(r.user_count),
  }));
}

export async function listRoles() {
  return fetchRoles(undefined);
}

/* ---------- Kiểm tra dữ liệu vào ---------- */

const removeAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const slugCode = (s) => removeAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

function parseRoleBody(body, { needCode }) {
  const name = cleanText(body.name);
  if (!name) throw new HttpError(400, 'INVALID_NAME', 'Vui lòng nhập tên vai trò.');
  if (name.length > 80) throw new HttpError(400, 'INVALID_NAME', 'Tên vai trò không được dài quá 80 ký tự.');

  let code = null;
  if (needCode) {
    code = slugCode(body.code || name);
    if (!ROLE_CODE_RE.test(code) || code === 'customer') {
      throw new HttpError(400, 'INVALID_CODE', 'Mã vai trò không hợp lệ (chữ thường, số, gạch dưới; 2–40 ký tự) hoặc trùng vai trò khách hàng.');
    }
  }

  const description = cleanText(body.description);
  if (description.length > 250) throw validationError('Mô tả vai trò không được dài quá 250 ký tự.', { description: 'Tối đa 250 ký tự.' });
  const badge = body.badge === undefined || body.badge === null || body.badge === '' ? null : String(body.badge);
  if (badge !== null && !BADGE_RE.test(badge)) throw validationError('Huy hiệu vai trò không hợp lệ.', { badge: 'Dạng badge-xxx.' });

  const raw = Array.isArray(body.permissions) ? body.permissions : [];
  const permissions = [...new Set(raw.filter((k) => typeof k === 'string').map((k) => k.trim()).filter(Boolean))];
  if (permissions.length === 0) throw new HttpError(400, 'EMPTY_PERMISSIONS', 'Vai trò cần có ít nhất 1 quyền hạn.');
  return { code, name, description, badge, permissions };
}

function assertKnownPermissions(graph, keys) {
  const unknown = keys.filter((k) => !graph.labels.has(k));
  if (unknown.length) throw new HttpError(400, 'INVALID_PERMISSION', 'Có quyền hạn không hợp lệ.', { unknown });
}

async function replacePermissions(conn, roleCode, keys) {
  await conn.query('DELETE FROM role_permissions WHERE role_code = ?', [roleCode]);
  if (keys.length) {
    await conn.query('INSERT INTO role_permissions (role_code, perm_key) VALUES ?', [keys.map((k) => [roleCode, k])]);
  }
}

// Khoá dòng vai trò; 404 nếu không có; vai trò hệ thống (admin/customer) -> 400 SYSTEM_ROLE
async function lockEditableRole(conn, code, systemMessage) {
  const row = ROLE_CODE_RE.test(String(code))
    ? await queryOne('SELECT code, name, is_system FROM roles WHERE code = ? FOR UPDATE', [code], conn)
    : null;
  if (!row) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Không tìm thấy vai trò.');
  if (row.is_system) throw new HttpError(400, 'SYSTEM_ROLE', systemMessage);
  return row;
}

// Chống tự nâng quyền: chỉ Quản trị viên được cấp quyền tuỳ ý; người khác (có roles.manage) chỉ được cấp quyền mà chính họ đang có.
function assertCanGrant(actor, keys) {
  if (actor.role === 'admin') return;
  const held = new Set(actor.permissions || []);
  const denied = keys.filter((k) => !held.has(k));
  if (denied.length) {
    throw new HttpError(403, 'FORBIDDEN', 'Bạn không thể cấp quyền mà chính bạn chưa có.', { reason: 'PERMISSION_NOT_HELD', permissions: denied });
  }
}

/* ---------- Tạo / sửa / bật-tắt quyền / xoá ---------- */

export async function createRole(input, actor, req) {
  const data = parseRoleBody(asBody(input), { needCode: true });
  assertCanGrant(actor, data.permissions);
  let role;
  try {
    role = await withTransaction(async (conn) => {
      const graph = await loadPermissionGraph(conn);
      assertKnownPermissions(graph, data.permissions);
      await conn.query(
        'INSERT INTO roles (code, name, description, badge, is_system, is_staff) VALUES (?, ?, ?, ?, 0, 1)',
        [data.code, data.name, data.description, data.badge || 'badge-gray'],
      );
      await replacePermissions(conn, data.code, data.permissions);
      await assertDependencies(conn, data.code, graph); // thiếu quyền cha -> throw -> ROLLBACK
      return (await fetchRoles(conn, data.code))[0];
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'DUPLICATE_ROLE', `Mã vai trò "${data.code}" đã tồn tại.`);
    throw error;
  }
  await recordAudit({
    userId: actor.id, action: 'role.create', targetType: 'role', targetId: role.code,
    detail: { name: role.name, permissions: role.permissions },
  }, req);
  return role;
}

export async function updateRole(code, input, actor, req) {
  const body = asBody(input);
  let before;
  const role = await withTransaction(async (conn) => {
    const row = await lockEditableRole(conn, code, 'Vai trò hệ thống luôn giữ nguyên quyền và không thể chỉnh sửa.');
    const data = parseRoleBody(body, { needCode: false });
    const graph = await loadPermissionGraph(conn);
    assertKnownPermissions(graph, data.permissions);
    before = (await query('SELECT perm_key FROM role_permissions WHERE role_code = ?', [row.code], conn)).map((r) => r.perm_key);
    assertCanGrant(actor, data.permissions.filter((k) => !before.includes(k)));
    await conn.query(
      'UPDATE roles SET name = ?, description = ?, badge = COALESCE(?, badge) WHERE code = ?',
      [data.name, data.description, data.badge, row.code],
    );
    await replacePermissions(conn, row.code, data.permissions);
    await assertDependencies(conn, row.code, graph);
    return (await fetchRoles(conn, row.code))[0];
  });
  await recordAudit({
    userId: actor.id, action: 'role.update', targetType: 'role', targetId: role.code,
    detail: {
      name: role.name,
      beforeCount: before.length,
      afterCount: role.permissions.length,
      added: role.permissions.filter((k) => !before.includes(k)),
      removed: before.filter((k) => !role.permissions.includes(k)),
    },
  }, req);
  return role;
}

export async function toggleRolePermission(code, input, actor, req) {
  const permKey = typeof asBody(input).permKey === 'string' ? asBody(input).permKey.trim() : '';
  let outcome;
  let enabled;
  await withTransaction(async (conn) => {
    const graph = await loadPermissionGraph(conn);
    if (!permKey || !graph.labels.has(permKey)) throw new HttpError(400, 'INVALID_PERMISSION', 'Quyền không hợp lệ.');
    const row = await lockEditableRole(conn, code, 'Không thể bỏ quyền của vai trò hệ thống (Quản trị viên luôn toàn quyền).');
    const current = (await query('SELECT perm_key FROM role_permissions WHERE role_code = ?', [row.code], conn)).map((r) => r.perm_key);
    enabled = !current.includes(permKey);
    const next = applyToggle(graph, current, permKey, enabled);
    assertCanGrant(actor, [...(enabled ? [permKey] : []), ...next.addedParents]);
    if (next.permissions.length === 0) throw new HttpError(400, 'EMPTY_PERMISSIONS', 'Mỗi vai trò cần giữ tối thiểu 1 quyền hạn.');
    await replacePermissions(conn, row.code, next.permissions);
    await assertDependencies(conn, row.code, graph);
    outcome = { role: (await fetchRoles(conn, row.code))[0], addedParents: next.addedParents, removedChildren: next.removedChildren };
  });
  await recordAudit({
    userId: actor.id, action: 'role.permission_toggle', targetType: 'role', targetId: outcome.role.code,
    detail: { permKey, enabled, addedParents: outcome.addedParents, removedChildren: outcome.removedChildren },
  }, req);
  return outcome;
}

export async function deleteRole(code, actor, req) {
  let row;
  try {
    row = await withTransaction(async (conn) => {
      const target = await lockEditableRole(conn, code, 'Không thể xoá vai trò mặc định của hệ thống.');
      const used = await queryOne('SELECT COUNT(*) AS n FROM users WHERE role = ?', [target.code], conn);
      if (Number(used.n) > 0) {
        throw new HttpError(400, 'ROLE_IN_USE', 'Đang có nhân sự thuộc vai trò này. Hãy chuyển vai trò cho họ trước khi xoá.');
      }
      await conn.query('DELETE FROM roles WHERE code = ? AND is_system = 0', [target.code]); // role_permissions xoá theo CASCADE
      return target;
    });
  } catch (error) {
    if (error.code === 'ER_ROW_IS_REFERENCED_2') { // có người vừa được gán vai trò này (race)
      throw new HttpError(400, 'ROLE_IN_USE', 'Đang có nhân sự thuộc vai trò này. Hãy chuyển vai trò cho họ trước khi xoá.');
    }
    throw error;
  }
  await recordAudit({
    userId: actor.id, action: 'role.delete', targetType: 'role', targetId: row.code, detail: { name: row.name },
  }, req);
  return { ok: true };
}
