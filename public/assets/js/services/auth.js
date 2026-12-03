// auth.js – đăng nhập, phiên làm việc. Mock: phiên lưu localStorage (khoá tbm_session).
import { USE_MOCK } from '../config.js';
import { http, ApiError, tokenStore } from './http.js';
import { db, wait } from '../mocks/db.js';

const SESSION_KEY = 'tbm_session';

// Bỏ mật khẩu trước khi trả về giao diện
function toPublicUser(user) {
  const copy = Object.assign({}, user);
  delete copy.password;
  return copy;
}

export async function login(email, password) {
  if (!USE_MOCK) {
    const result = await http.post('/auth/login', { email, password });
    tokenStore.set(result.token);
    localStorage.setItem(SESSION_KEY, JSON.stringify(result.user));
    return result.user;
  }
  await wait(400);
  const user = db.getTable('users').find((u) => u.email.toLowerCase() === String(email).trim().toLowerCase());
  if (!user || user.password !== password) throw new ApiError(401, 'Email hoặc mật khẩu không đúng.', 'INVALID_CREDENTIALS');
  if (user.isLocked) throw new ApiError(403, 'Tài khoản đã bị khoá. Vui lòng liên hệ cửa hàng.', 'ACCOUNT_LOCKED');
  const publicUser = toPublicUser(user);
  localStorage.setItem(SESSION_KEY, JSON.stringify(publicUser));
  return publicUser;
}

// Người dùng hiện tại (đọc đồng bộ từ localStorage, dùng cho header và guard)
export function getCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY));
  } catch (error) {
    return null;
  }
}

export async function logout() {
  if (!USE_MOCK) {
    try { await http.post('/auth/logout'); } catch (error) { /* bỏ qua lỗi mạng */ }
    tokenStore.clear();
  }
  localStorage.removeItem(SESSION_KEY);
}

export function isAdmin() {
  const user = getCurrentUser();
  return !!user && user.role === 'admin';
}
