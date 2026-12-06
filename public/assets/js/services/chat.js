// chat.js – trợ lý AI cho khách hàng (và admin ở bước 17)
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait } from '../mocks/db.js';
import { removeAccents, formatVND, formatDate } from '../utils/format.js';
import { getProductStockSummary, getStockBadgeMeta, STOCK_STATUS } from './inventory.js';
import { getCurrentUser } from './auth.js';
import { hasPermission } from './roles.js';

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

  // 0. Hỏi tình trạng còn hàng / hết hàng theo tồn kho thật
  if (
    norm.includes('con hang') || norm.includes('het hang') || norm.includes('con khong')
    || norm.includes('con banh') || norm.includes('ton kho') || norm.includes('co san')
  ) {
    const specific = products.filter((p) => {
      const pNorm = removeAccents(p.name);
      const tokens = pNorm.split(/\s+/).filter((t) => t.length >= 4 && !['banh', 'tuoi', 'ngot', 'nhiet'].includes(t));
      return tokens.some((tk) => norm.includes(tk));
    });
    if (specific.length > 0) {
      const p = specific[0];
      const sum = getProductStockSummary(p);
      if (!p.trackStock) {
        return {
          reply: `"${p.name}" là bánh làm mới theo đơn nên luôn nhận đặt (không giới hạn tồn kho, chỉ cần đặt trước tối thiểu 4 giờ).`,
          products: [p],
          actions: [{ label: 'Xem chi tiết bánh', href: '/san-pham/' + encodeURIComponent(p.slug) }],
        };
      }
      if (sum.status === STOCK_STATUS.OUT) {
        const alternatives = products
          .filter((x) => x.id !== p.id && getProductStockSummary(x).status !== STOCK_STATUS.OUT)
          .sort((a, b) => b.sold - a.sold)
          .slice(0, 2);
        return {
          reply: `Hiện tại "${p.name}" đang tạm hết hàng ở tất cả các kích thước. Bạn có thể tham khảo các mẫu bánh khác đang còn hàng bên dưới nhé!`,
          products: alternatives,
          actions: [{ label: 'Xem bánh đang còn hàng', href: '/banh-kem?inStock=1' }],
        };
      }
      const sizeSummary = (p.sizes || [])
        .map((s) => `${s.label}: ${(Number(s.stock) || 0) > 0 ? `còn ${s.stock}` : 'hết hàng'}`)
        .join('; ');
      return {
        reply: `"${p.name}" hiện vẫn còn hàng (${sizeSummary}). Bạn có thể bấm vào thẻ bên dưới để đặt ngay nhé!`,
        products: [p],
        actions: [{ label: 'Đặt ngay', href: '/san-pham/' + encodeURIComponent(p.slug) }],
      };
    }

    const tracked = products.filter((p) => p.trackStock);
    const inStockTracked = tracked.filter((p) => getProductStockSummary(p).status !== STOCK_STATUS.OUT);
    const outTracked = tracked.filter((p) => getProductStockSummary(p).status === STOCK_STATUS.OUT);
    const outNote = outTracked.length
      ? ` Hiện có ${outTracked.map((p) => p.name).join(', ')} đang tạm hết hàng.`
      : '';
    return {
      reply: `Các dòng bánh làm sẵn hiện còn ${inStockTracked.length}/${tracked.length} mẫu (các dòng bánh kem sinh nhật, bánh cưới và bánh theo mùa làm mới theo đơn nên luôn nhận đặt).${outNote}`,
      products: inStockTracked.slice(0, 3),
      actions: [{ label: 'Chỉ xem bánh còn hàng', href: '/banh-kem?inStock=1' }],
    };
  }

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

