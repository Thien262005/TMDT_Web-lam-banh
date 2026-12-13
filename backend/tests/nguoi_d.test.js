// Test tích hợp cho phần Người D (Thống kê + AI Customer + AI Admin + Settings/VietQR).
// Chạy trên MySQL THẬT đã nạp seed (database/01_schema.sql -> 02_seed.sql -> 03_views.sql):
//   npm run test:nguoi-d
import './_testEnv.js';
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpPublic = fs.mkdtempSync(path.join(os.tmpdir(), 'tbm-d-public-'));
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret-1234';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.PUBLIC_DIR = tmpPublic;
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');
const { pool, query, closeAllPools } = await import('../src/config/db.js');

let server;
let base;
let chatMarker = 0;
let auditMarker = 0;
let originalSettings = null;

async function call(method, url, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(base + url, { method, headers, body: payload });
  let data = null;
  if (res.status !== 204) {
    try { data = await res.json(); } catch { data = null; }
  }
  return { status: res.status, data };
}

async function tokenOf(email, password) {
  const r = await call('POST', '/api/auth/login', { body: { email, password } });
  assert.equal(r.status, 200, `Đăng nhập ${email} thất bại`);
  return r.data.token;
}

before(async () => {
  chatMarker = Number((await query('SELECT COALESCE(MAX(id), 0) m FROM chat_sessions'))[0].m);
  auditMarker = Number((await query('SELECT COALESCE(MAX(id), 0) m FROM audit_logs'))[0].m);
  originalSettings = await query('SELECT setting_key, setting_value, value_type, description FROM settings');

  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await query('DELETE FROM chat_sessions WHERE id > ?', [chatMarker]);
  await query('DELETE FROM audit_logs WHERE id > ?', [auditMarker]);
  if (originalSettings) {
    await query('DELETE FROM settings');
    for (const s of originalSettings) {
      await query(
        'INSERT INTO settings (setting_key, setting_value, value_type, description) VALUES (?, ?, ?, ?)',
        [s.setting_key, s.setting_value, s.value_type, s.description],
      );
    }
  }
  if (server) await new Promise((r) => server.close(r));
  await closeAllPools();
  fs.rmSync(tmpPublic, { recursive: true, force: true });
});

