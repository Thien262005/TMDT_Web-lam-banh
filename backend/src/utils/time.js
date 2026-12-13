// time.js – tiện ích thời gian chuẩn múi giờ Việt Nam (+07:00), độc lập với múi giờ hệ điều hành / Docker UTC.
export const VN_TIMEZONE = '+07:00';
export const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

function shiftedDate(date = new Date()) {
  const ms = date instanceof Date ? date.getTime() : Number(date);
  return new Date(ms + VN_OFFSET_MS);
}

/** Trả chuỗi ngày 'YYYY-MM-DD' theo giờ Việt Nam (+07:00) */
export function toVnDateString(date = new Date()) {
  const d = shiftedDate(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Trả chuỗi ngày giờ 'YYYY-MM-DD HH:MM:SS' theo giờ Việt Nam (+07:00) */
export function toVnDateTimeString(date = new Date()) {
  const d = shiftedDate(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}:${ss}`;
}

/** Trả { year, month (1..12), ym ('YYYY-MM') } theo giờ Việt Nam (+07:00) */
export function getVnYearMonth(date = new Date()) {
  const d = shiftedDate(date);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  return { year, month, ym: `${year}-${String(month).padStart(2, '0')}` };
}

/** Parse ngày/giờ theo giờ Việt Nam (+07:00) thành Date UTC chính xác */
export function parseVnDateTime(dateStr, hh = '00', mm = '00', ss = '00') {
  const cleanDate = String(dateStr || '').trim();
  const h = String(hh).padStart(2, '0');
  const m = String(mm).padStart(2, '0');
  const s = String(ss).padStart(2, '0');
  return new Date(`${cleanDate}T${h}:${m}:${s}${VN_TIMEZONE}`);
}

