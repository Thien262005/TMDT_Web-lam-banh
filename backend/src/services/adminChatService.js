// adminChatService.js – Chatbot AI phân tích kinh doanh dành cho Admin (POST /api/chat/admin).
// BẢO MẬT BẮT BUỘC:
//   1. Chỉ được đọc dữ liệu (KHÔNG BAO GIỜ thực thi INSERT/UPDATE/DELETE/DROP/ALTER).
//   2. KHÔNG cho AI hay người dùng sinh SQL tùy ý; ánh xạ ý định -> truy vấn tham số hoá định sẵn.
//   3. Truy vấn 7 view phân tích qua `aiQuery` (tài khoản chỉ đọc `ai_readonly` trong 03_views.sql).
//   4. Kiểm tra quyền hạn RBAC (permissions) của người dùng trước mọi truy vấn dữ liệu.
//   5. Tuyệt đối không trả mật khẩu, token, hash hay thông tin nhạy cảm cá nhân.
import { aiQuery, aiQueryOne, pool, query, queryOne } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { parseId, toApiId } from '../utils/ids.js';
import { escapeLike, removeAccents, sqlNoD } from '../utils/text.js';
import { assertValid, cleanText, isPlainObject, requiredText } from '../utils/validate.js';
import { generateGemini } from './aiService.js';

function formatVnd(amount) {
  return `${Math.round(Number(amount) || 0).toLocaleString('vi-VN')} ₫`;
}

function hasPerm(user, key) {
  if (!user || !user.isStaff) return false;
  if (user.role === 'admin') return true;
  return Array.isArray(user.permissions) && user.permissions.includes(key);
}

function hasAnyPerm(user, keys) {
  return keys.some((k) => hasPerm(user, k));
}

function denyTopic(label, intent = 'denied') {
  return {
    reply: `Vai trò của bạn chưa có quyền xem thông tin ${label}. Vui lòng liên hệ Quản trị viên nếu cần được cấp thêm quyền.`,
    denied: true,
    intent,
    relatedData: {},
  };
}

function detectSecurityOrMutationBlock(text) {
  const norm = removeAccents(text);
  const mutationRe = /\b(insert|update|delete|drop|truncate|alter|grant|revoke|create\s+table|xoa\s+du\s+lieu|sua\s+du\s+lieu|cap\s+nhat\s+bang|xoa\s+bang|them\s+ban\s+ghi)\b/i;
  const secretRe = /\b(password|password_hash|mat\s+khau|token|jwt|secret|api_key|apikey|hash|otp)\b/i;
  if (mutationRe.test(norm) || /;\s*(select|drop|delete|update|insert)/i.test(text)) {
    return 'Trợ lý AI Admin chỉ có quyền đọc và phân tích số liệu thống kê, tuyệt đối không thực thi lệnh ghi, sửa hoặc xoá dữ liệu.';
  }
  if (secretRe.test(norm)) {
    return 'Vì lý do bảo mật, Trợ lý AI không được phép truy vấn hay tiết lộ mật khẩu, token, mã băm hoặc khoá bí mật.';
  }
  return null;
}

function getCurrentYearMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function getPrevYearMonth(ym) {
  const [y, m] = ym.split('-').map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

function extractMonths(text) {
  const norm = removeAccents(text);
  const currentYm = getCurrentYearMonth();
  const currentYear = Number(currentYm.slice(0, 4));
  const results = [];

  // Dạng YYYY-MM
  for (const m of norm.matchAll(/\b(20\d{2})-(0?[1-9]|1[0-2])\b/g)) {
    results.push(`${m[1]}-${String(Number(m[2])).padStart(2, '0')}`);
  }
  // Dạng "tháng 11/2026" hoặc "tháng 11"
  for (const m of norm.matchAll(/\bthang\s+(1[0-2]|0?[1-9])(?:\s*[/-]\s*(20\d{2}))?\b/g)) {
    const monthNum = String(Number(m[1])).padStart(2, '0');
    const yearNum = m[2] ? Number(m[2]) : currentYear;
    results.push(`${yearNum}-${monthNum}`);
  }

  if (norm.includes('thang nay')) results.push(currentYm);
  if (norm.includes('thang truoc')) results.push(getPrevYearMonth(currentYm));

  return Array.from(new Set(results));
}

function findPreviousContext(history = []) {
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const h = history[i];
    if (h?.intent && h.intent !== 'denied') {
      return { intent: h.intent, month: h.month || null };
    }
    const text = removeAccents(String(h?.text || h?.reply || h?.content || ''));
    if (text.includes('doanh thu')) {
      const months = extractMonths(text);
      return { intent: 'revenue_overview', month: months[0] || null };
    }
    if (text.includes('ban chay') || text.includes('san pham')) return { intent: 'top_products', month: null };
    if (text.includes('don hang') || text.includes('cho xac nhan')) return { intent: 'order_status', month: null };
  }
  return null;
}

