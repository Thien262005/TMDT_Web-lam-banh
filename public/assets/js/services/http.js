// http.js – gọi API thật bằng fetch (chỉ dùng khi USE_MOCK = false)
// Hỗ trợ JSON và FormData, chuẩn hoá mã lỗi backend, xử lý 401/403/lỗi mạng thống nhất.
import { API_URL } from '../config.js';

const TOKEN_KEY = 'tbm_token';
const SESSION_KEY = 'tbm_session';
const PUBLIC_AUTH_PATHS = ['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/reset-password'];

export const tokenStore = {
  get: () => (typeof localStorage !== 'undefined' ? localStorage.getItem(TOKEN_KEY) : null),
  set: (token) => { if (typeof localStorage !== 'undefined') localStorage.setItem(TOKEN_KEY, token); },
  clear: () => { if (typeof localStorage !== 'undefined') localStorage.removeItem(TOKEN_KEY); },
};

// Lỗi API thống nhất cho cả mock và real: { status, code, message, details }
export class ApiError extends Error {
  constructor(status, message, code = 'ERROR', details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function normalizeErrorCode(status, rawCode) {
  if (rawCode) {
    const c = String(rawCode).toUpperCase();
    if (c === 'VALIDATION_ERROR') return 'VALIDATION';
    return c;
  }
  if (status === 400 || status === 422) return 'VALIDATION';
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 404) return 'NOT_FOUND';
  if (status === 409) return 'CONFLICT';
  if (status === 429) return 'TOO_MANY_REQUESTS';
  if (status >= 500) return 'SERVER_ERROR';
  return 'ERROR';
}

function isBrowser() {
  return typeof window !== 'undefined' && typeof document !== 'undefined' && Boolean(window.location);
}

function clearLocalSession() {
  tokenStore.clear();
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(SESSION_KEY);
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem('tbm_impersonate_origin');
  } catch (e) { /* bỏ qua */ }
}

function renderForbiddenView(message) {
  if (!isBrowser()) return;
  const main = document.querySelector('#main');
  if (!main || main.querySelector('[data-forbidden-page="403"]')) return;
  const box = document.createElement('div');
  box.className = 'card state-box';
  box.style.marginTop = '1rem';
  box.setAttribute('data-forbidden-page', '403');
  const iconEl = document.createElement('span');
  iconEl.className = 'material-symbols-outlined';
  iconEl.setAttribute('aria-hidden', 'true');
  iconEl.textContent = 'lock';
  const badge = document.createElement('span');
  badge.className = 'badge badge-red';
  badge.style.marginBottom = '.25rem';
  badge.textContent = 'Lỗi 403';
  const h1 = document.createElement('h1');
  h1.style.cssText = 'font-size:1.5rem;margin:.25rem 0 0';
  h1.textContent = 'Không có quyền truy cập';
  const p = document.createElement('p');
  p.className = 'muted';
  p.style.cssText = 'max-width:30rem;margin:.25rem 0 1rem';
  p.textContent = message || 'Tài khoản của bạn chưa được cấp quyền thực hiện thao tác hoặc xem mục này.';
  const back = document.createElement('a');
  back.className = 'btn btn-berry';
  back.href = window.location.pathname.startsWith('/admin') ? '/admin' : '/';
  back.textContent = 'Quay về trang chính';
  box.append(iconEl, badge, h1, p, back);
  main.replaceChildren(box);
}

async function notifyNetworkError(retryFn) {
  if (!isBrowser()) return;
  try {
    const { showToast } = await import('../components/toast.js');
    showToast('Không thể kết nối máy chủ. Vui lòng kiểm tra mạng.', 'error', {
      actionLabel: 'Thử lại',
      onAction: retryFn,
    });
  } catch (e) { /* bỏ qua */ }
}

async function request(method, path, { params, body, silentAuth = false, silentForbidden = false, silentNetwork = false } = {}) {
  let url = API_URL + path;
  if (params) {
    const query = new URLSearchParams();
    Object.keys(params).forEach((key) => {
      if (params[key] !== undefined && params[key] !== null && params[key] !== '') query.set(key, params[key]);
    });
    const text = query.toString();
    if (text) url += '?' + text;
  }

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers = {};
  if (!isFormData) headers['Content-Type'] = 'application/json';
  const token = tokenStore.get();
  if (token) headers.Authorization = 'Bearer ' + token;

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : (isFormData ? body : JSON.stringify(body)),
    });
  } catch (error) {
    if (!silentNetwork && isBrowser()) {
      notifyNetworkError(() => window.location.reload());
    }
    throw new ApiError(0, 'Không thể kết nối máy chủ.', 'NETWORK_ERROR');
  }

  if (response.status === 204) return null;
  let data = null;
  try {
    data = await response.json();
  } catch (error) {
    data = null;
  }

  if (!response.ok) {
    const code = normalizeErrorCode(response.status, data && data.code);
    const message = (data && data.message) || 'Đã có lỗi xảy ra.';
    const isPublicAuth = PUBLIC_AUTH_PATHS.some((p) => path.startsWith(p));

    if (response.status === 401 && !silentAuth && !isPublicAuth) {
      clearLocalSession();
      if (isBrowser() && !window.location.pathname.startsWith('/dang-nhap')) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.replace('/dang-nhap?next=' + next);
      }
    } else if (response.status === 403 && code === 'PASSWORD_CHANGE_REQUIRED') {
      if (isBrowser() && !window.location.pathname.startsWith('/admin/doi-mat-khau')) {
        window.location.replace('/admin/doi-mat-khau');
      }
    } else if (response.status === 403 && code === 'ACCOUNT_LOCKED' && !silentAuth && !isPublicAuth) {
      clearLocalSession();
      if (isBrowser()) {
        sessionStorage.setItem('tbm_flash_error', message);
        window.location.replace('/dang-nhap');
      }
    } else if (response.status === 403 && method === 'GET' && !silentForbidden && isBrowser() && window.location.pathname.startsWith('/admin')) {
      renderForbiddenView(message);
    }

    throw new ApiError(response.status, message, code, data && data.details);
  }
  return data;
}

export const http = {
  get: (path, params, opts) => request('GET', path, { params, ...(opts || {}) }),
  post: (path, body, opts) => request('POST', path, { body, ...(opts || {}) }),
  put: (path, body, opts) => request('PUT', path, { body, ...(opts || {}) }),
  patch: (path, body, opts) => request('PATCH', path, { body, ...(opts || {}) }),
  delete: (path, opts) => request('DELETE', path, opts || {}),
  upload: (path, formData, opts) => request('POST', path, { body: formData, ...(opts || {}) }),
};
