// staffAdminService.js – quản lý Nhân sự nội bộ (/api/admin/staff*, quyền roles.manage).
// Đổi vai trò / khoá tài khoản chạy trong TRANSACTION + SELECT ... FOR UPDATE (queries.sql mục 9g)
// để chặn tự đổi/khoá chính mình và bảo vệ Quản trị viên hoạt động cuối cùng.
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId, parseId } from '../utils/ids.js';
import { recordAudit } from '../utils/audit.js';
import {
  assertValid, cleanText, isPlainObject, normalizePhone, passwordProblem, validateEmail, validateName, validatePhone,
} from '../utils/validate.js';

const asBody = (value) => (isPlainObject(value) ? value : {});
// Chỉ Quản trị viên mới được tạo / gán vai trò admin hoặc tác động (đổi vai trò, khoá, đặt lại mật khẩu) lên tài khoản admin.
// Chặn người chỉ có `roles.manage` tự nâng quyền hoặc chiếm tài khoản admin.
function assertAdminOnly(actor, allowed = actor.role === 'admin') {
  if (!allowed) {
    throw new HttpError(403, 'FORBIDDEN', 'Chỉ Quản trị viên mới được thao tác với vai trò hoặc tài khoản Quản trị viên.', { reason: 'ADMIN_ONLY' });
  }
}
const USER_NOT_FOUND = () => new HttpError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản nhân sự.');

const STAFF_SELECT = `
  SELECT u.id, u.full_name, u.email, u.phone, u.role, u.status, u.must_change_password, u.created_at,
         r.name AS role_name, r.badge AS role_badge,
         (SELECT COUNT(*) FROM role_permissions rp WHERE rp.role_code = u.role) AS permission_count
  FROM users u
  INNER JOIN roles r ON r.code = u.role AND r.is_staff = 1`;

export function toStaffDto(row) {
  return {
    id: toApiId('u', row.id),
    role: row.role,
    roleName: row.role_name,
    roleBadge: row.role_badge,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    isLocked: row.status === 'locked',
    mustChangePassword: Boolean(row.must_change_password),
    isStaff: true,
    permissionCount: Number(row.permission_count),
    createdAt: String(row.created_at).slice(0, 10),
  };
}

const findStaffRow = (id, conn) => queryOne(`${STAFF_SELECT} WHERE u.id = ? LIMIT 1`, [id], conn);

// Khoá dòng nhân sự đích; 404 nếu không phải nhân sự nội bộ
async function lockStaff(conn, id) {
  const locked = await queryOne('SELECT id FROM users WHERE id = ? FOR UPDATE', [id], conn);
  if (!locked) throw USER_NOT_FOUND();
  const row = await queryOne(
    `SELECT u.id, u.role, u.status FROM users u INNER JOIN roles r ON r.code = u.role AND r.is_staff = 1
     WHERE u.id = ?`,
    [id],
    conn,
  );
  if (!row) throw USER_NOT_FOUND();
  return row;
}

// Khoá tập Quản trị viên đang hoạt động (queries.sql 9g) và trả về số lượng
async function lockActiveAdmins(conn) {
  const rows = await query("SELECT id FROM users WHERE role = 'admin' AND status = 'active' FOR UPDATE", [], conn);
  return rows.length;
}

const escapeLike = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

export async function listStaff(params = {}) {
  const where = [];
  const args = [];
  const role = cleanText(params.role);
  if (role && role !== 'all') { where.push('u.role = ?'); args.push(role); }
  const status = cleanText(params.status);
  if (status === 'active' || status === 'locked') { where.push('u.status = ?'); args.push(status); }
  const q = cleanText(params.q).slice(0, 100);
  if (q) {
    const like = `%${escapeLike(q)}%`;
    where.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ? OR r.name LIKE ?)');
    args.push(like, like, like, like);
  }
  const rows = await query(`${STAFF_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY u.id ASC`, args);
  return rows.map(toStaffDto);
}

