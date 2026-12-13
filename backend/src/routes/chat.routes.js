// chat.routes.js – API Trợ lý AI & lịch sử hội thoại cho khách hàng và quản trị viên.
//   POST   /api/chat/customer              (công khai, có thể đính kèm JWT khách hàng)
//   GET    /api/chat/customer/sessions     (khách đã đăng nhập xem danh sách phiên chat)
//   GET    /api/chat/customer/sessions/:id (chi tiết phiên chat của chính mình)
//   DELETE /api/chat/customer/sessions/:id (xoá phiên chat của chính mình)
//   POST   /api/chat/admin                 (bắt buộc đăng nhập + quyền ai.use)
//   GET    /api/chat/admin/sessions        (danh sách phiên chat admin của chính mình)
//   GET    /api/chat/admin/sessions/:id    (chi tiết phiên chat admin)
//   DELETE /api/chat/admin/sessions/:id    (xoá phiên chat admin)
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
  asyncHandler(async (req, res) => {
    const items = await listChatSessions(req.user.id, 'customer', req.query.limit);
    res.json({ items });
  }),
);

router.get('/customer/sessions/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const detail = await getChatSessionDetail(req.params.id, req.user.id, 'customer');
    res.json(detail);
  }),
);

router.delete('/customer/sessions/:id',
  requireAuth,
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
  asyncHandler(async (req, res) => {
    const items = await listChatSessions(req.user.id, 'admin', req.query.limit);
    res.json({ items });
  }),
);

router.get('/admin/sessions/:id',
  requireAuth,
  requirePermission('ai.use'),
  asyncHandler(async (req, res) => {
    const detail = await getChatSessionDetail(req.params.id, req.user.id, 'admin');
    res.json(detail);
  }),
);

router.delete('/admin/sessions/:id',
  requireAuth,
  requirePermission('ai.use'),
  asyncHandler(async (req, res) => {
    const result = await deleteChatSession(req.params.id, req.user.id, 'admin');
    res.json(result);
  }),
);

export default router;
