// chat.js – trợ lý AI cho khách hàng (và admin ở bước 17)
import { USE_MOCK } from '../config.js';
import { http } from './http.js';
import { db, wait } from '../mocks/db.js';
import { removeAccents, formatVND } from '../utils/format.js';

// Trích xuất ngân sách từ câu hỏi tiếng Việt (vd: "500k", "450 nghìn", "1 triệu", "400000")
function extractBudget(text) {
  const norm = removeAccents(text);
  const mTrieu = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:trieu|tr)\b/);
  if (mTrieu) return Math.round(Number(mTrieu[1].replace(',', '.')) * 1000000);
  const mK = norm.match(/(\d+(?:[.,]\d+)?)\s*(?:k|nghin|ngan)\b/);
  if (mK) return Math.round(Number(mK[1].replace(',', '.')) * 1000);
  const mNum = norm.match(/(\d{3})[.\s]?(\d{3})/);
  if (mNum) return Number(mNum[1] + mNum[2]);
  return null;
}

export async function askCustomerAssistant(message, history = []) {
  if (!USE_MOCK) return http.post('/chat/customer', { message, history });

  await wait(700); // giả lập thời gian suy nghĩ
  const norm = removeAccents(message);
  const products = db.getTable('products').filter((p) => p.isActive);
  const settings = db.getObject('settings');
  const budget = extractBudget(message);

  // 1. Hỏi về thiết kế bánh theo yêu cầu
  if (norm.includes('thiet ke') || norm.includes('tu lam') || norm.includes('theo yeu cau') || norm.includes('viet chu')) {
    return {
      reply: 'Bạn có thể tự chọn số tầng, cốt bánh, loại kem, màu sắc, nhân, topping và ghi chữ miễn phí tại Xưởng Thiết Kế Bánh của tiệm. Giá sẽ tự tính ngay theo từng lựa chọn.',
      products: [],
      actions: [{ label: 'Mở xưởng thiết kế bánh', href: '/thiet-ke-banh' }],
    };
  }

  // 2. Hỏi về giao hàng, phí ship, thời gian đặt
  if (norm.includes('giao') || norm.includes('ship') || norm.includes('bao lau') || norm.includes('gio') || norm.includes('phi')) {
    const ship = settings.shipping || { baseFee: 30000, freeFrom: 500000, minLeadHours: 4 };
    return {
      reply: `Tiệm giao nhanh trong ngày (đặt trước tối thiểu ${ship.minLeadHours} giờ, bánh nhiều tầng cần đặt trước 1–2 ngày). Phí giao ${formatVND(ship.baseFee)}, miễn phí cho đơn từ ${formatVND(ship.freeFrom)}. Giờ mở cửa: 07:00 – 21:00 mỗi ngày.`,
      products: [],
      actions: [{ label: 'Xem thực đơn bánh', href: '/banh-kem' }],
    };
  }

  // 3. Hỏi về mã giảm giá / khuyến mãi
  if (norm.includes('giam gia') || norm.includes('khuyen mai') || norm.includes('voucher') || norm.includes('uu dai')) {
    return {
      reply: 'Hiện tiệm đang có mã CHAOBAN10 (giảm 10% tối đa 60.000đ cho đơn từ 200.000đ), MAY20K (giảm 20.000đ từ 300.000đ) và FREESHIP (từ 500.000đ). Bạn có thể nhập mã ở trang Giỏ hàng.',
      products: [],
      actions: [{ label: 'Xem giỏ hàng', href: '/gio-hang' }],
    };
  }

  // 4. Tìm sản phẩm gợi ý theo ngân sách / dịp / hương vị
  let matched = products.slice();
  if (budget) matched = matched.filter((p) => p.price <= budget);
  if (norm.includes('sinh nhat')) matched = matched.filter((p) => p.categorySlug === 'banh-sinh-nhat' || p.occasions.includes('sinh-nhat'));
  else if (norm.includes('cuoi')) matched = matched.filter((p) => p.categorySlug === 'banh-cuoi' || p.occasions.includes('cuoi-hoi'));
  else if (norm.includes('banh lanh') || norm.includes('tiramisu') || norm.includes('mousse') || norm.includes('cheese')) matched = matched.filter((p) => p.categorySlug === 'banh-lanh');
  else if (norm.includes('cupcake')) matched = matched.filter((p) => p.categorySlug === 'cupcake');
  else if (norm.includes('giang sinh') || norm.includes('noel') || norm.includes('tet') || norm.includes('mua')) matched = matched.filter((p) => p.categorySlug === 'banh-theo-mua');

  if (norm.includes('socola') || norm.includes('chocolate')) matched = matched.filter((p) => p.flavor === 'socola' || removeAccents(p.name).includes('socola'));
  else if (norm.includes('dau')) matched = matched.filter((p) => p.flavor === 'dau-tay' || removeAccents(p.name).includes('dau'));
  else if (norm.includes('it ngot') || norm.includes('thanh') || norm.includes('trai cay') || norm.includes('hoa qua')) {
    matched = matched.filter((p) => ['hoa-qua', 'chanh-day', 'xoai', 'dau-tay'].includes(p.flavor) || removeAccents(p.description).includes('it ngot'));
  }

  matched.sort((a, b) => b.sold - a.sold);
  const top = matched.slice(0, 3);

  if (top.length > 0) {
    const budgetText = budget ? ` trong ngân sách dưới ${formatVND(budget)}` : '';
    return {
      reply: `Đây là những mẫu bánh hợp ý nhất${budgetText} của Tiệm Bánh Mây để bạn tham khảo:`,
      products: top,
      actions: [{ label: 'Xem thêm trong danh mục', href: '/banh-kem' }],
    };
  }

  return {
    reply: 'Mình chưa tìm thấy mẫu khớp hoàn toàn với yêu cầu này, nhưng bạn có thể xem toàn bộ thực đơn hoặc đặt bánh thiết kế riêng theo ngân sách của mình nhé!',
    products: products.filter((p) => p.isBestseller).slice(0, 2),
    actions: [
      { label: 'Xem tất cả bánh', href: '/banh-kem' },
      { label: 'Thiết kế bánh riêng', href: '/thiet-ke-banh' },
    ],
  };
}
