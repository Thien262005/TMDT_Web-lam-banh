// settings.js – cài đặt cửa hàng, VietQR, giao hàng, SEO mặc định
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { adminGetSettings, adminSaveSettings } from '../../services/settings.js';
import { USE_MOCK } from '../../config.js';
import { qs } from '../../utils/dom.js';
import { validateRequired, validateEmail, validateNumberRange, validateForm, attachLiveValidation } from '../../utils/validate.js';

const admin = initAdminLayout('Cài đặt');
if (admin) {
  const form = qs('#settings-form');
  const rules = {
    shopName: (v) => validateRequired(v, 'tên cửa hàng', 80),
    phone: (v) => validateRequired(v, 'số điện thoại', 20),
    email: validateEmail,
    address: (v) => validateRequired(v, 'địa chỉ', 160),
    accountNo: (v) => validateRequired(v, 'số tài khoản', 30),
    accountName: (v) => validateRequired(v, 'tên chủ tài khoản', 80),
    baseFee: (v) => validateNumberRange(v, 'phí giao hàng', 0, 500000),
    freeFrom: (v) => validateNumberRange(v, 'ngưỡng miễn phí ship', 0, 10000000),
    minLeadHours: (v) => validateNumberRange(v, 'thời gian đặt trước', 1, 72),
    maxCustomCakesPerDay: (v) => {
      const base = validateNumberRange(v, 'số bánh tối đa mỗi ngày', 1, 200);
      if (base) return base;
      return Number.isInteger(Number(v)) ? '' : 'Số bánh tối đa mỗi ngày phải là số nguyên dương.';
    },
  };
  attachLiveValidation(form, rules);

  async function loadForm() {
    const s = await adminGetSettings();
    form.elements.shopName.value = s.shopName || '';
    form.elements.phone.value = s.phone || '';
    form.elements.email.value = s.email || '';
    form.elements.address.value = s.address || '';
    form.elements.hoursWeekday.value = (s.openingHours && s.openingHours[0]?.hours) || '07:00 – 21:00';
    form.elements.hoursWeekend.value = (s.openingHours && s.openingHours[1]?.hours) || '07:30 – 22:00';
    form.elements.bankId.value = (s.bank && s.bank.bankId) || 'VCB';
    form.elements.accountNo.value = (s.bank && s.bank.accountNo) || '';
    form.elements.accountName.value = (s.bank && s.bank.accountName) || '';
    form.elements.baseFee.value = (s.shipping && s.shipping.baseFee) ?? 30000;
    form.elements.freeFrom.value = (s.shipping && s.shipping.freeFrom) ?? 500000;
    form.elements.minLeadHours.value = (s.shipping && s.shipping.minLeadHours) ?? 4;
    form.elements.maxCustomCakesPerDay.value = s.maxCustomCakesPerDay ?? 10;
    form.elements.showOutOfStock.checked = s.showOutOfStock !== false;
    form.elements.seoTitle.value = (s.seo && s.seo.title) || '';
    form.elements.seoDescription.value = (s.seo && s.seo.description) || '';
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validateForm(form, rules)) return;
    await adminSaveSettings({
      shopName: form.elements.shopName.value.trim(),
      phone: form.elements.phone.value.trim(),
      email: form.elements.email.value.trim(),
      address: form.elements.address.value.trim(),
      openingHours: [
        { day: 'Thứ Hai – Thứ Sáu', hours: form.elements.hoursWeekday.value.trim() },
        { day: 'Thứ Bảy – Chủ Nhật', hours: form.elements.hoursWeekend.value.trim() },
      ],
      shipping: {
        baseFee: Number(form.elements.baseFee.value),
        freeFrom: Number(form.elements.freeFrom.value),
        minLeadHours: Number(form.elements.minLeadHours.value),
      },
      bank: {
        bankId: form.elements.bankId.value,
        accountNo: form.elements.accountNo.value.trim(),
        accountName: form.elements.accountName.value.trim().toUpperCase(),
      },
      maxCustomCakesPerDay: Number(form.elements.maxCustomCakesPerDay.value),
      showOutOfStock: form.elements.showOutOfStock.checked,
      seo: {
        title: form.elements.seoTitle.value.trim(),
        description: form.elements.seoDescription.value.trim(),
      },
    });
    showToast('Đã lưu cài đặt cửa hàng.');
  });

  const resetBtn = qs('#reset-mock-btn');
  if (resetBtn) {
    if (!USE_MOCK) {
      resetBtn.hidden = true;
    } else {
      resetBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Khôi phục dữ liệu mẫu?',
          message: 'Toàn bộ thay đổi sản phẩm, đơn hàng và cài đặt trong trình duyệt sẽ quay về ban đầu.',
          confirmText: 'Khôi phục',
          danger: true,
        });
        if (ok) {
          const { db } = await import('../../mocks/db.js');
          db.reset();
          showToast('Đã khôi phục dữ liệu mẫu.');
          loadForm();
        }
      });
    }
  }

  loadForm();
}

