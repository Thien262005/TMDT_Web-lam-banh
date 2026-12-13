// customCakeService.js – tuỳ chọn Xưởng thiết kế bánh và định giá hoàn toàn phía server.
// Dữ liệu từ bảng custom_cake_options (chỉ dòng is_active = 1), hình dạng khớp CUSTOM_CAKE_OPTIONS của FE.
import { pool, query } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { parseVnDateTime } from '../utils/time.js';

// option_type -> [khoá trả về, có trường price hay không]
const GROUPS = {
  size: ['sizes', true],
  sponge: ['sponges', true],
  cream: ['creams', true],
  color: ['colors', false],
  filling: ['fillings', true],
  topping: ['toppings', true],
  time_slot: ['timeSlots', false],
};

// 5 nhóm bắt buộc chọn đúng 1 mã hợp lệ đang bật
const REQUIRED_SINGLE = [
  ['sizeId', 'size', 'kích thước'],
  ['spongeId', 'sponge', 'vị cốt bánh'],
  ['creamId', 'cream', 'loại kem'],
  ['colorId', 'color', 'màu bánh'],
  ['fillingId', 'filling', 'nhân bánh'],
];

const ALLOWED_OPTION_KEYS = new Set([
  'sizeId',
  'spongeId',
  'creamId',
  'colorId',
  'fillingId',
  'toppingIds',
  'timeSlotId',
  'inscription',
  'notes',
  'referenceImage',
  'deliveryDate',
  'deliverySlot',
]);

const parseMeta = (v) => {
  if (!v) return {};
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return {}; }
};

const normalizeSlotLabel = (s) => String(s || '').trim().replace(/\s*[-–—]\s*/g, '–').replace(/\s+/g, ' ');

export async function getCustomCakeOptions() {
  const rows = await query(
    `SELECT option_type, option_code, label, price_delta, meta_json
     FROM custom_cake_options WHERE is_active = 1 ORDER BY option_type, sort_order, id`,
  );
  const out = Object.fromEntries(Object.values(GROUPS).map(([key]) => [key, []]));
  for (const r of rows) {
    const group = GROUPS[r.option_type];
    if (!group) continue;
    const [key, hasPrice] = group;
    out[key].push({
      id: r.option_code,
      label: r.label,
      ...(hasPrice ? { price: Number(r.price_delta) } : {}),
      ...parseMeta(r.meta_json),
    });
  }
  return out;
}

/**
 * Kiểm tra cấu hình tuỳ chọn bánh thiết kế riêng và tính giá hoàn toàn trên server từ custom_cake_options.
 * KHÔNG nhận unitPrice/price từ client.
 */
