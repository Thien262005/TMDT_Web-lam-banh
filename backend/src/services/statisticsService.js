// statisticsService.js – thống kê doanh thu, sản phẩm bán chạy, đơn hàng và dashboard.
// Quy ước doanh thu thống nhất (khớp database/03_views.sql):
//   Chỉ tính các đơn đã hoàn thành và đã thanh toán:
//   orders.status = 'completed' AND orders.payment_status = 'paid'.
//   orders.total_amount = subtotal + shipping_fee - discount_amount.
import { query, queryOne } from '../config/db.js';
import { toApiId } from '../utils/ids.js';
import { clampInt, cleanText, validationError } from '../utils/validate.js';
import { DEFAULT_PRODUCT_IMAGE } from './catalogService.js';
import { toVnDateString, getVnYearMonth } from '../utils/time.js';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

const VALID_RANGES = new Set(['7d', '30d', '90d', '12m', 'all']);
const VALID_GROUPS = new Set(['day', 'month', 'year']);
const ORDER_STATUSES = ['pending', 'making', 'shipping', 'completed', 'cancelled'];
const STATUS_LABELS = {
  pending: 'Chờ xác nhận',
  making: 'Đang làm bánh',
  shipping: 'Đang giao',
  completed: 'Hoàn thành',
  cancelled: 'Đã huỷ',
};

function parseIsoDate(value, fieldName) {
  const text = cleanText(value);
  if (!text) return null;
  const ok = DATE_RE.test(text)
    && !Number.isNaN(Date.parse(`${text}T00:00:00Z`))
    && new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) === text;
  if (!ok) {
    throw validationError(`${fieldName} không hợp lệ (định dạng YYYY-MM-DD).`, { [fieldName]: 'YYYY-MM-DD' });
  }
  return text;
}

function parseIsoMonth(value, fieldName) {
  const text = cleanText(value);
  if (!text) return null;
  if (!MONTH_RE.test(text)) {
    throw validationError(`${fieldName} không hợp lệ (định dạng YYYY-MM).`, { [fieldName]: 'YYYY-MM' });
  }
  return text;
}

function toLocalDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysStr(dateStr, deltaDays) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function diffDaysInclusive(startStr, endStr) {
  const ms = Date.parse(`${endStr}T00:00:00Z`) - Date.parse(`${startStr}T00:00:00Z`);
  return Math.floor(ms / 86400000) + 1;
}

