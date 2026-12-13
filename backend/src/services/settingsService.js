// settingsService.js – cấu hình cửa hàng, banner trang chủ, lời khen và bản tin.
// Bảng settings lưu dạng key/value; service map sang đúng cấu trúc FE cần
// (services/settings.js của frontend) để trang chủ / giỏ hàng / thanh toán render được.
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { isPaymentSandboxEnabled } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId, parseId } from '../utils/ids.js';
import { resolveImageInput, deleteUploadFile } from '../utils/images.js';
import {
  assertValid,
  cleanText,
  isPlainObject,
  requiredText,
  toIntInRange,
  validateEmail,
} from '../utils/validate.js';

const BANK_CATALOG = {
  VCB: { name: 'Vietcombank', bin: '970436' },
  TCB: { name: 'Techcombank', bin: '970407' },
  MB: { name: 'MB Bank', bin: '970422' },
  ACB: { name: 'ACB', bin: '970416' },
  BIDV: { name: 'BIDV', bin: '970418' },
  VPB: { name: 'VPBank', bin: '970432' },
  TPB: { name: 'TPBank', bin: '970423' },
  ICB: { name: 'VietinBank', bin: '970415' },
};

const VALID_QR_TEMPLATES = new Set(['compact', 'compact2', 'qr_only', 'print']);
const HOTLINE_RE = /^[0-9+\s().-]{7,20}$/;
const BANK_CODE_RE = /^[A-Za-z0-9_-]{2,20}$/;
const BANK_BIN_RE = /^\d{6}$/;
const ACCOUNT_NO_RE = /^[0-9A-Za-z]{6,30}$/;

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

// Cấu trúc object settings mà FE admin đang lưu/đọc (khớp mocks/db.js + mở rộng Phần 5)
export function buildSettingsDto(s, { includeAdminOnly = false } = {}) {
  const bankId = String(s.bank_id || 'VCB').toUpperCase();
  const catalogBank = BANK_CATALOG[bankId] || {};

  const dto = {
    shopName: s.shop_name || 'Tiệm Bánh Mây',
    phone: s.shop_phone || '',
    email: s.shop_email || '',
    address: s.shop_address || '',
    logoUrl: s.shop_logo || '',
    description: s.shop_description || '',
    openingHours: Array.isArray(s.opening_hours) ? s.opening_hours : [],
    shipping: {
      baseFee: Number(s.shipping_base_fee) || 30000,
      freeFrom: Number(s.shipping_free_from) || 500000,
      minLeadHours: Number(s.shipping_min_lead_hours) || 4,
    },
    bank: {
      bankId,
      bankName: s.bank_name || catalogBank.name || bankId,
      bankBin: s.bank_bin || catalogBank.bin || '',
      accountNo: s.bank_account_no || '',
      accountName: s.bank_account_name || '',
      qrTemplate: s.vietqr_template || 'compact2',
      transferPrefix: s.vietqr_note_prefix || 'TBM',
    },
    maxCustomCakesPerDay: Number(s.max_custom_cakes_per_day) || 10,
    showOutOfStock: s.show_out_of_stock !== false && s.show_out_of_stock !== 0,
    paymentSandbox: isPaymentSandboxEnabled(),
    seo: {
      title: s.seo_title || '',
      description: s.seo_description || '',
    },
  };

  if (includeAdminOnly) {
    dto.internalNote = s.admin_internal_note || '';
  }
  return dto;
}

// GET /settings/public & /public/settings (chỉ trả dữ liệu công khai cho khách hàng)
export async function getPublicSettings() {
  const s = await readAllSettings();
  return buildSettingsDto(s, { includeAdminOnly: false });
}

// Thông tin ngân hàng nhận tiền (VietQR/chuyển khoản) cho module đơn hàng
export async function getBankInfo() {
  const s = await readAllSettings();
  const bankId = String(s.bank_id || 'VCB').toUpperCase();
  const catalogBank = BANK_CATALOG[bankId] || {};
  return {
    bankId,
    bankName: s.bank_name || catalogBank.name || bankId,
    bankBin: s.bank_bin || catalogBank.bin || '',
    accountNo: s.bank_account_no || '',
    accountName: s.bank_account_name || '',
    qrTemplate: s.vietqr_template || 'compact2',
    transferPrefix: s.vietqr_note_prefix || 'TBM',
  };
}