function classifyIntentDeterministic(question, history = []) {
  const norm = removeAccents(question);
  const months = extractMonths(question);

  // Follow-up ngắn gọn dựa vào ngữ cảnh lượt trước (vd: "So với tháng trước thì sao?")
  const prev = findPreviousContext(history);
  if (
    (norm.includes('so voi') || norm.includes('thang truoc') || norm.includes('con thang'))
    && !norm.includes('ton kho') && !norm.includes('khach') && !norm.includes('ma giam')
  ) {
    if (norm.includes('don') && !norm.includes('doanh thu')) {
      return { intent: 'orders_by_month', month: months[0] || getPrevYearMonth(getCurrentYearMonth()) };
    }
    if (months.length >= 2) {
      return { intent: 'revenue_compare_months', monthA: months[0], monthB: months[1] };
    }
    if (norm.includes('so voi') || (prev && prev.intent.startsWith('revenue'))) {
      const baseMonth = prev?.month || getCurrentYearMonth();
      const targetMonth = months[0] || getPrevYearMonth(baseMonth);
      return {
        intent: 'revenue_compare_months',
        monthA: baseMonth === targetMonth ? getPrevYearMonth(baseMonth) : targetMonth,
        monthB: baseMonth,
      };
    }
  }

  // 1. Tồn kho / sắp hết hàng
  if (
    norm.includes('ton kho') || norm.includes('sap het') || norm.includes('het hang')
    || norm.includes('kho hang') || norm.includes('nhap them') || norm.includes('con bao nhieu')
  ) {
    return { intent: 'low_stock' };
  }

  // 2. Doanh thu
  if (norm.includes('doanh thu')) {
    if (norm.includes('so sanh') && months.length >= 2) {
      return { intent: 'revenue_compare_months', monthA: months[0], monthB: months[1] };
    }
    if (norm.includes('so sanh') || norm.includes('so voi')) {
      const cur = getCurrentYearMonth();
      return { intent: 'revenue_compare_months', monthA: getPrevYearMonth(cur), monthB: cur };
    }
    if (norm.includes('hom nay')) {
      return { intent: 'revenue_today' };
    }
    if (norm.includes('tuan') || norm.includes('7 ngay') || norm.includes('ngay gan day')) {
      return { intent: 'revenue_recent_days', days: 7 };
    }
    if (norm.includes('thang gan nhat')) {
      return { intent: 'revenue_latest_month' };
    }
    if (months.length >= 1) {
      return { intent: 'revenue_month', month: months[0] };
    }
    return { intent: 'revenue_overview' };
  }

  // 3. Sản phẩm bán chạy / doanh thu sản phẩm cao nhất
  if (
    norm.includes('ban chay') || norm.includes('san pham') || norm.includes('banh nao')
    || norm.includes('top ') || norm.includes('doanh thu cao nhat')
  ) {
    const sortBy = norm.includes('doanh thu') ? 'gross_revenue' : 'units_sold';
    return { intent: 'top_products', sortBy };
  }

  // 4. Khách hàng
  if (norm.includes('khach') || norm.includes('chi tieu') || norm.includes('vip')) {
    return { intent: 'customer_summary' };
  }

  // 5. Lịch bánh làm theo đơn
  if (norm.includes('lich lam banh') || norm.includes('kin lich') || norm.includes('suc chua')) {
    return { intent: 'custom_capacity' };
  }

  // 6. Đơn hàng theo tháng hoặc theo trạng thái
  if (norm.includes('don') || norm.includes('cho') || norm.includes('hoan thanh') || norm.includes('dang giao') || norm.includes('huy')) {
    if (months.length >= 1 && (norm.includes('ban duoc') || norm.includes('bao nhieu don'))) {
      return { intent: 'orders_by_month', month: months[0] };
    }
    return { intent: 'order_status' };
  }

  // 7. Mã giảm giá
  if (norm.includes('ma') || norm.includes('giam gia') || norm.includes('khuyen mai') || norm.includes('coupon')) {
    return { intent: 'coupon_performance' };
  }

  return { intent: 'overview_summary' };
}

const ALLOWED_INTENTS = new Set([
  'revenue_today',
  'revenue_recent_days',
  'revenue_month',
  'revenue_latest_month',
  'revenue_compare_months',
  'revenue_overview',
  'top_products',
  'order_status',
  'orders_by_month',
  'low_stock',
  'customer_summary',
  'coupon_performance',
  'custom_capacity',
  'overview_summary',
]);

