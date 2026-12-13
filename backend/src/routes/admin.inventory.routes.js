// admin.inventory.routes.js – trang Kho hàng admin.
// GET  /admin/inventory           (inventory.view hoặc inventory.adjust)
// GET  /admin/inventory/logs      (inventory.view hoặc inventory.adjust)
// POST /admin/inventory/adjust    (inventory.adjust)
import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission, requireAnyPermission } from '../middlewares/rbac.js';
import { asyncHandler } from '../utils/httpError.js';
import {
  adminListInventory,
  adminAdjustStock,
  adminListInventoryLogs,
} from '../services/inventoryAdminService.js';

const router = Router();

const qstr = (v) => (typeof v === 'string' ? v.trim() : '');

router.get('/inventory',
  requireAuth, requireAnyPermission('inventory.view', 'inventory.adjust'),
  asyncHandler(async (req, res) => {
    const result = await adminListInventory({
      q: qstr(req.query.q),
      status: qstr(req.query.status) || 'all',
      sort: qstr(req.query.sort) || 'stock-asc',
    });
    res.json(result);
  }),
);

router.get('/inventory/logs',
  requireAuth, requireAnyPermission('inventory.view', 'inventory.adjust'),
  asyncHandler(async (req, res) => {
    const result = await adminListInventoryLogs({
      productId: qstr(req.query.productId),
      reason: qstr(req.query.reason) || 'all',
      dateFrom: qstr(req.query.dateFrom),
      dateTo: qstr(req.query.dateTo),
      page: Number(req.query.page) || 1,
      pageSize: Number(req.query.pageSize) || 10,
    });
    res.json(result);
  }),
);

router.post('/inventory/adjust',
  requireAuth, requirePermission('inventory.adjust'),
  asyncHandler(async (req, res) => {
    const result = await adminAdjustStock(req.body || {}, req.user.id, req);
    res.json(result);
  }),
);

export default router;
