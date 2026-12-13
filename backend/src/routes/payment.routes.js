// payment.routes.js – kiểm tra trạng thái công khai, sandbox (dev-only) và webhook SePay (không JWT).
import { Router } from 'express';
import { paymentStatusLimiter } from '../middlewares/rateLimit.js';
import { asyncHandler } from '../utils/httpError.js';
import { getPublicPaymentStatus, cancelPendingPaymentByCode, simulatePayment, handleSepayWebhook } from '../services/paymentService.js';

export const paymentPublicRouter = Router();
export const webhookRouter = Router();

/* ---- GET /payments/:code/status (công khai, rate-limit, chỉ tra theo mã tham chiếu khó đoán) ---- */
paymentPublicRouter.get('/:code/status', paymentStatusLimiter, asyncHandler(async (req, res) => {
  const result = await getPublicPaymentStatus(req.params.code);
  res.json(result);
}));

/* ---- POST /payments/:code/cancel (công khai, rate-limit, huỷ đơn QR/chuyển khoản chưa thanh toán theo mã tham chiếu) ---- */
paymentPublicRouter.post('/:code/cancel', paymentStatusLimiter, asyncHandler(async (req, res) => {
  const result = await cancelPendingPaymentByCode(req.params.code, req.body, req);
  res.json(result);
}));

/* ---- POST /payments/:code/simulate (chỉ bật khi PAYMENT_SANDBOX=true, production trả 404) ---- */
paymentPublicRouter.post('/:code/simulate', asyncHandler(async (req, res) => {
  const result = await simulatePayment(req.params.code, req.body, req);
  res.json(result);
}));

/* ---- POST /webhooks/sepay (KHÔNG JWT; xác thực HMAC-SHA256 trên rawBody) ---- */
webhookRouter.post('/sepay', asyncHandler(async (req, res) => {
  const result = await handleSepayWebhook(req.rawBody || '', req.body, req.headers, req);
  res.json(result);
}));
