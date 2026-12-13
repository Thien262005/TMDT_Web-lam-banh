// validate.js – kiểm tra dữ liệu đầu vào ở Backend.
// Quy tắc BÁM SÁT utils/validate.js của Frontend: cái FE chấp nhận thì BE cũng chấp nhận.
import { HttpError } from './httpError.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^(0|\+84)(3|5|7|8|9)\d{8}$/;

export const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function cleanText(value) {
  // bỏ ký tự điều khiển (trừ xuống dòng/tab) và khoảng trắng đầu/cuối
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
}

export function validationError(message, fields) {
  return new HttpError(400, 'VALIDATION_ERROR', message, fields ? { fields } : undefined);
}

export function validateName(value) {
  const text = cleanText(value);
  if (text.length < 2) return 'Họ tên phải có ít nhất 2 ký tự.';
  if (text.length > 60) return 'Họ tên không được dài quá 60 ký tự.';
  return '';
}

export function validateEmail(value) {
  const text = cleanText(value);
  if (!text) return 'Vui lòng nhập email.';
  if (text.length > 100) return 'Email quá dài.';
  if (!EMAIL_RE.test(text)) return 'Email chưa đúng định dạng (ví dụ: ten@gmail.com).';
  return '';
}

export function normalizePhone(value) {
  return String(value ?? '').replace(/[\s.-]/g, '');
}

export function validatePhone(value) {
  const text = normalizePhone(value);
  if (!text) return 'Vui lòng nhập số điện thoại.';
  if (!PHONE_RE.test(text)) return 'Số điện thoại chưa hợp lệ (ví dụ: 0912345678).';
  return '';
}

// Trả về chuỗi lỗi hoặc '' (ứng với mã WEAK_PASSWORD của api-contract)
export function passwordProblem(value) {
  const text = String(value ?? '');
  if (!text) return 'Vui lòng nhập mật khẩu.';
  if (text.length < 8) return 'Mật khẩu phải có ít nhất 8 ký tự.';
  if (text.length > 64) return 'Mật khẩu không được dài quá 64 ký tự.';
  if (!/[A-Za-z]/.test(text) || !/\d/.test(text)) return 'Mật khẩu cần có cả chữ và số.';
  return '';
}

export function requiredText(value, label, maxLength) {
  const text = cleanText(value);
  if (!text) return `Vui lòng nhập ${label}.`;
  if (text.length > maxLength) return `${label} không được dài quá ${maxLength} ký tự.`;
  return '';
}

// Gộp các lỗi theo trường; có lỗi thì ném 400 VALIDATION_ERROR với thông báo của lỗi đầu tiên
export function assertValid(errors) {
  const entries = Object.entries(errors).filter(([, msg]) => msg);
  if (entries.length === 0) return;
  throw validationError(entries[0][1], Object.fromEntries(entries));
}

// Số nguyên trong khoảng; trả về null nếu không hợp lệ
export function toIntInRange(value, min, max) {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

// Tham số query dạng số nguyên có giới hạn (page, pageSize, limit...)
export function clampInt(value, fallback, min, max) {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export const toBool = (value) => value === true || value === 1 || value === '1' || value === 'true';