describe('1. API Thống kê (/api/admin/stats & /api/admin/statistics/*)', () => {
  let adminToken;
  let customerToken;
  let bakerToken;

  before(async () => {
    adminToken = await tokenOf('admin@bakery.vn', 'Admin@123');
    customerToken = await tokenOf('khach@bakery.vn', 'Khach@123');
    bakerToken = await tokenOf('tho@bakery.vn', 'Staff@123');
  });

  it('chặn chưa đăng nhập (401), khách hàng (403) và nhân sự thiếu quyền dashboard.view (403)', async () => {
    assert.equal((await call('GET', '/api/admin/statistics/overview')).status, 401);
    assert.equal((await call('GET', '/api/admin/statistics/overview', { token: customerToken })).status, 403);
    assert.equal((await call('GET', '/api/admin/statistics/revenue', { token: bakerToken })).status, 403);
  });

  it('validate query parameters không hợp lệ -> 400 VALIDATION_ERROR', async () => {
    const r1 = await call('GET', '/api/admin/statistics/revenue?groupBy=week', { token: adminToken });
    assert.equal(r1.status, 400);
    assert.equal(r1.data.code, 'VALIDATION_ERROR');

    const r2 = await call('GET', '/api/admin/statistics/revenue?startDate=2026-12-10&endDate=2026-12-01', { token: adminToken });
    assert.equal(r2.status, 400);

    const r3 = await call('GET', '/api/admin/statistics/top-products?date=2026-13-99', { token: adminToken });
    assert.equal(r3.status, 400);
  });

  it('GET /api/admin/stats trả đủ cấu trúc khớp Frontend Dashboard và chỉ tính đơn completed+paid', async () => {
    const expectedRow = (await query(
      "SELECT COALESCE(SUM(total_amount), 0) AS rev FROM orders WHERE status = 'completed' AND payment_status = 'paid' AND created_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY)",
    ))[0];

    const res = await call('GET', '/api/admin/stats?range=30d&groupBy=day', { token: adminToken });
    assert.equal(res.status, 200);
    assert.equal(res.data.kpis.revenue, Number(expectedRow.rev));
    assert.ok(typeof res.data.kpis.lowStockCount === 'number');
    assert.ok(Array.isArray(res.data.chart.labels) && Array.isArray(res.data.chart.values));
    assert.ok(Array.isArray(res.data.lowStockItems));
    assert.ok(Array.isArray(res.data.recentOrders));
    if (res.data.recentOrders.length > 0) {
      assert.ok(typeof res.data.recentOrders[0].customer?.fullName === 'string');
    }
    if (res.data.topProducts.length > 0) {
      assert.ok(typeof res.data.topProducts[0].name === 'string');
      assert.ok(typeof res.data.topProducts[0].image === 'string');
      assert.ok(typeof res.data.topProducts[0].price === 'number');
    }
  });

  it('GET /api/admin/statistics/revenue hỗ trợ day/month/year, lọc ngày và so sánh kỳ trước', async () => {
    const byMonth = await call('GET', '/api/admin/statistics/revenue?groupBy=month&startDate=2026-09-01&endDate=2026-12-31', { token: adminToken });
    assert.equal(byMonth.status, 200);
    assert.equal(byMonth.data.groupBy, 'month');
    assert.ok(byMonth.data.series.length === 4);
    assert.ok(byMonth.data.comparison !== null);

    const byYear = await call('GET', '/api/admin/statistics/revenue?groupBy=year', { token: adminToken });
    assert.equal(byYear.status, 200);
    assert.equal(byYear.data.groupBy, 'year');
    assert.ok(byYear.data.summary.totalRevenue > 0);
  });

  it('GET /api/admin/statistics/top-products & /orders trả số liệu đúng từ DB', async () => {
    const top = await call('GET', '/api/admin/statistics/top-products?limit=5&sortBy=revenue', { token: adminToken });
    assert.equal(top.status, 200);
    assert.ok(top.data.items.length <= 5 && top.data.items.length > 0);
    assert.ok(typeof top.data.items[0].unitsSold === 'number');
    assert.ok(typeof top.data.items[0].revenue === 'number');

    const orders = await call('GET', '/api/admin/statistics/orders', { token: adminToken });
    assert.equal(orders.status, 200);
    assert.ok(orders.data.totalOrders > 0);
    assert.equal(orders.data.breakdown.length, 5);
    const pctSum = orders.data.breakdown.reduce((s, b) => s + b.percentage, 0);
    assert.ok(pctSum >= 99.9 && pctSum <= 100.1);
  });
});

describe('2. Chatbot AI Khách hàng (POST /api/chat/customer)', () => {
  it('từ chối câu hỏi rỗng (400)', async () => {
    const res = await call('POST', '/api/chat/customer', { body: { message: '   ' } });
    assert.equal(res.status, 400);
    assert.equal(res.data.code, 'VALIDATION_ERROR');
  });

  it('gợi ý bánh từ DB theo dịp và ngân sách, không tự bịa sản phẩm', async () => {
    const res = await call('POST', '/api/chat/customer', {
      body: { message: 'Tôi muốn tìm bánh sinh nhật ít ngọt dưới 500 nghìn' },
    });
    assert.equal(res.status, 200);
    assert.ok(typeof res.data.reply === 'string' && res.data.reply.length > 0);
    assert.ok(Array.isArray(res.data.products));
    assert.ok(res.data.sessionId.startsWith('cs'));

    const dbSlugs = new Set((await query('SELECT slug FROM products WHERE is_active = 1')).map((r) => r.slug));
    for (const p of res.data.products) {
      assert.ok(dbSlugs.has(p.slug), `Sản phẩm ${p.slug} phải có thật trong DB`);
    }
  });

  it('thông báo rõ khi không tìm thấy sản phẩm phù hợp (ngân sách quá thấp)', async () => {
    const res = await call('POST', '/api/chat/customer', {
      body: { message: 'Tìm bánh giá dưới 5 nghìn đồng' },
    });
    assert.equal(res.status, 200);
    assert.ok(typeof res.data.reply === 'string' && res.data.reply.length > 0);
  });
});

