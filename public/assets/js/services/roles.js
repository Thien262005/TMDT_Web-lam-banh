// roles.js – dịch vụ phân quyền RBAC: kiểm tra quyền, quản lý vai trò, ma trận quyền và nhân sự nội bộ
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait, newId } from './_mock.js';
import {
  PERMISSION_GROUPS,
  ALL_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  PERMISSION_DEPENDENCIES,
  PERMISSION_LABEL_MAP,
} from '../utils/constants.js';
import { getCurrentUser } from './auth.js';
import { recordAuditLog } from './audit.js';
import { removeAccents, slugify } from '../utils/format.js';

export {
  PERMISSION_GROUPS,
  ALL_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  PERMISSION_DEPENDENCIES,
  PERMISSION_LABEL_MAP,
};

// Lấy tất cả quyền cha bắt buộc (đệ quy) của một quyền
export function getRequiredPermissions(permKey) {
  const result = new Set();
  const stack = [...(PERMISSION_DEPENDENCIES[permKey] || [])];
  while (stack.length) {
    const cur = stack.pop();
    if (!result.has(cur)) {
      result.add(cur);
      (PERMISSION_DEPENDENCIES[cur] || []).forEach((p) => stack.push(p));
    }
  }
  return Array.from(result);
}

// Lấy tất cả quyền con phụ thuộc vào một quyền cha (đệ quy)
export function getDependentPermissions(permKey) {
  const result = new Set();
  const queue = [permKey];
  while (queue.length) {
    const parent = queue.shift();
    Object.entries(PERMISSION_DEPENDENCIES).forEach(([child, reqs]) => {
      if (reqs.includes(parent) && !result.has(child)) {
        result.add(child);
        queue.push(child);
      }
    });
  }
  return Array.from(result);
}

// Kiểm tra tổ hợp quyền có hợp lệ theo đồ thị phụ thuộc không
export function validatePermissionSet(permKeys = []) {
  const set = new Set(permKeys);
  const violations = [];
  set.forEach((key) => {
    const missing = getRequiredPermissions(key).filter((req) => !set.has(req));
    if (missing.length > 0) {
      violations.push({
        permKey: key,
        permLabel: PERMISSION_LABEL_MAP[key] || key,
        missing,
        missingLabels: missing.map((m) => PERMISSION_LABEL_MAP[m] || m),
      });
    }
  });
  return { ok: violations.length === 0, violations };
}

// Tính tập quyền mới khi tick/bỏ tick 1 quyền (tự thêm quyền cha hoặc tự bỏ quyền con)
export function applyPermissionToggle(currentKeys = [], permKey, checked) {
  const next = new Set(currentKeys);
  const addedParents = [];
  const removedChildren = [];
  if (checked) {
    next.add(permKey);
    getRequiredPermissions(permKey).forEach((req) => {
      if (!next.has(req)) {
        next.add(req);
        addedParents.push(req);
      }
    });
  } else {
    next.delete(permKey);
    getDependentPermissions(permKey).forEach((child) => {
      if (next.has(child)) {
        next.delete(child);
        removedChildren.push(child);
      }
    });
  }
  return { permissions: Array.from(next), addedParents, removedChildren };
}

const SESSION_KEY = 'tbm_session';
const IMPERSONATE_KEY = 'tbm_impersonate_origin';

// Bất kỳ vai trò nào khác 'customer' (hoặc user.isStaff từ server) đều là tài khoản nội bộ được vào /admin
export function isStaffRole(role) {
  return Boolean(role && role !== 'customer');
}

export function getRoleByCode(code) {
  if (!code || !USE_MOCK) return null;
  const list = db.getTable('roles');
  return list.find((r) => r.code === code) || null;
}

export function getUserPermissions(user) {
  if (!user || (!user.isStaff && !isStaffRole(user.role))) return [];
  if (user.role === 'admin') return ALL_PERMISSION_KEYS.slice();
  if (!USE_MOCK) {
    return Array.isArray(user.permissions) ? user.permissions : [];
  }
  const role = getRoleByCode(user.role);
  return role && Array.isArray(role.permissions) ? role.permissions : [];
}

export function hasPermission(user, permKey) {
  if (!permKey) return true;
  if (!user || (!user.isStaff && !isStaffRole(user.role))) return false;
  if (user.role === 'admin') return true;
  return getUserPermissions(user).includes(permKey);
}

