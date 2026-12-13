// admin.order.routes.js – quản trị đơn hàng + thống kê + khách hàng.
// GET  /admin/stats
// GET  /admin/orders          (orders.view)
// PATCH /admin/orders/:id     (orders.update)
// GET  /admin/customers       (customers.manage → ẩn ý orders.view)
// GET  /admin/customers/:id   (customers.manage)
// PATCH /admin/customers/:id/toggle-lock (customers.manage)
import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission, requireAnyPermission } from '../middlewares/rbac.js';
import { asyncHandler } from '../utils/httpError.js';
import { parseId } from '../utils/ids.js';
import {
  adminListOrders,
  adminUpdateOrder,
  adminGetStats,
} from '../services/orderService.js';
import { adminConfirmPayment } from '../services/paymentService.js';
import {
  adminListCustomers,
  adminGetCustomer,
  adminToggleLockCustomer,
} from '../services/customerAdminService.js';
import { recordAudit } from '../utils/audit.js';

const router = Router();

/* ========== THỐNG KÊ ========== */

router.get('/stats',
  requireAuth, requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    const range = typeof req.query.range === 'string' ? req.query.range : '12m';
    const groupBy = typeof req.query.groupBy === 'string' ? req.query.groupBy : 'month';
    const data = await adminGetStats({ range, groupBy });
    res.json(data);
  }),
);

/* ========== ĐƠN HÀNG ========== */

router.get('/orders',
  requireAuth, requireAnyPermission('orders.view', 'orders.update'),
  asyncHandler(async (req, res) => {
    const q       = typeof req.query.q        === 'string' ? req.query.q.trim()      : '';
    const status  = typeof req.query.status   === 'string' ? req.query.status        : 'all';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom      : '';
    const dateTo  = typeof req.query.dateTo   === 'string' ? req.query.dateTo        : '';
    const page    = Number(req.query.page)    || 1;
    const pageSize = Number(req.query.pageSize) || 10;
    const result = await adminListOrders({ q, status, dateFrom, dateTo, page, pageSize });
    res.json(result);
  }),
);

router.patch('/orders/:id',
  requireAuth, requirePermission('orders.update'),
  asyncHandler(async (req, res) => {
    const { status, paymentStatus, note } = req.body;
    const order = await adminUpdateOrder(req.params.id, { status, paymentStatus, note }, req.user.id, req);
    res.json(order);
  }),
);

router.post('/orders/:id/confirm-payment',
  requireAuth, requirePermission('orders.view'), requirePermission('orders.update'),
  asyncHandler(async (req, res) => {
    const order = await adminConfirmPayment(req.params.id, req.body, req.user.id, req);
    res.json(order);
  }),
);

/* ========== KHÁCH HÀNG ========== */

router.get('/customers',
  requireAuth, requirePermission('customers.manage'),
  asyncHandler(async (req, res) => {
    const q        = typeof req.query.q       === 'string' ? req.query.q.trim() : '';
    const status   = typeof req.query.status  === 'string' ? req.query.status   : 'all';
    const page     = Number(req.query.page)   || 1;
    const pageSize = Number(req.query.pageSize) || 20;
    const result = await adminListCustomers({ q, status, page, pageSize });
    res.json(result);
  }),
);

router.get('/customers/:id',
  requireAuth, requirePermission('customers.manage'),
  asyncHandler(async (req, res) => {
    const customer = await adminGetCustomer(req.params.id);
    res.json(customer);
  }),
);

router.patch('/customers/:id/toggle-lock',
  requireAuth, requirePermission('customers.manage'),
  asyncHandler(async (req, res) => {
    const user = await adminToggleLockCustomer(req.params.id);
    recordAudit({
      userId: req.user.id,
      action: user.isLocked ? 'customer.lock' : 'customer.unlock',
      targetType: 'user',
      targetId: req.params.id,
      detail: { status: user.isLocked ? 'locked' : 'active' },
    }, req);
    res.json(user);
  }),
);

export default router;
