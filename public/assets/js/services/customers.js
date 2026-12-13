// customers.js – quản lý khách hàng cho admin (API thật)
import { http } from './http.js';
import { adaptOrderFromApi } from './orders.js';

export async function adminListCustomers({ q = '', status = 'all' } = {}) {
  return http.get('/admin/customers', { q, status });
}

export async function adminGetCustomer(id) {
  const res = await http.get('/admin/customers/' + encodeURIComponent(id));
  return Object.assign({}, res, {
    orders: Array.isArray(res.orders) ? res.orders.map(adaptOrderFromApi) : [],
  });
}

export async function adminToggleCustomerLock(id) {
  return http.patch('/admin/customers/' + encodeURIComponent(id) + '/toggle-lock');
}
