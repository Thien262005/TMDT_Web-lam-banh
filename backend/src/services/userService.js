// userService.js – đọc/ghi tài khoản, quyền hạn (RBAC) và sổ địa chỉ.
// Dùng chung cho routes/auth và middlewares/auth.
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { toApiId } from '../utils/ids.js';

const USER_SELECT = `
  SELECT u.id, u.full_name, u.email, u.phone, u.password_hash, u.role, u.status,
         u.must_change_password, u.created_at,
         r.name AS role_name, r.badge AS role_badge, r.is_staff
  FROM users u
  INNER JOIN roles r ON r.code = u.role`;

export const findUserById = (id, conn = pool) => queryOne(`${USER_SELECT} WHERE u.id = ? LIMIT 1`, [id], conn);
export const findUserByEmail = (email, conn = pool) => queryOne(`${USER_SELECT} WHERE u.email = ? LIMIT 1`, [email], conn);

// Mảng khoá quyền của một vai trò. (Truy vấn riêng thay vì JSON_ARRAYAGG + LEFT JOIN
// vì với khách hàng — vai trò không có quyền nào — JSON_ARRAYAGG trả về [null].)
export async function getPermissions(roleCode, conn = pool) {
  const rows = await query('SELECT perm_key FROM role_permissions WHERE role_code = ? ORDER BY perm_key', [roleCode], conn);
  return rows.map((r) => r.perm_key);
}

export function toAddressDto(row) {
  return {
    id: toApiId('a', row.id),
    label: row.label,
    fullName: row.recipient_name,
    phone: row.recipient_phone,
    line: row.address_line,
    ward: row.ward,
    district: row.district,
    city: row.city,
    isDefault: Boolean(row.is_default),
  };
}

export async function getAddresses(userId, conn = pool) {
  const rows = await query(
    'SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id ASC',
    [userId],
    conn,
  );
  return rows.map(toAddressDto);
}

// Đối tượng `user` trả về cho Frontend (không bao giờ có password_hash)
export async function buildPublicUser(row, conn = pool) {
  const [permissions, addresses] = await Promise.all([getPermissions(row.role, conn), getAddresses(row.id, conn)]);
  return {
    id: toApiId('u', row.id),
    role: row.role,
    roleName: row.role_name,
    roleBadge: row.role_badge,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    isLocked: row.status === 'locked',
    mustChangePassword: Boolean(row.must_change_password),
    isStaff: Boolean(row.is_staff),
    permissions,
    addresses,
    createdAt: String(row.created_at).slice(0, 10),
  };
}

// Thay toàn bộ sổ địa chỉ của user (PUT /auth/addresses). Mỗi user tối đa 1 địa chỉ mặc định:
// lấy địa chỉ đầu tiên được đánh dấu isDefault; nếu không có cái nào thì chọn địa chỉ đầu danh sách.
export async function replaceAddresses(userId, list) {
  let defaultIndex = list.findIndex((a) => a.isDefault);
  if (defaultIndex === -1 && list.length > 0) defaultIndex = 0;

  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM addresses WHERE user_id = ?', [userId]);
    for (let i = 0; i < list.length; i += 1) {
      const a = list[i];
      await conn.query(
        `INSERT INTO addresses (user_id, label, recipient_name, recipient_phone, address_line, ward, district, city, is_default)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, a.label, a.fullName, a.phone, a.line, a.ward, a.district, a.city, i === defaultIndex ? 1 : 0],
      );
    }
  });
}