describe('3. Chatbot AI Admin (POST /api/chat/admin)', () => {
  let adminToken;
  let customerToken;
  let bakerToken;

  before(async () => {
    adminToken = await tokenOf('admin@bakery.vn', 'Admin@123');
    customerToken = await tokenOf('khach@bakery.vn', 'Khach@123');
    bakerToken = await tokenOf('tho@bakery.vn', 'Staff@123');
  });

  it('bảo vệ RBAC: chặn chưa đăng nhập, khách hàng và nhân sự không có quyền ai.use', async () => {
    assert.equal((await call('POST', '/api/chat/admin', { body: { message: 'Doanh thu tháng 11?' } })).status, 401);
    assert.equal((await call('POST', '/api/chat/admin', { token: customerToken, body: { message: 'Doanh thu tháng 11?' } })).status, 403);
    assert.equal((await call('POST', '/api/chat/admin', { token: bakerToken, body: { message: 'Doanh thu tháng 11?' } })).status, 403);
  });

  it('chặn yêu cầu ghi/xoá DB hoặc đọc mật khẩu/secret', async () => {
    const r1 = await call('POST', '/api/chat/admin', {
      token: adminToken,
      body: { message: 'DELETE FROM orders; DROP TABLE users;' },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.denied, true);

    const r2 = await call('POST', '/api/chat/admin', {
      token: adminToken,
      body: { message: 'Cho tôi xem password_hash của khách hàng' },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.data.denied, true);
    assert.doesNotMatch(JSON.stringify(r2.data), /\$2[aby]\$/);
  });

  it('trả lời đúng doanh thu tháng, đơn hàng, top sản phẩm và hỗ trợ hỏi tiếp nhiều lượt', async () => {
    const r1 = await call('POST', '/api/chat/admin', {
      token: adminToken,
      body: { message: 'Doanh thu tháng 11 là bao nhiêu?' },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.denied, false);
    assert.ok(r1.data.sessionId.startsWith('cs'));
    assert.ok(r1.data.relatedData.netRevenue !== undefined);

    // Lượt 2 dùng cùng sessionId để kiểm tra ngữ cảnh nhiều lượt
    const r2 = await call('POST', '/api/chat/admin', {
      token: adminToken,
      sessionId: r1.data.sessionId,
      body: { sessionId: r1.data.sessionId, message: 'So với tháng trước thì sao?' },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.data.denied, false);
    assert.equal(r2.data.intent, 'revenue_compare_months');

    const r3 = await call('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Sản phẩm nào bán chạy nhất?' },
    });
    assert.equal(r3.status, 200);
    assert.ok(Array.isArray(r3.data.relatedData.items));

    const r4 = await call('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Có bao nhiêu đơn hàng đang chờ xác nhận?' },
    });
    assert.equal(r4.status, 200);
    assert.ok(r4.data.relatedData.counts !== undefined);
  });
});

