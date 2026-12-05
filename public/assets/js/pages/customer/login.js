// login.js – trang đăng nhập
import { initLayout } from '../../components/layout.js';
import { login, getCurrentUser } from '../../services/auth.js';
import { isStaffRole, getDefaultAdminPath } from '../../services/roles.js';
import { qs, qsa, getQueryParam } from '../../utils/dom.js';
import { validateEmail, validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

initLayout();

function safeNextUrl() {
  const next = getQueryParam('next');
  // Chỉ cho chuyển hướng nội bộ (tránh open redirect)
  if (next && next.startsWith('/') && !next.startsWith('//')) return next;
  return '';
}

const existing = getCurrentUser();
if (existing) {
  window.location.replace(safeNextUrl() || (isStaffRole(existing.role) ? getDefaultAdminPath(existing) : '/tai-khoan'));
}

const form = qs('#login-form');
const alertBox = qs('#login-alert');
const rules = {
  email: validateEmail,
  password: (v) => validateRequired(v, 'mật khẩu', 64),
};
attachLiveValidation(form, rules);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  alertBox.hidden = true;
  if (!validateForm(form, rules)) return;
  const btn = qs('#login-submit');
  btn.disabled = true;
  try {
    const user = await login(form.elements.email.value.trim(), form.elements.password.value);
    const next = safeNextUrl();
    window.location.href = next || (isStaffRole(user.role) ? getDefaultAdminPath(user) : '/tai-khoan');
  } catch (error) {
    alertBox.textContent = error.message;
    alertBox.hidden = false;
    btn.disabled = false;
  }
});

qsa('[data-demo]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const isAdmin = btn.dataset.demo === 'admin';
    form.elements.email.value = isAdmin ? 'admin@bakery.vn' : 'khach@bakery.vn';
    form.elements.password.value = isAdmin ? 'Admin@123' : 'Khach@123';
    alertBox.hidden = true;
  });
});

