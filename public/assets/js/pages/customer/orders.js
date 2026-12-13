// orders.js – lịch sử đơn hàng, tra cứu đơn, chi tiết và timeline trạng thái
import { initLayout } from '../../components/layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { USE_MOCK } from '../../config.js';
import { getCurrentUser } from '../../services/auth.js';
import { listMyOrders, lookupOrders, getOrderById, cancelOrder } from '../../services/orders.js';
import { escapeHtml, icon, qs, getPathSegment } from '../../utils/dom.js';
import { formatVND, formatDate, formatDateTime } from '../../utils/format.js';

initLayout();

export const ORDER_STATUS = {
  pending: { label: 'Chờ xác nhận', badge: 'badge-amber', icon: 'schedule' },
  making: { label: 'Đang làm bánh', badge: 'badge-amber', icon: 'bakery_dining' },
  shipping: { label: 'Đang giao', badge: 'badge-berry', icon: 'local_shipping' },
  completed: { label: 'Hoàn thành', badge: 'badge-green', icon: 'task_alt' },
  cancelled: { label: 'Đã huỷ', badge: 'badge-red', icon: 'cancel' },
};

const PAYMENT_LABELS = {
  cod: 'Thanh toán khi nhận hàng (COD)',
  bank: 'Chuyển khoản ngân hàng',
  vietqr: 'VietQR (mô phỏng)',
};

const FLOW = ['pending', 'making', 'shipping', 'completed'];
const orderIdParam = getPathSegment(1);
const root = qs('#orders-root');

function statusBadgeHtml(status) {
  const info = ORDER_STATUS[status] || { label: status, badge: 'badge-gray' };
  return `<span class="badge ${info.badge}">${escapeHtml(info.label)}</span>`;
}

// ---------- Chế độ 1: Chi tiết đơn hàng (/don-hang/DH260001) ----------
function renderTimeline(order) {
  const timelineMap = Object.fromEntries((order.timeline || []).map((t) => [t.status, t]));
  if (order.status === 'cancelled') {
    const cancelInfo = timelineMap.cancelled || {};
    return `
      <div class="timeline" style="grid-template-columns:repeat(auto-fit,minmax(14rem,1fr))">
        <div class="timeline-step is-done">
          <span class="timeline-icon">${icon('schedule')}</span>
          <div><strong>Chờ xác nhận</strong><div class="muted" style="font-size:.8125rem">${timelineMap.pending ? formatDateTime(timelineMap.pending.at) : ''}</div></div>
        </div>
        <div class="timeline-step is-cancelled">
          <span class="timeline-icon">${icon('cancel')}</span>
          <div>
            <strong>Đã huỷ</strong>
            <div class="muted" style="font-size:.8125rem">${cancelInfo.at ? formatDateTime(cancelInfo.at) : ''}</div>
            ${cancelInfo.note ? `<div style="font-size:.8125rem;margin-top:.25rem">${escapeHtml(cancelInfo.note)}</div>` : ''}
          </div>
        </div>
      </div>`;
  }

  const currentIdx = FLOW.indexOf(order.status);
  return `
    <div class="timeline" aria-label="Tiến trình đơn hàng">
      ${FLOW.map((step, i) => {
        const meta = ORDER_STATUS[step];
        const entry = timelineMap[step];
        const cls = i < currentIdx ? 'is-done' : i === currentIdx ? (step === 'completed' ? 'is-done' : 'is-current') : '';
        return `
          <div class="timeline-step ${cls}">
            <span class="timeline-icon">${icon(meta.icon)}</span>
            <div>
              <strong>${escapeHtml(meta.label)}</strong>
              <div class="muted" style="font-size:.8125rem">${entry ? formatDateTime(entry.at) : 'Chờ cập nhật'}</div>
            </div>
          </div>`;
      }).join('')}
    </div>`;
}