export function hasAnyPermission(user, permKeys = []) {
  if (!permKeys || permKeys.length === 0) return true;
  return permKeys.some((k) => hasPermission(user, k));
}

export const ADMIN_NAV_GROUPS = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'operations', label: 'Vận hành' },
  { id: 'marketing', label: 'Marketing' },
  { id: 'system', label: 'Hệ thống' },
];

export const ADMIN_NAV = [
  { href: '/admin', label: 'Tổng quan', icon: 'dashboard', group: 'overview', perms: ['dashboard.view'] },
  { href: '/admin/san-pham', label: 'Sản phẩm', icon: 'cake', group: 'operations', perms: ['products.manage'] },
  { href: '/admin/kho-hang', label: 'Kho hàng', icon: 'inventory_2', group: 'operations', perms: ['inventory.view', 'inventory.adjust'] },
  { href: '/admin/danh-muc', label: 'Danh mục', icon: 'category', group: 'operations', perms: ['products.manage'] },
  { href: '/admin/don-hang', label: 'Đơn hàng', icon: 'receipt_long', group: 'operations', perms: ['orders.view', 'orders.update'] },
  { href: '/admin/khach-hang', label: 'Khách hàng', icon: 'group', group: 'operations', perms: ['customers.manage'] },
  { href: '/admin/ma-giam-gia', label: 'Mã giảm giá', icon: 'local_offer', group: 'marketing', perms: ['marketing.manage'] },
  { href: '/admin/banner', label: 'Banner trang chủ', icon: 'view_carousel', group: 'marketing', perms: ['marketing.manage'] },
  { href: '/admin/cai-dat', label: 'Cài đặt', icon: 'settings', group: 'system', perms: ['settings.manage'] },
  { href: '/admin/phan-quyen', label: 'Phân quyền', icon: 'admin_panel_settings', group: 'system', perms: ['roles.manage'] },
  { href: '/admin/nhat-ky', label: 'Nhật ký', icon: 'fact_check', group: 'system', perms: ['audit.view'] },
  { href: '/admin/tro-ly-ai', label: 'Trợ lý AI', icon: 'smart_toy', group: 'system', perms: ['ai.use'] },
];

export function getVisibleAdminNav(user) {
  if (!user || !isStaffRole(user.role)) return [];
  return ADMIN_NAV.filter((item) => hasAnyPermission(user, item.perms));
}

export function canAccessAdminPath(user, pathname) {
  if (!user || !isStaffRole(user.role)) return false;
  const path = String(pathname || '/admin').replace(/\/$/, '') || '/admin';
  if (path === '/admin/doi-mat-khau') return true;
  const nav = ADMIN_NAV.find((item) => (
    item.href === '/admin' ? path === '/admin' : (path === item.href || path.startsWith(item.href + '/'))
  ));
  if (!nav) return true;
  return hasAnyPermission(user, nav.perms);
}

// Kiểm tra quyền ở tầng service (mô phỏng middleware requirePermission của backend)
export function requirePermission(permKey) {
  const user = getCurrentUser();
  if (!user) {
    throw new ApiError(401, 'Vui lòng đăng nhập để tiếp tục.', 'UNAUTHORIZED');
  }
  if (!hasPermission(user, permKey)) {
    throw new ApiError(403, 'Bạn không có quyền thực hiện thao tác này.', 'FORBIDDEN', { required: [permKey] });
  }
  return user;
}

export function requireAnyPermission(permKeys = []) {
  const user = getCurrentUser();
  if (!user) {
    throw new ApiError(401, 'Vui lòng đăng nhập để tiếp tục.', 'UNAUTHORIZED');
  }
  if (!hasAnyPermission(user, permKeys)) {
    throw new ApiError(403, 'Bạn không có quyền thực hiện thao tác này.', 'FORBIDDEN', { required: permKeys });
  }
  return user;
}

// Trả về trang quản trị đầu tiên mà người dùng có quyền truy cập
export function getDefaultAdminPath(user) {
  if (!user || !isStaffRole(user.role)) return '/';
  const hit = ADMIN_NAV.find((c) => hasAnyPermission(user, c.perms));
  return hit ? hit.href : '/admin';
}

/* ---------- Quản lý Vai trò (CRUD) ---------- */

