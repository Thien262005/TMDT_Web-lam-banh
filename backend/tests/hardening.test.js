// hardening.test.js – kiểm thử hồi quy cho các bản vá backend M10..M13, M15, M17
import { setMockGeminiHandler } from './_testEnv.js';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { env } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { pool, closeAllPools } from '../src/config/db.js';
import { deleteUploadFile } from '../src/utils/images.js';
import { generateGemini } from '../src/services/aiService.js';

let server;
let baseUrl;
let adminToken;

// 1x1 PNG hợp lệ (Base64)
const TINY_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';

async function req(method, path, { body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  const login = await req('POST', '/api/auth/login', {
    body: { email: 'admin@bakery.vn', password: 'Admin@123' },
  });
  assert.equal(login.status, 200);
  adminToken = login.data.token;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await closeAllPools();
});

describe('Test Isolation – Không đọc backend/.env thật và chặn gọi mạng ngoài', () => {
  it('env.ai.apiKey luôn rỗng ở chế độ test và mọi gọi mạng ngoài đều bị chặn hoặc giả lập', async () => {
    assert.equal(env.nodeEnv, 'test');
    assert.equal(env.ai.apiKey, '');
    await assert.rejects(
      () => fetch('https://example.com/should-be-blocked'),
      /TEST_NETWORK_BLOCKED/,
    );

    // Giả lập Gemini trả JSON hợp lệ trong bộ nhớ (không gọi ra mạng thật)
    const prevKey = env.ai.apiKey;
    env.ai.apiKey = 'mock-key-in-memory-only';
    setMockGeminiHandler(async () => new Response(JSON.stringify({
      candidates: [{
        content: {
          parts: [
            { thought: true, text: 'Suy luận nội bộ không được ghép vào JSON' },
            { text: '{"reply":"Phản hồi giả lập","productIds":[],"actions":[]}' },
          ],
        },
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    try {
      const res = await generateGemini({
        messages: [{ role: 'user', text: 'Xin chào' }],
        expectJson: true,
      });
      assert.equal(res.ok, true);
      assert.equal(res.json.reply, 'Phản hồi giả lập');
    } finally {
      setMockGeminiHandler(null);
      env.ai.apiKey = prevKey;
    }
  });
});

describe('M10 – Banner validation, safe image storage, audit_logs', () => {
  it('từ chối banner thiếu tiêu đề, tiêu đề quá dài, link javascript: và đường dẫn ảnh xấu', async () => {
    const r1 = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: '   ', subtitle: 'test', link: '/banh-kem' },
    });
    assert.equal(r1.status, 400);

    const r2 = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: 'A'.repeat(160), link: '/banh-kem' },
    });
    assert.equal(r2.status, 400);

    const r3 = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: 'Banner XSS', link: 'javascript:alert(1)' },
    });
    assert.equal(r3.status, 400);

    const r4 = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: 'Banner ảnh xấu', link: '/banh-kem', image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
    });
    assert.equal(r4.status, 400);
  });

  it('lưu ảnh data URL an toàn qua resolveImageInput và ghi audit_logs cho create/update/delete', async () => {
    const created = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: {
        title: 'Banner kiểm thử M10',
        subtitle: 'Ưu đãi cuối tuần',
        link: '/banh-kem',
        order: 9,
        image: TINY_PNG_DATA_URL,
        isActive: true,
      },
    });
    assert.equal(created.status, 201);
    assert.match(created.data.image, /^\/uploads\/[a-f0-9]{32}\.png$/);
    const savedImgUrl = created.data.image;

    try {
      const updated = await req('PUT', `/api/admin/banners/${created.data.id}`, {
        token: adminToken,
        body: {
          title: 'Banner kiểm thử M10 đã sửa',
          subtitle: 'Cập nhật mới',
          link: '/thiet-ke-banh',
          order: 10,
          image: savedImgUrl,
          isActive: false,
        },
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.data.title, 'Banner kiểm thử M10 đã sửa');

      const deleted = await req('DELETE', `/api/admin/banners/${created.data.id}`, {
        token: adminToken,
      });
      assert.equal(deleted.status, 204);

      const [logs] = await pool.query(
        `SELECT action, target_id FROM audit_logs
         WHERE target_type = 'banner' AND target_id = ?
         ORDER BY id ASC`,
        [created.data.id],
      );
      const actions = logs.map((l) => l.action);
      assert.ok(actions.includes('banner.create'), 'Thiếu audit banner.create');
      assert.ok(actions.includes('banner.update'), 'Thiếu audit banner.update');
      assert.ok(actions.includes('banner.delete'), 'Thiếu audit banner.delete');
    } finally {
      await deleteUploadFile(savedImgUrl);
    }
  });
});

