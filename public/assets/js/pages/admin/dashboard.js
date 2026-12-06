// dashboard.js – bảng điều khiển quản trị: KPI, biểu đồ doanh thu ngày/tháng, tỷ lệ trạng thái, top bánh, đơn gần đây
import { initAdminLayout } from '../../components/admin-layout.js';
import { drawBarChart, drawDonutChart } from '../../components/charts.js';
import { getDashboardStats } from '../../services/stats.js';
import { getStockBadgeMeta } from '../../services/inventory.js';
import { hasPermission, hasAnyPermission } from '../../services/roles.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatVND, formatDateTime } from '../../utils/format.js';

const STATUS_META = [
  { key: 'completed', label: 'Hoàn thành', color: '#4F6B4A', badge: 'badge-green' },
  { key: 'shipping', label: 'Đang giao', color: '#BE3A55', badge: 'badge-berry' },
  { key: 'making', label: 'Đang làm bánh', color: '#D97706', badge: 'badge-amber' },
  { key: 'pending', label: 'Chờ xác nhận', color: '#B45309', badge: 'badge-amber' },
  { key: 'cancelled', label: 'Đã huỷ', color: '#B3261E', badge: 'badge-red' },
];

const admin = initAdminLayout('Tổng quan');
if (admin) {
  const root = qs('#dashboard-root');
  let range = '12m';
  let groupBy = 'month';
  let lastData = null;

  root.innerHTML = `
    <div class="toolbar">
      <div class="toolbar-filters">
        <div class="field">
          <label for="dash-range">Khoảng thời gian</label>
          <select class="select" id="dash-range">
            <option value="12m">12 tháng gần nhất</option>
            <option value="90d">90 ngày gần nhất</option>
            <option value="30d">30 ngày gần nhất</option>
            <option value="7d">7 ngày gần nhất</option>
          </select>
        </div>
        <div class="field">
          <label for="dash-group">Hiển thị biểu đồ theo</label>
          <select class="select" id="dash-group">
            <option value="month">Theo tháng</option>
            <option value="day">Theo ngày</option>
          </select>
        </div>
      </div>
      ${hasPermission(admin, 'ai.use') ? `<a href="/admin/tro-ly-ai" class="btn btn-berry">${icon('smart_toy')}Hỏi trợ lý phân tích</a>` : ''}
    </div>

    <div class="kpi-grid is-five" id="kpi-grid"></div>

    <div class="admin-grid-2" style="margin-top:1.5rem">
      <section class="card chart-card" aria-labelledby="rev-chart-title">
        <h2 id="rev-chart-title" style="font-size:1.25rem">Doanh thu</h2>
        <div class="chart-box"><canvas id="revenue-canvas"></canvas></div>
      </section>

      <section class="card chart-card" aria-labelledby="status-chart-title">
        <h2 id="status-chart-title" style="font-size:1.25rem">Tỷ lệ trạng thái đơn</h2>
        <canvas id="status-canvas"></canvas>
        <ul class="breakdown-list" id="status-legend" style="margin-top:.75rem"></ul>
      </section>
    </div>

    <div class="admin-grid-2" style="margin-top:1.5rem">
      <section class="card" aria-labelledby="recent-orders-title">
        <div class="row" style="justify-content:space-between;margin-bottom:.75rem">
          <h2 id="recent-orders-title" style="font-size:1.25rem;margin:0">Đơn hàng gần đây</h2>
          ${hasAnyPermission(admin, ['orders.view', 'orders.update']) ? '<a href="/admin/don-hang" class="btn btn-ghost btn-sm">Xem tất cả</a>' : ''}
        </div>
        <div class="table-wrap" id="recent-orders-table"></div>
      </section>

      <section class="card" aria-labelledby="top-products-title">
        <div class="row" style="justify-content:space-between;margin-bottom:.75rem">
          <h2 id="top-products-title" style="font-size:1.25rem;margin:0">Top bánh bán chạy</h2>
          ${hasPermission(admin, 'products.manage') ? '<a href="/admin/san-pham" class="btn btn-ghost btn-sm">Quản lý</a>' : ''}
        </div>
        <ul class="stack" style="gap:.75rem" id="top-products-list"></ul>
      </section>
    </div>

    <section class="card" aria-labelledby="low-stock-title" style="margin-top:1.5rem">
      <div class="row" style="justify-content:space-between;margin-bottom:.75rem">
        <div>
          <h2 id="low-stock-title" style="font-size:1.25rem;margin:0">Cảnh báo tồn kho – Cần nhập thêm</h2>
          <p class="muted" style="margin:.125rem 0 0;font-size:.875rem">Các kích thước bánh làm sẵn đang hết hàng hoặc thấp hơn ngưỡng cảnh báo.</p>
        </div>
        ${hasAnyPermission(admin, ['inventory.view', 'inventory.adjust']) ? `<a href="/admin/kho-hang" class="btn btn-secondary btn-sm">${icon('inventory_2', 'icon-sm')}Đi tới Kho hàng</a>` : ''}
      </div>
      <div class="table-wrap" id="low-stock-list"></div>
    </section>`;

  function drawCharts() {
    if (!lastData) return;
    drawBarChart(qs('#revenue-canvas'), lastData.chart.labels, lastData.chart.values);
    const segments = STATUS_META.map((s) => ({
      label: s.label,
      value: lastData.statusCounts[s.key] || 0,
      color: s.color,
    }));
    drawDonutChart(qs('#status-canvas'), segments);
  }

  async function refresh() {
    qs('#kpi-grid').innerHTML = '<div class="skeleton" style="height:6rem"></div><div class="skeleton" style="height:6rem"></div><div class="skeleton" style="height:6rem"></div><div class="skeleton" style="height:6rem"></div><div class="skeleton" style="height:6rem"></div>';
    try {
      lastData = await getDashboardStats({ range, groupBy });
    } catch (error) {
      qs('#kpi-grid').innerHTML = `<div class="state-box" style="grid-column:1/-1">${icon('error')}<p>Không tải được dữ liệu thống kê.</p><button type="button" class="btn btn-secondary" id="dash-retry">Thử lại</button></div>`;
      qs('#dash-retry').addEventListener('click', refresh);
      return;
    }
    const { kpis, statusCounts, topProducts, recentOrders, lowStockItems = [] } = lastData;

    qs('#kpi-grid').innerHTML = `
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Doanh thu</span>${icon('payments', 'icon-sm')}</div>
        <div class="kpi-value price">${escapeHtml(formatVND(kpis.revenue))}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Tổng số đơn</span>${icon('receipt_long', 'icon-sm')}</div>
        <div class="kpi-value">${kpis.orderCount}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Khách hàng</span>${icon('group', 'icon-sm')}</div>
        <div class="kpi-value">${kpis.newCustomers}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Đơn chờ xác nhận</span>${icon('pending_actions', 'icon-sm')}</div>
        <div class="kpi-value" style="color:var(--accent)">${kpis.pendingCount}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Sắp hết / hết hàng</span>${icon('inventory_2', 'icon-sm')}</div>
        <div class="kpi-value" style="color:${kpis.lowStockCount > 0 ? 'var(--danger)' : 'var(--success)'}">${kpis.lowStockCount}</div>
      </article>`;

    qs('#status-legend').innerHTML = STATUS_META.map((s) => `
      <li>
        <span class="row" style="gap:.5rem"><span class="swatch" style="background:${s.color};width:.875rem;height:.875rem"></span>${escapeHtml(s.label)}</span>
        <strong>${statusCounts[s.key] || 0} đơn</strong>
      </li>`).join('');

    const badgeMap = Object.fromEntries(STATUS_META.map((s) => [s.key, s]));
    qs('#recent-orders-table').innerHTML = `
      <table>
        <thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Tổng tiền</th><th>Trạng thái</th></tr></thead>
        <tbody>
          ${recentOrders.map((o) => {
            const st = badgeMap[o.status] || { label: o.status, badge: 'badge-gray' };
            return `<tr>
              <td><a href="/admin/don-hang/${escapeHtml(o.id)}"><strong>#${escapeHtml(o.id)}</strong></a><div class="muted" style="font-size:.75rem">${formatDateTime(o.createdAt)}</div></td>
              <td>${escapeHtml(o.customer.fullName)}</td>
              <td><strong>${formatVND(o.total)}</strong></td>
              <td><span class="badge ${st.badge}">${escapeHtml(st.label)}</span></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`;

    qs('#top-products-list').innerHTML = topProducts.map((p, idx) => `
      <li class="row" style="justify-content:space-between">
        <div class="row" style="flex:1;min-width:0">
          <strong class="muted">#${idx + 1}</strong>
          <img src="${escapeHtml(p.image)}" alt="" width="44" height="55" style="width:2.75rem;aspect-ratio:4/5;object-fit:cover;border-radius:0.5rem">
          <div style="min-width:0">
            <strong style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(p.name)}</strong>
            <span class="muted" style="font-size:.8125rem">${formatVND(p.price)}</span>
          </div>
        </div>
        <span class="badge">${p.sold} đã bán</span>
      </li>`).join('');

    const lowBox = qs('#low-stock-list');
    if (lowStockItems.length === 0) {
      lowBox.innerHTML = `<div class="state-box" style="border:0;padding:1.5rem">${icon('check_circle')}<p class="muted" style="margin:0">Tất cả sản phẩm theo dõi kho đều đang đủ hàng.</p></div>`;
    } else {
      lowBox.innerHTML = `
        <table>
          <thead><tr><th>Sản phẩm</th><th>Kích thước</th><th>Tồn hiện tại</th><th>Ngưỡng</th><th>Trạng thái</th></tr></thead>
          <tbody>
            ${lowStockItems.map((it) => {
              const badge = getStockBadgeMeta(it.status);
              return `<tr>
                <td>
                  <div class="row" style="flex-wrap:nowrap">
                    <img src="${escapeHtml(it.image)}" alt="" width="36" height="45" style="width:2.25rem;aspect-ratio:4/5;object-fit:cover;border-radius:0.375rem;flex-shrink:0">
                    <strong>${escapeHtml(it.productName)}</strong>
                  </div>
                </td>
                <td>${escapeHtml(it.sizeLabel)}</td>
                <td><strong>${it.stock}</strong></td>
                <td>${it.threshold}</td>
                <td><span class="badge ${badge.cls}">${escapeHtml(badge.label)}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>`;
    }

    drawCharts();
  }

  qs('#dash-range').addEventListener('change', (e) => {
    range = e.target.value;
    if (range === '7d' || range === '30d') {
      groupBy = 'day';
      qs('#dash-group').value = 'day';
    }
    refresh();
  });
  qs('#dash-group').addEventListener('change', (e) => {
    groupBy = e.target.value;
    refresh();
  });

  // Vẽ lại khi đổi theme sáng/tối hoặc thay đổi kích thước màn hình
  qs('#admin-theme-btn').addEventListener('click', () => setTimeout(drawCharts, 20));
  window.addEventListener('resize', drawCharts);

  refresh();
}