export async function adminListRoles() {
  if (!USE_MOCK) return http.get('/admin/roles');
  requirePermission('roles.manage');
  await wait(100);
  const roles = db.getTable('roles');
  const users = db.getTable('users');
  return roles.map((r) => Object.assign({}, r, {
    userCount: users.filter((u) => u.role === r.code).length,
  }));
}

export async function adminSaveRole(data) {
  if (USE_MOCK) requirePermission('roles.manage');
  const cleanName = String(data.name || '').trim();
  if (!cleanName) throw new ApiError(400, 'Vui lòng nhập tên vai trò.', 'INVALID_NAME');
  const cleanCode = slugify(data.code || cleanName).replace(/-/g, '_');
  if (!cleanCode || cleanCode === 'customer') {
    throw new ApiError(400, 'Mã vai trò không hợp lệ hoặc trùng với vai trò khách hàng.', 'INVALID_CODE');
  }
  const perms = Array.from(new Set((data.permissions || []).filter((k) => ALL_PERMISSION_KEYS.includes(k))));
  if (perms.length === 0) {
    throw new ApiError(400, 'Vai trò cần có ít nhất 1 quyền hạn.', 'EMPTY_PERMISSIONS');
  }
  const depCheck = validatePermissionSet(perms);
  if (!depCheck.ok) {
    const msg = depCheck.violations
      .map((v) => `"${v.permLabel}" cần có quyền ${v.missingLabels.map((l) => `"${l}"`).join(', ')}`)
      .join('; ');
    throw new ApiError(
      400,
      `Tổ hợp quyền không hợp lệ: ${msg}.`,
      'INVALID_PERMISSION_DEPENDENCY',
      { violations: depCheck.violations },
    );
  }

  if (!USE_MOCK) {
    return data.isEdit ? http.put('/admin/roles/' + encodeURIComponent(cleanCode), { name: cleanName, description: data.description, badge: data.badge, permissions: perms }) : http.post('/admin/roles', { code: cleanCode, name: cleanName, description: data.description, badge: data.badge, permissions: perms });
  }
  await wait(120);

  const list = db.getTable('roles');
  const idx = list.findIndex((r) => r.code === (data.originalCode || cleanCode));
  if (data.isEdit) {
    if (idx === -1) throw new ApiError(404, 'Không tìm thấy vai trò.', 'ROLE_NOT_FOUND');
    const prev = list[idx];
    if (prev.code === 'admin') {
      throw new ApiError(400, 'Vai trò Quản trị viên hệ thống luôn giữ toàn quyền.', 'SYSTEM_ROLE');
    }
    list[idx] = Object.assign({}, prev, {
      name: cleanName,
      description: String(data.description || '').trim(),
      badge: data.badge || prev.badge || 'badge-gray',
      permissions: perms,
    });
    db.saveTable('roles', list);
    recordAuditLog({
      action: 'role.update',
      targetType: 'role',
      targetId: list[idx].code,
      targetLabel: list[idx].name,
      detail: { beforeCount: (prev.permissions || []).length, afterCount: perms.length },
    });
    return list[idx];
  }

  if (list.some((r) => r.code === cleanCode)) {
    throw new ApiError(409, `Mã vai trò "${cleanCode}" đã tồn tại.`, 'DUPLICATE_ROLE');
  }
  const created = {
    code: cleanCode,
    name: cleanName,
    description: String(data.description || '').trim(),
    badge: data.badge || 'badge-gray',
    isSystem: false,
    permissions: perms,
  };
  list.push(created);
  db.saveTable('roles', list);
  recordAuditLog({
    action: 'role.create',
    targetType: 'role',
    targetId: created.code,
    targetLabel: created.name,
    detail: { permissions: created.permissions },
  });
  return created;
}

