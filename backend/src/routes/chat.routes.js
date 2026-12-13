// chat.routes.js – API Trợ lý AI & lịch sử hội thoại bảo mật (mã phiên khó đoán + rate-limit + kiểm tra chủ sở hữu).
//   POST   /api/chat/customer              (công khai / đăng nhập, chatLimiter)
//   GET    /api/chat/customer/sessions     (bắt buộc đăng nhập, chỉ liệt kê phiên của chính mình)
//   GET    /api/chat/customer/sessions/:id (chủ sở hữu, hoặc khách vãng lai giữ đúng mã phiên ẩn danh)
//   DELETE /api/chat/customer/sessions/:id (bắt buộc đăng nhập, chỉ chủ sở hữu)
//   POST   /api/chat/admin                 (bắt buộc đăng nhập + quyền ai.use, chatLimiter)
//   GET    /api/chat/admin/sessions        (bắt buộc đăng nhập + quyền ai.use)
//   GET    /api/chat/admin/sessions/:id    (bắt buộc đăng nhập + quyền ai.use, chỉ chủ sở hữu)
//   DELETE /api/chat/admin/sessions/:id    (bắt buộc đăng nhập + quyền ai.use, chỉ chủ sở hữu)
import { Router } from 'express';
import { optionalAuth, requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/rbac.js';
import { chatLimiter } from '../middlewares/rateLimit.js';
import { asyncHandler } from '../utils/httpError.js';
import { handleCustomerChat } from '../services/customerChatService.js';
import { handleAdminChat } from '../services/adminChatService.js';
import { listChatSessions, getChatSessionDetail, deleteChatSession } from '../services/chatHistoryService.js';

const router = Router();

router.post('/customer',
  optionalAuth,
  chatLimiter,
  asyncHandler(async (req, res) => {
    const result = await handleCustomerChat(req.body, req.user || null);
    res.json(result);
  }),
);

router.get('/customer/sessions',
  requireAuth,
  chatLimiter,
  asyncHandler(async (req, res) => {
    const items = await listChatSessions(req.user.id, 'customer', req.query.limit);
    res.json({ items });
  }),
);

router.get('/customer/sessions/:id',
  optionalAuth,
  chatLimiter,
  asyncHandler(async (req, res) => {
    const detail = await getChatSessionDetail(req.params.id, req.user?.id ?? null, 'customer');
    res.json(detail);
  }),
);

router.delete('/customer/sessions/:id',
  requireAuth,
  chatLimiter,
  asyncHandler(async (req, res) => {
    const result = await deleteChatSession(req.params.id, req.user.id, 'customer');
    res.json(result);
  }),
);

router.post('/admin',
  requireAuth,
  requirePermission('ai.use'),
  chatLimiter,
  asyncHandler(async (req, res) => {
    const result = await handleAdminChat(req.body, req.user);
    res.json(result);
  }),
);

router.get('/admin/sessions',
  requireAuth,
  requirePermission('ai.use'),
  chatLimiter,
  asyncHandler(async (req, res) => {
    const items = await listChatSessions(req.user.id, 'admin', req.query.limit);
    res.json({ items });
  }),
);

router.get('/admin/sessions/:id',
  requireAuth,
  requirePermission('ai.use'),
  chatLimiter,
  asyncHandler(async (req, res) => {
    const detail = await getChatSessionDetail(req.params.id, req.user.id, 'admin');
    res.json(detail);
  }),
);

router.delete('/admin/sessions/:id',
  requireAuth,
  requirePermission('ai.use'),
  chatLimiter,
  asyncHandler(async (req, res) => {
    const result = await deleteChatSession(req.params.id, req.user.id, 'admin');
    res.json(result);
  }),
);

export default router;
