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
import { query, queryOne } from '../config/db.js';
import { parseId } from '../utils/ids.js';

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
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const shortages = [];

  for (const item of items) {
    const pid = parseId('p', item.productId);
    const vid = item.sizeId ? null : null; // sizeId = variant_code, cần resolve
    if (!pid) continue;

    // Resolve variant_code → variant row
    const variantCode = item.sizeId ?? null;
    const pv = variantCode
      ? await queryOne(
          'SELECT pv.*, p.track_stock, p.name AS product_name FROM product_variants pv INNER JOIN products p ON p.id = pv.product_id WHERE pv.product_id = ? AND pv.variant_code = ? AND pv.is_active = 1 LIMIT 1',
          [pid, variantCode],
        )
      : await queryOne(
          'SELECT pv.*, p.track_stock, p.name AS product_name FROM product_variants pv INNER JOIN products p ON p.id = pv.product_id WHERE pv.product_id = ? AND pv.is_active = 1 ORDER BY pv.sort_order ASC LIMIT 1',
          [pid],
        );

    if (!pv || !pv.track_stock) continue; // không theo dõi tồn → luôn ok

    const requested = Number(item.quantity) || 1;
    if (pv.stock < requested) {
      shortages.push({
        productId: item.productId,
        productName: pv.product_name,
        sizeId: pv.variant_code,
        sizeLabel: pv.size_label,
        requested,
        available: pv.stock,
      });
    }
  }

  res.json({ ok: shortages.length === 0, shortages });
}));

export default router;