export async function adminToggleRolePermission(roleCode, permKey) {
  if (USE_MOCK) requirePermission('roles.manage');
  if (!ALL_PERMISSION_KEYS.includes(permKey)) {
    throw new ApiError(400, 'Quyền không hợp lệ.', 'INVALID_PERMISSION');
  }
  if (roleCode === 'admin') {
    throw new ApiError(400, 'Không thể bỏ quyền của vai trò Quản trị viên hệ thống.', 'SYSTEM_ROLE');
  }
  if (!USE_MOCK) return http.patch(`/admin/roles/${encodeURIComponent(roleCode)}/permissions`, { permKey });
  await wait(80);
  const list = db.getTable('roles');
  const idx = list.findIndex((r) => r.code === roleCode);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy vai trò.', 'ROLE_NOT_FOUND');
  const current = list[idx].permissions || [];
  const willCheck = !current.includes(permKey);
  const { permissions: nextPerms, addedParents, removedChildren } = applyPermissionToggle(current, permKey, willCheck);
  if (nextPerms.length === 0) {
    throw new ApiError(400, 'Mỗi vai trò cần giữ tối thiểu 1 quyền hạn.', 'EMPTY_PERMISSIONS');
  }
  list[idx].permissions = nextPerms;
  db.saveTable('roles', list);
  recordAuditLog({
    action: 'role.permission_toggle',
    targetType: 'role',
    targetId: list[idx].code,
    targetLabel: list[idx].name,
    detail: { permKey, enabled: willCheck, addedParents, removedChildren },
  });
  return { role: list[idx], addedParents, removedChildren };
}

export async function adminDeleteRole(roleCode) {
  if (!USE_MOCK) return http.delete('/admin/roles/' + encodeURIComponent(roleCode));
  requirePermission('roles.manage');
  await wait(120);
  const list = db.getTable('roles');
  const target = list.find((r) => r.code === roleCode);
  if (!target) throw new ApiError(404, 'Không tìm thấy vai trò.', 'ROLE_NOT_FOUND');
  if (target.isSystem || target.code === 'admin') {
    throw new ApiError(400, 'Không thể xoá vai trò mặc định của hệ thống.', 'SYSTEM_ROLE');
  }
  const inUse = db.getTable('users').some((u) => u.role === roleCode);
  if (inUse) {
    throw new ApiError(400, 'Đang có nhân sự thuộc vai trò này. Hãy chuyển vai trò cho họ trước khi xoá.', 'ROLE_IN_USE');
  }
  db.saveTable('roles', list.filter((r) => r.code !== roleCode));
  recordAuditLog({
    action: 'role.delete',
    targetType: 'role',
    targetId: target.code,
    targetLabel: target.name,
    detail: { deletedCode: target.code },
  });
  return { ok: true };
}

/* ---------- Quản lý Nhân sự nội bộ & Gán vai trò ---------- */

export async function adminListStaff({ q = '', role = 'all', status = 'all' } = {}) {
  if (!USE_MOCK) return http.get('/admin/staff', { q, role, status });
  requirePermission('roles.manage');
  await wait(100);
  const roles = db.getTable('roles');
  const roleMap = Object.fromEntries(roles.map((r) => [r.code, r]));
  let items = db.getTable('users')
    .filter((u) => isStaffRole(u.role))
    .map((u) => {
      const copy = Object.assign({}, u);
      delete copy.password;
      const roleObj = roleMap[u.role];
      copy.roleName = roleObj ? roleObj.name : u.role;
      copy.roleBadge = roleObj ? roleObj.badge : 'badge-gray';
      copy.permissionCount = roleObj ? roleObj.permissions.length : 0;
      return copy;
    });

  if (role && role !== 'all') items = items.filter((u) => u.role === role);
  if (status === 'active') items = items.filter((u) => !u.isLocked);
  if (status === 'locked') items = items.filter((u) => u.isLocked);
  if (q) {
    const kw = removeAccents(q);
    items = items.filter((u) => removeAccents(`${u.fullName} ${u.email} ${u.phone} ${u.roleName}`).includes(kw));
  }
  return items;
}

// Kiểm tra độ mạnh mật khẩu: tối thiểu 8 ký tự, có cả chữ cái và chữ số
export function validateStrongPassword(password) {
  const s = String(password || '');
  if (s.length < 8) return 'Mật khẩu tối thiểu 8 ký tự.';
  if (!/[A-Za-z]/.test(s) || !/\d/.test(s)) return 'Mật khẩu phải gồm cả chữ cái và chữ số.';
  return '';
}

// Sinh mật khẩu tạm ngẫu nhiên 12 ký tự (chữ hoa, chữ thường, số, ký tự đặc biệt)
export function generateTemporaryPassword(length = 12) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%&*?';
  const all = upper + lower + digits + symbols;
  const pickChar = (charset) => {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      return charset[buf[0] % charset.length];
    }
    return charset[Math.floor(Math.random() * charset.length)];
  };
  const chars = [pickChar(upper), pickChar(lower), pickChar(digits), pickChar(symbols)];
  while (chars.length < Math.max(8, length)) chars.push(pickChar(all));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = (typeof crypto !== 'undefined' && crypto.getRandomValues)
      ? crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1)
      : Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

