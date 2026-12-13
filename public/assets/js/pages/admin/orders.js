// orders.js – quản lý đơn hàng admin (lọc trạng thái/ngày, xem chi tiết, đổi trạng thái, in phiếu)
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { renderPagination } from '../../components/pagination.js';
import { showToast } from '../../components/toast.js';
import { adminListOrders, adminUpdateOrder, adminConfirmPayment, getOrderById } from '../../services/orders.js';
import { hasPermission } from '../../services/roles.js';
import { escapeHtml, icon, qs, getPathSegment } from '../../utils/dom.js';
import { formatVND, formatDate, formatDateTime } from '../../utils/format.js';

const STATUS_INFO = {
  pending: { label: 'Chờ xác nhận', badge: 'badge-amber' },
  making: { label: 'Đang làm bánh', badge: 'badge-amber' },
  shipping: { label: 'Đang giao', badge: 'badge-berry' },
  completed: { label: 'Hoàn thành', badge: 'badge-green' },
  cancelled: { label: 'Đã huỷ', badge: 'badge-red' },
};
const PAYMENT_LABELS = { cod: 'COD', bank: 'Chuyển khoản', vietqr: 'VietQR' };

const orderId = getPathSegment(2); // /admin/don-hang/<id>
const admin = initAdminLayout(orderId ? `Đơn #${orderId}` : 'Đơn hàng');