// Chuyển object settings của FE thành các dòng key/value rồi ghi đè
const SETTING_MAP = {
  shopName: ['shop_name', 'string'],
  phone: ['shop_phone', 'string'],
  email: ['shop_email', 'string'],
  address: ['shop_address', 'string'],
  logoUrl: ['shop_logo', 'string'],
  description: ['shop_description', 'string'],
  openingHours: ['opening_hours', 'json'],
  'shipping.baseFee': ['shipping_base_fee', 'number'],
  'shipping.freeFrom': ['shipping_free_from', 'number'],
  'shipping.minLeadHours': ['shipping_min_lead_hours', 'number'],
  'bank.bankId': ['bank_id', 'string'],
  'bank.bankName': ['bank_name', 'string'],
  'bank.bankBin': ['bank_bin', 'string'],
  'bank.accountNo': ['bank_account_no', 'string'],
  'bank.accountName': ['bank_account_name', 'string'],
  'bank.qrTemplate': ['vietqr_template', 'string'],
  'bank.transferPrefix': ['vietqr_note_prefix', 'string'],
  maxCustomCakesPerDay: ['max_custom_cakes_per_day', 'number'],
  showOutOfStock: ['show_out_of_stock', 'boolean'],
  'seo.title': ['seo_title', 'string'],
  'seo.description': ['seo_description', 'string'],
  internalNote: ['admin_internal_note', 'string'],
};

function pick(obj, dotted) {
  return dotted.split('.').reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
}

