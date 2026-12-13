// auth.routes.js – /api/auth/*  (đăng ký, đăng nhập, hồ sơ, đổi/quên mật khẩu, sổ địa chỉ)
import { Router } from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { requireAuth } from '../middlewares/auth.js';
import {
  changePasswordLimiter, forgotLimiter, loginLimiter, registerLimiter, resetLimiter,
} from '../middlewares/rateLimit.js';
import * as auth from '../services/authService.js';

const router = Router();

router.post('/register', registerLimiter, asyncHandler(async (req, res) => {
  res.status(201).json(await auth.register(req.body, req));
}));

router.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  res.json(await auth.login(req.body, req));
}));

// JWT là stateless nên đăng xuất = Frontend xoá token. Endpoint này để đúng contract (204).
router.post('/logout', requireAuth, (req, res) => res.status(204).end());

router.get('/me', requireAuth, asyncHandler(async (req, res) => {
  res.json(await auth.getMe(req.user.id));
}));

router.patch('/me', requireAuth, asyncHandler(async (req, res) => {
  res.json(await auth.updateProfile(req.user.id, req.body));
}));

router.post('/forgot-password', forgotLimiter, asyncHandler(async (req, res) => {
  res.json(await auth.requestPasswordReset(req.body));
}));

router.post('/reset-password', resetLimiter, asyncHandler(async (req, res) => {
  res.json(await auth.resetPassword(req.body, req));
}));

router.post('/change-password', requireAuth, changePasswordLimiter, asyncHandler(async (req, res) => {
  res.json(await auth.changePassword(req.user.id, req.body, req));
}));

router.put('/addresses', requireAuth, asyncHandler(async (req, res) => {
  res.json(await auth.saveAddresses(req.user.id, req.body));
}));

export default router;
