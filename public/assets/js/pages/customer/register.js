// register.js – trang đăng ký
import { initLayout } from '../../components/layout.js';
import { register, getCurrentUser } from '../../services/auth.js';
import { qs } from '../../utils/dom.js';
import { validateName, validateEmail, validatePhone, validatePassword, validateForm, attachLiveValidation } from '../../utils/validate.js';

initLayout();

if (getCurrentUser()) window.location.replace('/tai-khoan');

const form = qs('#register-form');
const alertBox = qs('#register-alert');
const rules = {
  fullName: validateName,
  email: validateEmail,
  phone: validatePhone,
  password: validatePassword,
  confirmPassword: (v) => (v !== form.elements.password.value ? 'Mật khẩu nhập lại không khớp.' : ''),
};
attachLiveValidation(form, rules);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  alertBox.hidden = true;
  if (!validateForm(form, rules)) return;
  const btn = qs('#reg-submit');
  btn.disabled = true;
  try {
    await register({
      fullName: form.elements.fullName.value,
      email: form.elements.email.value,
      phone: form.elements.phone.value,
      password: form.elements.password.value,
    });
    window.location.href = '/tai-khoan';
  } catch (error) {
    alertBox.textContent = error.message;
    alertBox.hidden = false;
    btn.disabled = false;
  }
});

