// admin.catalog.routes.js – /api/admin/products*, /api/admin/categories*, /api/admin/upload
// Phân quyền (api-contract): products.manage cho mọi thao tác ghi;
// GET /admin/products còn cho phép inventory.view (xem danh sách ở trang Kho hàng).
import { Router } from 'express';
import { asyncHandler, HttpError } from '../utils/httpError.js';
import { requireAuth } from '../middlewares/auth.js';
import { requireAnyPermission, requirePermission } from '../middlewares/rbac.js';
import { uploadSingleImage } from '../middlewares/upload.js';
import { saveImageBuffer } from '../utils/images.js';
import { listProducts } from '../services/catalogService.js';
import * as products from '../services/productAdminService.js';
import * as categories from '../services/categoryAdminService.js';

const router = Router();
router.use('/products', requireAuth);
router.use('/categories', requireAuth);
router.use('/upload', requireAuth);

/* ----- Sản phẩm ----- */
router.get('/products', requireAnyPermission('products.manage', 'inventory.view'), asyncHandler(async (req, res) => {
  res.json(await listProducts(req.query, { admin: true }));
}));
router.post('/products', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.status(201).json(await products.saveProduct(req.body, null, req.user.id));
}));
router.put('/products/:id', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.json(await products.saveProduct(req.body, req.params.id, req.user.id));
}));
router.patch('/products/:id/toggle', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.json(await products.toggleProduct(req.params.id));
}));
router.delete('/products/:id', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.json(await products.deleteProduct(req.params.id, req.user.id, req));
}));

/* ----- Danh mục ----- */
router.get('/categories', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.json(await categories.adminListCategories());
}));
router.post('/categories', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.status(201).json(await categories.saveCategory(req.body));
}));
router.put('/categories/:id', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.json(await categories.saveCategory(req.body, req.params.id));
}));
router.patch('/categories/:id/toggle', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.json(await categories.toggleCategory(req.params.id));
}));
router.delete('/categories/:id', requirePermission('products.manage'), asyncHandler(async (req, res) => {
  res.json(await categories.deleteCategory(req.params.id, req.user.id, req));
}));

/* ----- Upload ảnh (multipart/form-data, trường "file") ----- */
// Cho cả người quản lý sản phẩm lẫn marketing (ảnh banner) dùng chung.
router.post('/upload', requireAnyPermission('products.manage', 'marketing.manage'), (req, res, next) => {
  uploadSingleImage(req, res, (err) => {
    if (err) return next(err);
    if (!req.file) return next(new HttpError(400, 'INVALID_IMAGE', 'Vui lòng chọn một ảnh PNG, JPG hoặc WebP.'));
    return saveImageBuffer(req.file.buffer)
      .then((saved) => res.status(201).json(saved))
      .catch(next);
  });
});

export default router;
