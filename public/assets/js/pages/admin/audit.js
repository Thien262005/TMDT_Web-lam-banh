// audit.js – trang Nhật ký hoạt động quản trị (lọc theo người, loại hành động, khoảng ngày, phân trang)
import { initAdminLayout } from '../../components/admin-layout.js';
import { renderPagination } from '../../components/pagination.js';
import { adminListAuditLogs, AUDIT_ACTIONS } from '../../services/audit.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatDateTime } from '../../utils/format.js';

function formatDetail(detail) {
  if (!detail || typeof detail !== 'object') return '—';
  const parts = [];
  if (detail.before !== undefined && detail.after !== undefined) {
    parts.push(`${detail.before} -> ${detail.after}`);
  }
  Object.entries(detail).forEach(([k, v]) => {
    if (k === 'before' || k === 'after') return;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (v.before !== undefined && v.after !== undefined) {
        parts.push(`${k}: ${v.before} -> ${v.after}`);
      } else {
        parts.push(`${k}: ${JSON.stringify(v)}`);
      }
    } else if (Array.isArray(v)) {
      parts.push(`${k}: ${v.join(', ')}`);
    } else if (v !== null && v !== undefined && v !== '') {
      parts.push(`${k}: ${v}`);
    }
  });
  return parts.length ? parts.join(' · ') : '—';
}

const admin = initAdminLayout('Nhật ký hoạt động');
if (admin) {
  const state = { actorId: '', action: 'all', dateFrom: '', dateTo: '', page: 1, pageSize: 12 };
  let actorsLoaded = false;

  qs('#audit-action').innerHTML = '<option value="all">Tất cả hành động</option>'
    + Object.entries(AUDIT_ACTIONS).map(([code, meta]) =>
      `<option value="${escapeHtml(code)}">${escapeHtml(meta.label)}</option>`,
    ).join('');

  async function loadTable() {
    qs('#audit-table').innerHTML = '<div class="skeleton" style="height:10rem;margin:1rem"></div>';
    let res;
    try {
      res = await adminListAuditLogs(state);
    } catch (error) {
      qs('#audit-table').innerHTML = `<div class="state-box" style="border:0">${icon('error')}<p>${escapeHtml(error.message || 'Không tải được nhật ký.')}</p></div>`;
      qs('#audit-pagination').innerHTML = '';
      return;
    }

    if (!actorsLoaded && res.actors) {
      actorsLoaded = true;
      qs('#audit-actor').innerHTML = '<option value="">Tất cả nhân sự</option>'
        + res.actors.map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`).join('');
    }

    if (state.page > res.totalPages) {
      state.page = res.totalPages;
      return loadTable();
    }

    if (res.items.length === 0) {
      qs('#audit-table').innerHTML = `<div class="state-box" style="border:0">${icon('fact_check')}<p class="muted">Không có dòng nhật ký nào khớp bộ lọc.</p></div>`;
      qs('#audit-pagination').innerHTML = '';
      return;
    }

    qs('#audit-table').innerHTML = `
      <table class="responsive-table">
        <thead>
          <tr><th>Thời gian</th><th>Người thực hiện</th><th>Hành động</th><th>Đối tượng</th><th>Chi tiết</th><th>Kết quả</th></tr>
        </thead>
        <tbody>
          ${res.items.map((l) => {
            const meta = AUDIT_ACTIONS[l.action] || { label: l.action, badge: 'badge-gray' };
            const ok = l.result !== 'failed';
            return `
              <tr>
                <td data-label="Thời gian" style="white-space:nowrap">${escapeHtml(formatDateTime(l.createdAt))}</td>
                <td class="col-name" data-primary>
                  <strong>${escapeHtml(l.actorName || 'Hệ thống')}</strong>
                  <div class="muted" style="font-size:.75rem">${escapeHtml(l.actorRole || '')}</div>
                </td>
                <td data-label="Hành động"><span class="badge ${escapeHtml(meta.badge)}">${escapeHtml(meta.label)}</span></td>
                <td data-label="Đối tượng">
                  <strong>${escapeHtml(l.targetLabel || l.targetId || '—')}</strong>
                  <div class="muted" style="font-size:.75rem">${escapeHtml(l.targetType)}</div>
                </td>
                <td data-label="Chi tiết"><span class="line-clamp-2" style="font-size:.8125rem">${escapeHtml(formatDetail(l.detail))}</span></td>
                <td data-label="Kết quả">
                  <span class="badge ${ok ? 'badge-green' : 'badge-red'}">${ok ? 'Thành công' : 'Thất bại'}</span>
                </td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;

    renderPagination(qs('#audit-pagination'), {
      page: res.page,
      totalPages: res.totalPages,
      onChange: (page) => { state.page = page; loadTable(); },
    });
  }

  qs('#audit-actor').addEventListener('change', (e) => { state.actorId = e.target.value; state.page = 1; loadTable(); });
  qs('#audit-action').addEventListener('change', (e) => { state.action = e.target.value; state.page = 1; loadTable(); });
  qs('#audit-from').addEventListener('change', (e) => { state.dateFrom = e.target.value; state.page = 1; loadTable(); });
  qs('#audit-to').addEventListener('change', (e) => { state.dateTo = e.target.value; state.page = 1; loadTable(); });
  qs('#audit-reset-filter').addEventListener('click', () => {
    state.actorId = '';
    state.action = 'all';
    state.dateFrom = '';
    state.dateTo = '';
    state.page = 1;
    qs('#audit-actor').value = '';
    qs('#audit-action').value = 'all';
    qs('#audit-from').value = '';
    qs('#audit-to').value = '';
    loadTable();
  });

  loadTable();
}
