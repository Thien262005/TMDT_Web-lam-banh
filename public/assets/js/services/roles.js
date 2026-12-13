// roles.js – dịch vụ phân quyền RBAC: kiểm tra quyền từ server, quản lý vai trò, ma trận quyền và nhân sự nội bộ
import { http, ApiError } from './http.js';
import {
  PERMISSION_GROUPS,
  ALL_PERMISSIONS,
  ALL_PERMISSION_KEYS,
  PERMISSION_DEPENDENCIES,
  PERMISSION_LABEL_MAP,
} from '../utils/constants.js';
import { slugify } from '../utils/format.js';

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

// Bất kỳ vai trò nào khác 'customer' đều là tài khoản nội bộ được vào /admin
export function isStaffRole(role) {
  return Boolean(role && role !== 'customer');
}

export function getUserPermissions(user) {
  if (!user || (!user.isStaff && !isStaffRole(user.role))) return [];
  if (user.role === 'admin') return ALL_PERMISSION_KEYS.slice();
  return Array.isArray(user.permissions) ? user.permissions : [];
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

// Trả về trang quản trị đầu tiên mà người dùng có quyền truy cập
export function getDefaultAdminPath(user) {
  if (!user || !isStaffRole(user.role)) return '/';
  const hit = ADMIN_NAV.find((c) => hasAnyPermission(user, c.perms));
  return hit ? hit.href : '/admin';
}

/* ---------- Quản lý Vai trò (CRUD) ---------- */

export async function adminListRoles() {
  return http.get('/admin/roles');
}

export async function adminSaveRole(data) {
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
  return data.isEdit
    ? http.put('/admin/roles/' + encodeURIComponent(cleanCode), { name: cleanName, description: data.description, badge: data.badge, permissions: perms })
    : http.post('/admin/roles', { code: cleanCode, name: cleanName, description: data.description, badge: data.badge, permissions: perms });
}

export async function adminToggleRolePermission(roleCode, permKey) {
  if (!ALL_PERMISSION_KEYS.includes(permKey)) {
    throw new ApiError(400, 'Quyền không hợp lệ.', 'INVALID_PERMISSION');
  }
  if (roleCode === 'admin') {
    throw new ApiError(400, 'Không thể bỏ quyền của vai trò Quản trị viên hệ thống.', 'SYSTEM_ROLE');
  }
  return http.patch(`/admin/roles/${encodeURIComponent(roleCode)}/permissions`, { permKey });
}

export async function adminDeleteRole(roleCode) {
  return http.delete('/admin/roles/' + encodeURIComponent(roleCode));
}

/* ---------- Quản lý Nhân sự nội bộ & Gán vai trò ---------- */

export async function adminListStaff({ q = '', role = 'all', status = 'all' } = {}) {
  return http.get('/admin/staff', { q, role, status });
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
  const cleanName = String(fullName || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPhone = String(phone || '').trim();
  if (!cleanName) throw new ApiError(400, 'Vui lòng nhập họ tên nhân sự.', 'INVALID_NAME');
  if (!cleanEmail) throw new ApiError(400, 'Vui lòng nhập email đăng nhập.', 'INVALID_EMAIL');
  const pwErr = validateStrongPassword(password);
  if (pwErr) throw new ApiError(400, pwErr, 'WEAK_PASSWORD');
  if (!isStaffRole(role)) throw new ApiError(400, 'Vui lòng chọn vai trò nội bộ hợp lệ.', 'INVALID_ROLE');
  return http.post('/admin/staff', { fullName: cleanName, email: cleanEmail, phone: cleanPhone, password, role });
}

// Đặt lại mật khẩu tạm mới cho nhân sự (bắt buộc đổi ở lần đăng nhập kế tiếp)
export async function adminResetStaffPassword(userId, newTempPassword = '') {
  const tempPassword = newTempPassword ? String(newTempPassword) : generateTemporaryPassword(12);
  const pwErr = validateStrongPassword(tempPassword);
  if (pwErr) throw new ApiError(400, pwErr, 'WEAK_PASSWORD');
  return http.post(`/admin/staff/${encodeURIComponent(userId)}/reset-password`, { password: tempPassword });
}

export async function adminAssignUserRole(userId, newRole) {
  if (!isStaffRole(newRole)) throw new ApiError(400, 'Vai trò không hợp lệ.', 'INVALID_ROLE');
  return http.patch(`/admin/staff/${encodeURIComponent(userId)}/role`, { role: newRole });
}

export async function adminToggleStaffLock(userId) {
  return http.patch(`/admin/staff/${encodeURIComponent(userId)}/toggle-lock`);
}