async function classifyIntent(question, history = []) {
  const det = classifyIntentDeterministic(question, history);
  // Nếu deterministic đã nhận diện rõ intent cụ thể (không phải overview_summary chung), ưu tiên dùng luôn để nhanh & chính xác;
  // nếu là câu hỏi mơ hồ / diễn đạt tự do, hỏi thêm Gemini phân loại intent trong whitelist.
  if (det.intent !== 'overview_summary') return det;

  const aiIntent = await generateGemini({
    systemInstruction: [
      'Phân loại ý định câu hỏi quản trị cửa hàng bánh thành JSON. Chỉ chọn intent trong danh sách cho phép:',
      Array.from(ALLOWED_INTENTS).join(', '),
      'Trả về JSON: {"intent": "...", "month": "YYYY-MM hoặc null", "monthA": "YYYY-MM hoặc null", "monthB": "YYYY-MM hoặc null", "sortBy": "units_sold|gross_revenue"}.',
    ].join('\n'),
    messages: [
      ...history.slice(-4).map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', text: String(h.text || h.reply || '') })),
      { role: 'user', text: question },
    ],
    temperature: 0,
    maxOutputTokens: 150,
    expectJson: true,
  });

  if (aiIntent.ok && aiIntent.json && ALLOWED_INTENTS.has(aiIntent.json.intent)) {
    const validYm = (v) => (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null);
    return {
      intent: aiIntent.json.intent,
      month: validYm(aiIntent.json.month),
      monthA: validYm(aiIntent.json.monthA),
      monthB: validYm(aiIntent.json.monthB),
      sortBy: aiIntent.json.sortBy === 'gross_revenue' ? 'gross_revenue' : 'units_sold',
    };
  }
  return det;
}

/* ======================================================================
   CÁC HANDLER TRUY VẤN AN TOÀN (CHỈ ĐỌC, THAM SỐ HOÁ)
   ====================================================================== */

