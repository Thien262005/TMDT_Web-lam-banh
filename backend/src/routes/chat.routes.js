// chat.routes.js – API Trợ lý AI cho khách hàng và quản trị viên.
//   POST /api/chat/customer  (công khai, có thể đính kèm JWT khách hàng)
//   POST /api/chat/admin     (bắt buộc đăng nhập + quyền ai.use)
import { Router } from 'express';
import { optionalAuth, requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/rbac.js';
import { chatLimiter } from '../middlewares/rateLimit.js';
import { asyncHandler } from '../utils/httpError.js';
import { handleCustomerChat } from '../services/customerChatService.js';
import { handleAdminChat } from '../services/adminChatService.js';

const router = Router();

router.post('/customer',
  optionalAuth,
  chatLimiter,
  asyncHandler(async (req, res) => {
    const result = await handleCustomerChat(req.body, req.user || null);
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

export default router;