export async function adminCreateStaff({ fullName, email, phone, password, role }) {
  if (USE_MOCK) requirePermission('roles.manage');
  const cleanName = String(fullName || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPhone = String(phone || '').trim();
  if (!cleanName) throw new ApiError(400, 'Vui lòng nhập họ tên nhân sự.', 'INVALID_NAME');
  if (!cleanEmail) throw new ApiError(400, 'Vui lòng nhập email đăng nhập.', 'INVALID_EMAIL');
  const pwErr = validateStrongPassword(password);
  if (pwErr) throw new ApiError(400, pwErr, 'WEAK_PASSWORD');
  if (!isStaffRole(role)) throw new ApiError(400, 'Vui lòng chọn vai trò nội bộ hợp lệ.', 'INVALID_ROLE');

  if (!USE_MOCK) return http.post('/admin/staff', { fullName: cleanName, email: cleanEmail, phone: cleanPhone, password, role });
  await wait(150);

  if (!getRoleByCode(role)) throw new ApiError(400, 'Vai trò không tồn tại.', 'ROLE_NOT_FOUND');
  const users = db.getTable('users');
  if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    throw new ApiError(409, 'Email này đã tồn tại trong hệ thống.', 'EMAIL_EXISTS');
  }
  const created = {
    id: newId('u_'),
    role,
    fullName: cleanName,
    email: cleanEmail,
    phone: cleanPhone,
    password: String(password),
    isLocked: false,
    mustChangePassword: true,
    createdAt: new Date().toISOString().slice(0, 10),
    addresses: [],
  };
  users.push(created);
  db.saveTable('users', users);
  const pub = Object.assign({}, created);
  delete pub.password;
  recordAuditLog({
    action: 'staff.create',
    targetType: 'user',
    targetId: created.id,
    targetLabel: created.fullName,
    detail: { email: created.email, role: created.role, mustChangePassword: true },
  });
  return pub;
}

// Đặt lại mật khẩu tạm mới cho nhân sự (bắt buộc đổi ở lần đăng nhập kế tiếp)
export async function adminResetStaffPassword(userId, newTempPassword = '') {
  if (USE_MOCK) requirePermission('roles.manage');
  const tempPassword = newTempPassword ? String(newTempPassword) : generateTemporaryPassword(12);
  const pwErr = validateStrongPassword(tempPassword);
  if (pwErr) throw new ApiError(400, pwErr, 'WEAK_PASSWORD');
  if (!USE_MOCK) return http.post(`/admin/staff/${encodeURIComponent(userId)}/reset-password`, { password: tempPassword });
  await wait(120);

  const me = getCurrentUser();
  if (me && me.id === userId) {
    throw new ApiError(400, 'Để đổi mật khẩu của chính bạn, hãy dùng trang Đổi mật khẩu.', 'CANNOT_RESET_SELF');
  }
  const users = db.getTable('users');
  const idx = users.findIndex((u) => u.id === userId && isStaffRole(u.role));
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy tài khoản nhân sự.', 'USER_NOT_FOUND');

  users[idx].password = tempPassword;
  users[idx].mustChangePassword = true;
  db.saveTable('users', users);
  const pub = Object.assign({}, users[idx]);
  delete pub.password;
  recordAuditLog({
    action: 'staff.password_reset',
    targetType: 'user',
    targetId: pub.id,
    targetLabel: pub.fullName,
    detail: { email: pub.email, mustChangePassword: true },
  });
  return { user: pub, temporaryPassword: tempPassword };
}

