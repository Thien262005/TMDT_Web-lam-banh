// settingsService.js – cấu hình cửa hàng, banner trang chủ, lời khen và bản tin.
// Bảng settings lưu dạng key/value; service map sang đúng cấu trúc FE cần
// (services/settings.js của frontend) để trang chủ / giỏ hàng / thanh toán render được.
import { pool, query, queryOne } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId, parseId } from '../utils/ids.js';

/* ---------- Tiện ích đọc/ghi settings ---------- */

async function readAllSettings(conn = pool) {
  const rows = await query('SELECT setting_key, setting_value, value_type FROM settings', [], conn);
  const map = {};
  for (const r of rows) {
    let v = r.setting_value;
    if (r.value_type === 'number') v = Number(v);
    else if (r.value_type === 'boolean') v = v === '1' || v === 'true';
    else if (r.value_type === 'json') { try { v = JSON.parse(v); } catch { v = null; } }
    map[r.setting_key] = v;
  }
  return map;
}

function parseJsonSafe(text, fallback) {
  try { return JSON.parse(text); } catch { return fallback; }
}

// Cấu trúc object settings mà FE admin đang lưu/đọc (khớp mocks/db.js)
export function buildSettingsDto(s) {
  return {
    shopName: s.shop_name || 'Tiệm Bánh Mây',
    phone: s.shop_phone || '',
    email: s.shop_email || '',
    address: s.shop_address || '',
    openingHours: Array.isArray(s.opening_hours) ? s.opening_hours : [],
    shipping: {
      baseFee: Number(s.shipping_base_fee) || 30000,
      freeFrom: Number(s.shipping_free_from) || 500000,
      minLeadHours: Number(s.shipping_min_lead_hours) || 4,
    },
    bank: {
      bankId: s.bank_id || 'VCB',
      accountNo: s.bank_account_no || '',
      accountName: s.bank_account_name || '',
    },
    maxCustomCakesPerDay: Number(s.max_custom_cakes_per_day) || 10,
    showOutOfStock: s.show_out_of_stock !== false && s.show_out_of_stock !== 0,
    seo: {
      title: s.seo_title || '',
      description: s.seo_description || '',
    },
  };
}

// GET /settings/public
export async function getPublicSettings() {
  const s = await readAllSettings();
  return buildSettingsDto(s);
}

// Thông tin ngân hàng nhận tiền (VietQR/chuyển khoản) cho module đơn hàng
export async function getBankInfo() {
  const s = await readAllSettings();
  return {
    bankId: s.bank_id || 'VCB',
    accountNo: s.bank_account_no || '',
    accountName: s.bank_account_name || '',
  };
}

// Chuyển object settings của FE thành các dòng key/value rồi ghi đè
const SETTING_MAP = {
  shopName: ['shop_name', 'string'],
  phone: ['shop_phone', 'string'],
  email: ['shop_email', 'string'],
  address: ['shop_address', 'string'],
  openingHours: ['opening_hours', 'json'],
  'shipping.baseFee': ['shipping_base_fee', 'number'],
  'shipping.freeFrom': ['shipping_free_from', 'number'],
  'shipping.minLeadHours': ['shipping_min_lead_hours', 'number'],
  'bank.bankId': ['bank_id', 'string'],
  'bank.accountNo': ['bank_account_no', 'string'],
  'bank.accountName': ['bank_account_name', 'string'],
  maxCustomCakesPerDay: ['max_custom_cakes_per_day', 'number'],
  showOutOfStock: ['show_out_of_stock', 'boolean'],
  'seo.title': ['seo_title', 'string'],
  'seo.description': ['seo_description', 'string'],
};

