// auth.js – đăng ký, đăng nhập, đăng xuất, quên mật khẩu, hồ sơ và sổ địa chỉ
import { USE_MOCK } from '../config.js';
import { http, ApiError, tokenStore } from './http.js';
import { db, wait, newId } from '../mocks/db.js';
import { recordAuditLog } from './audit.js';

const SESSION_KEY = 'tbm_session';

function toPublicUser(user) {
  const copy = Object.assign({}, user);
  delete copy.password;
  return copy;
}

function saveSession(user) {
  const pub = toPublicUser(user);
  localStorage.setItem(SESSION_KEY, JSON.stringify(pub));
  return pub;
}

export function getCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY));
  } catch (error) {
    return null;
  }
}

// Làm mới thông tin người dùng, quyền, trạng thái khoá, mustChangePassword từ GET /api/auth/me khi !USE_MOCK
let _bootstrapPromise = null;
export async function bootstrapSession({ force = false } = {}) {
  if (USE_MOCK) return getCurrentUser();
  const token = tokenStore.get();
  if (!token) {
    localStorage.removeItem(SESSION_KEY);
    return null;
  }
  if (!force && _bootstrapPromise) return _bootstrapPromise;
  _bootstrapPromise = (async () => {
    try {
      const user = await http.get('/auth/me', undefined, { silentAuth: true, silentForbidden: true, silentNetwork: true });
      if (user && user.id) return saveSession(user);
      return getCurrentUser();
    } catch (error) {
      if (error && (error.status === 401 || error.code === 'ACCOUNT_LOCKED')) {
        tokenStore.clear();
        localStorage.removeItem(SESSION_KEY);
        sessionStorage.removeItem('tbm_impersonate_origin');
        return null;
      }
      return getCurrentUser();
    } finally {
      _bootstrapPromise = null;
    }
  })();
  return _bootstrapPromise;
}

export function isAdmin() {
  const user = getCurrentUser();
  return !!user && user.role !== 'customer';
}

// Kiểm tra đăng nhập khi vào trang cần tài khoản
export function requireAuth() {
  const user = getCurrentUser();
  if (!user) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.replace('/dang-nhap?next=' + next);
    return null;
  }
  return user;
}

export async function login(email, password) {
  if (!USE_MOCK) {
    const result = await http.post('/auth/login', { email, password });
    tokenStore.set(result.token);
    return saveSession(result.user);
  }
  await wait(350);
  const user = db.getTable('users').find((u) => u.email.toLowerCase() === String(email).trim().toLowerCase());
  const isStaffAttempt = Boolean(user && user.role !== 'customer');
  if (!user || user.password !== password) {
    if (isStaffAttempt) {
      recordAuditLog({
        action: 'auth.login_failed',
        targetType: 'user',
        targetId: user.id,
        targetLabel: user.email,
        detail: { reason: 'INVALID_CREDENTIALS' },
        result: 'failed',
        actor: user,
      });
    }
    throw new ApiError(401, 'Email hoặc mật khẩu không đúng.', 'INVALID_CREDENTIALS');
  }
  if (user.isLocked) {
    if (isStaffAttempt) {
      recordAuditLog({
        action: 'auth.login_failed',
        targetType: 'user',
        targetId: user.id,
        targetLabel: user.email,
        detail: { reason: 'ACCOUNT_LOCKED' },
        result: 'failed',
        actor: user,
      });
    }
    throw new ApiError(403, 'Tài khoản đã bị khoá. Vui lòng liên hệ cửa hàng.', 'ACCOUNT_LOCKED');
  }
  const pub = saveSession(user);
  if (isStaffAttempt) {
    recordAuditLog({
      action: 'auth.login_success',
      targetType: 'user',
      targetId: user.id,
      targetLabel: user.email,
      detail: { channel: 'web' },
      result: 'success',
      actor: pub,
    });
  }
  return pub;
}

export async function register({ fullName, email, phone, password }) {
  if (!USE_MOCK) {
    const result = await http.post('/auth/register', { fullName, email, phone, password });
    tokenStore.set(result.token);
    return saveSession(result.user);
  }
  await wait(350);
  const users = db.getTable('users');
  const cleanEmail = String(email).trim().toLowerCase();
  if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    throw new ApiError(409, 'Email này đã được đăng ký trước đó.', 'EMAIL_EXISTS');
  }
  const newUser = {
    id: newId('u_'),
    role: 'customer',
    fullName: String(fullName).trim(),
    email: cleanEmail,
    phone: String(phone).trim(),
    password,
    isLocked: false,
    createdAt: new Date().toISOString().slice(0, 10),
    addresses: [],
  };
  users.push(newUser);
  db.saveTable('users', users);
  return saveSession(newUser);
}