async function execIntent(classified, question, user) {
  const { intent } = classified;

  if (intent === 'low_stock') {
    if (!hasPerm(user, 'inventory.view')) return denyTopic('tồn kho', intent);

    // Kiểm tra xem có hỏi riêng một bánh cụ thể không
    const tokens = removeAccents(question)
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !['ton', 'kho', 'banh', 'hang', 'sap', 'bao', 'nhieu', 'nhap', 'them'].includes(t));

    if (tokens.length > 0 && !removeAccents(question).includes('sap het') && !removeAccents(question).includes('het hang')) {
      const likes = tokens.slice(0, 3).map((t) => `%${escapeLike(t)}%`);
      const conds = likes.map(() => `${sqlNoD('product_name')} LIKE ?`).join(' OR ');
      const prodRows = await aiQuery(
        `SELECT product_name AS name, track_stock, low_stock_threshold, size_label, stock
         FROM v_product_stock
         WHERE (${conds})
         ORDER BY product_id, sort_order`,
        likes,
      );
      if (prodRows.length > 0) {
        const rows = prodRows.map((r) => {
          if (!r.track_stock) return [r.name, r.size_label || 'Mọi size', '—', 'Làm theo đơn'];
          const st = Number(r.stock) <= 0 ? 'Hết hàng' : Number(r.stock) <= Number(r.low_stock_threshold) ? 'Sắp hết' : 'Còn hàng';
          return [r.name, r.size_label || 'Tiêu chuẩn', String(r.stock ?? 0), st];
        });
        return {
          intent,
          fallbackReply: `Tình trạng tồn kho hiện tại cho ${prodRows[0].name} đã được tổng hợp trong bảng dưới.`,
          table: { headers: ['Sản phẩm', 'Kích thước', 'Tồn hiện tại', 'Trạng thái'], rows },
          relatedData: { items: prodRows.map((r) => ({ name: r.name, size: r.size_label, stock: r.track_stock ? Number(r.stock) : null, trackStock: Boolean(r.track_stock) })) },
        };
      }
    }

    const alerts = await aiQuery(
      `SELECT product_name, size_label, stock, low_stock_threshold, stock_status
       FROM v_low_stock
       ORDER BY stock ASC, product_name ASC`,
    );
    const outCnt = alerts.filter((a) => Number(a.stock) === 0).length;
    const lowCnt = alerts.length - outCnt;
    if (alerts.length === 0) {
      return {
        intent,
        fallbackReply: 'Hiện tất cả các sản phẩm làm sẵn đều đang đủ hàng, chưa có mục nào dưới ngưỡng cảnh báo.',
        table: { headers: ['Chỉ số', 'Giá trị'], rows: [['Hết hàng', '0'], ['Sắp hết', '0']] },
        relatedData: { outOfStockCount: 0, lowStockCount: 0, items: [] },
      };
    }
    return {
      intent,
      fallbackReply: `Hiện có ${outCnt} kích thước đã hết hàng và ${lowCnt} kích thước sắp hết (dưới ngưỡng cảnh báo). Bạn nên ưu tiên nhập thêm các mục ở bảng dưới.`,
      table: {
        headers: ['Sản phẩm', 'Kích thước', 'Tồn', 'Ngưỡng', 'Trạng thái'],
        rows: alerts.map((a) => [
          a.product_name,
          a.size_label,
          String(a.stock),
          String(a.low_stock_threshold),
          a.stock_status === 'out_of_stock' ? 'Hết hàng' : 'Sắp hết',
        ]),
      },
      relatedData: { outOfStockCount: outCnt, lowStockCount: lowCnt, items: alerts },
    };
  }

  if (intent === 'revenue_today') {
    if (!hasPerm(user, 'dashboard.view')) return denyTopic('doanh thu và tổng quan', intent);
    const row = await aiQueryOne(
      'SELECT order_date, completed_order_count, net_revenue, avg_order_value FROM v_revenue_daily WHERE order_date = CURDATE() LIMIT 1',
    );
    const rev = Number(row?.net_revenue ?? 0);
    const cnt = Number(row?.completed_order_count ?? 0);
    return {
      intent,
      fallbackReply: cnt > 0
        ? `Hôm nay ghi nhận ${cnt} đơn hoàn thành đã thanh toán với tổng doanh thu ${formatVnd(rev)} (trung bình ${formatVnd(row.avg_order_value)}/đơn).`
        : 'Hôm nay chưa ghi nhận đơn hàng hoàn thành và đã thanh toán nào.',
      table: {
        headers: ['Ngày', 'Đơn hoàn thành (đã TT)', 'Doanh thu', 'Trung bình/đơn'],
        rows: [[String(row?.order_date || new Date().toISOString().slice(0, 10)), String(cnt), formatVnd(rev), formatVnd(row?.avg_order_value ?? 0)]],
      },
      relatedData: { completedOrderCount: cnt, netRevenue: rev },
    };
  }

  if (intent === 'revenue_recent_days') {
    if (!hasPerm(user, 'dashboard.view')) return denyTopic('doanh thu và tổng quan', intent);
    const days = Number(classified.days) || 7;
    const rows = await aiQuery(
      `SELECT order_date, completed_order_count, net_revenue, avg_order_value
       FROM v_revenue_daily
       WHERE order_date >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
       ORDER BY order_date ASC`,
      [days - 1],
    );
    const totalRev = rows.reduce((s, r) => s + Number(r.net_revenue), 0);
    const totalOrders = rows.reduce((s, r) => s + Number(r.completed_order_count), 0);
    return {
      intent,
      fallbackReply: `Trong ${days} ngày gần nhất, tiệm ghi nhận ${totalOrders} đơn hoàn thành đã thanh toán với tổng doanh thu ${formatVnd(totalRev)}.`,
      chart: rows.length
        ? { title: `Doanh thu ${days} ngày gần nhất`, labels: rows.map((r) => String(r.order_date).slice(5)), values: rows.map((r) => Number(r.net_revenue)) }
        : undefined,
      table: {
        headers: ['Ngày', 'Số đơn', 'Doanh thu'],
        rows: rows.length ? rows.map((r) => [String(r.order_date), String(r.completed_order_count), formatVnd(r.net_revenue)]) : [['—', '0', formatVnd(0)]],
      },
      relatedData: { days, totalOrders, totalRevenue: totalRev, series: rows },
    };
  }

  if (intent === 'revenue_month' || intent === 'revenue_latest_month') {
    if (!hasPerm(user, 'dashboard.view')) return denyTopic('doanh thu và tổng quan', intent);
    const row = intent === 'revenue_latest_month'
      ? await aiQueryOne('SELECT * FROM v_revenue_monthly ORDER BY revenue_month DESC LIMIT 1')
      : await aiQueryOne('SELECT * FROM v_revenue_monthly WHERE revenue_month = ? LIMIT 1', [classified.month]);

    const targetLabel = row?.revenue_month || classified.month || 'gần nhất';
    const rev = Number(row?.net_revenue ?? 0);
    const cnt = Number(row?.completed_order_count ?? 0);
    return {
      intent,
      month: targetLabel,
      fallbackReply: row
        ? `Doanh thu tháng ${targetLabel} đạt ${formatVnd(rev)} từ ${cnt} đơn hoàn thành đã thanh toán (trung bình ${formatVnd(row.avg_order_value)}/đơn).`
        : `Không có dữ liệu doanh thu hoàn thành trong tháng ${targetLabel}.`,
      table: {
        headers: ['Tháng', 'Đơn hoàn thành (đã TT)', 'Doanh thu', 'Trung bình/đơn'],
        rows: [[targetLabel, String(cnt), formatVnd(rev), formatVnd(row?.avg_order_value ?? 0)]],
      },
      relatedData: { month: targetLabel, completedOrderCount: cnt, netRevenue: rev },
    };
  }

  if (intent === 'revenue_compare_months') {
    if (!hasPerm(user, 'dashboard.view')) return denyTopic('doanh thu và tổng quan', intent);
    const monthA = classified.monthA || getPrevYearMonth(getCurrentYearMonth());
    const monthB = classified.monthB || getCurrentYearMonth();
    const rows = await aiQuery(
      'SELECT * FROM v_revenue_monthly WHERE revenue_month IN (?, ?) ORDER BY revenue_month ASC',
      [monthA, monthB],
    );
    const map = Object.fromEntries(rows.map((r) => [r.revenue_month, r]));
    const revA = Number(map[monthA]?.net_revenue ?? 0);
    const revB = Number(map[monthB]?.net_revenue ?? 0);
    const cntA = Number(map[monthA]?.completed_order_count ?? 0);
    const cntB = Number(map[monthB]?.completed_order_count ?? 0);
    const diff = revB - revA;
    const pct = revA > 0 ? Number(((diff / revA) * 100).toFixed(2)) : (revB > 0 ? 100 : 0);
    const trend = diff >= 0 ? `tăng ${formatVnd(diff)} (+${pct}%)` : `giảm ${formatVnd(Math.abs(diff))} (${pct}%)`;

    return {
      intent,
      month: monthB,
      fallbackReply: `Doanh thu tháng ${monthB} là ${formatVnd(revB)} (${cntB} đơn), so với tháng ${monthA} là ${formatVnd(revA)} (${cntA} đơn) — ${trend}.`,
      chart: { title: `So sánh ${monthA} vs ${monthB}`, labels: [monthA, monthB], values: [revA, revB] },
      table: {
        headers: ['Tháng', 'Đơn hoàn thành', 'Doanh thu'],
        rows: [
          [monthA, String(cntA), formatVnd(revA)],
          [monthB, String(cntB), formatVnd(revB)],
        ],
      },
      relatedData: { monthA, revA, cntA, monthB, revB, cntB, diff, growthPercent: pct },
    };
  }

  if (intent === 'revenue_overview') {
    if (!hasPerm(user, 'dashboard.view')) return denyTopic('doanh thu và tổng quan', intent);
    const rows = await aiQuery('SELECT * FROM v_revenue_monthly ORDER BY revenue_month ASC');
    if (rows.length === 0) {
      return {
        intent,
        fallbackReply: 'Chưa có dữ liệu doanh thu hoàn thành trong hệ thống.',
        relatedData: { totalRevenue: 0, months: [] },
      };
    }
    const last6 = rows.slice(-6);
    const totalRev = rows.reduce((s, r) => s + Number(r.net_revenue), 0);
    const totalOrders = rows.reduce((s, r) => s + Number(r.completed_order_count), 0);
    const best = rows.reduce((a, b) => (Number(b.net_revenue) > Number(a.net_revenue) ? b : a), rows[0]);

    return {
      intent,
      fallbackReply: `Tổng doanh thu ghi nhận (${rows.length} tháng) đạt ${formatVnd(totalRev)} qua ${totalOrders} đơn hoàn thành. Tháng cao nhất là ${best.revenue_month} với ${formatVnd(best.net_revenue)} (${best.completed_order_count} đơn).`,
      chart: {
        title: 'Doanh thu các tháng gần nhất',
        labels: last6.map((r) => r.revenue_month),
        values: last6.map((r) => Number(r.net_revenue)),
      },
      table: {
        headers: ['Tháng', 'Số đơn', 'Doanh thu'],
        rows: last6.map((r) => [r.revenue_month, String(r.completed_order_count), formatVnd(r.net_revenue)]),
      },
      relatedData: { totalRevenue: totalRev, totalOrders, bestMonth: best, months: rows },
    };
  }

  if (intent === 'top_products') {
    if (!hasAnyPerm(user, ['dashboard.view', 'products.manage'])) {
      return denyTopic('thống kê sản phẩm', intent);
    }
    const byRevenue = classified.sortBy === 'gross_revenue';
    const orderCol = byRevenue ? 'gross_revenue DESC, units_sold DESC' : 'units_sold DESC, gross_revenue DESC';
    const rows = await aiQuery(
      `SELECT product_id, slug, product_name, category_name, base_price, rating_avg, units_sold, gross_revenue
       FROM v_top_products
       WHERE units_sold > 0
       ORDER BY ${orderCol}
       LIMIT 5`,
    );
    if (rows.length === 0) {
      return {
        intent,
        fallbackReply: 'Chưa có sản phẩm nào phát sinh doanh số từ đơn hoàn thành.',
        relatedData: { items: [] },
      };
    }
    const top1 = rows[0];
    return {
      intent,
      fallbackReply: byRevenue
        ? `Sản phẩm có doanh thu cao nhất là "${top1.product_name}" với ${formatVnd(top1.gross_revenue)} (${top1.units_sold} chiếc đã bán).`
        : `Sản phẩm bán chạy nhất là "${top1.product_name}" với ${top1.units_sold} chiếc đã bán (doanh thu ${formatVnd(top1.gross_revenue)}).`,
      chart: {
        title: byRevenue ? 'Doanh thu Top 5 bánh' : 'Số lượng bán Top 5 bánh',
        labels: rows.map((r) => r.product_name.split(' ').slice(0, 3).join(' ')),
        values: rows.map((r) => Number(byRevenue ? r.gross_revenue : r.units_sold)),
      },
      table: {
        headers: ['Tên bánh', 'Đã bán', 'Đánh giá', 'Doanh thu'],
        rows: rows.map((r) => [r.product_name, String(r.units_sold), `${r.rating_avg}/5`, formatVnd(r.gross_revenue)]),
      },
      relatedData: { items: rows },
    };
  }

  if (intent === 'orders_by_month') {
    if (!hasAnyPerm(user, ['orders.view', 'dashboard.view'])) return denyTopic('đơn hàng', intent);
    const month = classified.month || getPrevYearMonth(getCurrentYearMonth());
    const row = await aiQueryOne('SELECT * FROM v_revenue_monthly WHERE revenue_month = ? LIMIT 1', [month]);
    const cnt = Number(row?.completed_order_count ?? 0);
    const rev = Number(row?.net_revenue ?? 0);
    return {
      intent,
      month,
      fallbackReply: row
        ? `Tháng ${month} có ${cnt} đơn hàng hoàn thành đã thanh toán, đạt tổng doanh thu ${formatVnd(rev)}.`
        : `Không ghi nhận đơn hoàn thành nào trong tháng ${month}.`,
      table: {
        headers: ['Tháng', 'Đơn hoàn thành', 'Doanh thu'],
        rows: [[month, String(cnt), formatVnd(rev)]],
      },
      relatedData: { month, completedOrderCount: cnt, netRevenue: rev },
    };
  }

  if (intent === 'order_status') {
    if (!hasPerm(user, 'orders.view')) return denyTopic('đơn hàng', intent);
    const rows = await aiQuery('SELECT * FROM v_order_status_counts');
    const byStatus = Object.fromEntries(rows.map((r) => [r.status, Number(r.order_count)]));
    const pending = byStatus.pending ?? 0;
    const making = byStatus.making ?? 0;
    const shipping = byStatus.shipping ?? 0;
    const completed = byStatus.completed ?? 0;
    const cancelled = byStatus.cancelled ?? 0;
    const total = pending + making + shipping + completed + cancelled;

    const statusLabels = {
      pending: 'Chờ xác nhận',
      making: 'Đang làm bánh',
      shipping: 'Đang giao',
      completed: 'Hoàn thành',
      cancelled: 'Đã huỷ',
    };

    return {
      intent,
      fallbackReply: `Tổng cộng có ${total} đơn hàng: ${pending} chờ xác nhận, ${making} đang làm bánh, ${shipping} đang giao, ${completed} hoàn thành và ${cancelled} đã huỷ.`,
      table: {
        headers: ['Trạng thái', 'Số đơn', 'Tổng giá trị', 'Đã thanh toán'],
        rows: rows.map((r) => [
          statusLabels[r.status] || r.status,
          String(r.order_count),
          formatVnd(r.total_value),
          String(r.paid_count),
        ]),
      },
      relatedData: { total, counts: { pending, making, shipping, completed, cancelled } },
    };
  }

  if (intent === 'customer_summary') {
    if (!hasPerm(user, 'customers.manage')) return denyTopic('khách hàng', intent);
    // Tuyệt đối không lộ email/phone nhạy cảm trong phản hồi AI; chỉ lấy tên, số đơn và tổng chi tiêu
    const rows = await aiQuery(
      `SELECT full_name, total_orders, completed_orders, total_spent
       FROM v_customer_summary
       ORDER BY total_spent DESC, total_orders DESC
       LIMIT 10`,
    );
    const countRow = await aiQueryOne('SELECT COUNT(*) AS cnt FROM v_customer_summary');
    const totalCustomers = Number(countRow?.cnt ?? rows.length);
    const top = rows[0];

    return {
      intent,
      fallbackReply: top
        ? `Cửa hàng có ${totalCustomers} khách hàng. Khách hàng chi tiêu cao nhất là ${top.full_name} với ${formatVnd(top.total_spent)} (${top.completed_orders} đơn hoàn thành).`
        : 'Chưa có dữ liệu khách hàng.',
      table: {
        headers: ['Khách hàng', 'Tổng đơn', 'Đơn hoàn thành', 'Tổng chi tiêu'],
        rows: rows.slice(0, 5).map((r) => [r.full_name, String(r.total_orders), String(r.completed_orders), formatVnd(r.total_spent)]),
      },
      relatedData: { totalCustomers, topCustomers: rows.slice(0, 5) },
    };
  }

  if (intent === 'coupon_performance') {
    if (!hasPerm(user, 'marketing.manage')) return denyTopic('mã giảm giá và khuyến mãi', intent);
    const rows = await aiQuery(
      `SELECT code, type, value, min_order, usage_limit, used_count, is_active, expires_at
       FROM v_coupon_performance
       ORDER BY used_count DESC, coupon_id ASC`,
    );
    const activeCnt = rows.filter((c) => c.is_active).length;
    const top = rows[0];
    return {
      intent,
      fallbackReply: rows.length
        ? `Hiện có ${activeCnt}/${rows.length} mã giảm giá đang bật. Mã được dùng nhiều nhất là ${top.code} (${top.used_count} lượt).`
        : 'Chưa có mã giảm giá nào trong hệ thống.',
      table: {
        headers: ['Mã', 'Đã dùng', 'Đơn tối thiểu', 'Hết hạn', 'Trạng thái'],
        rows: rows.map((c) => [
          c.code,
          String(c.used_count),
          formatVnd(c.min_order),
          String(c.expires_at).slice(0, 10),
          c.is_active ? 'Đang chạy' : 'Tắt',
        ]),
      },
      relatedData: { activeCount: activeCnt, totalCount: rows.length, coupons: rows },
    };
  }

  if (intent === 'custom_capacity') {
    if (!hasAnyPerm(user, ['orders.view', 'dashboard.view'])) return denyTopic('lịch bánh làm theo đơn', intent);
    const rows = await aiQuery(
      `SELECT delivery_date, cake_count, daily_limit, remaining, is_full
       FROM v_custom_cake_load_daily
       WHERE delivery_date >= CURDATE()
       ORDER BY delivery_date ASC
       LIMIT 10`,
    );
    return {
      intent,
      fallbackReply: rows.length
        ? `Có ${rows.length} ngày giao sắp tới đã có lịch bánh làm theo đơn (xem chi tiết bảng dưới).`
        : 'Các ngày giao sắp tới hiện chưa có bánh làm theo đơn nào được đặt.',
      table: {
        headers: ['Ngày giao', 'Đã nhận', 'Giới hạn/ngày', 'Còn nhận', 'Tình trạng'],
        rows: rows.map((r) => [
          String(r.delivery_date).slice(0, 10),
          String(r.cake_count),
          String(r.daily_limit),
          String(r.remaining),
          r.is_full ? 'Đã kín lịch' : 'Còn nhận',
        ]),
      },
      relatedData: { days: rows },
    };
  }

  // Mặc định: tổng hợp đúng các chỉ số mà người dùng có quyền xem
  const summaryRows = [];
  const related = {};

  if (hasPerm(user, 'dashboard.view')) {
    const revRows = await aiQuery('SELECT SUM(net_revenue) AS total_rev, SUM(completed_order_count) AS total_orders FROM v_revenue_monthly');
    const rev = Number(revRows[0]?.total_rev ?? 0);
    summaryRows.push(['Tổng doanh thu (đơn hoàn thành)', formatVnd(rev)]);
    related.totalRevenue = rev;
  }
  if (hasPerm(user, 'orders.view')) {
    const row = await aiQueryOne("SELECT order_count FROM v_order_status_counts WHERE status = 'pending' LIMIT 1");
    const pending = Number(row?.order_count ?? 0);
    summaryRows.push(['Đơn chờ xác nhận', String(pending)]);
    related.pendingOrders = pending;
  }
  if (hasPerm(user, 'products.manage')) {
    const row = await aiQueryOne('SELECT COUNT(DISTINCT product_id) AS cnt FROM v_product_stock');
    const activeProducts = Number(row?.cnt ?? 0);
    summaryRows.push(['Số mẫu bánh đang bán', String(activeProducts)]);
    related.activeProducts = activeProducts;
  }
  if (hasPerm(user, 'customers.manage')) {
    const row = await aiQueryOne('SELECT COUNT(*) AS cnt FROM v_customer_summary');
    const customers = Number(row?.cnt ?? 0);
    summaryRows.push(['Tổng khách hàng', String(customers)]);
    related.totalCustomers = customers;
  }
  if (hasPerm(user, 'inventory.view')) {
    const row = await aiQueryOne('SELECT COUNT(*) AS cnt FROM v_low_stock');
    const lowStock = Number(row?.cnt ?? 0);
    summaryRows.push(['Kích thước sắp hết / hết hàng', String(lowStock)]);
    related.lowStockCount = lowStock;
  }

  if (summaryRows.length === 0) return denyTopic('tổng quan', 'overview_summary');

  return {
    intent: 'overview_summary',
    fallbackReply: 'Dưới đây là tóm tắt nhanh trong phạm vi quyền của bạn. Bạn có thể hỏi cụ thể về doanh thu theo ngày/tháng, sản phẩm bán chạy, đơn hàng hoặc tồn kho.',
    table: { headers: ['Chỉ số', 'Giá trị'], rows: summaryRows },
    relatedData: related,
  };
}