describe('M11 – Coupon validation, audit_logs, consistent usedCount', () => {
  it('trả 400 (không 500) khi thiếu code, sai loại, percent > 100, fixed <= 0 hoặc startsAt > expiresAt', async () => {
    const rMissing = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { description: 'Thiếu code', type: 'percent', value: 10 },
    });
    assert.equal(rMissing.status, 400);

    const rBadCode = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'a!', description: 'Code ngắn/ký tự xấu', type: 'percent', value: 10, startsAt: '2026-01-01', expiresAt: '2026-12-31' },
    });
    assert.equal(rBadCode.status, 400);

    const rBadPercent = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'PCT999', description: 'Quá 100%', type: 'percent', value: 150, startsAt: '2026-01-01', expiresAt: '2026-12-31' },
    });
    assert.equal(rBadPercent.status, 400);

    const rBadFixed = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'FIX0', description: 'Giảm 0đ', type: 'fixed', value: 0, startsAt: '2026-01-01', expiresAt: '2026-12-31' },
    });
    assert.equal(rBadFixed.status, 400);

    const rBadDate = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'DATEBAD', description: 'Ngày ngược', type: 'percent', value: 10, startsAt: '2026-12-31', expiresAt: '2026-01-01' },
    });
    assert.equal(rBadDate.status, 400);

    const rBadMin = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'MINNEG', description: 'Âm minOrder', type: 'fixed', value: 10000, minOrder: -5000, startsAt: '2026-01-01', expiresAt: '2026-12-31' },
    });
    assert.equal(rBadMin.status, 400);
  });

  it('tạo/sửa/xoá mã giảm giá hợp lệ, chặn trùng 409, trả usedCount và ghi audit_logs', async () => {
    const created = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: {
        code: 'm11test20',
        description: 'Giảm 20% thử nghiệm M11',
        type: 'percent',
        value: 20,
        maxDiscount: 50000,
        minOrder: 100000,
        usageLimit: 50,
        startsAt: '2026-01-01',
        expiresAt: '2027-12-31',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.code, 'M11TEST20');
    assert.equal(created.data.usedCount, 0);

    // Trùng code -> 409
    const dup = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: {
        code: 'M11TEST20',
        description: 'Trùng',
        type: 'percent',
        value: 10,
        startsAt: '2026-01-01',
        expiresAt: '2027-12-31',
      },
    });
    assert.equal(dup.status, 409);

    const updated = await req('PUT', `/api/admin/coupons/${created.data.id}`, {
      token: adminToken,
      body: { value: 25, maxDiscount: 60000 },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.value, 25);
    assert.equal(updated.data.usedCount, 0);

    const deleted = await req('DELETE', `/api/admin/coupons/${created.data.id}`, {
      token: adminToken,
    });
    assert.equal(deleted.status, 204);

    const [logs] = await pool.query(
      `SELECT action FROM audit_logs WHERE target_type = 'coupon' AND target_id = ?`,
      [created.data.id],
    );
    const actions = logs.map((l) => l.action);
    assert.ok(actions.includes('coupon.create'));
    assert.ok(actions.includes('coupon.update'));
    assert.ok(actions.includes('coupon.delete'));
  });
});