export async function logout() {
  if (!USE_MOCK) {
    try { await http.post('/auth/logout'); } catch (error) { /* bỏ qua lỗi mạng */ }
    tokenStore.clear();
  }
  localStorage.removeItem(SESSION_KEY);
  sessionStorage.removeItem('tbm_impersonate_origin');
}

export async function requestPasswordReset(email) {
  if (!USE_MOCK) return http.post('/auth/forgot-password', { email });
  await wait(300);
  const user = db.getTable('users').find((u) => u.email.toLowerCase() === String(email).trim().toLowerCase());
  if (!user) throw new ApiError(404, 'Không tìm thấy tài khoản với email này.', 'USER_NOT_FOUND');
  return { demoCode: '246810' };
}

export async function resetPassword({ email, code, newPassword }) {
  if (!USE_MOCK) return http.post('/auth/reset-password', { email, code, newPassword });
  await wait(300);
  if (String(code).trim() !== '246810') {
    throw new ApiError(400, 'Mã xác nhận không đúng (mã mô phỏng là 246810).', 'INVALID_OTP');
  }
  const users = db.getTable('users');
  const idx = users.findIndex((u) => u.email.toLowerCase() === String(email).trim().toLowerCase());
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy tài khoản.', 'USER_NOT_FOUND');
  users[idx].password = newPassword;
  db.saveTable('users', users);
  return { ok: true };
}

export async function updateProfile({ fullName, phone }) {
  if (!USE_MOCK) {
    const updated = await http.patch('/auth/me', { fullName, phone });
    return saveSession(updated);
  }
  await wait(250);
  const current = getCurrentUser();
  if (!current) throw new ApiError(401, 'Bạn cần đăng nhập lại.', 'UNAUTHORIZED');
  const users = db.getTable('users');
  const idx = users.findIndex((u) => u.id === current.id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy tài khoản.', 'USER_NOT_FOUND');
  users[idx].fullName = String(fullName).trim();
  users[idx].phone = String(phone).trim();
  db.saveTable('users', users);
  return saveSession(users[idx]);
}

export async function changePassword({ currentPassword, newPassword }) {
  const cleanNew = String(newPassword || '');
  if (cleanNew.length < 8 || !/[A-Za-z]/.test(cleanNew) || !/\d/.test(cleanNew)) {
    throw new ApiError(400, 'Mật khẩu mới phải từ 8 ký tự trở lên, gồm cả chữ và số.', 'WEAK_PASSWORD');
  }
  if (cleanNew === String(currentPassword || '')) {
    throw new ApiError(400, 'Mật khẩu mới không được trùng mật khẩu hiện tại.', 'SAME_PASSWORD');
  }
  if (!USE_MOCK) {
    const res = await http.post('/auth/change-password', { currentPassword, newPassword: cleanNew });
    const cur = getCurrentUser();
    if (cur) saveSession(Object.assign({}, cur, { mustChangePassword: false }));
    return res;
  }
  await wait(250);
  const current = getCurrentUser();
  if (!current) throw new ApiError(401, 'Bạn cần đăng nhập lại.', 'UNAUTHORIZED');
  const users = db.getTable('users');
  const idx = users.findIndex((u) => u.id === current.id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy tài khoản.', 'USER_NOT_FOUND');
  if (users[idx].password !== currentPassword) {
    throw new ApiError(400, 'Mật khẩu hiện tại chưa chính xác.', 'WRONG_PASSWORD');
  }
  const wasForced = Boolean(users[idx].mustChangePassword);
  users[idx].password = cleanNew;
  users[idx].mustChangePassword = false;
  db.saveTable('users', users);
  saveSession(users[idx]);
  if (users[idx].role !== 'customer') {
    recordAuditLog({
      action: 'staff.password_change',
      targetType: 'user',
      targetId: users[idx].id,
      targetLabel: users[idx].email,
      detail: { firstLoginReset: wasForced },
      result: 'success',
      actor: toPublicUser(users[idx]),
    });
  }
  return { ok: true, user: toPublicUser(users[idx]) };
}

export async function saveAddresses(addresses) {
  const current = getCurrentUser();
  if (!current) throw new ApiError(401, 'Bạn cần đăng nhập lại.', 'UNAUTHORIZED');
  if (!USE_MOCK) {
    const updated = await http.put('/auth/addresses', { addresses });
    return saveSession(updated);
  }
  await wait(200);
  const users = db.getTable('users');
  const idx = users.findIndex((u) => u.id === current.id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy tài khoản.', 'USER_NOT_FOUND');
  users[idx].addresses = addresses;
  db.saveTable('users', users);
  return saveSession(users[idx]);
}