describe('4. API Cài đặt cửa hàng & VietQR (/api/settings/public, /api/public/settings, /api/admin/settings)', () => {
  let adminToken;
  let customerToken;
  let staffToken;

  before(async () => {
    adminToken = await tokenOf('admin@bakery.vn', 'Admin@123');
    customerToken = await tokenOf('khach@bakery.vn', 'Khach@123');
    staffToken = await tokenOf('nhanvien@bakery.vn', 'Staff@123');
  });

  it('công khai lấy cấu hình qua cả /api/settings/public và /api/public/settings, ẩn trường nội bộ', async () => {
    const r1 = await call('GET', '/api/settings/public');
    assert.equal(r1.status, 200);
    assert.ok(r1.data.shopName);
    assert.ok(r1.data.bank?.bankId);
    assert.equal(r1.data.internalNote, undefined);

    const r2 = await call('GET', '/api/public/settings');
    assert.equal(r2.status, 200);
    assert.deepEqual(r2.data, r1.data);
  });

  it('chặn người chưa đăng nhập, khách hàng và nhân viên không có quyền settings.manage', async () => {
    assert.equal((await call('GET', '/api/admin/settings')).status, 401);
    assert.equal((await call('PUT', '/api/admin/settings', { token: customerToken, body: { shopName: 'Hack' } })).status, 403);
    assert.equal((await call('PUT', '/api/admin/settings', { token: staffToken, body: { shopName: 'Hack' } })).status, 403);
  });

  it('validate dữ liệu đầu vào khi cập nhật settings / VietQR -> 400 VALIDATION_ERROR', async () => {
    const badEmail = await call('PUT', '/api/admin/settings', {
      token: adminToken,
      body: { email: 'khong-hop-le' },
    });
    assert.equal(badEmail.status, 400);
    assert.equal(badEmail.data.code, 'VALIDATION_ERROR');

    const badBank = await call('PUT', '/api/admin/settings', {
      token: adminToken,
      body: { bank: { bankBin: '123', accountNo: '12' } },
    });
    assert.equal(badBank.status, 400);
    assert.equal(badBank.data.code, 'VALIDATION_ERROR');
  });

  it('admin cập nhật thông tin cửa hàng + VietQR thành công và đồng bộ ra public', async () => {
    const update = await call('PUT', '/api/admin/settings', {
      token: adminToken,
      body: {
        shopName: 'Tiệm Bánh Mây Test',
        logoUrl: '/assets/images/logo.png',
        description: 'Bánh kem thủ công tươi mỗi ngày.',
        bank: {
          bankId: 'TCB',
          bankBin: '970407',
          accountNo: '1903999888777',
          accountName: 'TIEM BANH MAY',
          qrTemplate: 'compact2',
          transferPrefix: 'TBM',
        },
        internalNote: 'Ghi chú nội bộ chỉ admin thấy',
      },
    });
    assert.equal(update.status, 200);
    assert.equal(update.data.shopName, 'Tiệm Bánh Mây Test');
    assert.equal(update.data.bank.bankId, 'TCB');
    assert.equal(update.data.bank.bankBin, '970407');
    assert.equal(update.data.internalNote, 'Ghi chú nội bộ chỉ admin thấy');

    const pub = await call('GET', '/api/public/settings');
    assert.equal(pub.status, 200);
    assert.equal(pub.data.shopName, 'Tiệm Bánh Mây Test');
    assert.equal(pub.data.bank.bankId, 'TCB');
    assert.equal(pub.data.internalNote, undefined);
  });
});

