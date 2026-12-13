// settings.js – cài đặt công khai, banner, đánh giá khách hàng
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait, newId } from './_mock.js';
import { recordAuditLog } from './audit.js';
import { requirePermission } from './roles.js';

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
  if (!USE_MOCK) {
    const data = await http.get('/settings/public');
    writePublicSettingsCache(data);
    return data;
  }
  await wait(80);
  const s = db.getObject('settings');
  const data = {
    shopName: s.shopName,
    phone: s.phone,
    email: s.email,
    address: s.address,
    openingHours: s.openingHours,
    shipping: s.shipping,
    bank: s.bank,
    maxCustomCakesPerDay: Number(s.maxCustomCakesPerDay) || 10,
    showOutOfStock: s.showOutOfStock !== false,
    seo: s.seo,
  };
  writePublicSettingsCache(data);
  return data;
}

export async function listBanners() {
  if (!USE_MOCK) return http.get('/banners');
  await wait(80);
  return db.getTable('banners').filter((b) => b.isActive).sort((a, b) => a.order - b.order);
}

export async function listTestimonials() {
  if (!USE_MOCK) return http.get('/testimonials');
  await wait(80);
  return db.getTable('testimonials');
}

// Đăng ký nhận bản tin. Mock: lưu danh sách email vào localStorage.
export async function subscribeNewsletter(email) {
  if (!USE_MOCK) return http.post('/newsletter', { email });
  await wait(300);
  const list = JSON.parse(localStorage.getItem('tbm_newsletter') || '[]');
  if (!list.includes(email)) list.push(email);
  localStorage.setItem('tbm_newsletter', JSON.stringify(list));
  return { ok: true };
}

/* ---------- Quản trị Banner & Cài đặt (Admin) ---------- */
export async function adminListBanners() {
  if (!USE_MOCK) return http.get('/admin/banners');
  requirePermission('marketing.manage');
  await wait(100);
  return db.getTable('banners').sort((a, b) => a.order - b.order);
}

export async function adminSaveBanner(data) {
  if (!USE_MOCK) {
    return data.id ? http.put('/admin/banners/' + data.id, data) : http.post('/admin/banners', data);
  }
  requirePermission('marketing.manage');
  await wait(180);
  const list = db.getTable('banners');
  const item = {
    id: data.id || newId('bn_'),
    title: String(data.title || '').trim(),
    subtitle: String(data.subtitle || '').trim(),
    image: data.image || '/assets/images/banner-uu-dai.jpg',
    link: String(data.link || '/banh-kem').trim(),
    order: Number(data.order) || 1,
    isActive: data.isActive !== false,
  };
  if (data.id) {
    const idx = list.findIndex((b) => b.id === data.id);
    if (idx === -1) throw new ApiError(404, 'Không tìm thấy banner.', 'BANNER_NOT_FOUND');
    list[idx] = item;
  } else {
    list.push(item);
  }
  db.saveTable('banners', list);
  return item;
}

export async function adminToggleBanner(id) {
  if (!USE_MOCK) return http.patch('/admin/banners/' + id + '/toggle');
  requirePermission('marketing.manage');
  await wait(100);
  const list = db.getTable('banners');
  const idx = list.findIndex((b) => b.id === id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy banner.', 'BANNER_NOT_FOUND');
  list[idx].isActive = !list[idx].isActive;
  db.saveTable('banners', list);
  return list[idx];
}

export async function adminDeleteBanner(id) {
  if (!USE_MOCK) return http.delete('/admin/banners/' + id);
  requirePermission('marketing.manage');
  await wait(120);
  db.saveTable('banners', db.getTable('banners').filter((b) => b.id !== id));
  return { ok: true };
}

export async function adminGetSettings() {
  if (!USE_MOCK) return http.get('/admin/settings');
  requirePermission('settings.manage');
  await wait(100);
  return db.getObject('settings');
}

export async function adminSaveSettings(data) {
  invalidatePublicSettingsCache();
  if (!USE_MOCK) return http.put('/admin/settings', data);
  requirePermission('settings.manage');
  await wait(200);
  const prev = db.getObject('settings');
  db.saveTable('settings', data);
  recordAuditLog({
    action: 'settings.update',
    targetType: 'settings',
    targetId: 'store',
    targetLabel: 'Cấu hình cửa hàng & VietQR',
    detail: {
      bankId: data.bank?.bankId,
      baseFee: data.shipping?.baseFee,
      maxCustomCakesPerDay: prev.maxCustomCakesPerDay !== data.maxCustomCakesPerDay
        ? { before: prev.maxCustomCakesPerDay, after: data.maxCustomCakesPerDay }
        : data.maxCustomCakesPerDay,
      showOutOfStock: data.showOutOfStock !== false,
    },
  });
  return data;
}
