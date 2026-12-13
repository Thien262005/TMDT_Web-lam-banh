// order.routes.js – đơn hàng phía khách.
// Tất cả routes theo đúng api-contract:
//   POST   /orders
//   GET    /orders/my          (cần token hoặc ?phone=...)
//   GET    /orders/lookup      (công khai, ?q=...)
//   GET    /orders/:id         (công khai – ai có mã đơn thì xem được)
//   POST   /orders/:id/cancel  (cần token hoặc kiểm tra phone)
import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middlewares/auth.js';
import { asyncHandler } from '../utils/httpError.js';
import {
  createOrder,
  getOrderByPublicId,
  listMyOrders,
  lookupOrders,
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

/* ---- GET /orders/my ---- */
// Cần token hoặc ?phone= để tra cứu
router.get('/my', optionalAuth, asyncHandler(async (req, res) => {
  const phone = typeof req.query.phone === 'string' ? req.query.phone.trim() : '';
  const orders = await listMyOrders(req.user?.id ?? null, phone);
  res.json(orders);
}));

/* ---- GET /orders/lookup ---- */
router.get('/lookup', asyncHandler(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const orders = await lookupOrders(q);
  res.json(orders);
}));

/* ---- GET /orders/:id ---- */
router.get('/:id', asyncHandler(async (req, res) => {
  const order = await getOrderByPublicId(req.params.id);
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
