// auth.js – đăng ký, đăng nhập, đăng xuất, quên mật khẩu, hồ sơ và sổ địa chỉ (API thật)
import { http, ApiError, tokenStore } from './http.js';
import { clearLegacyAndUserChatCache } from './chat.js';
import { mergeGuestCartToUser, onCartAuthChanged } from './cart.js';

const SESSION_KEY = 'tbm_session';

function notifyAuthChanged(user) {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('auth:changed', { detail: { user: user || null } }));
    }
  } catch { /* bỏ qua môi trường không có DOM */ }
}

function toPublicUser(user) {
  const copy = Object.assign({}, user);
  delete copy.password;
  return copy;
}

function saveSession(user, { mergeGuestCart = false } = {}) {
  const prev = getCurrentUser();
  const pub = toPublicUser(user);
  if (prev && prev.id && pub && pub.id && String(prev.id) !== String(pub.id)) {
    clearLegacyAndUserChatCache(prev.id);
  } else {
    clearLegacyAndUserChatCache(null);
  }
  localStorage.setItem(SESSION_KEY, JSON.stringify(pub));
  if (mergeGuestCart && pub && pub.id) {
    mergeGuestCartToUser(pub.id);
  } else if (!prev || !pub || String(prev.id || '') !== String(pub.id || '')) {
    onCartAuthChanged();
  }
  if (!prev || !pub || String(prev.id || '') !== String(pub.id || '')) {
    notifyAuthChanged(pub);
  }
  return pub;
}

export function getCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY));
  } catch (error) {
    return null;
  }
}

// Làm mới thông tin người dùng, quyền, trạng thái khoá, mustChangePassword từ GET /api/auth/me
let _bootstrapPromise = null;
export async function bootstrapSession({ force = false } = {}) {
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
        const prev = getCurrentUser();
        tokenStore.clear();
        localStorage.removeItem(SESSION_KEY);
        clearLegacyAndUserChatCache(prev?.id);
        onCartAuthChanged();
        notifyAuthChanged(null);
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
  const result = await http.post('/auth/login', { email, password });
  tokenStore.set(result.token);
  return saveSession(result.user, { mergeGuestCart: true });
}

export async function register({ fullName, email, phone, password }) {
  const result = await http.post('/auth/register', { fullName, email, phone, password });
  tokenStore.set(result.token);
  return saveSession(result.user, { mergeGuestCart: true });
}

export async function logout() {
  const prev = getCurrentUser();
  try { await http.post('/auth/logout'); } catch (error) { /* bỏ qua lỗi mạng */ }
  tokenStore.clear();
  localStorage.removeItem(SESSION_KEY);
  clearLegacyAndUserChatCache(prev?.id);
  onCartAuthChanged();
  notifyAuthChanged(null);
}

export async function requestPasswordReset(email) {
  return http.post('/auth/forgot-password', { email });
}

export async function resetPassword({ email, code, newPassword }) {
  return http.post('/auth/reset-password', { email, code, newPassword });
}

export async function updateProfile({ fullName, phone }) {
  const updated = await http.patch('/auth/me', { fullName, phone });
  return saveSession(updated);
}

export async function changePassword({ currentPassword, newPassword }) {
  const cleanNew = String(newPassword || '');
  if (cleanNew.length < 8 || !/[A-Za-z]/.test(cleanNew) || !/\d/.test(cleanNew)) {
    throw new ApiError(400, 'Mật khẩu mới phải từ 8 ký tự trở lên, gồm cả chữ và số.', 'WEAK_PASSWORD');
  }
  if (cleanNew === String(currentPassword || '')) {
    throw new ApiError(400, 'Mật khẩu mới không được trùng mật khẩu hiện tại.', 'SAME_PASSWORD');
  }
  const res = await http.post('/auth/change-password', { currentPassword, newPassword: cleanNew });
  const cur = getCurrentUser();
  if (cur) saveSession(Object.assign({}, cur, { mustChangePassword: false }));
  return res;
}

export async function saveAddresses(addresses) {
  const current = getCurrentUser();
  if (!current) throw new ApiError(401, 'Bạn cần đăng nhập lại.', 'UNAUTHORIZED');
  const updated = await http.put('/auth/addresses', { addresses });
  return saveSession(updated);
}
