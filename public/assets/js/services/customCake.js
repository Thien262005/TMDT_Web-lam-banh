// customCake.js – tuỳ chọn và tính giá bánh thiết kế theo yêu cầu
import { USE_MOCK } from '../config.js';
import { http } from './http.js';
import { wait } from '../mocks/db.js';

export const CUSTOM_CAKE_OPTIONS = {
  sizes: [
    { id: '16cm-1', label: '16 cm – 1 tầng (4–6 người)', price: 380000, tiers: 1, minLeadHours: 4, widthPct: 58 },
    { id: '20cm-1', label: '20 cm – 1 tầng (8–10 người)', price: 520000, tiers: 1, minLeadHours: 4, widthPct: 72 },
    { id: '24cm-1', label: '24 cm – 1 tầng (12–15 người)', price: 690000, tiers: 1, minLeadHours: 6, widthPct: 86 },
    { id: '2t-20-14', label: '2 tầng (20 + 14 cm, 18–22 người)', price: 1180000, tiers: 2, minLeadHours: 24, widthPct: 82 },
    { id: '3t-24-18-12', label: '3 tầng (24 + 18 + 12 cm, 35–45 người)', price: 2350000, tiers: 3, minLeadHours: 48, widthPct: 92 },
  ],
  sponges: [
    { id: 'vani', label: 'Vani cổ điển', price: 0, color: '#F6DF9F' },
    { id: 'socola', label: 'Socola Bỉ', price: 30000, color: '#5A3422' },
    { id: 'matcha', label: 'Matcha Nhật', price: 40000, color: '#789A5B' },
    { id: 'red-velvet', label: 'Red Velvet', price: 45000, color: '#9D2933' },
    { id: 'cafe', label: 'Cà phê Espresso', price: 35000, color: '#7B543E' },
  ],
  creams: [
    { id: 'whipping', label: 'Kem tươi Whipping (ít ngọt)', price: 0, style: 'soft' },
    { id: 'buttercream', label: 'Kem bơ Thụy Sĩ', price: 50000, style: 'smooth' },
    { id: 'cream-cheese', label: 'Kem phô mai', price: 70000, style: 'rich' },
    { id: 'ganache', label: 'Ganache Socola đen', price: 80000, style: 'drip' },
  ],
  colors: [
    { id: 'kem-sua', label: 'Kem trắng sữa', hex: '#FFF7E8', textDark: true },
    { id: 'hong-phan', label: 'Hồng dâu nhạt', hex: '#F4C6C8', textDark: true },
    { id: 'vang-bo', label: 'Vàng bơ ấm', hex: '#F9DFA0', textDark: true },
    { id: 'xanh-bo', label: 'Xanh lá bơ', hex: '#CDE0C4', textDark: true },
    { id: 'xanh-may', label: 'Xanh da trời nhạt', hex: '#CCE0EE', textDark: true },
    { id: 'tim-nhat', label: 'Oải hương nhạt', hex: '#DDD3E8', textDark: true },
    { id: 'cacao', label: 'Nâu cacao', hex: '#6B4A36', textDark: false },
  ],
  fillings: [
    { id: 'none', label: 'Không nhân thêm', price: 0 },
    { id: 'mut-dau', label: 'Mứt dâu Đà Lạt', price: 45000 },
    { id: 'chanh-day', label: 'Sốt chanh dây tươi', price: 40000 },
    { id: 'socola-hat-phi', label: 'Socola hạt phỉ giòn', price: 60000 },
    { id: 'xoai-tuoi', label: 'Xoài cát hạt lựu', price: 50000 },
    { id: 'kem-pho-mai', label: 'Kem phô mai chảy', price: 55000 },
  ],
  toppings: [
    { id: 'dau-tay', label: 'Dâu tây tươi', price: 60000 },
    { id: 'viet-quat', label: 'Việt quất & mâm xôi', price: 75000 },
    { id: 'macaron', label: 'Macaron (4 chiếc)', price: 80000 },
    { id: 'hoa-tuoi', label: 'Hoa tươi trang trí', price: 90000 },
    { id: 'vang-la', label: 'Vàng lá ăn được', price: 70000 },
    { id: 'bang-socola', label: 'Bảng tên socola', price: 25000 },
  ],
  timeSlots: [
    { id: '08-10', label: '08:00 – 10:00', startHour: 8 },
    { id: '10-12', label: '10:00 – 12:00', startHour: 10 },
    { id: '14-16', label: '14:00 – 16:00', startHour: 14 },
    { id: '16-18', label: '16:00 – 18:00', startHour: 16 },
    { id: '18-20', label: '18:00 – 20:00', startHour: 18 },
  ],
};

export async function getCustomCakeOptions() {
  if (!USE_MOCK) return http.get('/custom-cake/options');
  await wait(80);
  return CUSTOM_CAKE_OPTIONS;
}

// Tính tổng giá và chi tiết từng khoản dựa trên cấu hình người dùng chọn
export function calculateCustomCakePrice(selection, options = CUSTOM_CAKE_OPTIONS) {
  const size = options.sizes.find((s) => s.id === selection.sizeId) || options.sizes[0];
  const sponge = options.sponges.find((s) => s.id === selection.spongeId) || options.sponges[0];
  const cream = options.creams.find((c) => c.id === selection.creamId) || options.creams[0];
  const filling = options.fillings.find((f) => f.id === selection.fillingId) || options.fillings[0];
  const toppings = options.toppings.filter((t) => (selection.toppingIds || []).includes(t.id));
  const toppingsTotal = toppings.reduce((sum, t) => sum + t.price, 0);

  const total = size.price + sponge.price + cream.price + filling.price + toppingsTotal;
  return {
    total,
    breakdown: [
      { label: `Kích thước: ${size.label}`, amount: size.price },
      { label: `Cốt bánh: ${sponge.label}`, amount: sponge.price },
      { label: `Kem phủ: ${cream.label}`, amount: cream.price },
      { label: `Nhân bánh: ${filling.label}`, amount: filling.price },
      ...toppings.map((t) => ({ label: `Topping: ${t.label}`, amount: t.price })),
    ],
  };
}

