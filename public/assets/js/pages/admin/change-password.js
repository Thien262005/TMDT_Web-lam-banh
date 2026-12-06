// change-password.js – trang đổi mật khẩu bắt buộc cho nhân sự khi mustChangePassword = true
import { initAdminLayout } from '../../components/admin-layout.js';
import { showToast } from '../../components/toast.js';
import { changePassword } from '../../services/auth.js';
import { validateStrongPassword, getDefaultAdminPath } from '../../services/roles.js';
import { qs } from '../../utils/dom.js';
import { validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

const user = initAdminLayout('Đổi mật khẩu');
if (user) {
  if (user.mustChangePassword) {
    qs('#cp-force-banner').hidden = false;
  }

  const form = qs('#cp-form');
  const alertBox = qs('#cp-alert');
  const rules = {
    currentPassword: (v) => validateRequired(v, 'mật khẩu hiện tại', 64),
    newPassword: (v) => validateStrongPassword(v),
    confirmPassword: (v) => (v !== form.elements.newPassword.value ? 'Mật khẩu xác nhận chưa khớp.' : ''),
  };
  attachLiveValidation(form, rules);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    alertBox.hidden = true;
    if (!validateForm(form, rules)) return;
    const btn = qs('#cp-submit');
    btn.disabled = true;
    try {
      const res = await changePassword({
        currentPassword: form.elements.currentPassword.value,
        newPassword: form.elements.newPassword.value,
      });
      showToast('Đã đổi mật khẩu thành công.');
      const nextUrl = getDefaultAdminPath(res.user || user);
      setTimeout(() => { window.location.href = nextUrl; }, 450);
    } catch (error) {
      alertBox.textContent = error.message || 'Không thể đổi mật khẩu.';
      alertBox.hidden = false;
      btn.disabled = false;
    }
  });
}