async function ensureAdminSession(rawSessionId, userId) {
  if (rawSessionId !== undefined && rawSessionId !== null && String(rawSessionId).trim() !== '') {
    const sid = parseId('cs', rawSessionId);
    if (sid) {
      const existing = await queryOne(
        'SELECT id, user_id, scope FROM chat_sessions WHERE id = ? AND scope = ? AND user_id = ? LIMIT 1',
        [sid, 'admin', userId],
      );
      if (existing) return existing.id;
    }
  }
  const [res] = await pool.query(
    'INSERT INTO chat_sessions (user_id, scope) VALUES (?, ?)',
    [userId, 'admin'],
  );
  return res.insertId;
}

export async function handleAdminChat(body, user) {
  if (!isPlainObject(body)) {
    throw new HttpError(400, 'INVALID_REQUEST', 'Dữ liệu gửi lên không hợp lệ.');
  }
  // Chấp nhận cả `question` (FE ai-chat.js) lẫn `message` (tài liệu API)
  const rawQuestion = body.question ?? body.message;
  const question = cleanText(rawQuestion);
  assertValid({
    question: requiredText(question, 'câu hỏi', 500),
  });

  const sessionId = await ensureAdminSession(body.sessionId, user.id);

  await pool.query(
    'INSERT INTO chat_messages (session_id, sender, content) VALUES (?, ?, ?)',
    [sessionId, 'user', question],
  );

  // Chặn các câu yêu cầu ghi/xoá DB hoặc lộ mật khẩu/secret
  const blockedMsg = detectSecurityOrMutationBlock(question);
  if (blockedMsg) {
    await pool.query(
      'INSERT INTO chat_messages (session_id, sender, content, metadata_json) VALUES (?, ?, ?, ?)',
      [sessionId, 'assistant', blockedMsg, JSON.stringify({ blocked: true })],
    );
    return {
      sessionId: toApiId('cs', sessionId),
      reply: blockedMsg,
      denied: true,
      intent: 'blocked',
      relatedData: {},
      usedAi: false,
    };
  }

  // Nạp lịch sử lượt trước từ request hoặc DB để hiểu ngữ cảnh hội thoại nhiều lượt
  let history = Array.isArray(body.history) ? body.history.slice(-6) : [];
  if (history.length === 0) {
    const prevRows = await query(
      'SELECT sender, content, metadata_json FROM chat_messages WHERE session_id = ? ORDER BY id DESC LIMIT 6',
      [sessionId],
    );
    history = prevRows.reverse().map((r) => {
      let meta = null;
      try { meta = r.metadata_json ? (typeof r.metadata_json === 'string' ? JSON.parse(r.metadata_json) : r.metadata_json) : null; } catch { meta = null; }
      return { role: r.sender, text: r.content, intent: meta?.intent, month: meta?.month };
    });
  }

  const classified = await classifyIntent(question, history);
  const result = await execIntent(classified, question, user);

  let reply = result.fallbackReply || result.reply || '';
  let usedAi = false;
  let aiStatus = 'ok';
  let aiNotice = null;

  if (!result.denied) {
    const aiRes = await generateGemini({
      systemInstruction: [
        'Bạn là Trợ lý AI Phân tích Kinh doanh của Tiệm Bánh Mây dành cho quản trị viên.',
        'Hãy diễn giải ngắn gọn, chính xác, chuyên nghiệp bằng tiếng Việt dựa HOÀN TOÀN vào SỐ LIỆU THỰC TẾ được cung cấp.',
        'Không tự bịa số liệu, không nhắc tên cột SQL, không lộ thông tin cá nhân nhạy cảm.',
        'Trả về văn bản thuần (2-4 câu súc tích, rõ số tiền VND).',
      ].join('\n'),
      messages: [
        {
          role: 'user',
          text: `Câu hỏi quản trị viên: "${question}"\nSố liệu truy vấn thực tế từ CSDL:\n${JSON.stringify({
            intent: result.intent,
            relatedData: result.relatedData,
            table: result.table,
          })}`,
        },
      ],
      temperature: 0.2,
      maxOutputTokens: 350,
    });
    if (aiRes.ok && aiRes.text) {
      reply = cleanText(aiRes.text);
      usedAi = true;
      aiStatus = 'ok';
    } else {
      aiStatus = aiRes.reason || 'AI_PROVIDER_ERROR';
      aiNotice = aiStatus === 'AI_NOT_CONFIGURED'
        ? 'Đang hiển thị phân tích trực tiếp từ CSDL (chưa cấu hình khoá AI_API_KEY).'
        : 'Nhà cung cấp AI đang tạm bận, đã chuyển sang phân tích trực tiếp từ CSDL.';
    }
  }

  const metadata = {
    intent: result.intent,
    month: result.month || null,
    denied: Boolean(result.denied),
    usedAi,
    aiStatus,
    aiNotice: aiNotice || null,
    table: result.table || null,
    chart: result.chart || null,
    relatedData: result.relatedData || {},
  };

  await pool.query(
    'INSERT INTO chat_messages (session_id, sender, content, metadata_json) VALUES (?, ?, ?, ?)',
    [sessionId, 'assistant', reply, JSON.stringify(metadata)],
  );
  await pool.query('UPDATE chat_sessions SET updated_at = NOW() WHERE id = ?', [sessionId]);

  const response = {
    sessionId: toApiId('cs', sessionId),
    reply,
    intent: result.intent,
    denied: Boolean(result.denied),
    relatedData: result.relatedData || {},
    usedAi,
    aiStatus,
  };
  if (aiNotice) response.aiNotice = aiNotice;
  if (result.table) response.table = result.table;
  if (result.chart) response.chart = result.chart;
  return response;
}