function pick(obj, dotted) {
  return dotted.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

// GET/PUT /admin/settings
export async function adminGetSettings() {
  const s = await readAllSettings();
  return buildSettingsDto(s);
}

export async function adminSaveSettings(data) {
  if (!data || typeof data !== 'object') throw new HttpError(400, 'INVALID_SETTINGS', 'Dữ liệu cài đặt không hợp lệ.');
  for (const [dotted, [key, type]] of Object.entries(SETTING_MAP)) {
    const value = pick(data, dotted);
    if (value === undefined || value === null) continue;
    let stored = value;
    if (type === 'number') stored = String(Number(value) || 0);
    else if (type === 'boolean') stored = value ? '1' : '0';
    else if (type === 'json') stored = JSON.stringify(value);
    else stored = String(value);
    await pool.query(
      `INSERT INTO settings (setting_key, setting_value, value_type, description)
       VALUES (?, ?, ?, '')
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), value_type = VALUES(value_type)`,
      [key, stored, type],
    );
  }
  return adminGetSettings();
}

/* ---------- Banner ---------- */

function bannerDto(r) {
  return {
    id: toApiId('b', r.id),
    title: r.title,
    subtitle: r.subtitle,
    image: r.image_url,
    link: r.link_url,
    order: Number(r.sort_order),
    isActive: Boolean(r.is_active),
  };
}

export async function listPublicBanners() {
  const rows = await query('SELECT * FROM banners WHERE is_active = 1 ORDER BY sort_order ASC, id ASC');
  return rows.map(bannerDto);
}

export async function adminListBanners() {
  const rows = await query('SELECT * FROM banners ORDER BY sort_order ASC, id ASC');
  return rows.map(bannerDto);
}

export async function adminSaveBanner(data) {
  const { title, subtitle, image, link, order, isActive = true } = data;
  const imageUrl = image || '/assets/images/banner-uu-dai.jpg';
  const linkUrl = link || '/banh-kem';
  const sortOrder = Number(order) || 1;

  if (data.id) {
    const id = parseId('b', data.id);
    if (!id) throw new HttpError(400, 'INVALID_ID', 'ID banner không hợp lệ.');
    const existing = await queryOne('SELECT id FROM banners WHERE id = ? LIMIT 1', [id]);
    if (!existing) throw new HttpError(404, 'BANNER_NOT_FOUND', 'Không tìm thấy banner.');
    await pool.query(
      'UPDATE banners SET title = ?, subtitle = ?, image_url = ?, link_url = ?, sort_order = ?, is_active = ? WHERE id = ?',
      [title, subtitle || '', imageUrl, linkUrl, sortOrder, isActive ? 1 : 0, id],
    );
    const row = await queryOne('SELECT * FROM banners WHERE id = ? LIMIT 1', [id]);
    return bannerDto(row);
  }

  const [result] = await pool.query(
    'INSERT INTO banners (title, subtitle, image_url, link_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
    [title, subtitle || '', imageUrl, linkUrl, sortOrder, isActive ? 1 : 0],
  );
  const row = await queryOne('SELECT * FROM banners WHERE id = ? LIMIT 1', [result.insertId]);
  return bannerDto(row);
}

export async function adminToggleBanner(rawId) {
  const id = parseId('b', rawId);
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID banner không hợp lệ.');
  const row = await queryOne('SELECT id, is_active FROM banners WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'BANNER_NOT_FOUND', 'Không tìm thấy banner.');
  await pool.query('UPDATE banners SET is_active = ? WHERE id = ?', [row.is_active ? 0 : 1, id]);
  const updated = await queryOne('SELECT * FROM banners WHERE id = ? LIMIT 1', [id]);
  return bannerDto(updated);
}

export async function adminDeleteBanner(rawId) {
  const id = parseId('b', rawId);
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID banner không hợp lệ.');
  const row = await queryOne('SELECT id FROM banners WHERE id = ? LIMIT 1', [id]);
  if (!row) throw new HttpError(404, 'BANNER_NOT_FOUND', 'Không tìm thấy banner.');
  await pool.query('DELETE FROM banners WHERE id = ?', [id]);
}

/* ---------- Lời khen trang chủ ---------- */

export async function listTestimonials() {
  const rows = await query('SELECT * FROM testimonials WHERE is_active = 1 ORDER BY sort_order ASC, id ASC');
  return rows.map((r) => ({
    id: toApiId('t', r.id),
    name: r.customer_name,
    text: r.content,
    rating: Number(r.rating),
    product: r.product_label,
  }));
}

/* ---------- Bản tin ---------- */

export async function subscribeNewsletter(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    throw new HttpError(400, 'INVALID_EMAIL', 'Email không hợp lệ.');
  }
  await pool.query(
    'INSERT INTO newsletter_subscribers (email, is_active) VALUES (?, 1) ON DUPLICATE KEY UPDATE is_active = 1',
    [clean],
  );
  return { ok: true };
}