export async function priceAndValidateCustomCake(rawOptions, {
  conn = pool,
  minLeadHoursBase = 4,
  orderDeliveryDate = '',
  orderDeliverySlot = '',
  requireSchedule = true,
  nowMs = Date.now(),
} = {}) {
  if (!rawOptions || typeof rawOptions !== 'object' || Array.isArray(rawOptions)) {
    throw new HttpError(400, 'INVALID_CUSTOM_OPTION', 'Thiếu cấu hình tuỳ chọn bánh thiết kế riêng (customOptions).');
  }

  // Từ chối khoá dư/lạ trong customOptions
  for (const key of Object.keys(rawOptions)) {
    if (!ALLOWED_OPTION_KEYS.has(key)) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', `Tuỳ chọn bánh thiết kế không hợp lệ: "${key}".`);
    }
  }

  const [rows] = await conn.query(
    `SELECT option_type, option_code, label, price_delta, meta_json
     FROM custom_cake_options WHERE is_active = 1`,
  );
  const byType = new Map();
  for (const r of rows) {
    if (!byType.has(r.option_type)) byType.set(r.option_type, new Map());
    byType.get(r.option_type).set(r.option_code, r);
  }

  // 1. Kiểm tra đủ và đúng 1 lựa chọn đang bật cho mỗi nhóm bắt buộc
  const picked = {};
  for (const [field, optionType, vnName] of REQUIRED_SINGLE) {
    const code = rawOptions[field];
    if (typeof code !== 'string' || !code.trim()) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', `Thiếu hoặc sai kiểu tuỳ chọn ${vnName} (${field}).`);
    }
    const found = byType.get(optionType)?.get(code.trim());
    if (!found) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', `Mã ${vnName} "${code}" không tồn tại hoặc đang tạm tắt.`);
    }
    picked[optionType] = found;
  }

  // 2. Kiểm tra toppingIds (tuỳ chọn nhiều, không trùng, tất cả phải đang bật)
  const rawToppings = rawOptions.toppingIds === undefined ? [] : rawOptions.toppingIds;
  if (!Array.isArray(rawToppings)) {
    throw new HttpError(400, 'INVALID_CUSTOM_OPTION', 'Danh sách topping (toppingIds) phải là mảng mã tuỳ chọn.');
  }
  const seenToppings = new Set();
  const pickedToppings = [];
  for (const tCode of rawToppings) {
    if (typeof tCode !== 'string' || !tCode.trim()) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', 'Mã topping không hợp lệ.');
    }
    const clean = tCode.trim();
    if (seenToppings.has(clean)) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', `Mã topping "${clean}" bị trùng lặp.`);
    }
    const found = byType.get('topping')?.get(clean);
    if (!found) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', `Mã topping "${clean}" không tồn tại hoặc đang tạm tắt.`);
    }
    seenToppings.add(clean);
    pickedToppings.push(found);
  }

  // 3. Kiểm tra chữ ghi trên bánh, ghi chú và ảnh tham khảo
  const inscription = rawOptions.inscription == null ? '' : String(rawOptions.inscription).trim();
  if (inscription.length > 120) {
    throw new HttpError(400, 'INVALID_CUSTOM_OPTION', 'Chữ ghi trên bánh tối đa 120 ký tự.');
  }
  const notes = rawOptions.notes == null ? '' : String(rawOptions.notes).trim();
  if (notes.length > 250) {
    throw new HttpError(400, 'INVALID_CUSTOM_OPTION', 'Ghi chú bánh thiết kế tối đa 250 ký tự.');
  }
  let referenceImage = null;
  if (rawOptions.referenceImage !== undefined && rawOptions.referenceImage !== null && rawOptions.referenceImage !== '') {
    if (typeof rawOptions.referenceImage !== 'string') {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', 'Ảnh tham khảo không hợp lệ.');
    }
    const img = rawOptions.referenceImage.trim();
    if (img.length > 2_800_000) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', 'Ảnh tham khảo vượt quá dung lượng cho phép.');
    }
    referenceImage = img;
  }

  // 4. Tính giá cơ bản + phụ thu hoàn toàn từ custom_cake_options
  const toppingsTotal = pickedToppings.reduce((sum, t) => sum + Number(t.price_delta), 0);
  const unitPrice =
    Number(picked.size.price_delta) +
    Number(picked.sponge.price_delta) +
    Number(picked.cream.price_delta) +
    Number(picked.color.price_delta) +
    Number(picked.filling.price_delta) +
    toppingsTotal;

  const sizeMeta = parseMeta(picked.size.meta_json);
  const effectiveLeadHours = Math.max(Number(minLeadHoursBase) || 4, Number(sizeMeta.minLeadHours) || 4);

  // 5. Kiểm tra ngày giao & khung giờ theo thời gian đặt trước tối thiểu (minLeadHours)
  const effectiveDate = String(rawOptions.deliveryDate || orderDeliveryDate || '').trim();
  const rawSlot = String(rawOptions.deliverySlot || orderDeliverySlot || '').trim();
  const timeSlotMap = byType.get('time_slot') || new Map();

  let matchedSlot = null;
  if (rawOptions.timeSlotId) {
    matchedSlot = timeSlotMap.get(String(rawOptions.timeSlotId).trim()) || null;
    if (!matchedSlot) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', `Khung giờ giao "${rawOptions.timeSlotId}" không hợp lệ hoặc đã tắt.`);
    }
  } else if (rawSlot) {
    const normSlot = normalizeSlotLabel(rawSlot);
    for (const slotRow of timeSlotMap.values()) {
      if (slotRow.option_code === rawSlot || normalizeSlotLabel(slotRow.label) === normSlot) {
        matchedSlot = slotRow;
        break;
      }
    }
    if (!matchedSlot && requireSchedule) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', `Khung giờ giao "${rawSlot}" không hợp lệ hoặc đã tắt.`);
    }
  }

  if (requireSchedule) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      throw new HttpError(400, 'INVALID_DELIVERY_DATE', 'Ngày giao bánh thiết kế riêng không hợp lệ.');
    }
    if (!matchedSlot) {
      throw new HttpError(400, 'INVALID_CUSTOM_OPTION', 'Vui lòng chọn khung giờ giao hợp lệ cho bánh thiết kế riêng.');
    }
    const slotMeta = parseMeta(matchedSlot.meta_json);
    const startHour = Number(slotMeta.startHour);
    const hh = Number.isFinite(startHour) ? String(startHour).padStart(2, '0') : '08';
    const deliveryAt = parseVnDateTime(effectiveDate, hh, '00', '00');
    if (Number.isNaN(deliveryAt.getTime())) {
      throw new HttpError(400, 'INVALID_DELIVERY_DATE', 'Ngày giờ giao bánh không hợp lệ.');
    }
    const earliestMs = Number(nowMs) + effectiveLeadHours * 3600 * 1000;
    if (deliveryAt.getTime() < earliestMs) {
      throw new HttpError(
        400,
        'LEAD_TIME_TOO_SHORT',
        `Mẫu "${picked.size.label}" cần đặt trước tối thiểu ${effectiveLeadHours} giờ.`,
        {
          minLeadHours: effectiveLeadHours,
          deliveryDate: effectiveDate,
          deliverySlot: matchedSlot.label,
        },
      );
    }
  }

  const snapshot = {
    sizeId: picked.size.option_code,
    size: picked.size.label,
    sizePrice: Number(picked.size.price_delta),
    tiers: Number(sizeMeta.tiers) || 1,
    minLeadHours: effectiveLeadHours,
    spongeId: picked.sponge.option_code,
    sponge: picked.sponge.label,
    spongePrice: Number(picked.sponge.price_delta),
    creamId: picked.cream.option_code,
    cream: picked.cream.label,
    creamPrice: Number(picked.cream.price_delta),
    colorId: picked.color.option_code,
    color: picked.color.label,
    colorPrice: Number(picked.color.price_delta),
    fillingId: picked.filling.option_code,
    filling: picked.filling.label,
    fillingPrice: Number(picked.filling.price_delta),
    toppingIds: pickedToppings.map((t) => t.option_code),
    toppings: pickedToppings.map((t) => ({ id: t.option_code, label: t.label, price: Number(t.price_delta) })),
    inscription,
    notes,
    referenceImage,
    deliveryDate: effectiveDate || null,
    deliverySlot: matchedSlot ? matchedSlot.label : (rawSlot || null),
    computedUnitPrice: unitPrice,
  };

  return {
    unitPrice,
    productName: `Bánh thiết kế riêng (${picked.size.label})`,
    productImage: referenceImage && referenceImage.length <= 500 ? referenceImage : '/assets/images/custom-cake.jpg',
    sizeLabel: picked.size.label,
    flavorLabel: `${picked.sponge.label} / ${picked.cream.label}`,
    cakeNote: inscription || null,
    deliveryDate: effectiveDate || null,
    deliverySlot: matchedSlot ? matchedSlot.label : (rawSlot || null),
    minLeadHours: effectiveLeadHours,
    snapshot,
  };
}
