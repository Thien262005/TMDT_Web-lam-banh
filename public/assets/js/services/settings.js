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

export const DEFAULT_BANNER_IMAGE = '/assets/images/banner-uu-dai.jpg';

// Lọc banner đang bật, chưa hết hạn, sắp xếp theo order tăng dần và chuẩn hoá ảnh/link dự phòng
export function selectActiveBanners(banners, now = new Date()) {
  if (!Array.isArray(banners)) return [];
  const nowMs = now instanceof Date ? now.getTime() : Date.now();
  return banners
    .filter((b) => {
      if (!b || typeof b !== 'object') return false;
      if (b.isActive === false || b.is_active === 0 || b.active === false) return false;
      const startRaw = b.startsAt || b.starts_at;
      if (startRaw) {
        const sMs = Date.parse(String(startRaw));
        if (Number.isFinite(sMs) && sMs > nowMs) return false;
      }
      const endRaw = b.expiresAt || b.expires_at || b.endsAt || b.ends_at;
      if (endRaw) {
        const str = String(endRaw).trim();
        const eMs = /^\d{4}-\d{2}-\d{2}$/.test(str) ? Date.parse(`${str}T23:59:59+07:00`) : Date.parse(str);
        if (Number.isFinite(eMs) && eMs < nowMs) return false;
      }
      return true;
    })
    .map((b, idx) => ({
      ...b,
      _idx: idx,
      order: Number.isFinite(Number(b.order ?? b.sortOrder)) ? Number(b.order ?? b.sortOrder) : 999,
      image: String(b.image || '').trim() || DEFAULT_BANNER_IMAGE,
      link: String(b.link || '').trim() || '/banh-kem',
      title: String(b.title || '').trim(),
      subtitle: String(b.subtitle || '').trim(),
    }))
    .sort((a, b) => a.order - b.order || a._idx - b._idx)
    .map(({ _idx, ...rest }) => rest);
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
