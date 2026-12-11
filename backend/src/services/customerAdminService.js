// customerAdminService.js – quản lý khách hàng (admin): danh sách, chi tiết, khoá/mở.
import { pool, query, queryOne } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId, parseId } from '../utils/ids.js';
import { buildPublicUser } from './userService.js';

/* ---------- Danh sách khách hàng: trả MẢNG đúng形状 Frontend đang đọc ---------- */
export async function adminListCustomers({ q = '', status = 'all' } = {}) {
  const wheres = ["u.role = 'customer'"];
  const params = [];

  if (status === 'active')   wheres.push("u.status = 'active'");
  if (status === 'locked')   wheres.push("u.status = 'locked'");

  if (q) {
    const kw = `%${q}%`;
    wheres.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.phone LIKE ?)');
    params.push(kw, kw, kw);
  }

  const where = `WHERE ${wheres.join(' AND ')}`;

  const rows = await query(
    `SELECT u.id, u.full_name, u.email, u.phone, u.status, u.avatar_url, u.created_at,
            COUNT(DISTINCT o.id) AS order_count,
            COALESCE(SUM(CASE WHEN o.status <> 'cancelled' THEN o.total_amount END), 0) AS total_spent
     FROM users u
     LEFT JOIN orders o ON o.user_id = u.id
     ${where}
     GROUP BY u.id
     ORDER BY u.created_at DESC`,
    params,
  );

  return rows.map((r) => ({
    id: toApiId('u', r.id),
    fullName: r.full_name,
    email: r.email,
    phone: r.phone,
    role: 'customer',
    avatarUrl: r.avatar_url ?? null,
    isLocked: r.status === 'locked',
    orderCount: Number(r.order_count),
    totalSpent: Number(r.total_spent),
    createdAt: String(r.created_at).slice(0, 10),
  }));
}

/* ---------- Chi tiết 1 khách hàng: trả { customer, orders } đúng FE ---------- */
export async function adminGetCustomer(rawId) {
  const id = parseId('u', rawId);
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID khách hàng không hợp lệ.');

  const row = await queryOne(
    `SELECT u.*, r.name AS role_name, r.badge AS role_badge, r.is_staff
     FROM users u INNER JOIN roles r ON r.code = u.role
     WHERE u.id = ? AND u.role = 'customer' LIMIT 1`,
    [id],
  );
  if (!row) throw new HttpError(404, 'USER_NOT_FOUND', 'Không tìm thấy khách hàng.');

  const user = await buildPublicUser(row);

  const orders = await query(
    `SELECT id, order_code, subtotal, shipping_fee, discount_amount, total_amount,
            status, payment_status, payment_method, delivery_date, delivery_slot,
            shipping_address, note, created_at
     FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`,
    [id],
  );

  return {
    customer: {
      ...user,
      orderCount: orders.length,
      totalSpent: orders
        .filter((o) => o.status !== 'cancelled')
        .reduce((s, o) => s + Number(o.total_amount), 0),
    },
    orders: orders.map((o) => ({
      id: toApiId('o', o.id),
      orderCode: o.order_code,
      subtotal: Number(o.subtotal),
      shippingFee: Number(o.shipping_fee),
      discount: Number(o.discount_amount),
      total: Number(o.total_amount),
      status: o.status,
      paymentStatus: o.payment_status,
      paymentMethod: o.payment_method,
      deliveryDate: String(o.delivery_date).slice(0, 10),
      deliverySlot: o.delivery_slot,
      shippingAddress: o.shipping_address,
      note: o.note || '',
      createdAt: String(o.created_at),
    })),
  };
}

/* ---------- Khoá / Mở tài khoản khách ---------- */
export async function adminToggleLockCustomer(rawId) {
  const id = parseId('u', rawId);
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID khách hàng không hợp lệ.');

  const row = await queryOne(
    "SELECT id, status, role FROM users WHERE id = ? LIMIT 1",
    [id],
  );
  if (!row) throw new HttpError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.');
  if (row.role !== 'customer') {
    throw new HttpError(400, 'NOT_CUSTOMER', 'Chỉ có thể khoá/mở tài khoản khách hàng qua API này.');
  }

  const newStatus = row.status === 'active' ? 'locked' : 'active';
  await pool.query('UPDATE users SET status = ?, updated_at = NOW() WHERE id = ?', [newStatus, id]);

  const updated = await queryOne(
    `SELECT u.*, r.name AS role_name, r.badge AS role_badge, r.is_staff
     FROM users u INNER JOIN roles r ON r.code = u.role WHERE u.id = ? LIMIT 1`,
    [id],
  );
  return buildPublicUser(updated);
}