async function renderOrderDetail(id) {
  qs('#orders-breadcrumb').innerHTML = `<li><a href="/">Trang chủ</a></li><li><a href="/don-hang">Đơn hàng</a></li><li><span aria-current="page">#${escapeHtml(id)}</span></li>`;
  qs('#orders-title').textContent = `Chi tiết đơn #${id}`;
  root.innerHTML = '<div class="skeleton" style="height:14rem"></div>';

  if (!USE_MOCK && !getCurrentUser()) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    root.innerHTML = `
      <div class="state-box">
        ${icon('lock')}
        <h2>Đăng nhập để xem chi tiết đơn #${escapeHtml(id)}</h2>
        <p class="muted">Để bảo vệ thông tin cá nhân, chi tiết đơn hàng yêu cầu đăng nhập đúng tài khoản đặt hàng. Nếu bạn đặt đơn vãng lai, hãy dùng tính năng Tra cứu bằng mã đơn và số điện thoại.</p>
        <div class="row" style="justify-content:center">
          <a class="btn btn-berry" href="/dang-nhap?next=${next}">Đăng nhập</a>
          <a class="btn btn-secondary" href="/don-hang">Tra cứu đơn khách vãng lai</a>
        </div>
      </div>`;
    return;
  }

  try {
    const order = await getOrderById(id);
    const code = order.orderCode || order.id;
    qs('#orders-title').textContent = `Chi tiết đơn #${code}`;
    qs('#orders-subtitle').textContent = `Đặt lúc ${formatDateTime(order.createdAt)}`;

    const itemsHtml = (order.items || []).map((item) => `
      <li class="row" style="justify-content:space-between;align-items:flex-start;padding-block:.75rem;border-bottom:1px solid var(--border)">
        <div class="row" style="flex:1;align-items:flex-start">
          <img src="${escapeHtml(item.image || '/assets/images/custom-cake.jpg')}" alt="${escapeHtml(item.name)}" width="64" height="80" style="width:4rem;aspect-ratio:4/5;object-fit:cover;border-radius:var(--radius-field)">
          <div>
            <strong>${escapeHtml(item.name)}</strong>
            <div class="muted" style="font-size:.875rem">
              ${item.sizeLabel ? escapeHtml(item.sizeLabel) : ''}${item.flavorLabel ? ' • ' + escapeHtml(item.flavorLabel) : ''} • SL: ${item.quantity}
            </div>
            ${item.note ? `<div class="muted" style="font-size:.8125rem">Lời chúc: “${escapeHtml(item.note)}”</div>` : ''}
          </div>
        </div>
        <strong>${formatVND(item.unitPrice * item.quantity)}</strong>
      </li>`).join('');

    root.innerHTML = `
      <div class="stack">
        <div class="card">
          <div class="row" style="justify-content:space-between">
            <div>
              <h2 style="font-size:1.375rem;margin:0">Trạng thái đơn hàng</h2>
              <p class="muted" style="margin:.25rem 0 0">Giao dự kiến: <strong>${escapeHtml(order.deliverySlot)}, ${formatDate(order.deliveryDate)}</strong></p>
            </div>
            <div class="row">
              ${statusBadgeHtml(order.status)}
              ${order.status === 'pending' ? `<button type="button" class="btn btn-danger btn-sm" id="cancel-order-btn">${icon('cancel', 'icon-sm')}Huỷ đơn</button>` : ''}
            </div>
          </div>
          ${renderTimeline(order)}
        </div>

        <div class="checkout-layout">
          <section class="card">
            <h2 style="font-size:1.25rem">Sản phẩm đã đặt</h2>
            <ul>${itemsHtml}</ul>
            <ul class="breakdown-list" style="margin-top:1rem">
              <li><span>Tạm tính</span><strong>${formatVND(order.subtotal)}</strong></li>
              <li><span>Phí giao hàng</span><strong>${order.shippingFee === 0 ? 'Miễn phí' : formatVND(order.shippingFee)}</strong></li>
              ${order.discount ? `<li><span>Giảm giá${order.couponCode ? ` (${escapeHtml(order.couponCode)})` : ''}</span><strong style="color:var(--success)">-${formatVND(order.discount)}</strong></li>` : ''}
              <li style="padding-top:.5rem;border-top:2px solid var(--border);font-size:1.125rem"><strong>Tổng cộng</strong><strong class="price">${formatVND(order.total)}</strong></li>
            </ul>
          </section>

          <aside class="card stack" style="gap:.75rem">
            <h2 style="font-size:1.25rem;margin:0">Thông tin nhận bánh</h2>
            <div><strong>Người nhận:</strong> ${escapeHtml(order.customer?.fullName || '')}</div>
            <div><strong>Điện thoại:</strong> ${escapeHtml(order.customer?.phone || '')}</div>
            <div><strong>Địa chỉ:</strong> ${escapeHtml(order.shippingAddress)}</div>
            <div><strong>Thanh toán:</strong> ${escapeHtml(PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod)} (${order.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán'})</div>
            ${order.note ? `<div><strong>Ghi chú:</strong> ${escapeHtml(order.note)}</div>` : ''}
            <a href="/don-hang" class="btn btn-secondary" style="margin-top:.5rem">${icon('arrow_back')}Quay lại danh sách đơn</a>
          </aside>
        </div>
      </div>`;

    const cancelBtn = qs('#cancel-order-btn');
    if (cancelBtn) {
      cancelBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: `Huỷ đơn #${code}?`,
          message: 'Bạn chắc chắn muốn huỷ đơn hàng này? Thao tác không thể hoàn tác.',
          confirmText: 'Xác nhận huỷ',
          danger: true,
        });
        if (!ok) return;
        cancelBtn.disabled = true;
        try {
          await cancelOrder(code);
          showToast('Đã huỷ đơn hàng.');
          renderOrderDetail(code);
        } catch (error) {
          showToast(error.message, 'error');
          cancelBtn.disabled = false;
        }
      });
    }
  } catch (error) {
    const isAuth = error && error.status === 401;
    root.innerHTML = `<div class="state-box">${icon(isAuth ? 'lock' : 'search_off')}<h2>${isAuth ? 'Phiên đăng nhập đã hết hạn' : `Không tìm thấy đơn hàng #${escapeHtml(id)}`}</h2><p class="muted">${isAuth ? 'Vui lòng đăng nhập lại để xem chi tiết đơn hàng.' : 'Đơn hàng không tồn tại hoặc không thuộc tài khoản hiện tại.'}</p><div class="row" style="justify-content:center"><a class="btn" href="${isAuth ? '/dang-nhap' : '/don-hang'}">${isAuth ? 'Đăng nhập' : 'Về danh sách đơn'}</a></div></div>`;
  }
}

