// auth.js – xác thực JWT.
//
// Nguyên tắc (api-contract mục 2): JWT chỉ chứa { sub, role, isStaff }. Mỗi request, middleware
// TẢI LẠI trạng thái tài khoản + quyền từ DB, nên khoá tài khoản / đổi vai trò / thu hồi quyền
// có hiệu lực NGAY, không phải chờ token hết hạn.
//
// Sau khi qua requireAuth, `req.user` có dạng (các module khác của nhóm cứ dùng):
//   { id: 7 (số, dùng làm tham số SQL), publicId: 'u7', role, roleName, fullName, email, phone,
//     status: 'active', isStaff: true, mustChangePassword: false, permissions: ['orders.view', ...] }
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { HttpError, asyncHandler } from '../utils/httpError.js';
import { toApiId, parseId } from '../utils/ids.js';
import { findUserById, getPermissions } from '../services/userService.js';

export function signToken(userRow) {
  return jwt.sign(
    { sub: String(userRow.id), role: userRow.role, isStaff: Boolean(userRow.is_staff) },
    env.jwtSecret,
    { algorithm: 'HS256', expiresIn: env.jwtExpiresIn },
  );
}

function readBearerToken(req) {
  const header = req.headers.authorization || '';
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match ? match[1] : null;
}

const INVALID_SESSION = 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.';

// Trả về req.user hoặc ném HttpError. `null` nghĩa là không có token.
async function authenticate(req) {
  const token = readBearerToken(req);
  if (!token) return null;

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch (error) {
    throw new HttpError(401, 'UNAUTHORIZED', INVALID_SESSION);
  }

  const userId = parseId('', payload.sub);
  const row = userId ? await findUserById(userId) : null;
  if (!row) throw new HttpError(401, 'UNAUTHORIZED', INVALID_SESSION);

  return {
    id: row.id,
    publicId: toApiId('u', row.id),
    role: row.role,
    roleName: row.role_name,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    status: row.status,
    isStaff: Boolean(row.is_staff),
    mustChangePassword: Boolean(row.must_change_password),
    permissions: await getPermissions(row.role),
  };
}

// Bắt buộc đăng nhập. Tài khoản bị khoá -> 403 ACCOUNT_LOCKED.
export const requireAuth = asyncHandler(async (req, res, next) => {
  const user = await authenticate(req);
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.');
  if (user.status === 'locked') throw new HttpError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khoá. Vui lòng liên hệ cửa hàng.');
  req.user = user;
  next();
});

// Đăng nhập là tuỳ chọn (vd: gửi đánh giá khi chưa đăng nhập). Token sai/hết hạn -> coi như khách vãng lai.
export const optionalAuth = asyncHandler(async (req, res, next) => {
  try {
    const user = await authenticate(req);
    if (user && user.status !== 'locked') req.user = user;
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
  }
  next();
});
