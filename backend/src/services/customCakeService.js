// customCakeService.js – tuỳ chọn Xưởng thiết kế bánh (GET /api/custom-cake/options, công khai).
// Dữ liệu từ bảng custom_cake_options (chỉ dòng is_active = 1), hình dạng khớp CUSTOM_CAKE_OPTIONS của FE.
import { query } from '../config/db.js';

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

const parseMeta = (v) => {
  if (!v) return {};
  if (typeof v === 'object') return v;
  try { return JSON.parse(v); } catch (e) { return {}; }
};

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
