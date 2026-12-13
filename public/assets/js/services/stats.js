// stats.js – thống kê dashboard cho trang quản trị (API thật)
import { http } from './http.js';
import { adaptOrderFromApi } from './orders.js';

export async function getDashboardStats({ range = '12m', groupBy = 'month' } = {}) {
  const res = await http.get('/admin/stats', { range, groupBy });
  return Object.assign({}, res, {
    recentOrders: Array.isArray(res.recentOrders) ? res.recentOrders.map(adaptOrderFromApi) : [],
  });
}
