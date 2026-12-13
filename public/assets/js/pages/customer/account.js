// account.js – hồ sơ cá nhân, đổi mật khẩu, sổ địa chỉ
import { initLayout } from '../../components/layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { requireAuth, getCurrentUser, updateProfile, changePassword, saveAddresses, logout } from '../../services/auth.js';
import { isStaffRole, getDefaultAdminPath } from '../../services/roles.js';
import { escapeHtml, icon, qs, qsa } from '../../utils/dom.js';

const makeAddressId = () => `addr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
import { validateName, validatePhone, validatePassword, validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

initLayout();

let user = requireAuth();
if (user) {
  qs('#account-welcome').textContent = `Xin chào, ${user.fullName} (${user.email})`;
  if (isStaffRole(user.role)) {
    const logoutBtn = qs('#account-logout');
    if (logoutBtn) {
      logoutBtn.insertAdjacentHTML('beforebegin', `<a href="${escapeHtml(getDefaultAdminPath(user))}">${icon('dashboard', 'icon-sm')}Trang quản trị</a>`);
    }
  }

  // Điền hồ sơ
  qs('#prof-name').value = user.fullName || '';
  qs('#prof-phone').value = user.phone || '';
  qs('#prof-email').value = user.email || '';

  // Chuyển tab
  const tabs = qsa('[data-tab]');
  tabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      tabs.forEach((t) => t.setAttribute('aria-selected', String(t === tab)));
      ['profile', 'addresses', 'password'].forEach((name) => {
        qs('#tab-' + name).hidden = name !== tab.dataset.tab;
      });
    });
  });

  // Lưu thông tin cá nhân
  const profForm = qs('#profile-form');
  const profRules = { fullName: validateName, phone: validatePhone };
  attachLiveValidation(profForm, profRules);
  profForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!validateForm(profForm, profRules)) return;
    user = await updateProfile({ fullName: profForm.elements.fullName.value, phone: profForm.elements.phone.value });
    qs('#account-welcome').textContent = `Xin chào, ${user.fullName} (${user.email})`;
    showToast('Đã cập nhật thông tin cá nhân.');
  });

  // Đổi mật khẩu
  const pwForm = qs('#password-form');
  const pwAlert = qs('#pass-alert');
  const pwRules = {
    currentPassword: (v) => validateRequired(v, 'mật khẩu hiện tại', 64),
    newPassword: validatePassword,
    confirmPassword: (v) => (v !== pwForm.elements.newPassword.value ? 'Mật khẩu nhập lại không khớp.' : ''),
  };
  attachLiveValidation(pwForm, pwRules);
  pwForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    pwAlert.hidden = true;
    if (!validateForm(pwForm, pwRules)) return;
    try {
      await changePassword({
        currentPassword: pwForm.elements.currentPassword.value,
        newPassword: pwForm.elements.newPassword.value,
      });
      pwForm.reset();
      showToast('Đã đổi mật khẩu thành công.');
    } catch (error) {
      pwAlert.textContent = error.message;
      pwAlert.hidden = false;
    }
  });

  // Sổ địa chỉ
  function renderAddresses() {
    const list = (getCurrentUser() || user).addresses || [];
    const box = qs('#address-list');
    if (list.length === 0) {
      box.innerHTML = `<div class="state-box" style="grid-column:1/-1">${icon('location_off')}<p class="muted">Bạn chưa lưu địa chỉ giao hàng nào.</p></div>`;
      return;
    }
    box.innerHTML = list.map((a) => `
      <article class="address-card ${a.isDefault ? 'is-default' : ''}">
        <div class="row" style="justify-content:space-between">
          <strong>${escapeHtml(a.label)}</strong>
          ${a.isDefault ? '<span class="badge badge-green">Mặc định</span>' : ''}
        </div>
        <div style="font-size:.9rem">
          <div>${escapeHtml(a.fullName)} – ${escapeHtml(a.phone)}</div>
          <div class="muted">${escapeHtml(a.line)}, ${escapeHtml(a.ward)}, ${escapeHtml(a.district)}, ${escapeHtml(a.city)}</div>
        </div>
        <div class="row" style="margin-top:auto;padding-top:.5rem">
          ${a.isDefault ? '' : `<button type="button" class="btn btn-secondary btn-sm" data-default-addr="${escapeHtml(a.id)}">Đặt mặc định</button>`}
          <button type="button" class="btn btn-ghost btn-sm" data-del-addr="${escapeHtml(a.id)}">Xoá</button>
        </div>
      </article>`).join('');
  }
  renderAddresses();

  qs('#address-list').addEventListener('click', async (event) => {
    const list = (getCurrentUser() || user).addresses || [];
    const defBtn = event.target.closest('[data-default-addr]');
    if (defBtn) {
      const next = list.map((a) => Object.assign({}, a, { isDefault: a.id === defBtn.dataset.defaultAddr }));
      user = await saveAddresses(next);
      renderAddresses();
      showToast('Đã cập nhật địa chỉ mặc định.');
      return;
    }
    const delBtn = event.target.closest('[data-del-addr]');
    if (delBtn) {
      const ok = await confirmDialog({ title: 'Xoá địa chỉ?', message: 'Bạn chắc chắn muốn xoá địa chỉ này?', confirmText: 'Xoá', danger: true });
      if (!ok) return;
      const next = list.filter((a) => a.id !== delBtn.dataset.delAddr);
      if (next.length && !next.some((a) => a.isDefault)) next[0].isDefault = true;
      user = await saveAddresses(next);
      renderAddresses();
      showToast('Đã xoá địa chỉ.');
    }
  });

  const addrDialog = qs('#addr-dialog');
  const addrForm = qs('#addr-form');
  const addrRules = {
    label: (v) => validateRequired(v, 'tên gợi nhớ', 30),
    fullName: validateName,
    phone: validatePhone,
    line: (v) => validateRequired(v, 'số nhà, tên đường', 120),
    ward: (v) => validateRequired(v, 'phường/xã', 60),
    district: (v) => validateRequired(v, 'quận/huyện', 60),
    city: (v) => validateRequired(v, 'tỉnh/thành phố', 60),
  };
  attachLiveValidation(addrForm, addrRules);

  qs('#open-addr-btn').addEventListener('click', () => {
    addrForm.reset();
    addrForm.elements.fullName.value = user.fullName;
    addrForm.elements.phone.value = user.phone;
    addrForm.elements.city.value = 'TP. Hồ Chí Minh';
    addrDialog.showModal();
  });
  qs('#addr-cancel').addEventListener('click', () => addrDialog.close());
  addrDialog.addEventListener('click', (e) => { if (e.target === addrDialog) addrDialog.close(); });
  addrForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!validateForm(addrForm, addrRules)) return;
    const list = (getCurrentUser() || user).addresses || [];
    const item = {
      id: makeAddressId(),
      label: addrForm.elements.label.value.trim(),
      fullName: addrForm.elements.fullName.value.trim(),
      phone: addrForm.elements.phone.value.trim(),
      line: addrForm.elements.line.value.trim(),
      ward: addrForm.elements.ward.value.trim(),
      district: addrForm.elements.district.value.trim(),
      city: addrForm.elements.city.value.trim(),
      isDefault: list.length === 0,
    };
    user = await saveAddresses(list.concat(item));
    addrDialog.close();
    renderAddresses();
    showToast('Đã thêm địa chỉ mới.');
  });

  qs('#account-logout').addEventListener('click', async () => {
    await logout();
    window.location.href = '/';
  });
}