describe('M12 – Inventory real IDs & shared check-cart summing duplicate variants', () => {
  it('GET /api/admin/inventory/logs trả id thật của bản ghi (không trùng inv1/inv2 giữa các trang)', async () => {
    const p1 = await req('GET', '/api/admin/inventory/logs?page=1&pageSize=2', { token: adminToken });
    const p2 = await req('GET', '/api/admin/inventory/logs?page=2&pageSize=2', { token: adminToken });
    assert.equal(p1.status, 200);
    assert.equal(p2.status, 200);
    assert.ok(p1.data.items.length >= 2);
    assert.ok(p2.data.items.length >= 1);

    const ids1 = new Set(p1.data.items.map((x) => x.id));
    for (const item of p2.data.items) {
      assert.ok(!ids1.has(item.id), `Trùng id ${item.id} giữa trang 1 và trang 2 (đang dùng idx+1)`);
    }

    const [topRows] = await pool.query('SELECT id FROM inventory_movements ORDER BY created_at DESC, id DESC LIMIT 2');
    assert.equal(p1.data.items[0].id, `inv${topRows[0].id}`);
    assert.equal(p1.data.items[1].id, `inv${topRows[1].id}`);
  });

  it('POST /api/inventory/check-cart và /api/cart/inventory-check cộng dồn số lượng cùng biến thể', async () => {
    const inv = await req('GET', '/api/admin/inventory?status=in_stock', { token: adminToken });
    assert.equal(inv.status, 200);
    const target = inv.data.items.find((x) => x.stock >= 2);
    assert.ok(target, 'Cần ít nhất 1 biến thể còn hàng >= 2 trong seed');

    const totalReq = target.stock + 1;
    const q1 = Math.floor(totalReq / 2);
    const q2 = totalReq - q1;
    assert.ok(q1 <= target.stock && q2 <= target.stock);

    const items = [
      { productId: target.productId, sizeId: target.sizeId, quantity: q1, key: 'line_a' },
      { productId: target.productId, sizeId: target.sizeId, quantity: q2, key: 'line_b' },
    ];

    const r1 = await req('POST', '/api/inventory/check-cart', { body: { items } });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.ok, false, '/inventory/check-cart phải phát hiện thiếu tồn khi cộng dồn 2 dòng');
    assert.equal(r1.data.shortages.length, 1);
    assert.equal(r1.data.shortages[0].requested, totalReq);
    assert.equal(r1.data.shortages[0].available, target.stock);

    const r2 = await req('POST', '/api/cart/inventory-check', { body: { items } });
    assert.equal(r2.status, 200);
    assert.equal(r2.data.ok, false, '/cart/inventory-check phải dùng chung hàm và cộng dồn');
    assert.equal(r2.data.shortages[0].requested, totalReq);
    assert.ok(Array.isArray(r1.data.variants) && r1.data.variants.length === 1, 'check-cart phải trả danh sách variants theo dõi tồn');
    assert.equal(r1.data.variants[0].available, target.stock);

    // Khi requested <= stock, shortages rỗng nhưng variants vẫn trả tồn thực để FE vô hiệu nút +
    const rOk = await req('POST', '/api/inventory/check-cart', {
      body: { items: [{ productId: target.productId, sizeId: target.sizeId, quantity: target.stock, key: 'line_ok' }] },
    });
    assert.equal(rOk.status, 200);
    assert.equal(rOk.data.ok, true);
    assert.equal(rOk.data.shortages.length, 0);
    assert.equal(rOk.data.variants.length, 1);
    assert.equal(rOk.data.variants[0].available, target.stock);
  });
});

describe('M13 – AI Admin enforces ai_readonly pool & clear error/fallback code', () => {
  it('mọi truy vấn phân tích trong adminChatService chạy qua aiPool (kể cả tồn kho theo tên bánh, mã giảm giá, tổng quan)', async () => {
    // Kiểm tra tĩnh: execIntent không gọi query()/queryOne() trên pool ghi
    const fs = await import('node:fs/promises');
    const src = await fs.readFile(new URL('../src/services/adminChatService.js', import.meta.url), 'utf8');
    const execStart = src.indexOf('async function execIntent');
    const execEnd = src.indexOf('async function ensureAdminSession');
    assert.ok(execStart > 0 && execEnd > execStart);
    const execBody = src.slice(execStart, execEnd);
    assert.ok(!/\bquery(?:One)?\s*\(/.test(execBody), 'execIntent không được gọi query()/queryOne() trên write pool');

    // Gọi thật 3 intent từng dùng write pool (qua ai_readonly đã cấu hình trong test)
    const rStock = await req('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Tồn kho croissant còn bao nhiêu?' },
    });
    assert.equal(rStock.status, 200);
    assert.equal(rStock.data.denied, false);
    assert.equal(rStock.data.aiStatus, 'AI_NOT_CONFIGURED');
    assert.ok(rStock.data.table && rStock.data.table.rows.length > 0);

    const rCoupon = await req('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Hiệu quả mã giảm giá' },
    });
    assert.equal(rCoupon.status, 200);
    assert.equal(rCoupon.data.denied, false);
    assert.ok(rCoupon.data.relatedData.totalCount > 0);

    const rOverview = await req('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Tóm tắt tình hình cửa hàng' },
    });
    assert.equal(rOverview.status, 200);
    assert.equal(rOverview.data.denied, false);
    assert.ok(rOverview.data.relatedData.activeProducts > 0);
  });

  it('db.js không âm thầm fallback về pool ghi: production thiếu AI_DB_USER ném 503 AI_READONLY_NOT_CONFIGURED', async () => {
    const dbMod = await import('../src/config/db.js');
    assert.equal(typeof dbMod.assertAiPoolReady, 'function', 'Thiếu hàm assertAiPoolReady trong config/db.js');
    assert.throws(
      () => dbMod.assertAiPoolReady({ isProd: true, hasAiUser: false }),
      (err) => err && err.status === 503 && err.code === 'AI_READONLY_NOT_CONFIGURED',
    );
  });
});

