// images.js – nhận ảnh từ 2 nguồn rồi lưu vào <PUBLIC_DIR>/uploads:
//   1) multipart/form-data qua POST /api/admin/upload (multer đưa buffer vào đây)
//   2) data URL base64 nằm trong JSON (cách Frontend hiện tại gửi ảnh đã nén bằng canvas)
//
// Bảo mật:
//  - KHÔNG tin Content-Type/đuôi file do client khai báo: xác định loại ảnh bằng "chữ ký" (magic bytes).
//  - Chỉ nhận PNG / JPEG / WebP (không nhận SVG/GIF vì SVG có thể chứa script).
//  - Tên file do server sinh ngẫu nhiên -> không ghi đè file khác, không dính path traversal.
//  - Giới hạn dung lượng (UPLOAD_MAX_MB).
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { pool } from '../config/db.js';
import { HttpError } from './httpError.js';

export const UPLOAD_URL_PREFIX = '/uploads/';
const UPLOAD_DIR = path.join(env.publicDir, 'uploads');
const UPLOAD_NAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const MAX_URL_LENGTH = 500;

export function detectImageType(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  return null;
}

export async function saveImageBuffer(buf) {
  if (buf.length > env.uploadMaxBytes) {
    throw new HttpError(413, 'FILE_TOO_LARGE', `Ảnh quá lớn, tối đa ${Math.round(env.uploadMaxBytes / 1024 / 1024)} MB.`);
  }
  const type = detectImageType(buf);
  if (!type) throw new HttpError(400, 'INVALID_IMAGE', 'Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP hợp lệ.');
  await fs.mkdir(UPLOAD_DIR, { recursive: true });
  const name = `${crypto.randomBytes(16).toString('hex')}.${type.ext}`;
  await fs.writeFile(path.join(UPLOAD_DIR, name), buf, { flag: 'wx' });
  return { url: UPLOAD_URL_PREFIX + name, mime: type.mime, size: buf.length };
}

function decodeDataUrl(dataUrl) {
  const match = /^data:image\/(?:png|jpe?g|webp);base64,/i.exec(dataUrl);
  if (!match) throw new HttpError(400, 'INVALID_IMAGE', 'Ảnh tải lên phải là PNG, JPG hoặc WebP.');
  const b64 = dataUrl.slice(match[0].length);
  // chặn sớm trước khi giải mã để không tốn RAM với chuỗi khổng lồ
  if ((b64.length * 3) / 4 > env.uploadMaxBytes * 1.05) {
    throw new HttpError(413, 'FILE_TOO_LARGE', `Ảnh quá lớn, tối đa ${Math.round(env.uploadMaxBytes / 1024 / 1024)} MB.`);
  }
  return Buffer.from(b64, 'base64');
}

// Chuyển giá trị ảnh trong payload thành URL lưu DB.
//  - rỗng            -> fallback
//  - data URL        -> lưu file mới, trả '/uploads/xxxx.jpg' (và ghi vào newFiles để dọn nếu giao dịch lỗi)
//  - '/assets/...', '/uploads/...', 'http(s)://...' -> giữ nguyên nếu an toàn
export async function resolveImageInput(input, { fallback = null, newFiles = null } = {}) {
  if (input === undefined || input === null || input === '') return fallback;
  if (typeof input !== 'string') throw new HttpError(400, 'INVALID_IMAGE', 'Đường dẫn ảnh không hợp lệ.');

  if (input.startsWith('data:')) {
    const saved = await saveImageBuffer(decodeDataUrl(input));
    if (newFiles) newFiles.push(saved.url);
    return saved.url;
  }

  const safePath = /^\/[A-Za-z0-9._~\-/%]+$/.test(input) && !input.includes('..') && !input.includes('//');
  const safeHttp = /^https?:\/\/[^\s<>"'\\]+$/i.test(input);
  if (input.length > MAX_URL_LENGTH || !(safePath || safeHttp)) {
    throw new HttpError(400, 'INVALID_IMAGE', 'Đường dẫn ảnh không hợp lệ.');
  }
  return input;
}

export async function deleteUploadFile(url) {
  if (typeof url !== 'string' || !url.startsWith(UPLOAD_URL_PREFIX)) return;
  const name = url.slice(UPLOAD_URL_PREFIX.length);
  if (!UPLOAD_NAME_RE.test(name)) return; // chỉ xoá file do hệ thống sinh ra
  try { await fs.unlink(path.join(UPLOAD_DIR, name)); } catch (error) { /* file đã mất thì thôi */ }
}

// Ảnh upload còn được bảng nào tham chiếu không? (đơn hàng cũ lưu snapshot ảnh nên phải kiểm tra cả order_items)
async function isUploadReferenced(url) {
  const [rows] = await pool.query(
    `SELECT (
       EXISTS (SELECT 1 FROM product_images WHERE image_url = ?)
       OR EXISTS (SELECT 1 FROM categories WHERE image_url = ?)
       OR EXISTS (SELECT 1 FROM banners WHERE image_url = ?)
       OR EXISTS (SELECT 1 FROM order_items WHERE product_image = ?)
     ) AS used`,
    [url, url, url, url],
  );
  return Boolean(rows[0] && rows[0].used);
}

// Dọn các file upload không còn ai dùng (gọi SAU khi transaction đã commit; lỗi không ảnh hưởng kết quả)
export async function cleanupOrphanUploads(urls) {
  const unique = [...new Set((urls || []).filter((u) => typeof u === 'string' && u.startsWith(UPLOAD_URL_PREFIX)))];
  for (const url of unique) {
    try {
      if (!(await isUploadReferenced(url))) await deleteUploadFile(url);
    } catch (error) {
      console.error('[upload] không dọn được ảnh', url, error.message);
    }
  }
}
