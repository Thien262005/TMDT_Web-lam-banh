// customers.js – quản lý khách hàng (danh sách, chi tiết, khoá/mở tài khoản)
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { adminListCustomers, adminGetCustomer, adminToggleCustomerLock } from '../../services/customers.js';
import { escapeHtml, icon, qs, getPathSegment } from '../../utils/dom.js';
import { bindTableActions } from '../../utils/table-actions.js';
import { formatVND, formatDate } from '../../utils/format.js';

const customerId = getPathSegment(2);
const admin = initAdminLayout(customerId ? 'Chi tiết khách hàng' : 'Khách hàng');

if (admin) {
  const root = qs('#admin-customers-root');
  const state = { q: '', status: 'all' };

  async function renderList() {
    root.innerHTML = `
      <div class="stack">
        <div>
          <h1 style="font-size:2rem;margin:0">Quản lý khách hàng</h1>
          <p class="muted" style="margin:.25rem 0 0">Xem thông tin, lịch sử mua hàng và khoá/mở tài khoản khách hàng.</p>
        </div>

        <div class="card">
          <div class="toolbar">
            <div class="toolbar-filters">
              <div class="field">
                <label for="cust-q">Tìm tên / email / SĐT</label>
                <input class="input" id="cust-q" type="search" value="${escapeHtml(state.q)}" placeholder="Nguyễn Thu Hà...">
              </div>
              <div class="field">
                <label for="cust-status">Trạng thái</label>
                <select class="select" id="cust-status">
                  <option value="all">Tất cả</option>
                  <option value="active">Đang hoạt động</option>
                  <option value="locked">Đã khoá</option>
                </select>
              </div>
            </div>
          </div>
          <div class="table-wrap" id="customers-table"></div>
        </div>
      </div>`;

    qs('#cust-status').value = state.status;
    await loadRows();

    qs('#cust-q').addEventListener('input', (e) => { state.q = e.target.value; loadRows(); });
    qs('#cust-status').addEventListener('change', (e) => { state.status = e.target.value; loadRows(); });
  }

  async function loadRows() {
    const customers = await adminListCustomers(state);
    if (customers.length === 0) {
      qs('#customers-table').innerHTML = `<div class="state-box" style="border:0">${icon('group')}<p class="muted">Không tìm thấy khách hàng nào.</p></div>`;
      return;
    }
    qs('#customers-table').innerHTML = `
      <table class="responsive-table">
        <thead><tr><th>Khách hàng</th><th>Điện thoại</th><th>Số đơn</th><th>Tổng chi tiêu</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${customers.map((c) => `
            <tr>
              <td class="col-name" data-primary><a href="/admin/khach-hang/${escapeHtml(c.id)}"><strong>${escapeHtml(c.fullName)}</strong></a><div class="muted" style="font-size:.75rem">${escapeHtml(c.email)}</div></td>
              <td data-label="Điện thoại">${escapeHtml(c.phone)}</td>
              <td data-label="Số đơn">${c.orderCount}</td>
              <td data-label="Tổng chi tiêu"><strong>${formatVND(c.totalSpent)}</strong></td>
              <td data-label="Trạng thái"><span class="badge ${c.isLocked ? 'badge-red' : 'badge-green'}">${c.isLocked ? 'Đã khoá' : 'Hoạt động'}</span></td>
              <td class="col-actions" data-label="Thao tác">
                <div class="row" style="gap:.5rem;flex-wrap:nowrap">
                  <a href="/admin/khach-hang/${escapeHtml(c.id)}" class="btn btn-secondary btn-sm">Chi tiết</a>
                  <button type="button" class="btn btn-sm ${c.isLocked ? '' : 'btn-danger'}" data-action="lock" data-id="${escapeHtml(c.id)}" data-name="${escapeHtml(c.fullName)}" data-locked="${c.isLocked}">
                    ${c.isLocked ? 'Mở khoá' : 'Khoá'}
                  </button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;

    bindTableActions(qs('#customers-table'), {
      async lock(id, btn) {
        const isLocked = btn.dataset.locked === 'true';
        const ok = await confirmDialog({
          title: `${isLocked ? 'Mở khoá' : 'Khoá'} tài khoản ${btn.dataset.name}?`,
          message: isLocked ? 'Khách hàng sẽ có thể đăng nhập lại.' : 'Khách hàng này sẽ không thể đăng nhập.',
          confirmText: isLocked ? 'Mở khoá' : 'Khoá tài khoản',
          danger: !isLocked,
        });
        if (!ok) return;
        await adminToggleCustomerLock(id);
        showToast(isLocked ? 'Đã mở khoá tài khoản.' : 'Đã khoá tài khoản.');
        loadRows();
      },
    });
  }

  async function renderDetail(id) {
    try {
      const { customer, orders } = await adminGetCustomer(id);
      root.innerHTML = `
        <div class="stack">
          <div class="row" style="justify-content:space-between">
            <a href="/admin/khach-hang" class="btn btn-secondary">${icon('arrow_back')}Danh sách khách hàng</a>
            <button type="button" class="btn ${customer.isLocked ? '' : 'btn-danger'}" id="toggle-lock-btn">
              ${icon(customer.isLocked ? 'lock_open' : 'lock')}${customer.isLocked ? 'Mở khoá tài khoản' : 'Khoá tài khoản'}
            </button>
          </div>

          <div class="admin-grid-2">
            <section class="card stack" style="gap:.5rem">
              <div class="row" style="justify-content:space-between">
                <h1 style="font-size:1.5rem;margin:0">${escapeHtml(customer.fullName)}</h1>
                <span class="badge ${customer.isLocked ? 'badge-red' : 'badge-green'}">${customer.isLocked ? 'Đã khoá' : 'Hoạt động'}</span>
              </div>
              <div><strong>Email:</strong> ${escapeHtml(customer.email)}</div>
              <div><strong>Điện thoại:</strong> ${escapeHtml(customer.phone)}</div>
              <div><strong>Ngày tham gia:</strong> ${formatDate(customer.createdAt)}</div>
              <h2 style="font-size:1.125rem;margin-top:1rem">Sổ địa chỉ</h2>
              ${(customer.addresses || []).length
                ? customer.addresses.map((a) => `<div style="font-size:.9rem"><strong>${escapeHtml(a.label)}:</strong> ${escapeHtml(a.line)}, ${escapeHtml(a.ward)}, ${escapeHtml(a.district)}, ${escapeHtml(a.city)}</div>`).join('')
                : '<p class="muted">Chưa có địa chỉ.</p>'}
            </section>

            <section class="card">
              <h2 style="font-size:1.25rem">Lịch sử đơn hàng (${orders.length})</h2>
              ${orders.length ? `
                <div class="table-wrap">
                  <table>
                    <thead><tr><th>Mã đơn</th><th>Ngày</th><th>Tổng tiền</th><th>Trạng thái</th></tr></thead>
                    <tbody>${orders.map((o) => {
                      const code = o.orderCode || o.id;
                      return `<tr><td><a href="/admin/don-hang/${escapeHtml(code)}">#${escapeHtml(code)}</a></td><td>${formatDate(o.createdAt)}</td><td><strong>${formatVND(o.total)}</strong></td><td>${escapeHtml(o.status)}</td></tr>`;
                    }).join('')}</tbody>
                  </table>
                </div>` : '<p class="muted">Khách hàng chưa đặt đơn nào.</p>'}
            </section>
          </div>
        </div>`;

      qs('#toggle-lock-btn').addEventListener('click', async () => {
        await adminToggleCustomerLock(customer.id);
        showToast('Đã cập nhật trạng thái tài khoản.');
        renderDetail(customer.id);
      });
    } catch (error) {
      root.innerHTML = `<div class="state-box">${icon('person_off')}<h2>Không tìm thấy khách hàng</h2><a class="btn" href="/admin/khach-hang">Quay lại</a></div>`;
    }
  }

  if (customerId) renderDetail(customerId);
  else renderList();
}

