// validate.js – kiểm tra dữ liệu form bằng JS thuần
// Mỗi hàm trả về chuỗi lỗi (tiếng Việt) hoặc '' nếu hợp lệ.
function capitalizeLabel(label) {
  const s = String(label || '').trim();
  return s ? s.charAt(0).toLocaleUpperCase('vi-VN') + s.slice(1) : '';
}

export function validateRequired(value, label, maxLength = 200) {
  const text = String(value || '').trim();
  if (!text) return `Vui lòng nhập ${label}.`;
  if (text.length > maxLength) return `${capitalizeLabel(label)} không được dài quá ${maxLength} ký tự.`;
  return '';
}

export function validateName(value) {
  const text = String(value || '').trim();
  if (text.length < 2) return 'Họ tên phải có ít nhất 2 ký tự.';
  if (text.length > 60) return 'Họ tên không được dài quá 60 ký tự.';
  return '';
}

export function validateEmail(value) {
  const text = String(value || '').trim();
  if (!text) return 'Vui lòng nhập email.';
  if (text.length > 100) return 'Email quá dài.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text)) return 'Email chưa đúng định dạng (ví dụ: ten@gmail.com).';
  return '';
}

// Số điện thoại Việt Nam: 10 số, bắt đầu 03, 05, 07, 08, 09 (hoặc +84)
export function validatePhone(value) {
  const text = String(value || '').replace(/[\s.-]/g, '');
  if (!text) return 'Vui lòng nhập số điện thoại.';
  if (!/^(0|\+84)(3|5|7|8|9)\d{8}$/.test(text)) return 'Số điện thoại chưa hợp lệ (ví dụ: 0912345678).';
  return '';
}

export function validatePassword(value) {
  const text = String(value || '');
  if (!text) return 'Vui lòng nhập mật khẩu.';
  if (text.length < 8) return 'Mật khẩu phải có ít nhất 8 ký tự.';
  if (text.length > 64) return 'Mật khẩu không được dài quá 64 ký tự.';
  if (!/[A-Za-z]/.test(text) || !/\d/.test(text)) return 'Mật khẩu cần có cả chữ và số.';
  return '';
}

export function validateNumberRange(value, label, min, max) {
  const n = Number(value);
  if (value === '' || Number.isNaN(n)) return `Vui lòng nhập ${label}.`;
  if (n < min || n > max) return `${capitalizeLabel(label)} phải từ ${min} đến ${max}.`;
  return '';
}

/* ---------- Hiển thị lỗi trên form ---------- */
// Cấu trúc HTML: <div class="field"><label for="x">..</label><input id="x"><p class="field-error" id="x-error" role="alert"></p></div>
export function setFieldError(input, message) {
  const field = input.closest('.field');
  const errorEl = document.getElementById(`${input.id}-error`);
  if (!field || !errorEl) return;
  if (message) {
    field.classList.add('has-error');
    errorEl.textContent = message; // textContent: không bị XSS
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', errorEl.id);
  } else {
    field.classList.remove('has-error');
    errorEl.textContent = '';
    input.removeAttribute('aria-invalid');
    input.removeAttribute('aria-describedby');
  }
}

// rules: { tenInput: (value) => 'lỗi' | '' }. Trả về true nếu tất cả hợp lệ, và focus vào ô lỗi đầu tiên.
export function validateForm(form, rules) {
  let firstInvalid = null;
  Object.keys(rules).forEach((name) => {
    const input = form.elements[name];
    if (!input) return;
    const message = rules[name](input.value, input);
    setFieldError(input, message);
    if (message && !firstInvalid) firstInvalid = input;
  });
  if (firstInvalid) firstInvalid.focus();
  return !firstInvalid;
}

// Xoá toàn bộ trạng thái lỗi cũ trên form (gọi khi mở hộp thoại mới)
export function clearFormErrors(form) {
  if (!form) return;
  form.querySelectorAll('.field.has-error').forEach((field) => field.classList.remove('has-error'));
  form.querySelectorAll('.field-error').forEach((el) => { el.textContent = ''; });
  form.querySelectorAll('[aria-invalid]').forEach((el) => {
    el.removeAttribute('aria-invalid');
    el.removeAttribute('aria-describedby');
  });
}

// Kiểm tra lại từng ô khi rời khỏi ô đó (blur) để người dùng thấy lỗi sớm
export function attachLiveValidation(form, rules) {
  Object.keys(rules).forEach((name) => {
    const input = form.elements[name];
    if (!input) return;
    input.addEventListener('blur', () => setFieldError(input, rules[name](input.value, input)));
    input.addEventListener('input', () => {
      if (input.closest('.field')?.classList.contains('has-error')) setFieldError(input, rules[name](input.value, input));
    });
  });
}