export async function adminAssignUserRole(userId, newRole) {
  if (USE_MOCK) requirePermission('roles.manage');
  if (!isStaffRole(newRole)) throw new ApiError(400, 'Vai trò không hợp lệ.', 'INVALID_ROLE');
  if (!USE_MOCK) return http.patch(`/admin/staff/${encodeURIComponent(userId)}/role`, { role: newRole });
  await wait(100);

  const me = getCurrentUser();
  if (me && me.id === userId) {
    throw new ApiError(400, 'Không thể tự đổi vai trò của chính tài khoản đang đăng nhập.', 'CANNOT_CHANGE_SELF');
  }
  if (!getRoleByCode(newRole)) throw new ApiError(404, 'Không tìm thấy vai trò đích.', 'ROLE_NOT_FOUND');

  const users = db.getTable('users');
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy tài khoản nhân sự.', 'USER_NOT_FOUND');

  if (users[idx].role === 'admin' && newRole !== 'admin') {
    const activeAdmins = users.filter((u) => u.role === 'admin' && !u.isLocked);
    if (activeAdmins.length <= 1) {
      throw new ApiError(400, 'Hệ thống phải còn ít nhất 1 Quản trị viên đang hoạt động.', 'LAST_ADMIN');
    }
  }
  const prevRole = users[idx].role;
  users[idx].role = newRole;
  db.saveTable('users', users);
  const pub = Object.assign({}, users[idx]);
  delete pub.password;
  recordAuditLog({
    action: 'staff.role_change',
    targetType: 'user',
    targetId: pub.id,
    targetLabel: pub.fullName,
    detail: { before: prevRole, after: newRole },
  });
  return pub;
}

export async function adminToggleStaffLock(userId) {
  if (!USE_MOCK) return http.patch(`/admin/staff/${encodeURIComponent(userId)}/toggle-lock`);
  requirePermission('roles.manage');
  await wait(100);

  const me = getCurrentUser();
  if (me && me.id === userId) {
    throw new ApiError(400, 'Không thể tự khoá tài khoản đang đăng nhập.', 'CANNOT_LOCK_SELF');
  }
  const users = db.getTable('users');
  const idx = users.findIndex((u) => u.id === userId);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy nhân sự.', 'USER_NOT_FOUND');

  if (users[idx].role === 'admin' && !users[idx].isLocked) {
    const activeAdmins = users.filter((u) => u.role === 'admin' && !u.isLocked);
    if (activeAdmins.length <= 1) {
      throw new ApiError(400, 'Không thể khoá Quản trị viên cuối cùng của hệ thống.', 'LAST_ADMIN');
    }
  }
  const wasLocked = Boolean(users[idx].isLocked);
  users[idx].isLocked = !wasLocked;
  db.saveTable('users', users);
  const pub = Object.assign({}, users[idx]);
  delete pub.password;
  recordAuditLog({
    action: users[idx].isLocked ? 'staff.lock' : 'staff.unlock',
    targetType: 'user',
    targetId: pub.id,
    targetLabel: pub.fullName,
    detail: { before: wasLocked ? 'locked' : 'active', after: users[idx].isLocked ? 'locked' : 'active' },
  });
  return pub;
}

/* ---------- Chế độ dùng thử vai trò (chỉ dành cho mock demo để kiểm thử ngay) ---------- */

export function getImpersonationOrigin() {
  if (!USE_MOCK) return null;
  try {
    return JSON.parse(sessionStorage.getItem(IMPERSONATE_KEY) || 'null');
  } catch (error) {
    return null;
  }
}

export function previewAsStaff(userId) {
  if (!USE_MOCK) {
    throw new ApiError(400, 'Tính năng dùng thử vai trò chỉ hoạt động ở chế độ dữ liệu mẫu.', 'NOT_AVAILABLE');
  }
  requirePermission('roles.manage');
  const me = getCurrentUser();
  const target = db.getTable('users').find((u) => u.id === userId && isStaffRole(u.role));
  if (!target) throw new ApiError(404, 'Không tìm thấy tài khoản nhân sự.', 'USER_NOT_FOUND');
  if (target.isLocked) throw new ApiError(400, 'Tài khoản này đang bị khoá.', 'ACCOUNT_LOCKED');
  if (!getImpersonationOrigin() && me) {
    sessionStorage.setItem(IMPERSONATE_KEY, JSON.stringify({ id: me.id, fullName: me.fullName, role: me.role }));
  }
  const pub = Object.assign({}, target);
  delete pub.password;
  localStorage.setItem(SESSION_KEY, JSON.stringify(pub));
  return pub;
}

export function exitStaffPreview() {
  const origin = getImpersonationOrigin();
  sessionStorage.removeItem(IMPERSONATE_KEY);
  if (!origin) return null;
  const user = db.getTable('users').find((u) => u.id === origin.id);
  if (!user) return null;
  const pub = Object.assign({}, user);
  delete pub.password;
  localStorage.setItem(SESSION_KEY, JSON.stringify(pub));
  return pub;
}
