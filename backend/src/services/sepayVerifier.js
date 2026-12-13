// sepayVerifier.js – adapter xác thực chữ ký webhook SePay (HMAC-SHA256 trên raw body).
// Tách riêng để dễ điều chỉnh nếu cấu hình SePay Dashboard thay đổi định dạng header/payload ký.
//
// Theo tài liệu developer.sepay.vn (mục xác thực Webhook HMAC-SHA256):
//   - Header `X-SePay-Signature`: `sha256=<hex_hmac>`
//   - Header `X-SePay-Timestamp`: Unix timestamp (giây)
//   - Chuỗi ký: `${timestamp}.${rawBody}` bằng thuật toán HMAC-SHA256 với SEPAY_WEBHOOK_SECRET.
//
// TODO(sepay): Xác nhận lại chế độ xác thực đã chọn trên Dashboard SePay khi triển khai production
// (HMAC-SHA256 với X-SePay-Signature/X-SePay-Timestamp hay Apikey). Không bao giờ bỏ qua bước xác thực.
import crypto from 'node:crypto';
import { HttpError } from '../utils/httpError.js';

const DEFAULT_MAX_SKEW_SECONDS = 300; // chống replay quá 5 phút

/**
 * Xác thực chữ ký HMAC-SHA256 từ SePay trên raw body.
 * Ném HttpError(401, 'INVALID_SIGNATURE') nếu thiếu/sai header, quá hạn timestamp hoặc sai chữ ký.
 */
export function verifySepaySignature({ rawBody, headers = {}, secret, maxSkewSeconds = DEFAULT_MAX_SKEW_SECONDS }) {
  if (!secret) {
    throw new HttpError(503, 'WEBHOOK_NOT_CONFIGURED', 'Chưa cấu hình SEPAY_WEBHOOK_SECRET trên máy chủ.');
  }
  if (typeof rawBody !== 'string' || rawBody.length === 0) {
    throw new HttpError(401, 'INVALID_SIGNATURE', 'Thiếu nội dung webhook để xác thực chữ ký.');
  }

  const sigHeader = String(headers['x-sepay-signature'] || headers['X-SePay-Signature'] || '').trim();
  const tsHeader = String(headers['x-sepay-timestamp'] || headers['X-SePay-Timestamp'] || '').trim();

  if (!sigHeader.startsWith('sha256=') || !tsHeader) {
    throw new HttpError(401, 'INVALID_SIGNATURE', 'Thiếu hoặc sai định dạng header chữ ký SePay.');
  }

  const ts = Number.parseInt(tsHeader, 10);
  if (!Number.isFinite(ts) || ts <= 0) {
    throw new HttpError(401, 'INVALID_SIGNATURE', 'Timestamp chữ ký SePay không hợp lệ.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - ts) > maxSkewSeconds) {
    throw new HttpError(401, 'INVALID_SIGNATURE', 'Timestamp chữ ký SePay đã hết hạn.');
  }

  const incomingHex = sigHeader.slice('sha256='.length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(incomingHex)) {
    throw new HttpError(401, 'INVALID_SIGNATURE', 'Chữ ký SePay không đúng định dạng SHA-256 hex.');
  }

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${ts}.${rawBody}`, 'utf8')
    .digest('hex');

  const incomingBuf = Buffer.from(incomingHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (incomingBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(incomingBuf, expectedBuf)) {
    throw new HttpError(401, 'INVALID_SIGNATURE', 'Chữ ký webhook SePay không hợp lệ.');
  }

  return true;
}
