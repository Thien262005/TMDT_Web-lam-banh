// stats.js – thống kê dashboard cho trang quản trị
import { USE_MOCK } from '../config.js';
import { http } from './http.js';
import { db, wait } from '../mocks/db.js';
import { STOCK_STATUS } from './inventory.js';
import { requirePermission } from './roles.js';
import { adaptOrderFromApi } from './orders.js';

export async function getDashboardStats({ range = '12m', groupBy = 'month' } = {}) {
  if (!USE_MOCK) {
    const res = await http.get('/admin/stats', { range, groupBy });
    return Object.assign({}, res, {
      recentOrders: Array.isArray(res.recentOrders) ? res.recentOrders.map(adaptOrderFromApi) : [],
    });
  }
  requirePermission('dashboard.view');
  await wait(120);

  const orders = db.getTable('orders');
  const users = db.getTable('users').filter((u) => u.role === 'customer');
  const products = db.getTable('products');
  const monthly = db.getTable('monthlyRevenue');

  // Lọc đơn theo khoảng thời gian (tính từ mốc ngày cuối trong mock 2026-12-03 hoặc hiện tại)
  const now = new Date();
  const daysMap = { '7d': 7, '30d': 30, '90d': 90, '12m': 365 };
  const days = daysMap[range] || 365;
  const cutoff = new Date(now.getTime() - days * 86400 * 1000).toISOString().slice(0, 10);

  const filteredOrders = range === '12m'
    ? orders
    : orders.filter((o) => o.createdAt.slice(0, 10) >= cutoff);

  const validOrders = filteredOrders.filter((o) => o.status !== 'cancelled');
  const orderRevenue = validOrders.reduce((s, o) => s + o.total, 0);
  const monthlyTotal = monthly.reduce((s, m) => s + m.revenue, 0);

  // Khi xem 12 tháng, cộng doanh thu lịch sử 12 tháng; xem 7/30 ngày tính từ đơn thực tế
  const revenue = range === '12m' ? monthlyTotal : orderRevenue;
  const orderCount = range === '12m' ? monthly.reduce((s, m) => s + m.orders, 0) : filteredOrders.length;
  const pendingCount = orders.filter((o) => o.status === 'pending').length;
  const newCustomers = range === '12m'
    ? users.length
    : users.filter((u) => u.createdAt >= cutoff).length;

  // Chuỗi dữ liệu biểu đồ
  let chart = { labels: [], values: [] };
  if (groupBy === 'day' || range === '7d' || range === '30d') {
    const numDays = range === '30d' ? 10 : 7;
    const buckets = {};
    for (let i = numDays - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400 * 1000);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
      buckets[key] = { label, value: 0 };
    }
    validOrders.forEach((o) => {
      const dayKey = o.createdAt.slice(0, 10);
      if (buckets[dayKey]) buckets[dayKey].value += o.total;
    });
    chart = {
      labels: Object.values(buckets).map((b) => b.label),
      values: Object.values(buckets).map((b) => b.value),
    };
  } else {
    const slice = range === '90d' ? monthly.slice(-3) : monthly;
    chart = {
      labels: slice.map((m) => m.label),
      values: slice.map((m) => m.revenue),
    };
  }

  // Tỷ lệ trạng thái đơn
  const statusCounts = { pending: 0, making: 0, shipping: 0, completed: 0, cancelled: 0 };
  filteredOrders.forEach((o) => {
    if (statusCounts[o.status] !== undefined) statusCounts[o.status]++;
  });

  // Top 5 bánh bán chạy
  const topProducts = products
    .slice()
    .sort((a, b) => b.sold - a.sold)
    .slice(0, 5);

  const recentOrders = orders
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 6);

  // Cảnh báo tồn kho (biến thể hết hàng hoặc tồn <= ngưỡng)
  const lowStockItems = [];
  products.filter((p) => p.trackStock).forEach((p) => {
    const threshold = Number.isFinite(Number(p.lowStockThreshold)) ? Number(p.lowStockThreshold) : 5;
    (p.sizes || []).forEach((sz) => {
      const stock = Math.max(0, Number(sz.stock) || 0);
      if (stock <= threshold) {
        lowStockItems.push({
          productId: p.id,
          productName: p.name,
          image: p.image,
          sizeId: sz.id,
          sizeLabel: sz.label,
          stock,
          threshold,
          status: stock <= 0 ? STOCK_STATUS.OUT : STOCK_STATUS.LOW,
        });
      }
    });
  });
  lowStockItems.sort((a, b) => a.stock - b.stock || a.productName.localeCompare(b.productName, 'vi'));

  return {
    kpis: { revenue, orderCount, newCustomers, pendingCount, lowStockCount: lowStockItems.length },
    chart,
    statusCounts,
    topProducts,
    recentOrders,
    lowStockItems: lowStockItems.slice(0, 6),
  };
}

