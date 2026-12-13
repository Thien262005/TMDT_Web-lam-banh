// admin.roles.routes.js – /api/admin/roles* và /api/admin/staff* (quyền roles.manage).
// Guard gắn riêng cho từng tiền tố (không router.use toàn cục) để không chặn nhầm các router /admin khác.
import { Router } from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { requireAuth } from '../middlewares/auth.js';
import { requirePermission } from '../middlewares/rbac.js';
import * as roles from '../services/roleAdminService.js';
import * as staff from '../services/staffAdminService.js';

const router = Router();
const guard = [requireAuth, requirePermission('roles.manage')];
router.use('/roles', ...guard);
router.use('/staff', ...guard);

/* ----- Vai trò & ma trận quyền ----- */
router.get('/roles', asyncHandler(async (req, res) => {
  res.json(await roles.listRoles());
}));
router.post('/roles', asyncHandler(async (req, res) => {
  res.status(201).json(await roles.createRole(req.body, req.user, req));
}));
router.put('/roles/:code', asyncHandler(async (req, res) => {
  res.json(await roles.updateRole(req.params.code, req.body, req.user, req));
}));
router.patch('/roles/:code/permissions', asyncHandler(async (req, res) => {
  res.json(await roles.toggleRolePermission(req.params.code, req.body, req.user, req));
}));
router.delete('/roles/:code', asyncHandler(async (req, res) => {
  res.json(await roles.deleteRole(req.params.code, req.user, req));
}));

/* ----- Nhân sự nội bộ ----- */
router.get('/staff', asyncHandler(async (req, res) => {
  res.json(await staff.listStaff(req.query));
}));
router.post('/staff', asyncHandler(async (req, res) => {
  res.status(201).json(await staff.createStaff(req.body, req.user, req));
}));
router.post('/staff/:id/reset-password', asyncHandler(async (req, res) => {
  res.set('Cache-Control', 'no-store'); // phản hồi chứa mật khẩu tạm, chỉ hiện 1 lần
  res.json(await staff.resetStaffPassword(req.params.id, req.body, req.user, req));
}));
router.patch('/staff/:id/role', asyncHandler(async (req, res) => {
  res.json(await staff.changeStaffRole(req.params.id, req.body, req.user, req));
}));
router.patch('/staff/:id/toggle-lock', asyncHandler(async (req, res) => {
  res.json(await staff.toggleStaffLock(req.params.id, req.user, req));
}));

export default router;
