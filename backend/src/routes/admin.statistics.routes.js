// admin.statistics.routes.js – các API thống kê Dashboard quản trị.
//   GET /api/admin/statistics/overview      (dashboard.view)
//   GET /api/admin/statistics/revenue       (dashboard.view)
//   GET /api/admin/statistics/top-products  (dashboard.view | products.manage)
//   GET /api/admin/statistics/orders        (dashboard.view | orders.view)
import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission, requireAnyPermission } from '../middlewares/rbac.js';
import { asyncHandler } from '../utils/httpError.js';
import { qstr } from '../services/catalogService.js';
import {
  getOverviewStats,
  getRevenueStats,
  getTopProductsStats,
  getOrderStats,
} from '../services/statisticsService.js';

const router = Router();

router.get('/statistics/overview',
  requireAuth, requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    const data = await getOverviewStats({
      range: qstr(req.query.range),
      startDate: qstr(req.query.startDate),
      endDate: qstr(req.query.endDate),
      dateFrom: qstr(req.query.dateFrom),
      dateTo: qstr(req.query.dateTo),
    });
    res.json(data);
  }),
);

router.get('/statistics/revenue',
  requireAuth, requirePermission('dashboard.view'),
  asyncHandler(async (req, res) => {
    const data = await getRevenueStats({
      range: qstr(req.query.range),
      groupBy: qstr(req.query.groupBy),
      startDate: qstr(req.query.startDate),
      endDate: qstr(req.query.endDate),
      dateFrom: qstr(req.query.dateFrom),
      dateTo: qstr(req.query.dateTo),
      date: qstr(req.query.date),
      month: qstr(req.query.month),
      compare: qstr(req.query.compare),
    });
    res.json(data);
  }),
);

router.get('/statistics/top-products',
  requireAuth, requireAnyPermission('dashboard.view', 'products.manage'),
  asyncHandler(async (req, res) => {
    const data = await getTopProductsStats({
      limit: qstr(req.query.limit),
      sortBy: qstr(req.query.sortBy),
      range: qstr(req.query.range),
      date: qstr(req.query.date),
      month: qstr(req.query.month),
      startDate: qstr(req.query.startDate),
      endDate: qstr(req.query.endDate),
      dateFrom: qstr(req.query.dateFrom),
      dateTo: qstr(req.query.dateTo),
    });
    res.json(data);
  }),
);

router.get('/statistics/orders',
  requireAuth, requireAnyPermission('dashboard.view', 'orders.view'),
  asyncHandler(async (req, res) => {
    const data = await getOrderStats({
      range: qstr(req.query.range),
      startDate: qstr(req.query.startDate),
      endDate: qstr(req.query.endDate),
      dateFrom: qstr(req.query.dateFrom),
      dateTo: qstr(req.query.dateTo),
      date: qstr(req.query.date),
      month: qstr(req.query.month),
    });
    res.json(data);
  }),
);

export default router;
