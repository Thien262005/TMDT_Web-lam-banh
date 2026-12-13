// settings.js – cài đặt công khai, banner, đánh giá khách hàng và bản tin (API thật)
import { http } from './http.js';

const PUBLIC_SETTINGS_CACHE_KEY = 'tbm_public_settings_cache';
const PUBLIC_SETTINGS_TTL_MS = 60 * 1000;

export function getCachedPublicSettings() {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(PUBLIC_SETTINGS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.data || (Date.now() - Number(parsed.ts || 0)) > PUBLIC_SETTINGS_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function invalidatePublicSettingsCache() {
  if (typeof sessionStorage === 'undefined') return;
  try { sessionStorage.removeItem(PUBLIC_SETTINGS_CACHE_KEY); } catch { /* bỏ qua */ }
}

function writePublicSettingsCache(data) {
  if (typeof sessionStorage === 'undefined' || !data) return;
  try {
    sessionStorage.setItem(PUBLIC_SETTINGS_CACHE_KEY, JSON.stringify({ data, ts: Date.now() }));
  } catch { /* bỏ qua khi storage đầy */ }
}

export async function getPublicSettings({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const cached = getCachedPublicSettings();
    if (cached) return cached;
  }
  const data = await http.get('/settings/public');
  writePublicSettingsCache(data);
  return data;
}

export async function listBanners() {
  return http.get('/banners');
}

export async function listTestimonials() {
  return http.get('/testimonials');
}

export async function subscribeNewsletter(email) {
  return http.post('/newsletter', { email });
}

/* ---------- Quản trị Banner & Cài đặt (Admin) ---------- */
export async function adminListBanners() {
  return http.get('/admin/banners');
}

export async function adminSaveBanner(data) {
  return data.id ? http.put('/admin/banners/' + data.id, data) : http.post('/admin/banners', data);
}

export async function adminToggleBanner(id) {
  return http.patch('/admin/banners/' + id + '/toggle');
}

export async function adminDeleteBanner(id) {
  return http.delete('/admin/banners/' + id);
}

export async function adminGetSettings() {
  return http.get('/admin/settings');
}

export async function adminSaveSettings(data) {
  invalidatePublicSettingsCache();
  return http.put('/admin/settings', data);
}