describe('M15 – Dynamic SEO /robots.txt & /sitemap.xml from SITE_URL', () => {
  it('GET /robots.txt chặn đủ các đường dẫn riêng tư và gắn Sitemap theo SITE_URL', async () => {
    const prevSiteUrl = process.env.SITE_URL;
    process.env.SITE_URL = 'https://tiembanhmay.example.vn/';
    try {
      const res = await fetch(baseUrl + '/robots.txt');
      assert.equal(res.status, 200);
      const text = await res.text();
      for (const p of ['/admin', '/api', '/tai-khoan', '/gio-hang', '/thanh-toan', '/don-hang', '/dang-nhap', '/dang-ky', '/quen-mat-khau']) {
        assert.ok(text.includes(`Disallow: ${p}`), `robots.txt thiếu Disallow: ${p}`);
      }
      assert.ok(text.includes('Sitemap: https://tiembanhmay.example.vn/sitemap.xml'));
    } finally {
      if (prevSiteUrl === undefined) delete process.env.SITE_URL;
      else process.env.SITE_URL = prevSiteUrl;
    }
  });

  it('GET /sitemap.xml sinh XML động từ DB danh mục và sản phẩm đang bán theo SITE_URL', async () => {
    const prevSiteUrl = process.env.SITE_URL;
    process.env.SITE_URL = 'https://tiembanhmay.example.vn';
    try {
      const res = await fetch(baseUrl + '/sitemap.xml');
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') || '', /xml/i);
      const xml = await res.text();
      assert.ok(xml.startsWith('<?xml version="1.0"'));
      assert.ok(xml.includes('<loc>https://tiembanhmay.example.vn/</loc>'));
      assert.ok(xml.includes('<loc>https://tiembanhmay.example.vn/thiet-ke-banh</loc>'));
      assert.ok(xml.includes('<loc>https://tiembanhmay.example.vn/banh-kem/banh-sinh-nhat</loc>'));
      assert.ok(xml.includes('<loc>https://tiembanhmay.example.vn/san-pham/banh-kem-dau-tay-tuoi</loc>'));
    } finally {
      if (prevSiteUrl === undefined) delete process.env.SITE_URL;
      else process.env.SITE_URL = prevSiteUrl;
    }
  });
});

describe('M17 – Production guards, /health, Helmet CSP & cache headers', () => {
  it('GET /health trả 200 ok và Helmet bật CSP cho phép Google Fonts + ảnh VietQR', async () => {
    const res = await fetch(baseUrl + '/health');
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);

    const csp = res.headers.get('content-security-policy') || '';
    assert.ok(csp.includes('https://fonts.googleapis.com'), 'CSP phải cho phép Google Fonts CSS');
    assert.ok(csp.includes('https://fonts.gstatic.com'), 'CSP phải cho phép Google Fonts font files');
    assert.ok(csp.includes('https://img.vietqr.io'), 'CSP phải cho phép ảnh VietQR');
  });

  it('checkProductionEnv chặn JWT yếu, PAYMENT_SANDBOX=true, EXPOSE_RESET_CODE=true khi NODE_ENV=production', async () => {
    const { checkProductionEnv, checkSeedPasswordsInDb } = await import('../src/config/prodGuards.js');

    const bad = checkProductionEnv({
      NODE_ENV: 'production',
      JWT_SECRET: 'secret_change_me_12345678901234567890',
      PAYMENT_SANDBOX: 'true',
      EXPOSE_RESET_CODE: 'true',
    });
    assert.equal(bad.ok, false);
    assert.ok(bad.errors.length >= 3);

    const good = checkProductionEnv({
      NODE_ENV: 'production',
      JWT_SECRET: '9f8e7d6c5b4a39281716f5e4d3c2b1a09876543210fedcba9876543210abcdef',
      PAYMENT_SANDBOX: 'false',
      EXPOSE_RESET_CODE: 'false',
    });
    assert.equal(good.ok, true);

    // DB seed hiện đang dùng mật khẩu mẫu -> checkSeedPasswordsInDb phải phát hiện được
    const weakAccounts = await checkSeedPasswordsInDb(pool);
    assert.ok(weakAccounts.some((x) => x.includes('admin@bakery.vn')), 'Phải phát hiện admin@bakery.vn dùng mật khẩu seed');
  });
});

