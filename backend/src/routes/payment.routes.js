// payment.routes.js – xác nhận thanh toán sandbox (dev-only) và webhook SePay (không JWT).
import { Router } from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { simulatePayment, handleSepayWebhook } from '../services/paymentService.js';

export const paymentPublicRouter = Router();
export const webhookRouter = Router();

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
