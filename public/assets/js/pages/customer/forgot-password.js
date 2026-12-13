// forgot-password.js – mô phỏng quên mật khẩu 2 bước
import { initLayout } from '../../components/layout.js';
import { showToast } from '../../components/toast.js';
import { requestPasswordReset, resetPassword } from '../../services/auth.js';
import { qs } from '../../utils/dom.js';
import { validateEmail, validatePassword, validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

initLayout();

const step1 = qs('#forgot-step1');
const step2 = qs('#forgot-step2');
const alertBox = qs('#forgot-alert');
const demoNote = qs('#forgot-demo-note');
let targetEmail = '';

const rules1 = { email: validateEmail };
attachLiveValidation(step1, rules1);
step1.addEventListener('submit', async (event) => {
  event.preventDefault();
  alertBox.hidden = true;
  if (!validateForm(step1, rules1)) return;
  const btn = qs('#fp-send');
  btn.disabled = true;
  try {
    targetEmail = step1.elements.email.value.trim();
    const res = await requestPasswordReset(targetEmail);
    step1.hidden = true;
    step2.hidden = false;
    demoNote.textContent = res && res.demoCode
      ? `Đã gửi mã xác nhận tới ${targetEmail}. (Mã mô phỏng: ${res.demoCode})`
      : `Nếu email ${targetEmail} đã đăng ký trong hệ thống, mã xác nhận đặt lại mật khẩu đã được gửi tới hộp thư của bạn.`;
    demoNote.hidden = false;
  } catch (error) {
    alertBox.textContent = error.message;
    alertBox.hidden = false;
  } finally {
    btn.disabled = false;
  }
});

const rules2 = {
  code: (v) => validateRequired(v, 'mã xác nhận', 6),
  newPassword: validatePassword,
  confirmPassword: (v) => (v !== step2.elements.newPassword.value ? 'Mật khẩu nhập lại không khớp.' : ''),
};
attachLiveValidation(step2, rules2);
step2.addEventListener('submit', async (event) => {
  event.preventDefault();
  alertBox.hidden = true;
  if (!validateForm(step2, rules2)) return;
  const btn = qs('#fp-reset');
  btn.disabled = true;
  try {
    await resetPassword({
      email: targetEmail,
      code: step2.elements.code.value.trim(),
      newPassword: step2.elements.newPassword.value,
    });
    showToast('Đổi mật khẩu thành công!');
    window.location.href = '/dang-nhap';
  } catch (error) {
    alertBox.textContent = error.message;
    alertBox.hidden = false;
    btn.disabled = false;
  }
});