// Trợ lý AI phân tích kinh doanh cho Admin (giới hạn câu trả lời theo đúng quyền của người hỏi)
export async function askAdminAssistant(question, history = []) {
  if (!USE_MOCK) return http.post('/chat/admin', { question, history });

  const user = getCurrentUser();
  if (!user) throw new ApiError(401, 'Vui lòng đăng nhập để sử dụng Trợ lý AI.', 'UNAUTHORIZED');
  if (!hasPermission(user, 'ai.use')) {
    throw new ApiError(403, 'Vai trò của bạn chưa được cấp quyền sử dụng Trợ lý AI.', 'FORBIDDEN');
  }

  await wait(450);
  const norm = removeAccents(question);
  const denyTopic = (label) => ({
    reply: `Vai trò của bạn chưa có quyền xem thông tin ${label}. Vui lòng liên hệ Quản trị viên nếu cần được cấp thêm quyền.`,
    denied: true,
  });

  // 0. Hỏi về tồn kho / sắp hết / hết hàng -> cần quyền inventory.view
  if (
    norm.includes('ton kho') || norm.includes('sap het') || norm.includes('het hang')
    || norm.includes('kho hang') || norm.includes('nhap them') || norm.includes('con bao nhieu')
  ) {
    if (!hasPermission(user, 'inventory.view')) return denyTopic('tồn kho');
    const products = db.getTable('products');
    const specific = products.filter((p) => {
      const pNorm = removeAccents(p.name);
      const tokens = pNorm.split(/\s+/).filter((t) => t.length >= 4 && !['banh', 'tuoi', 'ngot', 'nhiet'].includes(t));
      return tokens.some((tk) => norm.includes(tk));
    });

    if (specific.length > 0 && !norm.includes('sap het') && !norm.includes('het hang')) {
      const rows = [];
      const summaryParts = [];
      specific.forEach((p) => {
        if (!p.trackStock) {
          summaryParts.push(`${p.name} là bánh làm theo đơn (không giới hạn tồn)`);
          rows.push([p.name, 'Mọi size', '—', 'Làm theo đơn']);
        } else {
          const sum = getProductStockSummary(p);
          summaryParts.push(`${p.name} còn tổng ${sum.totalStock} phần`);
          const th = Number.isFinite(Number(p.lowStockThreshold)) ? Number(p.lowStockThreshold) : 5;
          (p.sizes || []).forEach((sz) => {
            const st = (Number(sz.stock) || 0) <= 0 ? STOCK_STATUS.OUT : sz.stock <= th ? STOCK_STATUS.LOW : STOCK_STATUS.IN;
            rows.push([p.name, sz.label, String(sz.stock || 0), getStockBadgeMeta(st).label]);
          });
        }
      });
      return {
        reply: `Tình trạng tồn kho hiện tại: ${summaryParts.join('; ')}.`,
        table: { headers: ['Sản phẩm', 'Kích thước', 'Tồn hiện tại', 'Trạng thái'], rows },
      };
    }

    const alerts = [];
    products.filter((p) => p.trackStock).forEach((p) => {
      const th = Number.isFinite(Number(p.lowStockThreshold)) ? Number(p.lowStockThreshold) : 5;
      (p.sizes || []).forEach((sz) => {
        const stock = Math.max(0, Number(sz.stock) || 0);
        if (stock <= th) {
          alerts.push({
            name: p.name,
            size: sz.label,
            stock,
            threshold: th,
            statusLabel: stock <= 0 ? 'Hết hàng' : 'Sắp hết',
          });
        }
      });
    });
    alerts.sort((a, b) => a.stock - b.stock);
    const outCnt = alerts.filter((a) => a.stock === 0).length;
    const lowCnt = alerts.length - outCnt;
    if (alerts.length === 0) {
      return {
        reply: 'Hiện tất cả các sản phẩm làm sẵn đều đang đủ hàng, chưa có mục nào dưới ngưỡng cảnh báo.',
        table: { headers: ['Chỉ số', 'Giá trị'], rows: [['Hết hàng', '0'], ['Sắp hết', '0']] },
      };
    }
    return {
      reply: `Hiện có ${outCnt} kích thước đã hết hàng và ${lowCnt} kích thước sắp hết (dưới ngưỡng cảnh báo). Bạn nên ưu tiên nhập thêm các mục ở bảng dưới.`,
      table: {
        headers: ['Sản phẩm', 'Kích thước', 'Tồn', 'Ngưỡng', 'Trạng thái'],
        rows: alerts.map((a) => [a.name, a.size, String(a.stock), String(a.threshold), a.statusLabel]),
      },
    };
  }

  // 1. Doanh thu -> cần quyền dashboard.view
  if (norm.includes('doanh thu')) {
    if (!hasPermission(user, 'dashboard.view')) return denyTopic('doanh thu và tổng quan');
    if (norm.includes('tuan') || norm.includes('ngay') || norm.includes('gan day')) {
      const orders = db.getTable('orders');
      const valid = orders.filter((o) => o.status !== 'cancelled');
      const now = new Date();
      const days = [];
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now.getTime() - i * 86400 * 1000);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const label = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
        const dayOrders = valid.filter((o) => o.createdAt.slice(0, 10) === key);
        days.push({ label, count: dayOrders.length, revenue: dayOrders.reduce((s, o) => s + o.total, 0) });
      }
      const total7d = days.reduce((s, d) => s + d.revenue, 0);
      const count7d = days.reduce((s, d) => s + d.count, 0);
      return {
        reply: `Trong 7 ngày gần nhất, tiệm ghi nhận ${count7d} đơn hợp lệ với tổng doanh thu ${formatVND(total7d)}. Giá trị trung bình mỗi đơn là ${formatVND(count7d ? Math.round(total7d / count7d) : 0)}.`,
        chart: { title: 'Doanh thu 7 ngày gần nhất', labels: days.map((d) => d.label), values: days.map((d) => d.revenue) },
        table: {
          headers: ['Ngày', 'Số đơn', 'Doanh thu'],
          rows: days.map((d) => [d.label, String(d.count), formatVND(d.revenue)]),
        },
      };
    }
    const monthly = db.getTable('monthlyRevenue');
    const last6 = monthly.slice(-6);
    const totalYear = monthly.reduce((s, m) => s + m.revenue, 0);
    const best = monthly.reduce((a, b) => (b.revenue > a.revenue ? b : a), monthly[0]);
    return {
      reply: `Tổng doanh thu 12 tháng đạt ${formatVND(totalYear)}. Tháng cao điểm nhất là ${best.label} với ${formatVND(best.revenue)} (${best.orders} đơn).`,
      chart: { title: 'Doanh thu 6 tháng gần nhất', labels: last6.map((m) => m.label), values: last6.map((m) => m.revenue) },
      table: {
        headers: ['Tháng', 'Số đơn', 'Doanh thu'],
        rows: last6.map((m) => [m.label, String(m.orders), formatVND(m.revenue)]),
      },
    };
  }

  // 2. Bánh bán chạy -> cần quyền dashboard.view hoặc products.manage
  if (norm.includes('ban chay') || norm.includes('san pham') || norm.includes('banh nao') || norm.includes('top')) {
    if (!hasPermission(user, 'dashboard.view') && !hasPermission(user, 'products.manage')) {
      return denyTopic('thống kê sản phẩm');
    }
    const products = db.getTable('products');
    const top = products.slice().sort((a, b) => b.sold - a.sold).slice(0, 5);
    return {
      reply: `Sản phẩm bán chạy nhất hiện tại là "${top[0].name}" với ${top[0].sold} chiếc đã bán (ước tính ${formatVND(top[0].sold * top[0].price)}).`,
      chart: { title: 'Ước tính doanh thu Top 5 bánh', labels: top.map((p) => p.name.split(' ').slice(0, 2).join(' ')), values: top.map((p) => p.sold * p.price) },
      table: {
        headers: ['Tên bánh', 'Đã bán', 'Đánh giá', 'Giá bán'],
        rows: top.map((p) => [p.name, String(p.sold), `${p.rating}/5`, formatVND(p.price)]),
      },
    };
  }

  // 3. Khách hàng -> cần quyền customers.manage (kiểm tra trước 'don' để không nhầm câu "khách chi tiêu")
  if (norm.includes('khach') || norm.includes('chi tieu')) {
    if (!hasPermission(user, 'customers.manage')) return denyTopic('khách hàng');
    const orders = db.getTable('orders');
    const users = db.getTable('users').filter((u) => u.role === 'customer');
    const ranked = users.map((u) => {
      const uOrders = orders.filter((o) => o.userId === u.id && o.status !== 'cancelled');
      return { name: u.fullName, count: uOrders.length, spent: uOrders.reduce((s, o) => s + o.total, 0) };
    }).sort((a, b) => b.spent - a.spent);
    return {
      reply: `Tiệm có ${users.length} khách hàng. Khách hàng chi tiêu cao nhất là ${ranked[0]?.name || '—'} với tổng ${formatVND(ranked[0]?.spent || 0)}.`,
      table: {
        headers: ['Khách hàng', 'Số đơn', 'Tổng chi tiêu'],
        rows: ranked.map((r) => [r.name, String(r.count), formatVND(r.spent)]),
      },
    };
  }

  // 4. Đơn hàng -> cần quyền orders.view
  if (norm.includes('don') || norm.includes('cho') || norm.includes('giao') || norm.includes('huy')) {
    if (!hasPermission(user, 'orders.view')) return denyTopic('đơn hàng');
    const orders = db.getTable('orders');
    const pending = orders.filter((o) => o.status === 'pending');
    const making = orders.filter((o) => o.status === 'making');
    const shipping = orders.filter((o) => o.status === 'shipping');
    return {
      reply: `Hiện có ${pending.length} đơn chờ xác nhận, ${making.length} đơn đang làm bánh và ${shipping.length} đơn đang giao. Bạn nên ưu tiên duyệt các đơn chờ giao sớm nhất.`,
      table: {
        headers: ['Mã đơn', 'Khách hàng', 'Ngày giao', 'Tổng tiền'],
        rows: (pending.length ? pending : orders.slice(0, 5)).map((o) => [
          `#${o.id}`,
          o.customer.fullName,
          `${o.deliverySlot}, ${formatDate(o.deliveryDate)}`,
          formatVND(o.total),
        ]),
      },
    };
  }

  // 5. Mã giảm giá -> cần quyền marketing.manage
  if (norm.includes('ma') || norm.includes('giam gia') || norm.includes('khuyen mai')) {
    if (!hasPermission(user, 'marketing.manage')) return denyTopic('mã giảm giá và khuyến mãi');
    const coupons = db.getTable('coupons');
    const active = coupons.filter((c) => c.isActive);
    return {
      reply: `Hiện có ${active.length}/${coupons.length} mã giảm giá đang hoạt động. Mã được dùng nhiều nhất là ${coupons.slice().sort((a, b) => b.used - a.used)[0]?.code || '—'}.`,
      table: {
        headers: ['Mã', 'Đã dùng', 'Đơn tối thiểu', 'Trạng thái'],
        rows: coupons.map((c) => [c.code, String(c.used), formatVND(c.minOrder), c.isActive ? 'Đang chạy' : 'Tắt']),
      },
    };
  }

  // Mặc định: chỉ tổng hợp đúng các chỉ số mà người dùng có quyền xem (tuyệt đối không lộ số liệu ngoài quyền)
  const summaryRows = [];
  if (hasPermission(user, 'dashboard.view')) {
    const monthly = db.getTable('monthlyRevenue');
    const totalRev = monthly.reduce((s, m) => s + m.revenue, 0);
    summaryRows.push(['Doanh thu 12 tháng', formatVND(totalRev)]);
  }
  if (hasPermission(user, 'orders.view')) {
    const pendingCount = db.getTable('orders').filter((o) => o.status === 'pending').length;
    summaryRows.push(['Đơn chờ xác nhận', String(pendingCount)]);
  }
  if (hasPermission(user, 'products.manage')) {
    const activeCount = db.getTable('products').filter((p) => p.isActive).length;
    summaryRows.push(['Số mẫu bánh đang bán', String(activeCount)]);
  }
  if (hasPermission(user, 'customers.manage')) {
    const custCount = db.getTable('users').filter((u) => u.role === 'customer').length;
    summaryRows.push(['Tổng khách hàng', String(custCount)]);
  }
  if (hasPermission(user, 'inventory.view')) {
    const lowCount = db.getTable('products')
      .filter((p) => p.trackStock)
      .reduce((cnt, p) => cnt + (p.sizes || []).filter((s) => (Number(s.stock) || 0) <= (p.lowStockThreshold ?? 5)).length, 0);
    summaryRows.push(['Kích thước sắp hết / hết hàng', String(lowCount)]);
  }

  if (summaryRows.length === 0) return denyTopic('tổng quan');
  return {
    reply: 'Dưới đây là tóm tắt nhanh trong phạm vi quyền của bạn. Hãy chọn các câu hỏi gợi ý bên dưới để xem chi tiết.',
    table: { headers: ['Chỉ số', 'Giá trị'], rows: summaryRows },
  };
}