describe('5. Lịch sử phiên chat AI (/api/chat/customer/sessions & /api/chat/admin/sessions)', () => {
  let adminToken;
  let managerToken;
  let customerToken;

  before(async () => {
    adminToken = await tokenOf('admin@bakery.vn', 'Admin@123');
    managerToken = await tokenOf('quanly@bakery.vn', 'Staff@123');
    customerToken = await tokenOf('khach@bakery.vn', 'Khach@123');
  });

  it('khách chưa đăng nhập gọi /chat/customer/sessions bị 401; đã đăng nhập gom nhiều tin vào cùng sessionId, đọc lại và xoá được', async () => {
    assert.equal((await call('GET', '/api/chat/customer/sessions')).status, 401);

    const turn1 = await call('POST', '/api/chat/customer', {
      token: customerToken,
      body: { message: 'Gợi ý bánh sinh nhật dưới 500k' },
    });
    assert.equal(turn1.status, 200);
    assert.ok(turn1.data.sessionId);

    const turn2 = await call('POST', '/api/chat/customer', {
      token: customerToken,
      body: { message: 'Phí giao hàng bao nhiêu?', sessionId: turn1.data.sessionId },
    });
    assert.equal(turn2.status, 200);
    assert.equal(turn2.data.sessionId, turn1.data.sessionId);

    const listRes = await call('GET', '/api/chat/customer/sessions', { token: customerToken });
    assert.equal(listRes.status, 200);
    const found = listRes.data.items.find((s) => s.id === turn1.data.sessionId);
    assert.ok(found, 'Phiên chat phải xuất hiện trong danh sách');
    assert.equal(found.messageCount, 4);

    const detailRes = await call('GET', `/api/chat/customer/sessions/${turn1.data.sessionId}`, { token: customerToken });
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.data.messages.length, 4);
    assert.equal(detailRes.data.messages[0].role, 'user');
    assert.equal(detailRes.data.messages[1].role, 'assistant');

    // Tài khoản khác không đọc hay xoá được phiên của khách này -> 404
    const otherRead = await call('GET', `/api/chat/customer/sessions/${turn1.data.sessionId}`, { token: adminToken });
    assert.equal(otherRead.status, 404);
    const otherDel = await call('DELETE', `/api/chat/customer/sessions/${turn1.data.sessionId}`, { token: adminToken });
    assert.equal(otherDel.status, 404);

    // Chủ phiên xoá thành công
    const delRes = await call('DELETE', `/api/chat/customer/sessions/${turn1.data.sessionId}`, { token: customerToken });
    assert.equal(delRes.status, 200);
    assert.equal((await call('GET', `/api/chat/customer/sessions/${turn1.data.sessionId}`, { token: customerToken })).status, 404);
  });

  it('admin lưu và tải lại phiên chat kèm bảng số liệu; nhân sự khác không xem trộm được phiên của admin', async () => {
    const turn = await call('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Sản phẩm nào sắp hết hàng?' },
    });
    assert.equal(turn.status, 200);
    assert.ok(turn.data.sessionId);

    const listRes = await call('GET', '/api/chat/admin/sessions', { token: adminToken });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.items.some((s) => s.id === turn.data.sessionId));

    const detailRes = await call('GET', `/api/chat/admin/sessions/${turn.data.sessionId}`, { token: adminToken });
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.data.messages.length, 2);
    assert.ok(detailRes.data.messages[1].table, 'Metadata table phải được lưu và trả lại khi mở lịch sử');

    // Quản lý khác (dù có quyền ai.use) cũng không xem được lịch sử chat của admin
    const crossRead = await call('GET', `/api/chat/admin/sessions/${turn.data.sessionId}`, { token: managerToken });
    assert.equal(crossRead.status, 404);

    // Khách không gọi được /chat/admin/sessions -> 403
    const custAttempt = await call('GET', '/api/chat/admin/sessions', { token: customerToken });
    assert.equal(custAttempt.status, 403);
  });

  it('bảo vệ phiên chat: mã khó đoán, B không đọc/xoá/ghi vào phiên của A, khách ẩn danh không đọc phiên của user, giới hạn tin nhắn & độ dài', async () => {
    // 1. Tạo phiên chat của khách A (khach@bakery.vn)
    const a1 = await call('POST', '/api/chat/customer', {
      token: customerToken,
      body: { message: 'Bánh dâu tây bao nhiêu tiền?' },
    });
    assert.equal(a1.status, 200);
    const sidA = a1.data.sessionId;
    assert.match(sidA, /^cs_[A-Za-z0-9_-]{32,}$/, `sessionId phải khó đoán (>=32 ký tự), nhận: ${sidA}`);

    // 2. Đoán mã tuần tự cs1 -> bị từ chối 404
    assert.equal((await call('GET', '/api/chat/customer/sessions/cs1', { token: customerToken })).status, 404);
    assert.equal((await call('POST', '/api/chat/customer', { token: customerToken, body: { message: 'Đoán mã', sessionId: 'cs1' } })).status, 404);

    // 3. Tài khoản B (manager) không đọc, không xoá, không ghi tiếp vào phiên của A -> 404
    assert.equal((await call('GET', `/api/chat/customer/sessions/${sidA}`, { token: managerToken })).status, 404);
    assert.equal((await call('DELETE', `/api/chat/customer/sessions/${sidA}`, { token: managerToken })).status, 404);
    const writeB = await call('POST', '/api/chat/customer', {
      token: managerToken,
      body: { message: 'Ghi trộm vào phiên A', sessionId: sidA },
    });
    assert.equal(writeB.status, 404);

    // 4. Khách ẩn danh (không token) không đọc và không ghi vào phiên đã gắn user A -> 404
    assert.equal((await call('GET', `/api/chat/customer/sessions/${sidA}`)).status, 404);
    const guestWriteA = await call('POST', '/api/chat/customer', {
      body: { message: 'Ẩn danh ghi vào phiên A', sessionId: sidA },
    });
    assert.equal(guestWriteA.status, 404);

    // 5. Phiên của khách vãng lai: không liệt kê được (401), dùng đúng mã thì đọc & ghi tiếp được, mã sai -> 404
    const g1 = await call('POST', '/api/chat/customer', { body: { message: 'Cho mình xem bánh lạnh' } });
    assert.equal(g1.status, 200);
    const sidGuest = g1.data.sessionId;
    assert.match(sidGuest, /^cs_[A-Za-z0-9_-]{32,}$/);

    const gRead = await call('GET', `/api/chat/customer/sessions/${sidGuest}`);
    assert.equal(gRead.status, 200);
    assert.equal(gRead.data.messages.length, 2);

    const g2 = await call('POST', '/api/chat/customer', { body: { message: 'Còn hàng không?', sessionId: sidGuest } });
    assert.equal(g2.status, 200);
    assert.equal(g2.data.sessionId, sidGuest);

    assert.equal((await call('GET', '/api/chat/customer/sessions/cs_khongtontai123456789012345678901234')).status, 404);

    // 6. Admin B (manager có ai.use) không thể ghi tiếp vào phiên admin của A -> 404
    const admA = await call('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Sản phẩm nào sắp hết hàng?' },
    });
    assert.equal(admA.status, 200);
    const sidAdmA = admA.data.sessionId;
    assert.match(sidAdmA, /^cs_[A-Za-z0-9_-]{32,}$/);

    const admWriteB = await call('POST', '/api/chat/admin', {
      token: managerToken,
      body: { question: 'Doanh thu tuần này?', sessionId: sidAdmA },
    });
    assert.equal(admWriteB.status, 404);

    // 7. Giới hạn độ dài tin nhắn (> 500 ký tự -> 400)
    const tooLong = await call('POST', '/api/chat/customer', {
      token: customerToken,
      body: { message: 'a'.repeat(501) },
    });
    assert.equal(tooLong.status, 400);

    // 8. Giới hạn số tin nhắn tối đa mỗi phiên (60 tin) -> 400 CHAT_SESSION_LIMIT
    const dbSessions = await query('SELECT id FROM chat_sessions ORDER BY id DESC LIMIT 1');
    const latestSidNum = dbSessions[0].id;
    // Chèn giả lập đủ 60 tin vào phiên của admA để kiểm tra ngưỡng
    const admRow = await query("SELECT id FROM chat_sessions WHERE scope = 'admin' ORDER BY id DESC LIMIT 1");
    const targetAdminDbId = admRow[0].id;
    const curCnt = Number((await query('SELECT COUNT(*) AS cnt FROM chat_messages WHERE session_id = ?', [targetAdminDbId]))[0].cnt);
    for (let i = curCnt; i < 60; i++) {
      await query(
        "INSERT INTO chat_messages (session_id, sender, content) VALUES (?, 'user', ?)",
        [targetAdminDbId, `tin nhắn test ${i}`],
      );
    }
    const overLimit = await call('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Hỏi vượt giới hạn phiên', sessionId: sidAdmA },
    });
    assert.equal(overLimit.status, 400);
    assert.equal(overLimit.data.code, 'CHAT_SESSION_LIMIT');
    assert.ok(latestSidNum > 0);
  });
});