function validateSafeUrl(value) {
  const text = cleanText(value);
  if (!text) return '';
  if (text.length > 500) return 'Đường dẫn logo quá dài (tối đa 500 ký tự).';
  if (/^(\/[a-zA-Z0-9._~:/?#[\]@!$&'()*+,;=%-]+|https?:\/\/\S+)$/.test(text)) return '';
  return 'Đường dẫn logo không hợp lệ (chỉ chấp nhận /... hoặc http(s)://...).';
}

function normalizeAndValidateSettings(data) {
  if (!isPlainObject(data)) {
    throw new HttpError(400, 'INVALID_SETTINGS', 'Dữ liệu cài đặt không hợp lệ.');
  }
  const errors = {};
  const normalized = structuredClone(data);

  if (data.shopName !== undefined) {
    errors.shopName = requiredText(data.shopName, 'tên cửa hàng', 80);
    normalized.shopName = cleanText(data.shopName);
  }
  if (data.phone !== undefined) {
    const phone = cleanText(data.phone);
    if (!phone) errors.phone = 'Vui lòng nhập số điện thoại.';
    else if (!HOTLINE_RE.test(phone)) errors.phone = 'Số điện thoại / hotline không hợp lệ (7–20 ký tự số).';
    normalized.phone = phone;
  }
  if (data.email !== undefined) {
    errors.email = validateEmail(data.email);
    normalized.email = cleanText(data.email).toLowerCase();
  }
  if (data.address !== undefined) {
    errors.address = requiredText(data.address, 'địa chỉ', 160);
    normalized.address = cleanText(data.address);
  }
  if (data.logoUrl !== undefined && data.logoUrl !== null) {
    errors.logoUrl = validateSafeUrl(data.logoUrl);
    normalized.logoUrl = cleanText(data.logoUrl);
  }
  if (data.description !== undefined && data.description !== null) {
    const desc = cleanText(data.description);
    if (desc.length > 1000) errors.description = 'Thông tin giới thiệu không vượt quá 1000 ký tự.';
    normalized.description = desc;
  }
  if (data.openingHours !== undefined) {
    if (!Array.isArray(data.openingHours) || data.openingHours.length > 10) {
      errors.openingHours = 'Giờ mở cửa phải là danh sách hợp lệ.';
    } else {
      const cleaned = [];
      for (const item of data.openingHours) {
        if (!isPlainObject(item) || !cleanText(item.day) || typeof item.hours !== 'string') {
          errors.openingHours = 'Mỗi mục giờ mở cửa cần có ngày và khung giờ.';
          break;
        }
        cleaned.push({
          day: cleanText(item.day).slice(0, 60),
          hours: cleanText(item.hours).slice(0, 60),
        });
      }
      normalized.openingHours = cleaned;
    }
  }

  if (data.shipping !== undefined) {
    if (!isPlainObject(data.shipping)) {
      errors.shipping = 'Thông tin giao hàng không hợp lệ.';
    } else {
      if (data.shipping.baseFee !== undefined) {
        const fee = toIntInRange(data.shipping.baseFee, 0, 500000);
        if (fee === null) errors['shipping.baseFee'] = 'Phí giao hàng phải là số nguyên từ 0 đến 500.000đ.';
        else normalized.shipping.baseFee = fee;
      }
      if (data.shipping.freeFrom !== undefined) {
        const free = toIntInRange(data.shipping.freeFrom, 0, 10000000);
        if (free === null) errors['shipping.freeFrom'] = 'Ngưỡng miễn phí ship phải là số nguyên từ 0 đến 10.000.000đ.';
        else normalized.shipping.freeFrom = free;
      }
      if (data.shipping.minLeadHours !== undefined) {
        const lead = toIntInRange(data.shipping.minLeadHours, 1, 72);
        if (lead === null) errors['shipping.minLeadHours'] = 'Thời gian đặt trước tối thiểu từ 1 đến 72 giờ.';
        else normalized.shipping.minLeadHours = lead;
      }
    }
  }

  if (data.bank !== undefined) {
    if (!isPlainObject(data.bank)) {
      errors.bank = 'Thông tin ngân hàng VietQR không hợp lệ.';
    } else {
      if (data.bank.bankId !== undefined) {
        const bid = cleanText(data.bank.bankId).toUpperCase();
        if (!BANK_CODE_RE.test(bid)) errors['bank.bankId'] = 'Mã ngân hàng không hợp lệ.';
        else normalized.bank.bankId = bid;
      }
      if (data.bank.bankName !== undefined && data.bank.bankName !== null) {
        const bname = cleanText(data.bank.bankName);
        if (bname.length > 80) errors['bank.bankName'] = 'Tên ngân hàng tối đa 80 ký tự.';
        normalized.bank.bankName = bname;
      }
      if (data.bank.bankBin !== undefined && data.bank.bankBin !== null && cleanText(data.bank.bankBin) !== '') {
        const bin = cleanText(data.bank.bankBin);
        if (!BANK_BIN_RE.test(bin)) errors['bank.bankBin'] = 'Mã BIN ngân hàng phải gồm đúng 6 chữ số.';
        normalized.bank.bankBin = bin;
      }
      if (data.bank.accountNo !== undefined) {
        const accNo = cleanText(data.bank.accountNo);
        if (!ACCOUNT_NO_RE.test(accNo)) errors['bank.accountNo'] = 'Số tài khoản phải gồm 6–30 ký tự chữ hoặc số.';
        normalized.bank.accountNo = accNo;
      }
      if (data.bank.accountName !== undefined) {
        const accName = cleanText(data.bank.accountName).toUpperCase();
        if (accName.length < 2 || accName.length > 80) errors['bank.accountName'] = 'Tên chủ tài khoản từ 2 đến 80 ký tự.';
        normalized.bank.accountName = accName;
      }
      if (data.bank.qrTemplate !== undefined && data.bank.qrTemplate !== null && cleanText(data.bank.qrTemplate) !== '') {
        const tpl = cleanText(data.bank.qrTemplate);
        if (!VALID_QR_TEMPLATES.has(tpl)) errors['bank.qrTemplate'] = 'Mẫu VietQR chỉ nhận: compact, compact2, qr_only, print.';
        normalized.bank.qrTemplate = tpl;
      }
      if (data.bank.transferPrefix !== undefined && data.bank.transferPrefix !== null) {
        const prefix = cleanText(data.bank.transferPrefix).toUpperCase();
        if (prefix.length > 20) errors['bank.transferPrefix'] = 'Tiền tố nội dung chuyển khoản tối đa 20 ký tự.';
        normalized.bank.transferPrefix = prefix;
      }
    }
  }

  if (data.maxCustomCakesPerDay !== undefined) {
    const cap = toIntInRange(data.maxCustomCakesPerDay, 1, 200);
    if (cap === null) errors.maxCustomCakesPerDay = 'Số bánh tối đa mỗi ngày phải là số nguyên từ 1 đến 200.';
    else normalized.maxCustomCakesPerDay = cap;
  }

  if (data.showOutOfStock !== undefined) {
    if (typeof data.showOutOfStock !== 'boolean') {
      errors.showOutOfStock = 'showOutOfStock phải là boolean (true/false).';
    }
  }

  if (data.seo !== undefined) {
    if (!isPlainObject(data.seo)) {
      errors.seo = 'Cấu hình SEO không hợp lệ.';
    } else {
      if (data.seo.title !== undefined && data.seo.title !== null) {
        const t = cleanText(data.seo.title);
        if (t.length > 160) errors['seo.title'] = 'Tiêu đề SEO tối đa 160 ký tự.';
        normalized.seo.title = t;
      }
      if (data.seo.description !== undefined && data.seo.description !== null) {
        const d = cleanText(data.seo.description);
        if (d.length > 300) errors['seo.description'] = 'Mô tả SEO tối đa 300 ký tự.';
        normalized.seo.description = d;
      }
    }
  }

  if (data.internalNote !== undefined && data.internalNote !== null) {
    const note = cleanText(data.internalNote);
    if (note.length > 1000) errors.internalNote = 'Ghi chú nội bộ tối đa 1000 ký tự.';
    normalized.internalNote = note;
  }

  assertValid(errors);
  return normalized;
}

// GET/PUT /admin/settings
export async function adminGetSettings() {
  const s = await readAllSettings();
  return buildSettingsDto(s, { includeAdminOnly: true });
}

export async function adminSaveSettings(data) {
  const normalized = normalizeAndValidateSettings(data);

  // Tự điền tên/BIN chuẩn nếu admin chỉ đổi bankId mà không truyền bankName/bankBin
  if (normalized.bank && normalized.bank.bankId) {
    const cat = BANK_CATALOG[normalized.bank.bankId];
    if (cat) {
      if (normalized.bank.bankName === undefined) normalized.bank.bankName = cat.name;
      if (normalized.bank.bankBin === undefined) normalized.bank.bankBin = cat.bin;
    }
  }

  await withTransaction(async (conn) => {
    for (const [dotted, [key, type]] of Object.entries(SETTING_MAP)) {
      const value = pick(normalized, dotted);
      if (value === undefined || value === null) continue;
      let stored = value;
      if (type === 'number') stored = String(Number(value));
      else if (type === 'boolean') stored = value ? '1' : '0';
      else if (type === 'json') stored = JSON.stringify(value);
      else stored = String(value);
      await conn.query(
        `INSERT INTO settings (setting_key, setting_value, value_type, description)
         VALUES (?, ?, ?, '')
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), value_type = VALUES(value_type)`,
        [key, stored, type],
      );
    }
  });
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

function validateBannerLink(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return '/banh-kem';
  const val = cleanText(raw);
  const safePath = /^\/[A-Za-z0-9._~\-/%?#&=]*$/.test(val) && !val.startsWith('//') && !val.includes('..');
  const safeHttp = /^https?:\/\/[^\s<>"'\\]+$/i.test(val);
  if (val.length > 255 || !(safePath || safeHttp)) return null;
  return val;
}

export async function adminSaveBanner(data) {
  if (!isPlainObject(data)) throw new HttpError(400, 'VALIDATION_ERROR', 'Dữ liệu banner không hợp lệ.');

  const errors = {};
  const title = cleanText(data.title ?? '');
  const titleErr = requiredText(title, 'tiêu đề banner', 140);
  if (titleErr) errors.title = titleErr;
  else if (title.length < 2) errors.title = 'Tiêu đề banner phải có ít nhất 2 ký tự.';

  const subtitle = cleanText(data.subtitle ?? '');
  if (subtitle.length > 255) errors.subtitle = 'Mô tả banner tối đa 255 ký tự.';

  const linkUrl = validateBannerLink(data.link);
  if (!linkUrl) errors.link = 'Liên kết banner phải là đường dẫn nội bộ (bắt đầu bằng /) hoặc URL http(s):// hợp lệ.';

  const sortOrder = data.order === undefined || data.order === null || data.order === ''
    ? 1
    : toIntInRange(data.order, 1, 999);
  if (sortOrder === null) errors.order = 'Thứ tự hiển thị phải là số nguyên từ 1 đến 999.';

  assertValid(errors);

  const isActive = data.isActive === undefined ? true : Boolean(data.isActive);
  const newFiles = [];

  try {
    if (data.id) {
      const id = parseId('b', data.id);
      if (!id) throw new HttpError(400, 'INVALID_ID', 'ID banner không hợp lệ.');
      const existing = await queryOne('SELECT id, image_url FROM banners WHERE id = ? LIMIT 1', [id]);
      if (!existing) throw new HttpError(404, 'BANNER_NOT_FOUND', 'Không tìm thấy banner.');
      const imageUrl = await resolveImageInput(data.image, {
        fallback: existing.image_url || '/assets/images/banner-uu-dai.jpg',
        newFiles,
      });
      await pool.query(
        'UPDATE banners SET title = ?, subtitle = ?, image_url = ?, link_url = ?, sort_order = ?, is_active = ? WHERE id = ?',
        [title, subtitle, imageUrl, linkUrl, sortOrder, isActive ? 1 : 0, id],
      );
      const row = await queryOne('SELECT * FROM banners WHERE id = ? LIMIT 1', [id]);
      return bannerDto(row);
    }

    const imageUrl = await resolveImageInput(data.image, {
      fallback: '/assets/images/banner-uu-dai.jpg',
      newFiles,
    });
    const [result] = await pool.query(
      'INSERT INTO banners (title, subtitle, image_url, link_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [title, subtitle, imageUrl, linkUrl, sortOrder, isActive ? 1 : 0],
    );
    const row = await queryOne('SELECT * FROM banners WHERE id = ? LIMIT 1', [result.insertId]);
    return bannerDto(row);
  } catch (err) {
    for (const f of newFiles) await deleteUploadFile(f);
    throw err;
  }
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
