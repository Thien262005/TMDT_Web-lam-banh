// coupon.routes.js – mã giảm giá (công khai + admin).
// GET  /coupons/public          – danh sách công khai đang hiệu lực
// POST /coupons/validate        – kiểm tra mã khi thanh toán
// GET  /admin/coupons           – admin: danh sách tất cả        (marketing.manage)
// POST /admin/coupons           – admin: tạo mới                  (marketing.manage)
// PUT  /admin/coupons/:id       – admin: cập nhật                 (marketing.manage)
// PATCH /admin/coupons/:id/toggle – admin: bật/tắt               (marketing.manage)
// DELETE /admin/coupons/:id     – admin: xoá                      (marketing.manage)
import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/rbac.js';
import { asyncHandler } from '../utils/httpError.js';
import { parseId } from '../utils/ids.js';
import {
  getPublicCoupons,
  validateCoupon,
  adminListCoupons,
  adminCreateCoupon,
  adminUpdateCoupon,
  adminToggleCoupon,
  adminDeleteCoupon,
} from '../services/couponService.js';
import { recordAudit } from '../utils/audit.js';

/* ---------- Router công khai (tiền tố /coupons) ---------- */
export const couponPublicRouter = Router();

couponPublicRouter.get('/public', asyncHandler(async (req, res) => {
  const coupons = await getPublicCoupons();
  res.json(coupons);
}));

couponPublicRouter.post('/validate', asyncHandler(async (req, res) => {
  const { code, subtotal } = req.body;
  const coupon = await validateCoupon(code, Number(subtotal) || 0);
  res.json(coupon);
}));

/* ---------- Router admin (tiền tố /admin, ghép vào admin.order.routes hoặc index) ---------- */
export const couponAdminRouter = Router();

couponAdminRouter.get('/coupons',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    const coupons = await adminListCoupons();
    res.json(coupons);
  }),
);

couponAdminRouter.post('/coupons',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    const coupon = await adminCreateCoupon(req.body);
    await recordAudit({
      userId: req.user.id, action: 'coupon.create', targetType: 'coupon', targetId: coupon.id,
      detail: { code: coupon.code, type: coupon.type, value: coupon.value },
    }, req);
    res.status(201).json(coupon);
  }),
);

couponAdminRouter.put('/coupons/:id',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    const id = parseId('cp', req.params.id);
    const coupon = await adminUpdateCoupon(id, req.body);
    await recordAudit({
      userId: req.user.id, action: 'coupon.update', targetType: 'coupon', targetId: coupon.id,
      detail: { code: coupon.code, type: coupon.type, value: coupon.value },
    }, req);
    res.json(coupon);
  }),
);

couponAdminRouter.patch('/coupons/:id/toggle',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    const id = parseId('cp', req.params.id);
    const coupon = await adminToggleCoupon(id);
    await recordAudit({
      userId: req.user.id, action: 'coupon.toggle', targetType: 'coupon', targetId: coupon.id,
      detail: { isActive: coupon.isActive },
    }, req);
    res.json(coupon);
  }),
);

couponAdminRouter.delete('/coupons/:id',
  requireAuth, requirePermission('marketing.manage'),
  asyncHandler(async (req, res) => {
    const id = parseId('cp', req.params.id);
    await adminDeleteCoupon(id);
    await recordAudit({
      userId: req.user.id, action: 'coupon.delete', targetType: 'coupon', targetId: req.params.id,
    }, req);
    res.status(204).send();
  }),
);
