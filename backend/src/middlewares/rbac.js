// rbac.js – phân quyền theo 12 `permission_key` (api-contract phần "Phân quyền cho backend").
// Dùng SAU requireAuth:
//   router.get('/admin/products', requireAuth, requireAnyPermission('products.manage', 'inventory.view'), handler);
//   router.post('/admin/products', requireAuth, requirePermission('products.manage'), handler);
import { HttpError } from '../utils/httpError.js';

// Các kiểm tra chung: đã đăng nhập, không bị khoá, không bắt buộc đổi mật khẩu, là nhân sự nội bộ
function assertStaffAccess(user) {
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
  if (user.status === 'locked') throw new HttpError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khoá.');
  if (user.mustChangePassword) {
    throw new HttpError(403, 'PASSWORD_CHANGE_REQUIRED', 'Vui lòng đổi mật khẩu tạm trước khi sử dụng hệ thống.');
  }
  if (!user.isStaff) throw new HttpError(403, 'FORBIDDEN', 'Tài khoản khách hàng không có quyền quản trị.');
}

// Cần ĐỦ tất cả các quyền được liệt kê
export function requirePermission(...requiredKeys) {
  return (req, res, next) => {
    try {
      assertStaffAccess(req.user);
      const perms = new Set(req.user.permissions || []);
      const ok = req.user.role === 'admin' || requiredKeys.every((k) => perms.has(k));
      if (!ok) throw new HttpError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.', { required: requiredKeys });
      next();
    } catch (error) {
      next(error);
    }
  };
}

// Chỉ cần MỘT trong các quyền được liệt kê
export function requireAnyPermission(...keys) {
  return (req, res, next) => {
    try {
      assertStaffAccess(req.user);
      const perms = new Set(req.user.permissions || []);
      const ok = req.user.role === 'admin' || keys.some((k) => perms.has(k));
      if (!ok) throw new HttpError(403, 'FORBIDDEN', 'Bạn không có quyền thực hiện thao tác này.', { requiredAny: keys });
      next();
    } catch (error) {
      next(error);
    }
  };
}