function monthRange(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  const startDate = `${monthStr}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endDate = `${monthStr}-${String(lastDay).padStart(2, '0')}`;
  return { startDate, endDate };
}

function resolvePeriod(params = {}, defaultRange = '30d') {
  const rawDate = parseIsoDate(params.date, 'date');
  const rawMonth = parseIsoMonth(params.month, 'month');
  let startDate = parseIsoDate(params.startDate ?? params.dateFrom, 'startDate');
  let endDate = parseIsoDate(params.endDate ?? params.dateTo, 'endDate');
  const rawRange = cleanText(params.range || '');

  if (rawRange && !VALID_RANGES.has(rawRange)) {
    throw validationError('Tham số range phải là một trong: 7d, 30d, 90d, 12m, all.', { range: 'INVALID_RANGE' });
  }

  let range = rawRange || defaultRange;

  if (rawDate) {
    startDate = rawDate;
    endDate = rawDate;
    range = 'custom';
  } else if (rawMonth) {
    const mr = monthRange(rawMonth);
    startDate = mr.startDate;
    endDate = mr.endDate;
    range = 'custom';
  } else if (startDate || endDate) {
    const today = toVnDateString();
    startDate = startDate || addDaysStr(endDate, -29);
    endDate = endDate || today;
    if (startDate > endDate) {
      throw validationError('startDate phải nhỏ hơn hoặc bằng endDate.', { startDate: 'RANGE_ORDER' });
    }
    range = 'custom';
  } else if (range !== 'all') {
    const today = toVnDateString();
    endDate = today;
    if (range === '7d') {
      startDate = addDaysStr(today, -6);
    } else if (range === '30d') {
      startDate = addDaysStr(today, -29);
    } else if (range === '90d') {
      startDate = addDaysStr(today, -89);
    } else if (range === '12m') {
      const { year, month } = getVnYearMonth();
      const firstOfWindow = new Date(Date.UTC(year, month - 12, 1));
      startDate = firstOfWindow.toISOString().slice(0, 10);
    }
  }

  let previousStartDate = null;
  let previousEndDate = null;
  if (startDate && endDate) {
    const span = diffDaysInclusive(startDate, endDate);
    previousEndDate = addDaysStr(startDate, -1);
    previousStartDate = addDaysStr(previousEndDate, -(span - 1));
  }

  return { range, startDate, endDate, previousStartDate, previousEndDate };
}

function buildDateFilter(column, startDate, endDate) {
  const clauses = [];
  const params = [];
  if (startDate) {
    clauses.push(`${column} >= ?`);
    params.push(startDate);
  }
  if (endDate) {
    clauses.push(`${column} < DATE_ADD(?, INTERVAL 1 DAY)`);
    params.push(endDate);
  }
  return { clauses, params };
}

function calcGrowthPercent(current, previous) {
  if (previous <= 0) return current > 0 ? 100 : 0;
  return Number((((current - previous) / previous) * 100).toFixed(2));
}

function buildDayBuckets(startDate, endDate) {
  const buckets = [];
  const totalDays = Math.min(366, diffDaysInclusive(startDate, endDate));
  for (let i = 0; i < totalDays; i += 1) {
    const key = addDaysStr(startDate, i);
    const [, m, d] = key.split('-');
    buckets.push({ key, label: `${d}/${m}` });
  }
  return buckets;
}

function buildMonthBuckets(startDate, endDate) {
  const [sy, sm] = startDate.split('-').map(Number);
  const [ey, em] = endDate.split('-').map(Number);
  const buckets = [];
  let y = sy;
  let m = sm;
  let guard = 0;
  while ((y < ey || (y === ey && m <= em)) && guard < 60) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    const label = sy === ey ? `T${m}` : `${String(m).padStart(2, '0')}/${String(y).slice(-2)}`;
    buckets.push({ key, label });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return buckets;
}

async function fetchRevenueSummary(startDate, endDate) {
  const df = buildDateFilter('o.created_at', startDate, endDate);
  const where = ["o.status = 'completed'", "o.payment_status = 'paid'", ...df.clauses].join(' AND ');
  const row = await queryOne(
    `SELECT
       COUNT(*) AS completed_order_count,
       COALESCE(SUM(o.subtotal), 0) AS subtotal_revenue,
       COALESCE(SUM(o.shipping_fee), 0) AS shipping_revenue,
       COALESCE(SUM(o.discount_amount), 0) AS discount_total,
       COALESCE(SUM(o.total_amount), 0) AS net_revenue,
       COALESCE(ROUND(AVG(o.total_amount), 0), 0) AS avg_order_value
     FROM orders o
     WHERE ${where}`,
    df.params,
  );
  return {
    completedOrderCount: Number(row?.completed_order_count ?? 0),
    subtotalRevenue: Number(row?.subtotal_revenue ?? 0),
    shippingRevenue: Number(row?.shipping_revenue ?? 0),
    discountTotal: Number(row?.discount_total ?? 0),
    netRevenue: Number(row?.net_revenue ?? 0),
    avgOrderValue: Number(row?.avg_order_value ?? 0),
  };
}

async function fetchStatusBreakdown(startDate, endDate) {
  const df = buildDateFilter('o.created_at', startDate, endDate);
  const where = df.clauses.length ? `WHERE ${df.clauses.join(' AND ')}` : '';
  const rows = await query(
    `SELECT
       o.status,
       COUNT(*) AS order_count,
       COALESCE(SUM(o.total_amount), 0) AS total_value,
       SUM(CASE WHEN o.payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
       SUM(CASE WHEN o.payment_status = 'unpaid' THEN 1 ELSE 0 END) AS unpaid_count,
       SUM(CASE WHEN o.payment_status = 'refunded' THEN 1 ELSE 0 END) AS refunded_count
     FROM orders o
     ${where}
     GROUP BY o.status`,
    df.params,
  );

  const byStatus = Object.fromEntries(rows.map((r) => [r.status, r]));
  const totalOrders = rows.reduce((sum, r) => sum + Number(r.order_count || 0), 0);
  const totalValue = rows.reduce((sum, r) => sum + Number(r.total_value || 0), 0);

  const counts = {};
  const breakdown = ORDER_STATUSES.map((status) => {
    const r = byStatus[status];
    const count = Number(r?.order_count ?? 0);
    counts[status] = count;
    return {
      status,
      label: STATUS_LABELS[status],
      count,
      percentage: totalOrders > 0 ? Number(((count / totalOrders) * 100).toFixed(2)) : 0,
      totalValue: Number(r?.total_value ?? 0),
      paidCount: Number(r?.paid_count ?? 0),
      unpaidCount: Number(r?.unpaid_count ?? 0),
      refundedCount: Number(r?.refunded_count ?? 0),
    };
  });

  return { totalOrders, totalValue, counts, breakdown };
}

async function fetchLowStockAlerts(limit = 6) {
  const [countRow, rows] = await Promise.all([
    queryOne(
     `SELECT
   COUNT(*) AS low_stock_count,
   SUM(CASE WHEN BINARY stock_status = BINARY 'out_of_stock' THEN 1 ELSE 0 END) AS out_of_stock_count
 FROM v_low_stock`,
    ),
    query(
      `SELECT ls.product_id, ls.slug, ls.product_name, ls.category_name,
              ls.variant_id, ls.variant_code, ls.size_label, ls.stock,
              ls.low_stock_threshold, ls.stock_status,
              (SELECT pi.image_url FROM product_images pi
               WHERE pi.product_id = ls.product_id
               ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.id ASC LIMIT 1) AS image_url
       FROM v_low_stock ls
       ORDER BY ls.stock ASC, ls.product_name ASC
       LIMIT ?`,
      [limit],
    ),
  ]);

  return {
    lowStockCount: Number(countRow?.low_stock_count ?? 0),
    outOfStockCount: Number(countRow?.out_of_stock_count ?? 0),
    items: rows.map((r) => ({
      productId: toApiId('p', r.product_id),
      slug: r.slug,
      productName: r.product_name,
      categoryName: r.category_name,
      image: r.image_url || DEFAULT_PRODUCT_IMAGE,
      sizeId: r.variant_code,
      sizeLabel: r.size_label,
      stock: Number(r.stock),
      threshold: Number(r.low_stock_threshold),
      status: r.stock_status,
    })),
  };
}

/* ======================================================================
   1. GET /api/admin/statistics/revenue
   ====================================================================== */
export async function getRevenueStats(params = {}) {
  const rawGroup = cleanText(params.groupBy || '');
  if (rawGroup && !VALID_GROUPS.has(rawGroup)) {
    throw validationError('Tham số groupBy phải là day, month hoặc year.', { groupBy: 'INVALID_GROUP_BY' });
  }
  const defaultRange = rawGroup === 'year' ? 'all' : (rawGroup === 'month' ? '12m' : '30d');
  const period = resolvePeriod(params, defaultRange);
  const groupBy = rawGroup || (period.range === '12m' || period.range === 'all' ? 'month' : 'day');
  const compare = String(params.compare ?? 'true').toLowerCase() !== 'false';

  const df = buildDateFilter('o.created_at', period.startDate, period.endDate);
  const where = ["o.status = 'completed'", "o.payment_status = 'paid'", ...df.clauses].join(' AND ');

  const formatMap = {
    day: '%Y-%m-%d',
    month: '%Y-%m',
    year: '%Y',
  };
  const sqlFormat = formatMap[groupBy];

  const [rows, summary, prevSummary] = await Promise.all([
    query(
      `SELECT
         DATE_FORMAT(o.created_at, ?) AS bucket_key,
         COUNT(*) AS completed_order_count,
         COALESCE(SUM(o.subtotal), 0) AS subtotal_revenue,
         COALESCE(SUM(o.shipping_fee), 0) AS shipping_revenue,
         COALESCE(SUM(o.discount_amount), 0) AS discount_total,
         COALESCE(SUM(o.total_amount), 0) AS net_revenue,
         COALESCE(ROUND(AVG(o.total_amount), 0), 0) AS avg_order_value
       FROM orders o
       WHERE ${where}
       GROUP BY bucket_key
       ORDER BY bucket_key ASC`,
      [sqlFormat, ...df.params],
    ),
    fetchRevenueSummary(period.startDate, period.endDate),
    compare && period.previousStartDate && period.previousEndDate
      ? fetchRevenueSummary(period.previousStartDate, period.previousEndDate)
      : Promise.resolve(null),
  ]);

  const rowMap = new Map(rows.map((r) => [r.bucket_key, r]));
  let series;

  if (groupBy === 'day' && period.startDate && period.endDate && diffDaysInclusive(period.startDate, period.endDate) <= 92) {
    const buckets = buildDayBuckets(period.startDate, period.endDate);
    series = buckets.map(({ key, label }) => {
      const r = rowMap.get(key);
      return {
        key,
        label,
        orderCount: Number(r?.completed_order_count ?? 0),
        subtotalRevenue: Number(r?.subtotal_revenue ?? 0),
        shippingRevenue: Number(r?.shipping_revenue ?? 0),
        discountTotal: Number(r?.discount_total ?? 0),
        netRevenue: Number(r?.net_revenue ?? 0),
        avgOrderValue: Number(r?.avg_order_value ?? 0),
      };
    });
  } else if (groupBy === 'month' && period.startDate && period.endDate) {
    const buckets = buildMonthBuckets(period.startDate, period.endDate);
    series = buckets.map(({ key, label }) => {
      const r = rowMap.get(key);
      return {
        key,
        label,
        orderCount: Number(r?.completed_order_count ?? 0),
        subtotalRevenue: Number(r?.subtotal_revenue ?? 0),
        shippingRevenue: Number(r?.shipping_revenue ?? 0),
        discountTotal: Number(r?.discount_total ?? 0),
        netRevenue: Number(r?.net_revenue ?? 0),
        avgOrderValue: Number(r?.avg_order_value ?? 0),
      };
    });
  } else {
    series = rows.map((r) => ({
      key: r.bucket_key,
      label: r.bucket_key,
      orderCount: Number(r.completed_order_count),
      subtotalRevenue: Number(r.subtotal_revenue),
      shippingRevenue: Number(r.shipping_revenue),
      discountTotal: Number(r.discount_total),
      netRevenue: Number(r.net_revenue),
      avgOrderValue: Number(r.avg_order_value),
    }));
  }

  const comparison = prevSummary
    ? {
        previousStartDate: period.previousStartDate,
        previousEndDate: period.previousEndDate,
        previousRevenue: prevSummary.netRevenue,
        previousOrderCount: prevSummary.completedOrderCount,
        revenueDiff: summary.netRevenue - prevSummary.netRevenue,
        growthPercent: calcGrowthPercent(summary.netRevenue, prevSummary.netRevenue),
      }
    : null;

  return {
    groupBy,
    period: {
      range: period.range,
      startDate: period.startDate,
      endDate: period.endDate,
    },
    summary: {
      totalRevenue: summary.netRevenue,
      subtotalRevenue: summary.subtotalRevenue,
      shippingRevenue: summary.shippingRevenue,
      discountTotal: summary.discountTotal,
      orderCount: summary.completedOrderCount,
      avgOrderValue: summary.avgOrderValue,
    },
    comparison,
    series,
    chart: {
      labels: series.map((s) => s.label),
      values: series.map((s) => s.netRevenue),
    },
  };
}

/* ======================================================================
   2. GET /api/admin/statistics/top-products
   ====================================================================== */
export async function getTopProductsStats(params = {}) {
  const limit = clampInt(params.limit, 5, 1, 20);
  const sortBy = cleanText(params.sortBy || 'quantity');
  if (!['quantity', 'revenue'].includes(sortBy)) {
    throw validationError('Tham số sortBy phải là quantity hoặc revenue.', { sortBy: 'INVALID_SORT' });
  }
  const period = resolvePeriod(params, 'all');
  const df = buildDateFilter('o.created_at', period.startDate, period.endDate);
  const where = [
    "o.status = 'completed'",
    "o.payment_status = 'paid'",
    "oi.item_type = 'product'",
    'oi.product_id IS NOT NULL',
    ...df.clauses,
  ].join(' AND ');

  const orderSql = sortBy === 'revenue'
    ? 'revenue DESC, units_sold DESC, p.id ASC'
    : 'units_sold DESC, revenue DESC, p.id ASC';

  const rows = await query(
    `SELECT
       p.id AS product_id,
       p.slug,
       COALESCE(p.name, MAX(oi.product_name)) AS name,
       c.name AS category_name,
       p.base_price,
       p.rating_avg,
       COALESCE(
         (SELECT pi.image_url FROM product_images pi
          WHERE pi.product_id = p.id
          ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.id ASC LIMIT 1),
         MAX(oi.product_image)
       ) AS image_url,
       SUM(oi.quantity) AS units_sold,
       COUNT(DISTINCT o.id) AS completed_order_count,
       SUM(oi.line_total) AS revenue
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     INNER JOIN products p ON p.id = oi.product_id
     INNER JOIN categories c ON c.id = p.category_id
     WHERE ${where}
     GROUP BY p.id, p.slug, p.name, c.name, p.base_price, p.rating_avg
     ORDER BY ${orderSql}
     LIMIT ?`,
    [...df.params, limit],
  );

  return {
    limit,
    sortBy,
    period: {
      range: period.range,
      startDate: period.startDate,
      endDate: period.endDate,
    },
    items: rows.map((r) => ({
      productId: toApiId('p', r.product_id),
      slug: r.slug,
      name: r.name,
      categoryName: r.category_name,
      image: r.image_url || DEFAULT_PRODUCT_IMAGE,
      price: Number(r.base_price),
      rating: Number(r.rating_avg),
      unitsSold: Number(r.units_sold),
      completedOrderCount: Number(r.completed_order_count),
      revenue: Number(r.revenue),
    })),
  };
}

/* ======================================================================
   3. GET /api/admin/statistics/orders
   ====================================================================== */
export async function getOrderStats(params = {}) {
  const period = resolvePeriod(params, 'all');
  const data = await fetchStatusBreakdown(period.startDate, period.endDate);
  return {
    period: {
      range: period.range,
      startDate: period.startDate,
      endDate: period.endDate,
    },
    totalOrders: data.totalOrders,
    totalValue: data.totalValue,
    counts: data.counts,
    breakdown: data.breakdown,
  };
}

/* ======================================================================
   4. GET /api/admin/statistics/overview
   ====================================================================== */
export async function getOverviewStats(params = {}) {
  const period = resolvePeriod(params, '30d');
  const custDf = buildDateFilter('u.created_at', period.startDate, period.endDate);
  const custWhere = ["u.role = 'customer'", ...custDf.clauses].join(' AND ');

  const [revSummary, prevSummary, orderBreakdown, newCustRow, totalCustRow, lowStock] = await Promise.all([
    fetchRevenueSummary(period.startDate, period.endDate),
    period.previousStartDate && period.previousEndDate
      ? fetchRevenueSummary(period.previousStartDate, period.previousEndDate)
      : Promise.resolve(null),
    fetchStatusBreakdown(period.startDate, period.endDate),
    queryOne(`SELECT COUNT(*) AS cnt FROM users u WHERE ${custWhere}`, custDf.params),
    queryOne("SELECT COUNT(*) AS cnt FROM users WHERE role = 'customer'"),
    fetchLowStockAlerts(6),
  ]);

  return {
    period: {
      range: period.range,
      startDate: period.startDate,
      endDate: period.endDate,
      previousStartDate: period.previousStartDate,
      previousEndDate: period.previousEndDate,
    },
    revenue: {
      ...revSummary,
      previousNetRevenue: prevSummary ? prevSummary.netRevenue : null,
      revenueDiff: prevSummary ? revSummary.netRevenue - prevSummary.netRevenue : null,
      growthPercent: prevSummary ? calcGrowthPercent(revSummary.netRevenue, prevSummary.netRevenue) : null,
    },
    orders: {
      total: orderBreakdown.totalOrders,
      ...orderBreakdown.counts,
      breakdown: orderBreakdown.breakdown,
    },
    customers: {
      totalCustomers: Number(totalCustRow?.cnt ?? 0),
      newCustomers: Number(newCustRow?.cnt ?? 0),
    },
    inventory: {
      lowStockCount: lowStock.lowStockCount,
      outOfStockCount: lowStock.outOfStockCount,
      lowStockItems: lowStock.items,
    },
  };
}

/* ======================================================================
   5. GET /api/admin/stats – Tương thích 100% với Frontend Dashboard
      (public/assets/js/pages/admin/dashboard.js)
   ====================================================================== */
export async function getDashboardStats({ range = '12m', groupBy = 'month' } = {}) {
  const safeRange = VALID_RANGES.has(range) && range !== 'all' ? range : '12m';
  const effectiveGroup = (safeRange === '7d' || safeRange === '30d')
    ? 'day'
    : (groupBy === 'day' ? 'day' : 'month');

  const period = resolvePeriod({ range: safeRange }, '12m');
  const custDf = buildDateFilter('created_at', period.startDate, period.endDate);

  const [
    revData,
    orderBreakdown,
    pendingAllRow,
    newCustRow,
    totalCustRow,
    topData,
    lowStock,
    recentRows,
  ] = await Promise.all([
    getRevenueStats({ range: safeRange, groupBy: effectiveGroup, compare: 'true' }),
    fetchStatusBreakdown(period.startDate, period.endDate),
    queryOne("SELECT COUNT(*) AS cnt FROM orders WHERE status = 'pending'"),
    queryOne(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'customer' AND ${custDf.clauses.join(' AND ')}`, custDf.params),
    queryOne("SELECT COUNT(*) AS cnt FROM users WHERE role = 'customer'"),
    getTopProductsStats({ range: safeRange, limit: 5, sortBy: 'quantity' }),
    fetchLowStockAlerts(6),
    query(
      `SELECT id, order_code, customer_name, customer_phone, total_amount, status, payment_status, created_at
       FROM orders
       ORDER BY created_at DESC, id DESC
       LIMIT 6`,
    ),
  ]);

  // Nếu chọn range=30d và groupBy=day, lấy 14 ngày cuối để biểu đồ cột không quá chật trên Canvas
  let chart = revData.chart;
  if (effectiveGroup === 'day' && chart.labels.length > 14) {
    chart = {
      labels: chart.labels.slice(-14),
      values: chart.values.slice(-14),
    };
  }

  return {
    kpis: {
      revenue: revData.summary.totalRevenue,
      orderCount: orderBreakdown.totalOrders,
      completedOrderCount: revData.summary.orderCount,
      newCustomers: safeRange === '12m' ? Number(totalCustRow?.cnt ?? 0) : Number(newCustRow?.cnt ?? 0),
      pendingCount: Number(pendingAllRow?.cnt ?? 0),
      lowStockCount: lowStock.lowStockCount,
    },
    chart,
    statusCounts: orderBreakdown.counts,
    topProducts: topData.items.map((p) => ({
      id: p.productId,
      productId: p.productId,
      slug: p.slug,
      name: p.name,
      productName: p.name,
      image: p.image,
      productImage: p.image,
      price: p.price,
      sold: p.unitsSold,
      revenue: p.revenue,
    })),
    recentOrders: recentRows.map((r) => ({
      id: toApiId('o', r.id),
      orderCode: r.order_code,
      customer: {
        fullName: r.customer_name,
        phone: r.customer_phone,
      },
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      total: Number(r.total_amount),
      status: r.status,
      paymentStatus: r.payment_status,
      createdAt: String(r.created_at),
    })),
    lowStockItems: lowStock.items,
  };
}
