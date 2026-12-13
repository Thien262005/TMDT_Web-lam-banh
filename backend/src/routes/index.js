// routes/index.js – gom tất cả router dưới tiền tố /api.
import { Router } from 'express';
import authRoutes from './auth.routes.js';
import catalogRoutes from './catalog.routes.js';
import adminCatalogRoutes from './admin.catalog.routes.js';
import adminRolesRoutes from './admin.roles.routes.js';
import adminAuditRoutes from './admin.audit.routes.js';
import customCakeRoutes from './customCake.routes.js';
// --- Người C: Giỏ hàng + Đơn hàng + Thanh toán ---
import cartRoutes from './cart.routes.js';
import orderRoutes from './order.routes.js';
import adminOrderRoutes from './admin.order.routes.js';
import { paymentPublicRouter, webhookRouter } from './payment.routes.js';
import { couponPublicRouter, couponAdminRouter } from './coupon.routes.js';
import inventoryPublicRoutes from './inventory.public.routes.js';
import { settingsPublicRouter, settingsAdminRouter } from './settings.routes.js';
import adminInventoryRoutes from './admin.inventory.routes.js';
// --- Người D: Thống kê + AI + Setting ---
import adminStatisticsRoutes from './admin.statistics.routes.js';
import chatRoutes from './chat.routes.js';

const router = Router();

router.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// --- Người B: Auth + Sản phẩm ---
router.use('/auth', authRoutes);
router.use('/admin', adminCatalogRoutes);   // /admin/products, /admin/categories, /admin/upload
router.use('/admin', adminRolesRoutes);     // /admin/roles*, /admin/staff*  (roles.manage)
router.use('/admin', adminAuditRoutes);     // /admin/audit-logs             (audit.view)
router.use('/custom-cake', customCakeRoutes); // /custom-cake/options (công khai)
router.use('/', catalogRoutes);             // /categories, /filters, /products...

// --- Người C: Giỏ hàng + Đơn hàng + Thanh toán ---
router.use('/cart', cartRoutes);            // /cart (GET/POST/PATCH/DELETE) + /cart/inventory-check
router.use('/orders', orderRoutes);         // /orders (POST/GET) + /orders/:id/cancel
router.use('/payments', paymentPublicRouter); // /payments/:code/simulate (chỉ bật khi PAYMENT_SANDBOX=true)
router.use('/webhooks', webhookRouter);       // /webhooks/sepay (không JWT, HMAC-SHA256)
router.use('/admin', adminOrderRoutes);     // /admin/stats, /admin/orders*, /admin/customers*
router.use('/coupons', couponPublicRouter); // /coupons/public, /coupons/validate
router.use('/admin', couponAdminRouter);    // /admin/coupons* (marketing.manage)
router.use('/inventory', inventoryPublicRoutes); // /inventory/check-cart, /inventory/custom-capacity
router.use('/', settingsPublicRouter);          // /settings/public, /banners, /testimonials, /newsletter
router.use('/admin', settingsAdminRouter);       // /admin/settings*, /admin/banners*
router.use('/admin', adminInventoryRoutes);     // /admin/inventory*, /admin/inventory/logs, /adjust

// --- Người D: Thống kê + AI + Setting ---
router.use('/admin', adminStatisticsRoutes);    // /admin/statistics/*
router.use('/chat', chatRoutes);                // /chat/customer, /chat/admin

export default router;
