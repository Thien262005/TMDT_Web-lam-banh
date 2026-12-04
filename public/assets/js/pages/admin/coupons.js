// coupons.js – quản lý mã giảm giá trong admin
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { adminListCoupons, adminSaveCoupon, adminToggleCoupon, adminDeleteCoupon } from '../../services/coupons.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';
import { validateRequired, validateNumberRange, validateForm, attachLiveValidation } from '../../utils/validate.js';

const admin = initAdminLayout('Mã giảm giá');
if (admin) {
  let coupons = [];

  async function loadTable() {
    coupons = await adminListCoupons();
    qs('#coupons-table').innerHTML = `
      <table>
        <thead><tr><th>Mã</th><th>Ưu đãi</th><th>Đơn tối thiểu</th><th>Hiệu lực</th><th>Đã dùng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${coupons.map((c) => `
            <tr>
              <td><strong>${escapeHtml(c.code)}</strong></td>
              <td>
                <div>${c.type === 'percent' ? `Giảm ${c.value}%` : c.type === 'shipping' ? 'Miễn phí ship' : `Giảm ${formatVND(c.value)}`}</div>
                <div class="muted" style="font-size:.75rem">${escapeHtml(c.description)}</div>
              </td>
              <td>${formatVND(c.minOrder)}</td>
              <td style="font-size:.875rem">${formatDate(c.startsAt)} – ${formatDate(c.expiresAt)}</td>
              <td>${c.used}${c.usageLimit ? ' / ' + c.usageLimit : ''}</td>
              <td><button type="button" class="badge ${c.isActive ? 'badge-green' : 'badge-gray'}" data-toggle="${escapeHtml(c.id)}">${c.isActive ? 'Đang chạy' : 'Tạm tắt'}</button></td>
              <td>
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-edit="${escapeHtml(c.id)}" aria-label="Sửa ${escapeHtml(c.code)}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-delete="${escapeHtml(c.id)}" aria-label="Xoá ${escapeHtml(c.code)}">${icon('delete', 'icon-sm')}</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  const dialog = qs('#coupon-dialog');
  const form = qs('#coupon-form');
  const formAlert = qs('#coupon-form-alert');
  const rules = {
    code: (v) => validateRequired(v, 'mã code', 20),
    description: (v) => validateRequired(v, 'mô tả', 160),
    value: (v) => validateNumberRange(v, 'giá trị', 1, 10000000),
  };
  attachLiveValidation(form, rules);

  function openModal(c = null) {
    form.reset();
    formAlert.hidden = true;
    const today = new Date().toISOString().slice(0, 10);
    qs('#coupon-dialog-title').textContent = c ? `Sửa mã ${c.code}` : 'Tạo mã giảm giá';
    form.elements.id.value = c ? c.id : '';
    form.elements.code.value = c ? c.code : '';
    form.elements.type.value = c ? c.type : 'percent';
    form.elements.description.value = c ? c.description : '';
    form.elements.value.value = c ? c.value : 10;
    form.elements.maxDiscount.value = c && c.maxDiscount ? c.maxDiscount : '';
    form.elements.minOrder.value = c ? c.minOrder : 0;
    form.elements.startsAt.value = c ? c.startsAt : today;
    form.elements.expiresAt.value = c ? c.expiresAt : '2027-12-31';
    form.elements.usageLimit.value = c && c.usageLimit ? c.usageLimit : '';
    form.elements.isActive.checked = c ? c.isActive : true;
    dialog.showModal();
  }

  qs('#add-coupon-btn').addEventListener('click', () => openModal(null));
  qs('#cp-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formAlert.hidden = true;
    if (!validateForm(form, rules)) return;
    if (form.elements.expiresAt.value < form.elements.startsAt.value) {
      formAlert.textContent = 'Ngày hết hạn phải sau ngày bắt đầu.';
      formAlert.hidden = false;
      return;
    }
    try {
      await adminSaveCoupon({
        id: form.elements.id.value || undefined,
        code: form.elements.code.value.trim().toUpperCase(),
        type: form.elements.type.value,
        description: form.elements.description.value.trim(),
        value: Number(form.elements.value.value),
        maxDiscount: form.elements.maxDiscount.value ? Number(form.elements.maxDiscount.value) : null,
        minOrder: Number(form.elements.minOrder.value) || 0,
        startsAt: form.elements.startsAt.value,
        expiresAt: form.elements.expiresAt.value,
        usageLimit: form.elements.usageLimit.value ? Number(form.elements.usageLimit.value) : null,
        isActive: form.elements.isActive.checked,
      });
      dialog.close();
      showToast('Đã lưu mã giảm giá.');
      loadTable();
    } catch (error) {
      formAlert.textContent = error.message;
      formAlert.hidden = false;
    }
  });

  qs('#coupons-table').addEventListener('click', async (e) => {
    const tBtn = e.target.closest('[data-toggle]');
    if (tBtn) {
      await adminToggleCoupon(tBtn.dataset.toggle);
      showToast('Đã cập nhật trạng thái mã.');
      loadTable();
      return;
    }
    const eBtn = e.target.closest('[data-edit]');
    if (eBtn) {
      openModal(coupons.find((c) => c.id === eBtn.dataset.edit));
      return;
    }
    const dBtn = e.target.closest('[data-delete]');
    if (dBtn) {
      const c = coupons.find((x) => x.id === dBtn.dataset.delete);
      if (!c) return;
      const ok = await confirmDialog({ title: `Xoá mã "${c.code}"?`, message: 'Mã này sẽ không thể sử dụng nữa.', confirmText: 'Xoá', danger: true });
      if (ok) {
        await adminDeleteCoupon(c.id);
        showToast('Đã xoá mã.');
        loadTable();
      }
    }
  });

  loadTable();
}

