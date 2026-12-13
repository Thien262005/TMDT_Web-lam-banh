// catalog.routes.js – API công khai: danh mục, bộ lọc, sản phẩm, đánh giá.
import { Router } from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { optionalAuth } from '../middlewares/auth.js';
import { reviewLimiter } from '../middlewares/rateLimit.js';
import * as catalog from '../services/catalogService.js';

const router = Router();

router.get('/categories', asyncHandler(async (req, res) => {
  res.json(await catalog.listPublicCategories());
}));

router.get('/filters', asyncHandler(async (req, res) => {
  res.json(await catalog.getFilterOptions());
}));

router.get('/products', asyncHandler(async (req, res) => {
  res.json(await catalog.listProducts(req.query));
}));

router.get('/products/:slug/related', asyncHandler(async (req, res) => {
  res.json(await catalog.listRelatedProducts(req.params.slug, req.query.limit));
}));

router.get('/products/:id/reviews', asyncHandler(async (req, res) => {
  res.json(await catalog.listReviews(req.params.id, req.query.limit));
}));

// Khách vãng lai vẫn được đánh giá; nếu có token hợp lệ thì gắn với tài khoản
router.post('/products/:id/reviews', reviewLimiter, optionalAuth, asyncHandler(async (req, res) => {
  res.status(201).json(await catalog.createReview(req.params.id, req.body, req.user));
}));

router.get('/products/:slug', asyncHandler(async (req, res) => {
  res.json(await catalog.getPublicProductBySlug(req.params.slug));
}));

export default router;