if (admin) {
  const canUpdateOrder = hasPermission(admin, 'orders.update');
  const root = qs('#admin-orders-root');
  const state = { q: '', status: 'all', dateFrom: '', dateTo: '', page: 1, pageSize: 8 };

  async function renderList() {
    root.innerHTML = `
      <div class="stack">
        <div>
          <h1 style="font-size:2rem;margin:0">Quản lý đơn hàng</h1>
          <p class="muted" style="margin:.25rem 0 0">Theo dõi, cập nhật trạng thái làm bánh và in phiếu giao hàng.</p>
        </div>

        <div class="card">
          <div class="toolbar">
            <div class="toolbar-filters">
              <div class="field">
                <label for="ord-q">Tìm mã đơn / khách</label>
                <input class="input" id="ord-q" type="search" value="${escapeHtml(state.q)}" placeholder="DH26..., tên, SĐT">
              </div>
              <div class="field">
                <label for="ord-status">Trạng thái</label>
                <select class="select" id="ord-status">
                  <option value="all">Tất cả</option>
                  <option value="pending">Chờ xác nhận</option>
                  <option value="making">Đang làm bánh</option>
                  <option value="shipping">Đang giao</option>
                  <option value="completed">Hoàn thành</option>
                  <option value="cancelled">Đã huỷ</option>
                </select>
              </div>
              <div class="field">
                <label for="ord-from">Từ ngày</label>
                <input class="input" id="ord-from" type="date" value="${escapeHtml(state.dateFrom)}">
              </div>
              <div class="field">
                <label for="ord-to">Đến ngày</label>
                <input class="input" id="ord-to" type="date" value="${escapeHtml(state.dateTo)}">
              </div>
            </div>
          </div>

          <div class="table-wrap" id="orders-table"></div>
          <div id="orders-pagination"></div>
        </div>
      </div>`;

    qs('#ord-status').value = state.status;
    await loadRows();

    qs('#ord-q').addEventListener('input', (e) => { state.q = e.target.value; state.page = 1; loadRows(); });
    qs('#ord-status').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; loadRows(); });
    qs('#ord-from').addEventListener('change', (e) => { state.dateFrom = e.target.value; state.page = 1; loadRows(); });
    qs('#ord-to').addEventListener('change', (e) => { state.dateTo = e.target.value; state.page = 1; loadRows(); });
  }

  async function loadRows() {
    qs('#orders-table').innerHTML = '<div class="skeleton" style="height:10rem;margin:1rem"></div>';
    let res;
    try {
      res = await adminListOrders(state);
    } catch (error) {
      qs('#orders-table').innerHTML = `<div class="state-box" style="border:0">${icon('error')}<p>Không tải được danh sách đơn hàng.</p><button type="button" class="btn btn-secondary" id="ord-retry">Thử lại</button></div>`;
      qs('#ord-retry').addEventListener('click', loadRows);
      return;
    }
    if (res.items.length === 0) {
      qs('#orders-table').innerHTML = `<div class="state-box" style="border:0">${icon('receipt_long')}<p class="muted">Không có đơn hàng nào khớp bộ lọc.</p></div>`;
      qs('#orders-pagination').innerHTML = '';
      return;
    }

    qs('#orders-table').innerHTML = `
      <table class="responsive-table">
        <thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Lịch giao</th><th>Thanh toán</th><th>Tổng tiền</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${res.items.map((o) => {
            const st = STATUS_INFO[o.status] || { label: o.status, badge: 'badge-gray' };
            return `
              <tr>
                <td data-primary><a href="/admin/don-hang/${escapeHtml(o.id)}"><strong>#${escapeHtml(o.id)}</strong></a><div class="muted" style="font-size:.75rem">${formatDateTime(o.createdAt)}</div></td>
                <td class="col-name" data-label="Khách hàng"><div><strong>${escapeHtml(o.customer.fullName)}</strong><div class="muted" style="font-size:.75rem">${escapeHtml(o.customer.phone)}</div></div></td>
                <td data-label="Lịch giao"><div>${formatDate(o.deliveryDate)}<div class="muted" style="font-size:.75rem">${escapeHtml(o.deliverySlot)}</div></div></td>
                <td data-label="Thanh toán">
                  <div>${escapeHtml(PAYMENT_LABELS[o.paymentMethod] || o.paymentMethod)}
                  <div class="muted" style="font-size:.75rem">${o.paymentStatus === 'paid' ? 'Đã TT' : 'Chưa TT'}</div></div>
                </td>
                <td data-label="Tổng tiền"><strong>${formatVND(o.total)}</strong></td>
                <td data-label="Trạng thái"><span class="badge ${st.badge}">${escapeHtml(st.label)}</span></td>
                <td class="col-actions" data-label="Thao tác"><a href="/admin/don-hang/${escapeHtml(o.id)}" class="btn btn-secondary btn-sm">Chi tiết</a></td>
              </tr>`;
          }).join('')}
        </tbody>
      </table>`;

    renderPagination(qs('#orders-pagination'), {
      page: res.page,
      totalPages: res.totalPages,
      onChange: (p) => { state.page = p; loadRows(); },
    });
  }

  async function renderDetail(id) {
    try {
      const o = await getOrderById(id);
      const code = o.orderCode || o.id;
      const st = STATUS_INFO[o.status] || { label: o.status, badge: 'badge-gray' };
      const refCode = o.payment?.referenceCode || `TBM ${code}`;
      const paymentExpTs = o.payment?.expiresAt
        ? new Date(String(o.payment.expiresAt).replace(' ', 'T')).getTime()
        : NaN;
      const isPaymentExpired = o.paymentStatus !== 'paid' && Boolean(
        o.payment?.status === 'expired'
        || (Number.isFinite(paymentExpTs) && paymentExpTs <= Date.now()),
      );
      const canConfirmPay = canUpdateOrder && o.paymentStatus !== 'paid' && o.status !== 'cancelled' && !isPaymentExpired;

      const itemsHtml = (o.items || []).map((i) => {
        const d = i.customDetails || i.customOptions;
        const toppingText = d && Array.isArray(d.toppings) && d.toppings.length
          ? d.toppings.map((t) => (typeof t === 'string' ? t : t.label)).join(', ')
          : '';
        return `
        <tr>
          <td>
            <strong>${escapeHtml(i.name || i.productName)}</strong>
            <div class="muted" style="font-size:.8125rem">${i.sizeLabel ? escapeHtml(i.sizeLabel) : ''}${i.flavorLabel ? ' • ' + escapeHtml(i.flavorLabel) : ''}</div>
            ${i.note ? `<div style="font-size:.8125rem">Chữ ghi: “${escapeHtml(i.note)}”</div>` : ''}
            ${d ? `<div style="font-size:.8125rem">Cốt ${escapeHtml(d.sponge || '')}, ${escapeHtml(d.cream || '')} (${escapeHtml(d.color || '')}), Nhân: ${escapeHtml(d.filling || '')}${toppingText ? ', Topping: ' + escapeHtml(toppingText) : ''}</div>` : ''}
          </td>
          <td>${i.quantity}</td>
          <td>${formatVND(i.unitPrice)}</td>
          <td><strong>${formatVND(i.unitPrice * i.quantity)}</strong></td>
        </tr>`;
      }).join('');

      root.innerHTML = `
        <div class="stack">
          <div class="row no-print" style="justify-content:space-between">
            <a href="/admin/don-hang" class="btn btn-secondary">${icon('arrow_back')}Danh sách đơn</a>
            <div class="row" style="gap:.5rem">
              ${canConfirmPay
                ? `<button type="button" class="btn btn-berry" id="confirm-payment-btn">${icon('payments', 'icon-sm')}Xác nhận thanh toán</button>`
                : (isPaymentExpired && o.status !== 'cancelled'
                  ? `<span class="badge badge-red" style="min-height:2.75rem;padding-inline:1rem">${icon('schedule', 'icon-sm')}Đã hết hạn thanh toán</span>`
                  : '')}
              <button type="button" class="btn" id="print-order-btn">${icon('print')}In phiếu giao bánh</button>
            </div>
          </div>

          <div class="card stack">
            <div class="row" style="justify-content:space-between;border-bottom:2px solid var(--border);padding-bottom:1rem">
              <div>
                <h1 style="font-size:1.75rem;margin:0">Phiếu đơn hàng #${escapeHtml(code)}</h1>
                <p class="muted" style="margin:.25rem 0 0">Đặt lúc ${formatDateTime(o.createdAt)} • Giao ${escapeHtml(o.deliverySlot)}, ${formatDate(o.deliveryDate)}</p>
              </div>
              <span class="badge ${st.badge}" style="font-size:.95rem">${escapeHtml(st.label)}</span>
            </div>

            <div class="form-row cols-2">
              <div>
                <h2 style="font-size:1.125rem">Khách hàng</h2>
                <p style="margin:0">${escapeHtml(o.customer?.fullName || '')}<br>${escapeHtml(o.customer?.phone || '')}${o.customer?.email ? ' • ' + escapeHtml(o.customer.email) : ''}<br>${escapeHtml(o.shippingAddress)}</p>
                ${o.note ? `<p style="margin:.5rem 0 0"><strong>Ghi chú:</strong> ${escapeHtml(o.note)}</p>` : ''}
              </div>
              <div>
                <h2 style="font-size:1.125rem">Thanh toán</h2>
                <p style="margin:0">Phương thức: <strong>${escapeHtml(PAYMENT_LABELS[o.paymentMethod] || o.paymentMethod)}</strong><br>
                Trạng thái: <strong>${o.paymentStatus === 'paid' ? 'Đã thanh toán' : o.paymentStatus === 'refunded' ? 'Đã hoàn tiền' : isPaymentExpired ? 'Đã hết hạn thanh toán' : 'Chưa thanh toán'}</strong><br>
                Mã tham chiếu: <code>${escapeHtml(refCode)}</code>${o.payment?.expiresAt && o.paymentStatus !== 'paid' ? `<br>Hạn thanh toán: ${formatDateTime(o.payment.expiresAt)}` : ''}</p>
              </div>
            </div>

            <div class="table-wrap">
              <table>
                <thead><tr><th>Sản phẩm</th><th>SL</th><th>Đơn giá</th><th>Thành tiền</th></tr></thead>
                <tbody>${itemsHtml}</tbody>
              </table>
            </div>

            <div style="max-width:20rem;margin-left:auto;width:100%">
              <ul class="breakdown-list" style="margin:0">
                <li><span>Tạm tính</span><strong>${formatVND(o.subtotal)}</strong></li>
                <li><span>Phí giao</span><strong>${formatVND(o.shippingFee)}</strong></li>
                ${o.discount ? `<li><span>Giảm giá</span><strong>-${formatVND(o.discount)}</strong></li>` : ''}
                <li style="border-top:2px solid var(--border);padding-top:.5rem;font-size:1.125rem"><strong>Tổng thu</strong><strong class="price">${formatVND(o.total)}</strong></li>
              </ul>
            </div>
          </div>

          ${canUpdateOrder
            ? (o.status === 'cancelled'
              ? `<div class="card no-print row" style="gap:.5rem;font-size:.9375rem">${icon('cancel', 'icon-sm')}<span class="muted">Đơn hàng đã huỷ và hoàn tồn kho, không thể mở lại trạng thái.</span></div>`
              : `<form class="card no-print" id="order-status-form">
                  <h2 style="font-size:1.25rem">Cập nhật trạng thái xử lý</h2>
                  <div class="form-row cols-2">
                    <div class="field">
                      <label for="st-select">Trạng thái đơn</label>
                      <select class="select" id="st-select" name="status">
                        <option value="pending">Chờ xác nhận</option>
                        <option value="making">Đang làm bánh</option>
                        <option value="shipping">Đang giao</option>
                        <option value="completed">Hoàn thành</option>
                        <option value="cancelled">Đã huỷ</option>
                      </select>
                    </div>
                    <div class="field">
                      <label for="st-note">Ghi chú cập nhật</label>
                      <input class="input" id="st-note" name="note" type="text" maxlength="120" placeholder="Ví dụ: Đã giao shipper">
                    </div>
                  </div>
                  <div class="row" style="gap:.75rem;margin-top:.5rem">
                    <button type="submit" class="btn btn-berry">Lưu trạng thái</button>
                    ${canConfirmPay ? '<span class="muted" style="font-size:.875rem">Để xác nhận đã nhận tiền, dùng nút "Xác nhận thanh toán" phía trên.</span>' : ''}
                  </div>
                </form>`)
            : `<div class="card no-print row" style="gap:.5rem;font-size:.9375rem">
                ${icon('visibility', 'icon-sm')}
                <span class="muted">Vai trò của bạn chỉ có quyền xem đơn hàng, không có quyền cập nhật trạng thái xử lý.</span>
              </div>`}
        </div>`;

      qs('#print-order-btn').addEventListener('click', () => window.print());

      const confirmPayBtn = qs('#confirm-payment-btn');
      if (confirmPayBtn) {
        confirmPayBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: `Xác nhận thanh toán đơn #${code}?`,
            message: `Số tiền đối soát: ${formatVND(o.total)} — Mã tham chiếu: ${refCode}. Thao tác sẽ được ghi vào nhật ký hoạt động.`,
            confirmText: 'Xác nhận đã nhận tiền',
          });
          if (!ok) return;
          confirmPayBtn.disabled = true;
          try {
            const noteInput = qs('#st-note');
            await adminConfirmPayment(code, {
              amount: o.total,
              referenceCode: refCode,
              note: noteInput ? noteInput.value.trim() : '',
            });
            showToast('Đã xác nhận thanh toán thành công.');
            renderDetail(code);
          } catch (err) {
            showToast(err.message || 'Không thể xác nhận thanh toán.', 'error');
            confirmPayBtn.disabled = false;
          }
        });
      }

      if (canUpdateOrder && o.status !== 'cancelled') {
        qs('#st-select').value = o.status;
        qs('#order-status-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const f = e.target;
          try {
            await adminUpdateOrder(code, {
              status: f.elements.status.value,
              note: f.elements.note.value.trim(),
            });
            showToast('Đã cập nhật trạng thái đơn hàng.');
            renderDetail(code);
          } catch (err) {
            showToast(err.message || 'Không thể cập nhật đơn hàng.', 'error');
          }
        });
      }
    } catch (error) {
      root.innerHTML = `<div class="state-box">${icon('search_off')}<h2>Không tìm thấy đơn #${escapeHtml(id)}</h2><a class="btn" href="/admin/don-hang">Quay lại</a></div>`;
    }
  }

  if (orderId) renderDetail(orderId);
  else renderList();
}
