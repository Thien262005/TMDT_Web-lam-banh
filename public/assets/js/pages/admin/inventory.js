// inventory.js – trang Kho hàng quản trị: tồn theo size, nhập thêm / điều chỉnh và nhật ký biến động
import { initAdminLayout } from '../../components/admin-layout.js';
import { renderPagination } from '../../components/pagination.js';
import { showToast } from '../../components/toast.js';
import {
  listInventory,
  adjustStock,
  listInventoryLogs,
  getStockBadgeMeta,
  INVENTORY_REASONS,
} from '../../services/inventory.js';
import { adminListProducts } from '../../services/products.js';
import { hasPermission } from '../../services/roles.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatDateTime } from '../../utils/format.js';
import { bindTableActions, openDialogWithFocus } from '../../utils/table-actions.js';

const REASON_BADGE = {
  import: 'badge-green',
  audit: 'badge-amber',
  damaged: 'badge-red',
  sale: 'badge-gray',
  cancel_return: 'badge-green',
};

const admin = initAdminLayout('Kho hàng');
if (admin) {
  const canAdjust = hasPermission(admin, 'inventory.adjust');
  const configLink = qs('#inv-config-link');
  if (configLink && !hasPermission(admin, 'products.manage')) configLink.hidden = true;
  const stockState = { q: '', status: 'all', sort: 'stock-asc' };
  const logState = { productId: '', reason: 'all', dateFrom: '', dateTo: '', page: 1, pageSize: 10 };
  let currentRows = [];
  let activeRow = null;

  const tabStockBtn = qs('#tab-btn-stock');
  const tabLogsBtn = qs('#tab-btn-logs');
  const panelStock = qs('#panel-stock');
  const panelLogs = qs('#panel-logs');

  function switchTab(which) {
    const isStock = which === 'stock';
    tabStockBtn.setAttribute('aria-selected', String(isStock));
    tabLogsBtn.setAttribute('aria-selected', String(!isStock));
    panelStock.hidden = !isStock;
    panelLogs.hidden = isStock;
    if (!isStock) loadLogs();
  }

  tabStockBtn.addEventListener('click', () => switchTab('stock'));
  tabLogsBtn.addEventListener('click', () => switchTab('logs'));

  async function loadProductFilter() {
    const res = await adminListProducts({ page: 1, pageSize: 100 });
    const tracked = res.items.filter((p) => p.trackStock);
    qs('#log-product').innerHTML = '<option value="">Tất cả sản phẩm</option>'
      + tracked.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join('');
  }

  async function loadInventory() {
    qs('#inv-table').innerHTML = '<div class="skeleton" style="height:10rem;margin:1rem"></div>';
    let res;
    try {
      res = await listInventory(stockState);
    } catch (error) {
      qs('#inv-table').innerHTML = `<div class="state-box" style="border:0">${icon('error')}<p>Không tải được dữ liệu kho hàng.</p><button type="button" class="btn btn-secondary" id="inv-retry">Thử lại</button></div>`;
      qs('#inv-retry').addEventListener('click', loadInventory);
      return;
    }

    currentRows = res.items;
    const s = res.summary;
    qs('#inv-summary').innerHTML = `
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Biến thể theo dõi</span>${icon('inventory_2', 'icon-sm')}</div>
        <div class="kpi-value">${s.totalSkus}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Hết hàng</span>${icon('production_quantity_limits', 'icon-sm')}</div>
        <div class="kpi-value" style="color:var(--danger)">${s.outOfStock}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Sắp hết hàng</span>${icon('warning', 'icon-sm')}</div>
        <div class="kpi-value" style="color:var(--accent)">${s.lowStock}</div>
      </article>
      <article class="kpi-card">
        <div class="row muted" style="justify-content:space-between;font-size:.875rem"><span>Còn hàng đủ</span>${icon('check_circle', 'icon-sm')}</div>
        <div class="kpi-value" style="color:var(--success)">${s.inStock}</div>
      </article>`;

    if (res.items.length === 0) {
      qs('#inv-table').innerHTML = `<div class="state-box" style="border:0">${icon('inventory_2')}<p class="muted">Không có mục tồn kho nào phù hợp bộ lọc.</p></div>`;
      return;
    }

    qs('#inv-table').innerHTML = `
      <table class="responsive-table">
        <thead>
          <tr><th>Sản phẩm</th><th>Kích thước</th><th>Tồn hiện tại</th><th>Ngưỡng cảnh báo</th><th>Trạng thái</th><th>Thao tác</th></tr>
        </thead>
        <tbody>
          ${res.items.map((r) => {
            const badge = getStockBadgeMeta(r.status);
            const rowKey = `${r.productId}::${r.sizeId}`;
            return `
              <tr>
                <td class="col-name" data-primary>
                  <div class="row" style="flex-wrap:nowrap">
                    <img src="${escapeHtml(r.image)}" alt="" width="40" height="50" style="width:2.5rem;aspect-ratio:4/5;object-fit:cover;border-radius:0.5rem;flex-shrink:0">
                    <div style="min-width:0">
                      <strong>${escapeHtml(r.productName)}</strong>
                      ${r.isActive ? '' : '<div class="muted" style="font-size:.75rem">Đang ẩn trên web</div>'}
                    </div>
                  </div>
                </td>
                <td data-label="Kích thước">${escapeHtml(r.sizeLabel)}</td>
                <td data-label="Tồn hiện tại"><strong>${r.stock}</strong></td>
                <td data-label="Ngưỡng cảnh báo">${r.threshold}</td>
                <td data-label="Trạng thái"><span class="badge ${badge.cls}">${escapeHtml(badge.label)}</span></td>
                <td class="col-actions" data-label="Thao tác">
                  ${canAdjust
                    ? `<div class="row" style="gap:.375rem;flex-wrap:nowrap">
                        <button type="button" class="btn btn-secondary btn-sm" data-action="import" data-id="${escapeHtml(rowKey)}">${icon('add', 'icon-sm')}Nhập thêm</button>
                        <button type="button" class="btn btn-ghost btn-sm" data-action="adjust" data-id="${escapeHtml(rowKey)}">${icon('tune', 'icon-sm')}Điều chỉnh</button>
                      </div>`
                    : '<span class="badge badge-gray">Chỉ xem</span>'}
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;
  }

  async function loadLogs() {
    qs('#logs-table').innerHTML = '<div class="skeleton" style="height:10rem;margin:1rem"></div>';
    let res;
    try {
      res = await listInventoryLogs(logState);
    } catch (error) {
      qs('#logs-table').innerHTML = `<div class="state-box" style="border:0">${icon('error')}<p>Không tải được nhật ký tồn kho.</p></div>`;
      return;
    }
    if (logState.page > res.totalPages) {
      logState.page = res.totalPages;
      return loadLogs();
    }
    if (res.items.length === 0) {
      qs('#logs-table').innerHTML = `<div class="state-box" style="border:0">${icon('history')}<p class="muted">Chưa có lịch sử điều chỉnh nào phù hợp.</p></div>`;
      qs('#logs-pagination').innerHTML = '';
      return;
    }

    qs('#logs-table').innerHTML = `
      <table class="responsive-table">
        <thead>
          <tr><th>Thời gian</th><th>Sản phẩm</th><th>Thay đổi</th><th>Tồn sau</th><th>Lý do</th><th>Mã đơn</th><th>Ghi chú & Người thực hiện</th></tr>
        </thead>
        <tbody>
          ${res.items.map((l) => {
            const sign = l.delta > 0 ? `+${l.delta}` : String(l.delta);
            const cls = l.delta > 0 ? 'delta-pos' : 'delta-neg';
            const reasonLabel = INVENTORY_REASONS[l.reason] || l.reason;
            const badgeCls = REASON_BADGE[l.reason] || 'badge-gray';
            return `
              <tr>
                <td data-label="Thời gian" style="white-space:nowrap">${escapeHtml(formatDateTime(l.createdAt))}</td>
                <td class="col-name" data-primary>
                  <strong>${escapeHtml(l.productName)}</strong>
                  <div class="muted" style="font-size:.8125rem">${escapeHtml(l.sizeLabel)}</div>
                </td>
                <td data-label="Thay đổi"><span class="${cls}">${escapeHtml(sign)}</span></td>
                <td data-label="Tồn sau"><strong>${l.stockAfter}</strong></td>
                <td data-label="Lý do"><span class="badge ${badgeCls}">${escapeHtml(reasonLabel)}</span></td>
                <td data-label="Mã đơn">${l.orderId ? `<a href="/admin/don-hang/${encodeURIComponent(l.orderId)}"><strong>${escapeHtml(l.orderId)}</strong></a>` : '<span class="muted">—</span>'}</td>
                <td data-label="Ghi chú">
                  <div>${escapeHtml(l.note || '—')}</div>
                  <div class="muted" style="font-size:.75rem">${escapeHtml(l.actor || 'Hệ thống')}</div>
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;

    renderPagination(qs('#logs-pagination'), {
      page: res.page,
      totalPages: res.totalPages,
      onChange: (page) => { logState.page = page; loadLogs(); },
    });
  }

  // Hộp thoại Nhập thêm / Điều chỉnh
  const dialog = qs('#adjust-dialog');
  const form = qs('#adjust-form');
  const alertBox = qs('#adjust-alert');
  const dirWrap = qs('#adj-direction-wrap');
  const dirSelect = qs('#adj-direction');
  const qtyInput = qs('#adj-qty');
  const qtyErr = qs('#adj-qty-error');
  const reasonSelect = qs('#adj-reason');
  const previewEl = qs('#adj-preview');

  function computeDelta() {
    const qty = Number(qtyInput.value);
    if (!Number.isInteger(qty) || qty <= 0) return NaN;
    const isAdd = form.elements.mode.value === 'import' || dirSelect.value === 'add';
    return isAdd ? qty : -qty;
  }

  function updatePreview() {
    if (!activeRow) return;
    const delta = computeDelta();
    if (!Number.isFinite(delta)) {
      previewEl.textContent = '';
      return;
    }
    const after = activeRow.stock + delta;
    if (after < 0) {
      previewEl.style.color = 'var(--danger)';
      previewEl.textContent = `Tồn sau thay đổi: ${after} (không hợp lệ — vượt quá tồn hiện tại ${activeRow.stock})`;
    } else {
      previewEl.style.color = 'var(--text)';
      previewEl.textContent = `Tồn sau thay đổi: ${activeRow.stock} ${delta > 0 ? '+' : '−'} ${Math.abs(delta)} = ${after}`;
    }
  }

  function openAdjustModal(row, mode, triggerEl) {
    activeRow = row;
    form.reset();
    alertBox.hidden = true;
    qtyErr.textContent = '';
    qtyInput.removeAttribute('aria-invalid');
    form.elements.productId.value = row.productId;
    form.elements.sizeId.value = row.sizeId;
    form.elements.mode.value = mode;

    const isImport = mode === 'import';
    qs('#adjust-dialog-title').textContent = isImport ? 'Nhập thêm hàng' : 'Điều chỉnh tồn kho';
    dirWrap.hidden = isImport;
    dirSelect.value = isImport ? 'add' : 'subtract';

    reasonSelect.innerHTML = isImport
      ? '<option value="import">Nhập hàng</option><option value="audit">Kiểm kê (nhập bổ sung)</option>'
      : '<option value="damaged">Hỏng / Huỷ</option><option value="audit">Kiểm kê</option><option value="import">Nhập hàng</option>';

    qs('#adjust-item-meta').innerHTML = `
      <div><strong>${escapeHtml(row.productName)}</strong> — ${escapeHtml(row.sizeLabel)}</div>
      <div class="muted" style="margin-top:.25rem">Tồn hiện tại: <strong style="color:var(--text)">${row.stock}</strong> · Ngưỡng cảnh báo: ${row.threshold}</div>`;

    qtyInput.value = isImport ? '10' : '1';
    updatePreview();
    openDialogWithFocus(dialog, triggerEl, qtyInput);
  }

  qtyInput.addEventListener('input', updatePreview);
  dirSelect.addEventListener('change', updatePreview);
  reasonSelect.addEventListener('change', () => {
    if (form.elements.mode.value === 'adjust') {
      if (reasonSelect.value === 'damaged') dirSelect.value = 'subtract';
      if (reasonSelect.value === 'import') dirSelect.value = 'add';
      updatePreview();
    }
  });
  qs('#adj-cancel').addEventListener('click', () => dialog.close());

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.hidden = true;
    qtyErr.textContent = '';
    qtyInput.removeAttribute('aria-invalid');

    const qty = Number(qtyInput.value);
    if (!Number.isInteger(qty) || qty <= 0) {
      qtyErr.textContent = 'Nhập số nguyên dương (>= 1).';
      qtyInput.setAttribute('aria-invalid', 'true');
      qtyInput.focus();
      return;
    }
    const delta = computeDelta();
    if (activeRow && activeRow.stock + delta < 0) {
      alertBox.textContent = `Không thể trừ ${Math.abs(delta)} vì tồn hiện tại chỉ còn ${activeRow.stock}.`;
      alertBox.hidden = false;
      return;
    }

    try {
      await adjustStock({
        productId: form.elements.productId.value,
        sizeId: form.elements.sizeId.value,
        delta,
        reason: reasonSelect.value,
        note: form.elements.note.value.trim(),
      });
      dialog.close();
      showToast(delta > 0 ? `Đã nhập thêm ${delta} sản phẩm vào kho.` : `Đã điều chỉnh giảm ${Math.abs(delta)} sản phẩm.`);
      await loadInventory();
      if (!panelLogs.hidden) loadLogs();
    } catch (error) {
      alertBox.textContent = error.message || 'Không thể cập nhật tồn kho.';
      alertBox.hidden = false;
    }
  });

  bindTableActions(qs('#inv-table'), {
    import(rowKey, btn) {
      const row = currentRows.find((r) => `${r.productId}::${r.sizeId}` === rowKey);
      if (row) openAdjustModal(row, 'import', btn);
    },
    adjust(rowKey, btn) {
      const row = currentRows.find((r) => `${r.productId}::${r.sizeId}` === rowKey);
      if (row) openAdjustModal(row, 'adjust', btn);
    },
  });

  // Bộ lọc tab tồn kho
  qs('#inv-q').addEventListener('input', (e) => { stockState.q = e.target.value; loadInventory(); });
  qs('#inv-status').addEventListener('change', (e) => { stockState.status = e.target.value; loadInventory(); });
  qs('#inv-sort').addEventListener('change', (e) => { stockState.sort = e.target.value; loadInventory(); });

  // Bộ lọc tab lịch sử
  qs('#log-product').addEventListener('change', (e) => { logState.productId = e.target.value; logState.page = 1; loadLogs(); });
  qs('#log-reason').addEventListener('change', (e) => { logState.reason = e.target.value; logState.page = 1; loadLogs(); });
  qs('#log-from').addEventListener('change', (e) => { logState.dateFrom = e.target.value; logState.page = 1; loadLogs(); });
  qs('#log-to').addEventListener('change', (e) => { logState.dateTo = e.target.value; logState.page = 1; loadLogs(); });

  loadProductFilter();
  loadInventory();
}
