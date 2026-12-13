// customers.js – quản lý khách hàng cho admin
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait } from '../mocks/db.js';
import { removeAccents } from '../utils/format.js';
import { requirePermission } from './roles.js';
import { adaptOrderFromApi } from './orders.js';

function sanitize(user) {
  const copy = Object.assign({}, user);
  delete copy.password;
  return copy;
}

export async function adminListCustomers({ q = '', status = 'all' } = {}) {
  if (!USE_MOCK) return http.get('/admin/customers', { q, status });
  requirePermission('customers.manage');
  await wait(120);
  const orders = db.getTable('orders');
  let users = db.getTable('users').filter((u) => u.role === 'customer').map(sanitize);

  if (status === 'active') users = users.filter((u) => !u.isLocked);
  if (status === 'locked') users = users.filter((u) => u.isLocked);
  if (q) {
    const kw = removeAccents(q);
    users = users.filter((u) => removeAccents(`${u.fullName} ${u.email} ${u.phone}`).includes(kw));
  }

  return users.map((u) => {
    const uOrders = orders.filter((o) => o.userId === u.id);
    const totalSpent = uOrders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.total, 0);
    return Object.assign({}, u, { orderCount: uOrders.length, totalSpent });
  });
}

export async function adminGetCustomer(id) {
  if (!USE_MOCK) {
    const res = await http.get('/admin/customers/' + encodeURIComponent(id));
    return Object.assign({}, res, {
      orders: Array.isArray(res.orders) ? res.orders.map(adaptOrderFromApi) : [],
    });
  }
  requirePermission('customers.manage');
  await wait(120);
  const user = db.getTable('users').find((u) => u.id === id && u.role === 'customer');
  if (!user) throw new ApiError(404, 'Không tìm thấy khách hàng.', 'CUSTOMER_NOT_FOUND');
  const orders = db.getTable('orders').filter((o) => o.userId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { customer: sanitize(user), orders };
}

export async function adminToggleCustomerLock(id) {
  if (!USE_MOCK) return http.patch('/admin/customers/' + encodeURIComponent(id) + '/toggle-lock');
  requirePermission('customers.manage');
  await wait(180);
  const users = db.getTable('users');
  const idx = users.findIndex((u) => u.id === id && u.role === 'customer');
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy khách hàng.', 'CUSTOMER_NOT_FOUND');
  users[idx].isLocked = !users[idx].isLocked;
  db.saveTable('users', users);
  return sanitize(users[idx]);
}

