// routes/index.js – gom tất cả router dưới tiền tố /api.
// Các thành viên khác chỉ cần thêm 1 dòng `router.use(...)` cho phần của mình ở mục "MODULE KHÁC".
import { Router } from 'express';
import authRoutes from './auth.routes.js';
import catalogRoutes from './catalog.routes.js';
import adminCatalogRoutes from './admin.catalog.routes.js';
import adminRolesRoutes from './admin.roles.routes.js';
import adminAuditRoutes from './admin.audit.routes.js';
import customCakeRoutes from './customCake.routes.js';

const router = Router();

router.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// --- Người B: Auth + Sản phẩm ---
router.use('/auth', authRoutes);
router.use('/admin', adminCatalogRoutes);   // /admin/products, /admin/categories, /admin/upload
router.use('/admin', adminRolesRoutes);     // /admin/roles*, /admin/staff*  (roles.manage)
router.use('/admin', adminAuditRoutes);     // /admin/audit-logs             (audit.view)
router.use('/custom-cake', customCakeRoutes); // /custom-cake/options (công khai)
router.use('/', catalogRoutes);             // /categories, /filters, /products...

// --- MODULE KHÁC (Người A/C/D...): thêm router của bạn tại đây, ví dụ:
// router.use('/orders', orderRoutes);
// router.use('/admin', adminOrderRoutes);   // nhớ dùng requireAuth + requirePermission(...)

export default router;