describe('Timezone +07:00 – Nhất quán giờ Việt Nam ở biên nửa đêm giữa DB và Backend', () => {
  it('toVnDateString, toVnDateTimeString, getVnYearMonth và parseVnDateTime xử lý đúng biên nửa đêm +07:00 (độc lập múi giờ host)', async () => {
    const {
      toVnDateString,
      toVnDateTimeString,
      getVnYearMonth,
      parseVnDateTime,
    } = await import('../src/utils/time.js');

    // 17:30 UTC ngày 13/12 = 00:30 (+07:00) ngày 14/12
    const justAfterMidnightVn = new Date('2026-12-13T17:30:00.000Z');
    assert.equal(toVnDateString(justAfterMidnightVn), '2026-12-14');
    assert.equal(toVnDateTimeString(justAfterMidnightVn), '2026-12-14 00:30:00');

    // 17:15 UTC ngày 31/12/2026 = 00:15 (+07:00) ngày 01/01/2027 (vượt biên tháng + năm)
    const newYearMidnightVn = new Date('2026-12-31T17:15:00.000Z');
    assert.equal(toVnDateString(newYearMidnightVn), '2027-01-01');
    const ym = getVnYearMonth(newYearMidnightVn);
    assert.equal(ym.year, 2027);
    assert.equal(ym.month, 1);
    assert.equal(ym.ym, '2027-01');

    // 08:00 (+07:00) ngày 14/12 = 01:00 UTC ngày 14/12
    const deliveryMorning = parseVnDateTime('2026-12-14', '08', '00', '00');
    assert.equal(deliveryMorning.toISOString(), '2026-12-14T01:00:00.000Z');
  });

  it('cả pool ghi và aiPool chỉ đọc đều đặt session time_zone = +07:00 và CURDATE() khớp toVnDateString()', async () => {
    const { toVnDateString } = await import('../src/utils/time.js');
    const { aiQueryOne } = await import('../src/config/db.js');

    const [writeRows] = await pool.query('SELECT @@session.time_zone AS tz, DATE_FORMAT(CURDATE(), "%Y-%m-%d") AS today');
    assert.equal(writeRows[0].tz, '+07:00');
    assert.equal(writeRows[0].today, toVnDateString(new Date()));

    const aiRow = await aiQueryOne('SELECT @@session.time_zone AS tz');
    assert.equal(aiRow.tz, '+07:00');
  });

  it('priceAndValidateCustomCake kiểm tra thời gian đặt trước theo đúng giờ +07:00 tại biên nửa đêm', async () => {
    const { priceAndValidateCustomCake } = await import('../src/services/customCakeService.js');
    const baseSelection = {
      sizeId: '16cm-1',
      spongeId: 'vani',
      creamId: 'whipping',
      colorId: 'kem-sua',
      fillingId: 'none',
      toppingIds: [],
      deliveryDate: '2026-12-14',
      deliverySlot: '08:00 – 10:00',
    };

    // 00:30 (+07:00) ngày 14/12 -> giao 08:00 (+07:00) ngày 14/12 (cách 7.5 giờ >= 4 giờ) -> HỢP LỆ
    const okRes = await priceAndValidateCustomCake(baseSelection, {
      minLeadHoursBase: 4,
      nowMs: new Date('2026-12-13T17:30:00.000Z').getTime(),
    });
    assert.ok(okRes.unitPrice > 0);

    // 05:30 (+07:00) ngày 14/12 -> giao 08:00 (+07:00) ngày 14/12 (chỉ cách 2.5 giờ < 4 giờ) -> BỊ CHẶN
    await assert.rejects(
      () => priceAndValidateCustomCake(baseSelection, {
        minLeadHoursBase: 4,
        nowMs: new Date('2026-12-13T22:30:00.000Z').getTime(),
      }),
      (err) => err && err.code === 'LEAD_TIME_TOO_SHORT',
    );
  });
});
