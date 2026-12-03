// custom-cake.js – trình thiết kế bánh theo yêu cầu (chức năng đặc trưng)
import { initLayout } from '../../components/layout.js';
import { showToast } from '../../components/toast.js';
import { getCustomCakeOptions, calculateCustomCakePrice } from '../../services/customCake.js';
import { getPublicSettings } from '../../services/settings.js';
import { addToCart } from '../../services/cart.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';
import { setFieldError } from '../../utils/validate.js';

initLayout();

let options = null;
let minLeadHoursBase = 4;

const state = {
  sizeId: '20cm-1',
  spongeId: 'vani',
  creamId: 'whipping',
  colorId: 'kem-sua',
  fillingId: 'mut-dau',
  toppingIds: ['dau-tay'],
  inscription: '',
  notes: '',
  referenceImage: '', // Data URL đã nén
  deliveryDate: '',
  deliverySlot: '',
};

// ---------- Xử lý ngày giờ hợp lệ ----------
function toLocalDateInput(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getEffectiveLeadHours() {
  const size = options.sizes.find((s) => s.id === state.sizeId);
  return Math.max(minLeadHoursBase, size ? size.minLeadHours : 4);
}

function getEarliestDateTime() {
  return new Date(Date.now() + getEffectiveLeadHours() * 3600 * 1000);
}

function getValidSlotsForDate(dateStr) {
  const earliest = getEarliestDateTime();
  return options.timeSlots.map((slot) => {
    const slotEnd = new Date(`${dateStr}T${String(slot.startHour + 2).padStart(2, '0')}:00:00`);
    const slotStart = new Date(`${dateStr}T${String(slot.startHour).padStart(2, '0')}:00:00`);
    // Yêu cầu thời gian đặt trước tối thiểu tính tới đầu khung giờ
    const allowed = slotStart >= earliest && slotEnd > earliest;
    return Object.assign({}, slot, { allowed });
  });
}

function syncScheduleControls() {
  const lead = getEffectiveLeadHours();
  const earliest = getEarliestDateTime();
  let minDate = toLocalDateInput(earliest);
  if (!getValidSlotsForDate(minDate).some((s) => s.allowed)) {
    const nextDay = new Date(earliest);
    nextDay.setDate(nextDay.getDate() + 1);
    minDate = toLocalDateInput(nextDay);
  }
  const dateInput = qs('#delivery-date');
  dateInput.min = minDate;

  if (!state.deliveryDate || state.deliveryDate < minDate) {
    state.deliveryDate = minDate;
    dateInput.value = minDate;
  }

  const slots = getValidSlotsForDate(state.deliveryDate);

  const slotSelect = qs('#delivery-slot');
  slotSelect.innerHTML = slots.map((s) =>
    `<option value="${escapeHtml(s.label)}" ${s.allowed ? '' : 'disabled'}>${escapeHtml(s.label)}${s.allowed ? '' : ' (đã qua giờ đặt)'}</option>`,
  ).join('');

  const currentStillValid = slots.find((s) => s.label === state.deliverySlot && s.allowed);
  const firstValid = slots.find((s) => s.allowed);
  if (currentStillValid) {
    slotSelect.value = state.deliverySlot;
  } else if (firstValid) {
    state.deliverySlot = firstValid.label;
    slotSelect.value = firstValid.label;
  } else {
    state.deliverySlot = '';
  }

  qs('#lead-time-note').textContent = `Mẫu bạn chọn cần đặt trước tối thiểu ${lead} giờ.`;
  qs('#schedule-hint').textContent = `Nhận bánh sớm nhất từ ${formatDate(state.deliveryDate)} (cần đặt trước ${lead} giờ để tiệm chuẩn bị cốt và kem tươi).`;
}

// ---------- Vẽ các lựa chọn ----------
function renderChoices() {
  qs('#opt-sizes').insertAdjacentHTML('beforeend', options.sizes.map((s) => `
    <label class="choice">
      <input type="radio" name="sizeId" value="${escapeHtml(s.id)}" ${s.id === state.sizeId ? 'checked' : ''}>
      <span class="choice-label">${escapeHtml(s.label)} • ${formatVND(s.price)}</span>
    </label>`).join(''));

  qs('#opt-sponges').insertAdjacentHTML('beforeend', options.sponges.map((s) => `
    <label class="choice">
      <input type="radio" name="spongeId" value="${escapeHtml(s.id)}" ${s.id === state.spongeId ? 'checked' : ''}>
      <span class="choice-label"><span class="swatch" style="background:${s.color}"></span>${escapeHtml(s.label)}${s.price ? ` (+${formatVND(s.price)})` : ''}</span>
    </label>`).join(''));

  qs('#opt-fillings').insertAdjacentHTML('beforeend', options.fillings.map((f) => `
    <label class="choice">
      <input type="radio" name="fillingId" value="${escapeHtml(f.id)}" ${f.id === state.fillingId ? 'checked' : ''}>
      <span class="choice-label">${escapeHtml(f.label)}${f.price ? ` (+${formatVND(f.price)})` : ''}</span>
    </label>`).join(''));

  qs('#opt-creams').insertAdjacentHTML('beforeend', options.creams.map((c) => `
    <label class="choice">
      <input type="radio" name="creamId" value="${escapeHtml(c.id)}" ${c.id === state.creamId ? 'checked' : ''}>
      <span class="choice-label">${escapeHtml(c.label)}${c.price ? ` (+${formatVND(c.price)})` : ''}</span>
    </label>`).join(''));

  qs('#opt-colors').insertAdjacentHTML('beforeend', options.colors.map((c) => `
    <label class="choice">
      <input type="radio" name="colorId" value="${escapeHtml(c.id)}" ${c.id === state.colorId ? 'checked' : ''}>
      <span class="choice-label"><span class="swatch" style="background:${c.hex}"></span>${escapeHtml(c.label)}</span>
    </label>`).join(''));

  qs('#opt-toppings').insertAdjacentHTML('beforeend', options.toppings.map((t) => `
    <label class="choice">
      <input type="checkbox" name="toppingIds" value="${escapeHtml(t.id)}" ${state.toppingIds.includes(t.id) ? 'checked' : ''}>
      <span class="choice-label">${escapeHtml(t.label)} (+${formatVND(t.price)})</span>
    </label>`).join(''));
}

// ---------- Cập nhật bản xem trước & bảng tính giá ----------
function renderPreview() {
  const size = options.sizes.find((s) => s.id === state.sizeId);
  const sponge = options.sponges.find((s) => s.id === state.spongeId);
  const cream = options.creams.find((c) => c.id === state.creamId);
  const color = options.colors.find((c) => c.id === state.colorId);
  const filling = options.fillings.find((f) => f.id === state.fillingId);
  const toppings = options.toppings.filter((t) => state.toppingIds.includes(t.id));

  // Vẽ các tầng bánh theo số tầng (1..3)
  const tiers = [];
  for (let i = size.tiers; i >= 1; i--) {
    const scale = i === size.tiers ? 1 : i === 2 ? 0.76 : 0.54;
    const width = Math.round(size.widthPct * scale);
    const dripBg = cream.id === 'ganache' ? '#3B2314' : 'rgb(255 255 255 / 0.35)';
    tiers.unshift(`
      <div class="cake-tier" style="width:${width}%;background:${color.hex}">
        <span class="cake-tier-drip" style="background:${dripBg}"></span>
        <span class="cake-tier-filling" style="background:${sponge.color}"></span>
      </div>`);
  }
  qs('#cake-tiers').innerHTML = tiers.join('');

  const textEl = qs('#cake-stage-text');
  textEl.textContent = state.inscription.trim() || 'Lời chúc của bạn sẽ hiện ở đây';

  const chips = [
    `${size.tiers} tầng`,
    sponge.label,
    cream.label,
    filling.id !== 'none' ? `Nhân ${filling.label}` : 'Không nhân',
    ...toppings.map((t) => t.label),
  ];
  qs('#cake-meta-chips').innerHTML = chips.map((c) => `<li class="badge">${escapeHtml(c)}</li>`).join('');

  const quote = calculateCustomCakePrice(state, options);
  qs('#price-breakdown').innerHTML = quote.breakdown.map((row) => `
    <li><span>${escapeHtml(row.label)}</span><strong>${row.amount ? formatVND(row.amount) : 'Miễn phí'}</strong></li>`).join('');
  qs('#custom-total').textContent = formatVND(quote.total);
}

// ---------- Nén ảnh tham khảo trước khi lưu vào localStorage ----------
function readAndResizeImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Tệp không phải ảnh hợp lệ.'));
      img.onload = () => {
        const maxW = 480;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// ---------- Kiểm tra dữ liệu trước khi tóm tắt ----------
function validateSchedule() {
  const dateInput = qs('#delivery-date');
  const slotSelect = qs('#delivery-slot');
  const minDate = dateInput.min;
  if (!state.deliveryDate) {
    setFieldError(dateInput, 'Vui lòng chọn ngày nhận bánh.');
    dateInput.focus();
    return false;
  }
  if (state.deliveryDate < minDate) {
    setFieldError(dateInput, `Ngày nhận sớm nhất là ${formatDate(minDate)}.`);
    dateInput.focus();
    return false;
  }
  setFieldError(dateInput, '');

  const slots = getValidSlotsForDate(state.deliveryDate);
  const chosen = slots.find((s) => s.label === state.deliverySlot && s.allowed);
  if (!chosen) {
    setFieldError(slotSelect, 'Khung giờ này không còn hợp lệ, vui lòng chọn khung giờ khác.');
    slotSelect.focus();
    return false;
  }
  setFieldError(slotSelect, '');
  return true;
}

function openSummaryDialog() {
  if (!validateSchedule()) return;
  const size = options.sizes.find((s) => s.id === state.sizeId);
  const sponge = options.sponges.find((s) => s.id === state.spongeId);
  const cream = options.creams.find((c) => c.id === state.creamId);
  const color = options.colors.find((c) => c.id === state.colorId);
  const filling = options.fillings.find((f) => f.id === state.fillingId);
  const toppings = options.toppings.filter((t) => state.toppingIds.includes(t.id));
  const quote = calculateCustomCakePrice(state, options);

  const refBlock = state.referenceImage
    ? `<div><strong>Ảnh tham khảo:</strong><br><img src="${state.referenceImage}" alt="Ảnh tham khảo" width="120" height="120" style="width:6rem;height:6rem;object-fit:cover;border-radius:var(--radius-field);margin-top:.25rem"></div>`
    : '';

  qs('#summary-content').innerHTML = `
    <ul class="breakdown-list" style="margin:0">
      <li><span>Kích thước</span><strong>${escapeHtml(size.label)}</strong></li>
      <li><span>Vị cốt bánh</span><strong>${escapeHtml(sponge.label)}</strong></li>
      <li><span>Loại kem &amp; màu</span><strong>${escapeHtml(cream.label)} (${escapeHtml(color.label)})</strong></li>
      <li><span>Nhân bánh</span><strong>${escapeHtml(filling.label)}</strong></li>
      <li><span>Topping</span><strong>${toppings.length ? escapeHtml(toppings.map((t) => t.label).join(', ')) : 'Không'}</strong></li>
      <li><span>Chữ trên bánh</span><strong>${state.inscription.trim() ? escapeHtml(state.inscription.trim()) : 'Không ghi chữ'}</strong></li>
      <li><span>Nhận bánh</span><strong>${escapeHtml(state.deliverySlot)}, ${formatDate(state.deliveryDate)}</strong></li>
      ${state.notes.trim() ? `<li><span>Ghi chú</span><strong>${escapeHtml(state.notes.trim())}</strong></li>` : ''}
    </ul>
    ${refBlock}
    <div class="row" style="justify-content:space-between;padding-top:.75rem;border-top:2px solid var(--border)">
      <strong>Thành tiền</strong>
      <strong class="price" style="font-size:1.375rem">${formatVND(quote.total)}</strong>
    </div>`;
  qs('#summary-dialog').showModal();
}

function addCustomCakeToCart() {
  const size = options.sizes.find((s) => s.id === state.sizeId);
  const sponge = options.sponges.find((s) => s.id === state.spongeId);
  const cream = options.creams.find((c) => c.id === state.creamId);
  const color = options.colors.find((c) => c.id === state.colorId);
  const filling = options.fillings.find((f) => f.id === state.fillingId);
  const toppings = options.toppings.filter((t) => state.toppingIds.includes(t.id));
  const quote = calculateCustomCakePrice(state, options);

  const customDetails = {
    size: size.label,
    sponge: sponge.label,
    cream: cream.label,
    color: color.label,
    filling: filling.label,
    toppings: toppings.map((t) => t.label),
    inscription: state.inscription.trim(),
    notes: state.notes.trim(),
    deliveryDate: state.deliveryDate,
    deliverySlot: state.deliverySlot,
    referenceImage: state.referenceImage || null,
  };

  addToCart({
    key: 'custom_' + Date.now().toString(36),
    type: 'custom',
    productId: 'custom',
    slug: 'thiet-ke-banh',
    name: `Bánh thiết kế riêng (${size.label})`,
    image: state.referenceImage || '/assets/images/custom-cake.jpg',
    sizeLabel: size.label,
    flavorLabel: `${sponge.label} / ${cream.label}`,
    note: state.inscription.trim(),
    customDetails,
    unitPrice: quote.total,
    quantity: 1,
  });

  qs('#summary-dialog').close();
  showToast('Đã thêm bánh thiết kế riêng vào giỏ hàng!');
}

// ---------- Khởi động & gắn sự kiện ----------
(async function start() {
  const [opts, pubSettings] = await Promise.all([getCustomCakeOptions(), getPublicSettings()]);
  options = opts;
  minLeadHoursBase = (pubSettings.shipping && pubSettings.shipping.minLeadHours) || 4;

  renderChoices();
  syncScheduleControls();
  renderPreview();

  const form = qs('#custom-cake-form');
  form.addEventListener('change', (event) => {
    const el = event.target;
    if (!el.name) return;
    if (el.name === 'toppingIds') {
      state.toppingIds = Array.from(form.querySelectorAll('input[name="toppingIds"]:checked')).map((i) => i.value);
    } else if (el.name === 'deliveryDate') {
      state.deliveryDate = el.value;
      syncScheduleControls();
      validateSchedule();
    } else if (el.name === 'deliverySlot') {
      state.deliverySlot = el.value;
      validateSchedule();
    } else if (el.name !== 'referenceFile') {
      state[el.name] = el.value;
      if (el.name === 'sizeId') syncScheduleControls();
    }
    renderPreview();
  });

  qs('#cake-text').addEventListener('input', (event) => {
    state.inscription = event.target.value.slice(0, 45);
    qs('#cake-text-count').textContent = String(state.inscription.length);
    renderPreview();
  });
  qs('#cake-notes').addEventListener('input', (event) => {
    state.notes = event.target.value.slice(0, 250);
  });

  const fileInput = qs('#cake-ref-file');
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFieldError(fileInput, 'Chỉ chấp nhận ảnh PNG, JPG hoặc WebP.');
      fileInput.value = '';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setFieldError(fileInput, 'Ảnh phải nhỏ hơn 2 MB.');
      fileInput.value = '';
      return;
    }
    try {
      state.referenceImage = await readAndResizeImage(file);
      setFieldError(fileInput, '');
      qs('#ref-preview-img').src = state.referenceImage;
      qs('#ref-preview-wrap').hidden = false;
    } catch (error) {
      setFieldError(fileInput, error.message);
    }
  });

  qs('#remove-ref-btn').addEventListener('click', () => {
    state.referenceImage = '';
    fileInput.value = '';
    qs('#ref-preview-wrap').hidden = true;
  });

  qs('#review-custom-btn').addEventListener('click', openSummaryDialog);
  qs('#summary-edit').addEventListener('click', () => qs('#summary-dialog').close());
  qs('#summary-confirm').addEventListener('click', addCustomCakeToCart);
  qs('#summary-dialog').addEventListener('click', (e) => { if (e.target.id === 'summary-dialog') e.target.close(); });
})();