// ---------- Chế độ 2: Danh sách đơn hàng & tra cứu (/don-hang) ----------
let allOrders = [];
let activeFilter = 'all';
let lastLookupPhone = '';

function renderOrderList(emptyMessage = '') {
  const listEl = qs('#orders-list');
  const filtered = activeFilter === 'all' ? allOrders : allOrders.filter((o) => o.status === activeFilter);
  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="state-box">${icon('receipt_long')}<h3>${escapeHtml(emptyMessage || 'Chưa có đơn hàng nào')}</h3><p class="muted">${emptyMessage ? 'Vui lòng kiểm tra lại mã đơn và số điện thoại đặt hàng.' : 'Các đơn bánh bạn đặt sẽ hiện ở đây.'}</p><a class="btn" href="/banh-kem">Đặt chiếc bánh đầu tiên</a></div>`;
    return;
  }

  listEl.innerHTML = filtered.map((order) => {
    const code = order.orderCode || order.id;
    const isGuestLookup = Boolean(order.isPublicLookup);
    return `
    <article class="order-card">
      <div class="order-card-head">
        <div>
          <strong>Đơn #${escapeHtml(code)}</strong>
          <span class="muted" style="font-size:.875rem;margin-left:.5rem">${formatDateTime(order.createdAt)}</span>
        </div>
        <div class="row">${statusBadgeHtml(order.status)}</div>
      </div>
      <div class="row" style="justify-content:space-between;align-items:flex-end">
        <div>
          <p style="margin:0;font-size:.95rem">${(order.items || []).map((i) => `${escapeHtml(i.name || i.productName)} × ${i.quantity}`).join(', ')}</p>
          <p class="muted" style="margin:.25rem 0 0;font-size:.875rem">Giao: ${escapeHtml(order.deliverySlot)}, ${formatDate(order.deliveryDate)}${order.shippingArea ? ` • ${escapeHtml(order.shippingArea)}` : ''}</p>
          ${isGuestLookup ? `<p class="muted" style="margin:.25rem 0 0;font-size:.8125rem">SĐT: ${escapeHtml(order.phoneMasked)} • ${escapeHtml(PAYMENT_LABELS[order.paymentMethod] || order.paymentMethod)} (${order.paymentStatus === 'paid' ? 'Đã thanh toán' : 'Chưa thanh toán'})</p>` : ''}
        </div>
        <div class="row">
          <strong class="price" style="font-size:1.125rem">${formatVND(order.total)}</strong>
          ${order.status === 'pending' ? `<button type="button" class="btn btn-secondary btn-sm" data-cancel="${escapeHtml(code)}">Huỷ đơn</button>` : ''}
          ${!isGuestLookup ? `<a class="btn btn-sm" href="/don-hang/${escapeHtml(code)}">Xem chi tiết</a>` : ''}
        </div>
      </div>
      ${isGuestLookup ? `<div style="margin-top:.75rem">${renderTimeline(order)}</div>` : ''}
    </article>`;
  }).join('');
}

async function renderOrdersHome() {
  const user = getCurrentUser();
  root.innerHTML = `
    <div class="stack">
      <form class="card row" id="lookup-form" style="justify-content:space-between">
        <div class="field" style="flex:1 1 16rem;margin:0">
          <label for="lookup-q">${USE_MOCK ? 'Tra cứu nhanh theo mã đơn hoặc số điện thoại' : 'Tra cứu đơn khách vãng lai (mã đơn và số điện thoại)'}</label>
          <div class="search-inline">
            <input class="input" id="lookup-q" name="q" type="text" maxlength="30" placeholder="${USE_MOCK ? 'Ví dụ: DH260012 hoặc 0912345678' : 'Mã đơn (vd: DH260012)'}">
            ${USE_MOCK ? '' : '<input class="input" id="lookup-phone" name="phone" type="tel" maxlength="15" placeholder="Số điện thoại đặt hàng">'}
            <button class="btn btn-secondary" type="submit">${icon('search')}Tra cứu</button>
          </div>
        </div>
        ${user ? '' : `<div class="muted" style="font-size:.875rem">Hoặc <a href="/dang-nhap?next=/don-hang">đăng nhập</a> để xem toàn bộ lịch sử đơn hàng của bạn.</div>`}
      </form>

      <div class="filter-tabs" role="group" aria-label="Lọc theo trạng thái">
        <button type="button" data-status="all" aria-pressed="true">Tất cả</button>
        <button type="button" data-status="pending" aria-pressed="false">Chờ xác nhận</button>
        <button type="button" data-status="making" aria-pressed="false">Đang làm bánh</button>
        <button type="button" data-status="shipping" aria-pressed="false">Đang giao</button>
        <button type="button" data-status="completed" aria-pressed="false">Hoàn thành</button>
        <button type="button" data-status="cancelled" aria-pressed="false">Đã huỷ</button>
      </div>

      <div class="stack" id="orders-list"><div class="skeleton" style="height:8rem"></div></div>
    </div>`;

  if (user) {
    try {
      allOrders = await listMyOrders();
    } catch (error) {
      allOrders = [];
      showToast(error.message || 'Không tải được lịch sử đơn hàng.', 'error');
    }
  } else {
    allOrders = [];
  }
  renderOrderList();

  qs('#lookup-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const q = qs('#lookup-q').value.trim();
    const phoneEl = qs('#lookup-phone');
    const phone = phoneEl ? phoneEl.value.trim() : '';
    lastLookupPhone = phone;
    if (!q) {
      allOrders = user ? await listMyOrders() : [];
      renderOrderList();
      return;
    }
    if (!USE_MOCK && !phone) {
      showToast('Vui lòng nhập cả mã đơn và số điện thoại đặt hàng.', 'error');
      return;
    }
    try {
      allOrders = await lookupOrders(q, phone);
      renderOrderList(allOrders.length === 0 ? 'Không tìm thấy đơn hàng khớp thông tin' : '');
    } catch (error) {
      showToast(error.message || 'Không thể tra cứu đơn hàng lúc này.', 'error');
    }
  });

  qs('.filter-tabs').addEventListener('click', (event) => {
    const btn = event.target.closest('[data-status]');
    if (!btn) return;
    activeFilter = btn.dataset.status;
    root.querySelectorAll('.filter-tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    renderOrderList();
  });

  qs('#orders-list').addEventListener('click', async (event) => {
    const btn = event.target.closest('[data-cancel]');
    if (!btn) return;
    const id = btn.dataset.cancel;
    const ok = await confirmDialog({
      title: `Huỷ đơn #${id}?`,
      message: 'Bạn chắc chắn muốn huỷ đơn hàng này?',
      confirmText: 'Huỷ đơn',
      danger: true,
    });
    if (!ok) return;
    try {
      await cancelOrder(id, 'Khách hàng yêu cầu huỷ', lastLookupPhone);
      showToast(`Đã huỷ đơn #${id}.`);
      const q = qs('#lookup-q').value.trim();
      allOrders = user && !q ? await listMyOrders() : await lookupOrders(q, lastLookupPhone);
      renderOrderList();
    } catch (error) {
      showToast(error.message, 'error');
    }
  });
}

if (orderIdParam) renderOrderDetail(orderIdParam);
else renderOrdersHome();

