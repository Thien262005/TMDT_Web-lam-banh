// coupons.js – quản lý mã giảm giá trong admin
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { adminListCoupons, adminSaveCoupon, adminToggleCoupon, adminDeleteCoupon } from '../../services/coupons.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';
import { bindTableActions, openDialogWithFocus } from '../../utils/table-actions.js';
import { validateRequired, validateNumberRange, validateForm, attachLiveValidation, clearFormErrors } from '../../utils/validate.js';

const admin = initAdminLayout('Mã giảm giá');
if (admin) {
  let coupons = [];

  async function loadTable() {
    coupons = await adminListCoupons();
    qs('#coupons-table').innerHTML = `
      <table class="responsive-table">
        <thead><tr><th>Mã</th><th>Ưu đãi</th><th>Đơn tối thiểu</th><th>Hiệu lực</th><th>Đã dùng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${coupons.map((c) => `
            <tr>
              <td data-primary><strong>${escapeHtml(c.code)}</strong><div class="muted line-clamp-2" style="font-size:.75rem">${escapeHtml(c.description)}</div></td>
              <td data-label="Ưu đãi">${c.type === 'percent' ? `Giảm ${c.value}%` : c.type === 'shipping' ? 'Miễn phí ship' : `Giảm ${formatVND(c.value)}`}</td>
              <td data-label="Đơn tối thiểu">${formatVND(c.minOrder)}</td>
              <td data-label="Hiệu lực" style="font-size:.875rem">${formatDate(c.startsAt)} – ${formatDate(c.expiresAt)}</td>
              <td data-label="Đã dùng">${c.used}${c.usageLimit ? ' / ' + c.usageLimit : ''}</td>
              <td data-label="Trạng thái"><button type="button" class="badge ${c.isActive ? 'badge-green' : 'badge-gray'}" data-action="toggle" data-id="${escapeHtml(c.id)}">${c.isActive ? 'Đang chạy' : 'Tạm tắt'}</button></td>
              <td class="col-actions" data-label="Thao tác">
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-action="edit" data-id="${escapeHtml(c.id)}" aria-label="Sửa ${escapeHtml(c.code)}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-action="delete" data-id="${escapeHtml(c.id)}" aria-label="Xoá ${escapeHtml(c.code)}">${icon('delete', 'icon-sm')}</button>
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
    value: (v) => validateNumberRange(v, 'giá trị', 1, form.elements.type.value === 'percent' ? 100 : 10000000),
  };
  attachLiveValidation(form, rules);

  function openModal(c = null, triggerEl = null) {
    form.reset();
    clearFormErrors(form);
    formAlert.hidden = true;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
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
    openDialogWithFocus(dialog, triggerEl, form.elements.code);
  }

  qs('#add-coupon-btn').addEventListener('click', (e) => openModal(null, e.currentTarget));
  qs('#cp-cancel').addEventListener('click', () => dialog.close());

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

  bindTableActions(qs('#coupons-table'), {
    async toggle(id) {
      await adminToggleCoupon(id);
      showToast('Đã cập nhật trạng thái mã.');
      loadTable();
    },
    edit(id, btn) {
      const c = coupons.find((x) => String(x.id) === String(id));
      if (c) openModal(c, btn);
    },
    async delete(id) {
      const c = coupons.find((x) => String(x.id) === String(id));
      if (!c) return;
      const ok = await confirmDialog({ title: `Xoá mã "${c.code}"?`, message: 'Mã này sẽ không thể sử dụng nữa.', confirmText: 'Xoá', danger: true });
      if (ok) {
        await adminDeleteCoupon(c.id);
        showToast('Đã xoá mã.');
        loadTable();
      }
    },
  });

  loadTable();
}