/* ---------- Mật khẩu ---------- */

const hashPassword = (plain) => bcrypt.hash(plain, env.bcryptRounds);

// Mật khẩu tạm ngẫu nhiên (crypto): luôn có chữ hoa, chữ thường, số và ký tự đặc biệt; bỏ ký tự dễ nhầm (0/O, 1/l/I)
export function generateTemporaryPassword(length = 12) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const pick = (set) => set[crypto.randomInt(set.length)];
  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < Math.max(8, length)) chars.push(pick(upper + lower + digits + symbols));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

function assertStrongPassword(value) {
  const problem = passwordProblem(value);
  if (problem) throw new HttpError(400, 'WEAK_PASSWORD', problem);
}

/* ---------- Tạo nhân sự ---------- */

export async function createStaff(input, actor, req) {
  const body = asBody(input);
  const email = cleanText(body.email).toLowerCase();
  const phone = normalizePhone(body.phone);
  assertValid({
    fullName: validateName(body.fullName),
    email: validateEmail(email),
    phone: phone ? validatePhone(phone) : '', // số điện thoại không bắt buộc với nhân sự (cột DB cho phép rỗng)
  });
  assertStrongPassword(body.password);

  const roleCode = typeof body.role === 'string' ? cleanText(body.role) : '';
  if (!roleCode || roleCode === 'customer') throw new HttpError(400, 'INVALID_ROLE', 'Vui lòng chọn vai trò nội bộ hợp lệ.');
  const role = await queryOne('SELECT code, is_staff FROM roles WHERE code = ?', [roleCode]);
  if (!role) throw new HttpError(400, 'ROLE_NOT_FOUND', 'Vai trò không tồn tại.');
  if (!role.is_staff) throw new HttpError(400, 'INVALID_ROLE', 'Vui lòng chọn vai trò nội bộ hợp lệ.');
  assertAdminOnly(actor, role.code !== 'admin' || actor.role === 'admin');

  const taken = await queryOne('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  if (taken) throw new HttpError(409, 'EMAIL_EXISTS', 'Email này đã tồn tại trong hệ thống.');

  const passwordHash = await hashPassword(String(body.password));
  let insertId;
  try {
    const [result] = await pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role, status, must_change_password)
       VALUES (?, ?, ?, ?, ?, 'active', 1)`,
      [cleanText(body.fullName), email, phone, passwordHash, role.code],
    );
    insertId = result.insertId;
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'EMAIL_EXISTS', 'Email này đã tồn tại trong hệ thống.');
    throw error;
  }
  const dto = toStaffDto(await findStaffRow(insertId));
  await recordAudit({
    userId: actor.id, action: 'staff.create', targetType: 'user', targetId: dto.id,
    detail: { name: dto.fullName, email: dto.email, role: dto.role, mustChange: true },
  }, req);
  return dto;
}

/* ---------- Đặt lại mật khẩu tạm ---------- */

export async function resetStaffPassword(rawId, input, actor, req) {
  const id = parseId('u', rawId);
  if (!id) throw USER_NOT_FOUND();
  if (id === actor.id) {
    throw new HttpError(400, 'CANNOT_RESET_SELF', 'Để đổi mật khẩu của chính bạn, hãy dùng trang Đổi mật khẩu.');
  }
  const given = asBody(input).password;
  const temporaryPassword = typeof given === 'string' && given !== '' ? given : generateTemporaryPassword(12);
  assertStrongPassword(temporaryPassword);
  const passwordHash = await hashPassword(temporaryPassword);

  const dto = await withTransaction(async (conn) => {
    const target = await lockStaff(conn, id);
    assertAdminOnly(actor, target.role !== 'admin' || actor.role === 'admin');
    await conn.query('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?', [passwordHash, id]);
    await conn.query('DELETE FROM password_reset_tokens WHERE user_id = ?', [id]); // vô hiệu mã OTP đang chờ
    return toStaffDto(await findStaffRow(id, conn));
  });
  await recordAudit({
    userId: actor.id, action: 'staff.password_reset', targetType: 'user', targetId: dto.id,
    detail: { name: dto.fullName, email: dto.email, mustChange: true }, // KHÔNG ghi mật khẩu
  }, req);
  return { user: dto, temporaryPassword };
}

/* ---------- Đổi vai trò ---------- */

export async function changeStaffRole(rawId, input, actor, req) {
  const newRole = typeof asBody(input).role === 'string' ? cleanText(asBody(input).role) : '';
  if (!newRole || newRole === 'customer') throw new HttpError(400, 'INVALID_ROLE', 'Vai trò không hợp lệ.');
  const id = parseId('u', rawId);
  if (id && id === actor.id) {
    throw new HttpError(400, 'CANNOT_CHANGE_SELF', 'Không thể tự đổi vai trò của chính tài khoản đang đăng nhập.');
  }
  if (!id) throw USER_NOT_FOUND();
  assertAdminOnly(actor, newRole !== 'admin' || actor.role === 'admin');

  let previous;
  const dto = await withTransaction(async (conn) => {
    const activeAdmins = await lockActiveAdmins(conn);
    const role = await queryOne('SELECT code, is_staff FROM roles WHERE code = ?', [newRole], conn);
    if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Không tìm thấy vai trò đích.');
    if (!role.is_staff) throw new HttpError(400, 'INVALID_ROLE', 'Vai trò không hợp lệ.');
    const target = await lockStaff(conn, id);
    previous = target.role;
    assertAdminOnly(actor, target.role !== 'admin' || actor.role === 'admin');
    if (target.role === 'admin' && newRole !== 'admin' && target.status === 'active' && activeAdmins <= 1) {
      throw new HttpError(400, 'LAST_ADMIN', 'Hệ thống phải còn ít nhất 1 Quản trị viên đang hoạt động.');
    }
    await conn.query('UPDATE users SET role = ? WHERE id = ? AND id <> ?', [newRole, id, actor.id]);
    return toStaffDto(await findStaffRow(id, conn));
  });
  if (previous !== newRole) {
    await recordAudit({
      userId: actor.id, action: 'staff.role_change', targetType: 'user', targetId: dto.id,
      detail: { name: dto.fullName, before: previous, after: newRole },
    }, req);
  }
  return dto;
}

/* ---------- Khoá / mở khoá ---------- */

export async function toggleStaffLock(rawId, actor, req) {
  const id = parseId('u', rawId);
  if (id && id === actor.id) throw new HttpError(400, 'CANNOT_LOCK_SELF', 'Không thể tự khoá tài khoản đang đăng nhập.');
  if (!id) throw USER_NOT_FOUND();

  let wasLocked;
  const dto = await withTransaction(async (conn) => {
    const activeAdmins = await lockActiveAdmins(conn);
    const target = await lockStaff(conn, id);
    assertAdminOnly(actor, target.role !== 'admin' || actor.role === 'admin');
    wasLocked = target.status === 'locked';
    if (!wasLocked && target.role === 'admin' && activeAdmins <= 1) {
      throw new HttpError(400, 'LAST_ADMIN', 'Không thể khoá Quản trị viên cuối cùng của hệ thống.');
    }
    await conn.query('UPDATE users SET status = ? WHERE id = ? AND id <> ?', [wasLocked ? 'active' : 'locked', id, actor.id]);
    return toStaffDto(await findStaffRow(id, conn));
  });
  await recordAudit({
    userId: actor.id, action: wasLocked ? 'staff.unlock' : 'staff.lock', targetType: 'user', targetId: dto.id,
    detail: { name: dto.fullName, before: wasLocked ? 'locked' : 'active', after: wasLocked ? 'active' : 'locked' },
  }, req);
  return dto;
}
