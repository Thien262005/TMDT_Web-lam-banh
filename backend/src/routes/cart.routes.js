// cart.routes.js – giỏ hàng server-side (cần đăng nhập).
// POST /cart/inventory-check và GET /inventory/custom-capacity là công khai (không cần token).
import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middlewares/auth.js';
import { asyncHandler } from '../utils/httpError.js';
import {
  getCartByUser,
  upsertCartItem,
  updateCartItemQty,
  removeCartItem,
  clearCart,
} from '../services/cartService.js';
import { checkCartStock } from '../services/inventoryAdminService.js';

const router = Router();

/* ---- GET /cart – lấy giỏ hàng ---- */
router.get('/', requireAuth, asyncHandler(async (req, res) => {
  const items = await getCartByUser(req.user.id);
  res.json(items);
}));

/* ---- POST /cart – thêm hoặc gộp dòng ---- */
router.post('/', requireAuth, asyncHandler(async (req, res) => {
  const items = await upsertCartItem(req.user.id, req.body);
  res.status(201).json(items);
}));

/* ---- PATCH /cart/:id – cập nhật số lượng ---- */
router.patch('/:id', requireAuth, asyncHandler(async (req, res) => {
  const { quantity } = req.body;
  const items = await updateCartItemQty(req.user.id, req.params.id, quantity);
  res.json(items);
}));

/* ---- DELETE /cart/:id – xoá 1 dòng ---- */
router.delete('/:id', requireAuth, asyncHandler(async (req, res) => {
  const items = await removeCartItem(req.user.id, req.params.id);
  res.json(items);
}));

/* ---- DELETE /cart – xoá toàn bộ giỏ ---- */
router.delete('/', requireAuth, asyncHandler(async (req, res) => {
  await clearCart(req.user.id);
  res.json([]);
}));

/* ==========================================================================
   POST /inventory/check-cart – kiểm tra tồn kho cho giỏ hàng (công khai)
   ========================================================================== */
router.post('/inventory-check', asyncHandler(async (req, res) => {
  res.json(await checkCartStock(req.body?.items));
}));

export default router;
