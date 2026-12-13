// rateLimit.js – chống dò mật khẩu / spam. Có thể tắt bằng RATE_LIMIT_DISABLED=true (dùng khi chạy test).
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from '../config/env.js';

function make({ windowMs, limit, message, skipSuccessfulRequests = false, keyBy }) {
  const limiter = rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip || '');
      return keyBy ? `${ip}|${keyBy(req)}` : ip;
    },
    handler: (req, res) => res.status(429).json({ code: 'TOO_MANY_REQUESTS', message }),
  });
  return (req, res, next) => {
    const disabled = process.env.RATE_LIMIT_DISABLED !== undefined
      ? ['1', 'true', 'yes', 'on'].includes(String(process.env.RATE_LIMIT_DISABLED).toLowerCase())
      : env.rateLimitDisabled;
    if (disabled) return next();
    return limiter(req, res, next);
  };
}

const emailOf = (req) => String((req.body && req.body.email) || '').trim().toLowerCase();

// Đăng nhập sai quá 10 lần / 15 phút (theo IP + email) thì tạm chặn. Đăng nhập đúng không bị tính.
export const loginLimiter = make({
  windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true, keyBy: emailOf,
  message: 'Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau 15 phút.',
});
export const registerLimiter = make({
  windowMs: 60 * 60 * 1000, limit: 10,
  message: 'Bạn đã tạo quá nhiều tài khoản. Vui lòng thử lại sau.',
});
export const forgotLimiter = make({
  windowMs: 15 * 60 * 1000, limit: 5, keyBy: emailOf,
  message: 'Bạn yêu cầu mã xác nhận quá nhiều lần. Vui lòng thử lại sau 15 phút.',
});
export const resetLimiter = make({
  windowMs: 15 * 60 * 1000, limit: 10, keyBy: emailOf,
  message: 'Bạn nhập mã quá nhiều lần. Vui lòng thử lại sau 15 phút.',
});
export const reviewLimiter = make({
  windowMs: 60 * 60 * 1000, limit: 10,
  message: 'Bạn gửi đánh giá quá nhiều lần. Vui lòng thử lại sau.',
});
export const changePasswordLimiter = make({
  windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true,
  message: 'Bạn đổi mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút.',
});
export const chatLimiter = make({
  windowMs: 60 * 1000, limit: 25,
  message: 'Bạn gửi tin nhắn quá nhanh. Vui lòng chờ một lát rồi thử lại.',
});
// Tra cứu đơn khách vãng lai: giới hạn chặt theo IP để chống dò mã đơn + số điện thoại
export const orderLookupLimiter = make({
  windowMs: 15 * 60 * 1000, limit: 10,
  message: 'Bạn tra cứu đơn hàng quá nhiều lần. Vui lòng thử lại sau 15 phút.',
});
// Polling trạng thái thanh toán công khai theo mã tham chiếu khó đoán
export const paymentStatusLimiter = make({
  windowMs: 60 * 1000, limit: 60,
  message: 'Bạn kiểm tra trạng thái thanh toán quá nhanh. Vui lòng chờ giây lát.',
});
