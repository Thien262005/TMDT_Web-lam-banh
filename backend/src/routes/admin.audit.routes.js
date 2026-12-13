// admin.audit.routes.js – GET /api/admin/audit-logs (quyền audit.view)
import { Router } from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/rbac.js';
import { listAuditLogs } from '../services/auditService.js';

const router = Router();

router.get('/audit-logs', requireAuth, requirePermission('audit.view'), asyncHandler(async (req, res) => {
  res.json(await listAuditLogs(req.query));
}));

export default router;
