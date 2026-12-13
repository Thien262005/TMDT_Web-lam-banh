// order.routes.js – đơn hàng phía khách (đã bảo vệ PII & phân quyền chủ sở hữu).
//   POST   /orders             (optionalAuth – khách đăng nhập hoặc khách vãng lai)
//   GET    /orders/next-code   (mã đơn dự kiến)
//   GET    /orders/my          (bắt buộc requireAuth – chỉ trả đơn của req.user.id, bỏ phone/email)
//   POST   /orders/lookup      (tra cứu khách vãng lai bằng { orderCode, phone }, rate-limit chặt, dữ liệu tối thiểu đã che PII)
//   GET    /orders/:id         (bắt buộc requireAuth – chủ đơn hoặc nhân sự có orders.view, khác trả 404)
//   POST   /orders/:id/cancel  (chủ đơn hoặc khách vãng lai khớp phone)
import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middlewares/auth.js';
import { orderLookupLimiter } from '../middlewares/rateLimit.js';
import { asyncHandler } from '../utils/httpError.js';
import {
  createOrder,
  getOrderForUser,
  listMyOrders,
  lookupOrderPublic,
  cancelOrder,
  previewNextOrderCode,
} from '../services/orderService.js';

const router = Router();

/* ---- POST /orders ---- */
router.post('/', optionalAuth, asyncHandler(async (req, res) => {
  const order = await createOrder(req.body, req.user?.id ?? null, req);
  res.status(201).json(order);
}));

/* ---- GET /orders/next-code (trước route /:id để không bị nuốt) ---- */
router.get('/next-code', asyncHandler(async (req, res) => {
  res.json({ orderCode: await previewNextOrderCode() });
}));

/* ---- GET /orders/my (bắt buộc đăng nhập, bỏ hoàn toàn tham số phone/email) ---- */
router.get('/my', requireAuth, asyncHandler(async (req, res) => {
  const orders = await listMyOrders(req.user.id);
  res.json(orders);
}));

/* ---- POST /orders/lookup (tra cứu cho khách vãng lai: bắt buộc khớp cả orderCode + phone) ---- */
router.post('/lookup', orderLookupLimiter, asyncHandler(async (req, res) => {
  const order = await lookupOrderPublic({
    orderCode: req.body?.orderCode,
    phone: req.body?.phone,
  });
  res.json(order);
}));

/* ---- GET /orders/:id (bắt buộc đăng nhập; chỉ chủ đơn hoặc nhân sự có orders.view; khác trả 404) ---- */
router.get('/:id', requireAuth, asyncHandler(async (req, res) => {
  const order = await getOrderForUser(req.params.id, req.user);
  res.json(order);
}));

/* ---- POST /orders/:id/cancel ---- */
router.post('/:id/cancel', optionalAuth, asyncHandler(async (req, res) => {
  const reason = req.body?.reason || 'Khách hàng yêu cầu huỷ';
  const phone = typeof req.body?.phone === 'string' ? req.body.phone : '';
  const order = await cancelOrder(req.params.id, req.user?.id ?? null, reason, req, phone);
  res.json(order);
}));

export default router;
