// e2e.flow.test.js – kiểm thử tích hợp end-to-end đầy đủ trên CSDL MySQL/MariaDB thật (tiem_banh_may_e2e).
// Tự tạo DB riêng `tiem_banh_may_e2e`, nạp 01_schema -> 02_seed -> 03_views, chạy toàn bộ luồng HTTP, rồi tự xoá DB khi kết thúc.
// KHÔNG đụng tới DB chính `tiem_banh_may`. Không cần thêm thư viện ngoài.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..');
const dbDir = path.join(repoRoot, 'database');

dotenv.config({ path: path.join(repoRoot, 'backend', '.env'), quiet: true });

const E2E_DB = 'tiem_banh_may_e2e';
process.env.NODE_ENV = 'test';
process.env.DB_NAME = E2E_DB;
process.env.JWT_SECRET = process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32
  ? process.env.JWT_SECRET
  : 'e2e_test_jwt_secret_key_must_be_at_least_32_characters_long_2026';
process.env.PAYMENT_SANDBOX = 'true';
process.env.SEPAY_WEBHOOK_SECRET = 'e2e_sepay_webhook_secret_2026';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.AI_API_KEY = '';
process.env.GEMINI_API_KEY = '';

const dbHost = process.env.DB_HOST || '127.0.0.1';
const dbPort = Number.parseInt(process.env.DB_PORT || '3306', 10);
const dbUser = process.env.DB_USER || 'root';
const dbPassword = process.env.DB_PASSWORD || '';

let server;
let baseUrl;
let pool;
let closeAllPools;
let deleteUploadFile;
const uploadedFiles = [];

const TINY_PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=',
  'base64',
);

async function bootstrapE2eDatabase() {
  const adminConn = await mysql.createConnection({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
    multipleStatements: true,
    charset: 'utf8mb4',
  });
  try {
    await adminConn.query(`DROP DATABASE IF EXISTS \`${E2E_DB}\``);
    await adminConn.query(`CREATE DATABASE \`${E2E_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

    for (const file of ['01_schema.sql', '02_seed.sql', '03_views.sql']) {
      let sql = await fs.readFile(path.join(dbDir, file), 'utf8');
      sql = sql.replaceAll('tiem_banh_may', E2E_DB);
      await adminConn.query(sql);
    }

    process.env.AI_DB_USER = 'ai_readonly';
    process.env.AI_DB_PASSWORD = 'CHANGE_ME_STRONG_PASSWORD_2026!';
  } finally {
    await adminConn.end();
  }
}

async function dropE2eDatabase() {
  const adminConn = await mysql.createConnection({
    host: dbHost,
    port: dbPort,
    user: dbUser,
    password: dbPassword,
  });
  try {
    await adminConn.query(`DROP DATABASE IF EXISTS \`${E2E_DB}\``);
  } finally {
    await adminConn.end();
  }
}

async function req(method, urlPath, { body, token, rawBody, headers: extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (rawBody !== undefined) {
    payload = rawBody;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(baseUrl + urlPath, { method, headers, body: payload });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

async function loginAs(email, password) {
  const r = await req('POST', '/api/auth/login', { body: { email, password } });
  assert.equal(r.status, 200, `Đăng nhập ${email} thất bại: ${JSON.stringify(r.data)}`);
  return r.data.token;
}

function futureDate(daysAhead = 5) {
  const d = new Date(Date.now() + daysAhead * 86400 * 1000);
  return d.toISOString().slice(0, 10);
}

before(async () => {
  await bootstrapE2eDatabase();
  const [{ createApp }, dbMod, imgMod] = await Promise.all([
    import('../src/app.js'),
    import('../src/config/db.js'),
    import('../src/utils/images.js'),
  ]);
  pool = dbMod.pool;
  closeAllPools = dbMod.closeAllPools;
  deleteUploadFile = imgMod.deleteUploadFile;

  const app = createApp();
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  for (const url of uploadedFiles) {
    try { await deleteUploadFile(url); } catch { /* bỏ qua */ }
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  if (closeAllPools) await closeAllPools();
  await dropE2eDatabase();
});

describe('E2E – Luồng Khách hàng đầy đủ', () => {
  it('đăng ký -> đăng nhập -> xem sản phẩm -> đặt đơn kèm mã giảm giá -> thanh toán sandbox -> xem đơn -> huỷ đơn hoàn tồn -> tra cứu vãng lai', async () => {
    // 1. Đăng ký khách mới
    const reg = await req('POST', '/api/auth/register', {
      body: {
        fullName: 'Nguyễn Minh E2E',
        email: 'e2e.khach@example.vn',
        phone: '0912345679',
        password: 'Password123',
      },
    });
    assert.equal(reg.status, 201);
    const custToken = reg.data.token;
    assert.ok(custToken);

    // 2. Xem danh sách & chi tiết sản phẩm có theo dõi tồn kho (Tiramisu p6)
    const list = await req('GET', '/api/products?q=tiramisu');
    assert.equal(list.status, 200);
    assert.ok(list.data.items.length > 0);
    const prod = list.data.items[0];
    const detail = await req('GET', `/api/products/${prod.slug}`);
    assert.equal(detail.status, 200);
    const trackedSize = detail.data.sizes.find((s) => s.stock >= 3);
    assert.ok(trackedSize, 'Cần size còn tồn >= 3');
    const stockBefore = trackedSize.stock;

    // 3. Đặt đơn VietQR kèm mã CHAOBAN10 (minOrder 200k -> đặt 3 phần >= 225k; gửi paymentStatus='paid' giả -> server vẫn ép unpaid)
    const created = await req('POST', '/api/orders', {
      token: custToken,
      body: {
        items: [{ type: 'product', productId: prod.id, sizeId: trackedSize.id, quantity: 3 }],
        couponCode: 'CHAOBAN10',
        paymentMethod: 'vietqr',
        paymentStatus: 'paid',
        customer: { fullName: 'Nguyễn Minh E2E', phone: '0912345679', email: 'e2e.khach@example.vn' },
        shippingAddress: '123 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
        deliveryDate: futureDate(4),
        deliverySlot: '10:00 – 12:00',
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    const order = created.data;
    assert.equal(order.paymentStatus, 'unpaid');
    assert.ok(order.discount > 0);
    assert.ok(order.payment && order.payment.referenceCode);

    // Kiểm tra tồn giảm đúng 3
    const afterOrder = await req('GET', `/api/products/${prod.slug}`);
    const szAfterOrder = afterOrder.data.sizes.find((s) => s.id === trackedSize.id);
    assert.equal(szAfterOrder.stock, stockBefore - 3);

    // 4. Thanh toán sandbox (2 lần liên tiếp -> idempotent, lần 2 không lỗi/không cộng trùng)
    const sim1 = await req('POST', `/api/payments/${encodeURIComponent(order.payment.referenceCode)}/simulate`, {
      body: { amount: order.total },
    });
    assert.equal(sim1.status, 200);
    assert.equal(sim1.data.paymentStatus, 'paid');

    const sim2 = await req('POST', `/api/payments/${encodeURIComponent(order.payment.referenceCode)}/simulate`, {
      body: { amount: order.total },
    });
    assert.equal(sim2.status, 200);
    assert.equal(sim2.data.alreadyPaid, true);

    // Trạng thái công khai GET /api/payments/:code/status không lộ PII
    const pubPay = await req('GET', `/api/payments/${encodeURIComponent(order.payment.referenceCode)}/status`);
    assert.equal(pubPay.status, 200);
    assert.equal(pubPay.data.status, 'paid');
    assert.equal(pubPay.data.customer, undefined);

    // 5. Xem đơn của tôi & chi tiết đơn
    const my = await req('GET', '/api/orders/my', { token: custToken });
    assert.equal(my.status, 200);
    assert.ok(my.data.some((o) => o.orderCode === order.orderCode));

    const det = await req('GET', `/api/orders/${order.orderCode}`, { token: custToken });
    assert.equal(det.status, 200);
    assert.equal(det.data.paymentStatus, 'paid');

    // 6. Tra cứu khách vãng lai (POST /orders/lookup) che SĐT và địa chỉ
    const lookup = await req('POST', '/api/orders/lookup', {
      body: { orderCode: order.orderCode, phone: '0912345679' },
    });
    assert.equal(lookup.status, 200);
    assert.ok(!JSON.stringify(lookup.data).includes('0912345679'));
    assert.match(lookup.data.phoneMasked, /\*\*\*/);

    // 7. Huỷ đơn khi còn pending -> hoàn tồn đúng 2
    const cancelled = await req('POST', `/api/orders/${order.orderCode}/cancel`, {
      token: custToken,
      body: { reason: 'Đổi kế hoạch E2E' },
    });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.status, 'cancelled');

    const afterCancel = await req('GET', `/api/products/${prod.slug}`);
    const szAfterCancel = afterCancel.data.sizes.find((s) => s.id === trackedSize.id);
    assert.equal(szAfterCancel.stock, stockBefore);
  });
});

describe('E2E – Bánh thiết kế riêng (giá từ server + ngày kín lịch)', () => {
  it('tính giá từ DB (bỏ qua unitPrice giả) và chặn ngày kín lịch theo max_custom_cakes_per_day', async () => {
    const custToken = await loginAs('khach@bakery.vn', 'Khach@123');
    const adminToken = await loginAs('admin@bakery.vn', 'Admin@123');

    // Đặt giới hạn ngày = 2 bánh để dễ kiểm chứng kín lịch
    const stGet = await req('GET', '/api/admin/settings', { token: adminToken });
    const prevMax = stGet.data.maxCustomCakesPerDay;
    const targetDay = futureDate(12);

    try {
      await req('PUT', '/api/admin/settings', {
        token: adminToken,
        body: { ...stGet.data, maxCustomCakesPerDay: 2 },
      });

      // Đặt 2 bánh thiết kế riêng (gửi unitPrice = 1000 giả -> server phải tính từ DB: 380k + 30k + 50k + 45k + 60k = 565k)
      const ord = await req('POST', '/api/orders', {
        token: custToken,
        body: {
          items: [{
            type: 'custom',
            quantity: 2,
            unitPrice: 1000,
            customOptions: {
              sizeId: '16cm-1',
              spongeId: 'socola',
              creamId: 'buttercream',
              colorId: 'kem-sua',
              fillingId: 'mut-dau',
              toppingIds: ['dau-tay'],
              inscription: 'Chúc mừng E2E',
              deliveryDate: targetDay,
              deliverySlot: '14:00 – 16:00',
            },
          }],
          paymentMethod: 'cod',
          customer: { fullName: 'Khách E2E', phone: '0909111222' },
          shippingAddress: '12 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
          deliveryDate: targetDay,
          deliverySlot: '14:00 – 16:00',
        },
      });
      assert.equal(ord.status, 201);
      assert.equal(ord.data.items[0].unitPrice, 565000);
      assert.equal(ord.data.subtotal, 1130000);

      // Đặt thêm 1 bánh cùng ngày -> phải bị chặn 409 DAILY_CAPACITY_FULL
      const overflow = await req('POST', '/api/orders', {
        token: custToken,
        body: {
          items: [{
            type: 'custom',
            quantity: 1,
            customOptions: {
              sizeId: '16cm-1',
              spongeId: 'vani',
              creamId: 'whipping',
              colorId: 'kem-sua',
              fillingId: 'none',
              toppingIds: [],
              deliveryDate: targetDay,
              deliverySlot: '14:00 – 16:00',
            },
          }],
          paymentMethod: 'cod',
          customer: { fullName: 'Khách E2E', phone: '0909111222' },
          shippingAddress: '12 Nguyễn Huệ, Quận 1, TP. Hồ Chí Minh',
          deliveryDate: targetDay,
          deliverySlot: '14:00 – 16:00',
        },
      });
      assert.equal(overflow.status, 409);
      assert.equal(overflow.data.code, 'DAILY_CAPACITY_FULL');
    } finally {
      await req('PUT', '/api/admin/settings', {
        token: adminToken,
        body: { ...stGet.data, maxCustomCakesPerDay: prevMax },
      });
    }
  });
});

describe('E2E – Luồng Admin đầy đủ, Ma trận 5 vai trò, Thống kê SQL, AI & Webhook', () => {
  it('CRUD sản phẩm có multipart upload, điều chỉnh kho, duyệt đơn + xác nhận thanh toán 2 lần, khoá khách, coupon, banner, settings', async () => {
    const adminToken = await loginAs('admin@bakery.vn', 'Admin@123');

    // 1. Multipart upload ảnh PNG thật
    const fd = new FormData();
    fd.append('file', new Blob([TINY_PNG_BYTES], { type: 'image/png' }), 'e2e.png');
    const upRes = await fetch(baseUrl + '/api/admin/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: fd,
    });
    assert.equal(upRes.status, 201);
    const upData = await upRes.json();
    assert.match(upData.url, /^\/uploads\/[a-f0-9]{32}\.png$/);
    uploadedFiles.push(upData.url);

    // 2. Tạo sản phẩm mới dùng ảnh vừa upload -> sửa -> điều chỉnh kho -> xoá
    const createdProd = await req('POST', '/api/admin/products', {
      token: adminToken,
      body: {
        name: 'Bánh E2E Tự Động',
        slug: 'banh-e2e-tu-dong',
        categorySlug: 'banh-lanh',
        flavor: 'vani',
        price: 250000,
        shortDescription: 'Bánh kiểm thử E2E',
        description: 'Mô tả chi tiết kiểm thử E2E',
        image: upData.url,
        trackStock: true,
        lowStockThreshold: 3,
        sizeStocks: { s16: 5 },
        isActive: true,
      },
    });
    assert.equal(createdProd.status, 201);

    const adj = await req('POST', '/api/admin/inventory/adjust', {
      token: adminToken,
      body: { productId: createdProd.data.id, sizeId: 's16', delta: 4, reason: 'import', note: 'Nhập E2E' },
    });
    assert.equal(adj.status, 200);
    assert.equal(adj.data.size.stock, 9);

    // 3. Tạo đơn chuyển khoản và admin xác nhận thanh toán 2 lần (idempotent) + đổi trạng thái -> completed
    const custToken = await loginAs('khach@bakery.vn', 'Khach@123');
    const ordRes = await req('POST', '/api/orders', {
      token: custToken,
      body: {
        items: [{ type: 'product', productId: createdProd.data.id, sizeId: 's16', quantity: 1 }],
        paymentMethod: 'bank',
        customer: { fullName: 'Khách E2E', phone: '0909333444' },
        shippingAddress: '50 Hai Bà Trưng, Quận 1, TP. Hồ Chí Minh',
        deliveryDate: futureDate(6),
        deliverySlot: '08:00 – 10:00',
      },
    });
    assert.equal(ordRes.status, 201);
    const code = ordRes.data.orderCode;

    const cp1 = await req('POST', `/api/admin/orders/${code}/confirm-payment`, {
      token: adminToken,
      body: { amount: ordRes.data.total, referenceCode: ordRes.data.payment.referenceCode, note: 'Đã nhận sao kê' },
    });
    assert.equal(cp1.status, 200);
    assert.equal(cp1.data.paymentStatus, 'paid');

    const cp2 = await req('POST', `/api/admin/orders/${code}/confirm-payment`, {
      token: adminToken,
      body: { amount: ordRes.data.total, referenceCode: ordRes.data.payment.referenceCode },
    });
    assert.equal(cp2.status, 200);
    assert.equal(cp2.data.alreadyPaid, true);

    assert.equal((await req('PATCH', `/api/admin/orders/${code}`, { token: adminToken, body: { status: 'making' } })).status, 200);
    assert.equal((await req('PATCH', `/api/admin/orders/${code}`, { token: adminToken, body: { status: 'shipping' } })).status, 200);
    assert.equal((await req('PATCH', `/api/admin/orders/${code}`, { token: adminToken, body: { status: 'completed' } })).status, 200);

    // 4. Khoá & mở khoá khách hàng
    const custs = await req('GET', '/api/admin/customers?q=e2e.khach@example.vn', { token: adminToken });
    assert.equal(custs.status, 200);
    const custList = Array.isArray(custs.data) ? custs.data : (custs.data.items || []);
    assert.ok(custList.length >= 1);
    const targetCustId = custList[0].id;
    const locked = await req('PATCH', `/api/admin/customers/${targetCustId}/toggle-lock`, { token: adminToken });
    assert.equal(locked.status, 200);
    assert.equal(locked.data.isLocked, true);
    const loginLocked = await req('POST', '/api/auth/login', {
      body: { email: 'e2e.khach@example.vn', password: 'Password123' },
    });
    assert.equal(loginLocked.status, 403);
    await req('PATCH', `/api/admin/customers/${targetCustId}/toggle-lock`, { token: adminToken });

    // 5. CRUD coupon & banner
    const cp = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'E2EFLOW15', description: 'E2E 15%', type: 'percent', value: 15, startsAt: '2026-01-01', expiresAt: '2027-12-31' },
    });
    assert.equal(cp.status, 201);
    assert.equal((await req('DELETE', `/api/admin/coupons/${cp.data.id}`, { token: adminToken })).status, 204);

    const bn = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: 'Banner E2E', subtitle: 'Sub', link: '/banh-kem', image: upData.url, order: 5 },
    });
    assert.equal(bn.status, 201);
    assert.equal((await req('DELETE', `/api/admin/banners/${bn.data.id}`, { token: adminToken })).status, 204);
  });

  it('ma trận RBAC 5 vai trò (admin, manager, staff, baker, customer)', async () => {
    const tokens = {
      admin: await loginAs('admin@bakery.vn', 'Admin@123'),
      manager: await loginAs('quanly@bakery.vn', 'Staff@123'),
      staff: await loginAs('nhanvien@bakery.vn', 'Staff@123'),
      baker: await loginAs('tho@bakery.vn', 'Staff@123'),
      customer: await loginAs('khach@bakery.vn', 'Khach@123'),
    };

    const matrix = [
      // [endpoint, expected status per role]
      ['/api/admin/stats', { admin: 200, manager: 200, staff: 200, baker: 403, customer: 403 }],
      ['/api/admin/orders', { admin: 200, manager: 200, staff: 200, baker: 200, customer: 403 }],
      ['/api/admin/inventory', { admin: 200, manager: 200, staff: 200, baker: 200, customer: 403 }],
      ['/api/admin/customers', { admin: 200, manager: 200, staff: 403, baker: 403, customer: 403 }],
      ['/api/admin/coupons', { admin: 200, manager: 200, staff: 403, baker: 403, customer: 403 }],
      ['/api/admin/settings', { admin: 200, manager: 403, staff: 403, baker: 403, customer: 403 }],
      ['/api/admin/roles', { admin: 200, manager: 403, staff: 403, baker: 403, customer: 403 }],
      ['/api/admin/audit-logs', { admin: 200, manager: 403, staff: 403, baker: 403, customer: 403 }],
    ];

    for (const [ep, expected] of matrix) {
      for (const [role, status] of Object.entries(expected)) {
        const res = await req('GET', ep, { token: tokens[role] });
        assert.equal(res.status, status, `${role} GET ${ep} mong đợi ${status}, nhận ${res.status}`);
      }
    }
  });

  it('thống kê /api/admin/stats khớp truy vấn SQL trực tiếp, AI thiếu khoá trả mã rõ, webhook sai chữ ký bị 401', async () => {
    const adminToken = await loginAs('admin@bakery.vn', 'Admin@123');

    // 1. Khớp doanh thu 30 ngày với truy vấn SQL trực tiếp
    const stats = await req('GET', '/api/admin/stats?range=30d&groupBy=day', { token: adminToken });
    assert.equal(stats.status, 200);
    const [[sqlRow]] = await pool.query(
      `SELECT COALESCE(SUM(total_amount), 0) AS rev, COUNT(*) AS cnt
       FROM orders
       WHERE status = 'completed' AND payment_status = 'paid'
         AND created_at >= DATE_SUB(CURDATE(), INTERVAL 29 DAY)`,
    );
    assert.equal(stats.data.kpis.revenue, Number(sqlRow.rev));

    // 2. AI khi thiếu AI_API_KEY trả aiStatus = 'AI_NOT_CONFIGURED' kèm dữ liệu thật từ ai_readonly
    const aiRes = await req('POST', '/api/chat/admin', {
      token: adminToken,
      body: { question: 'Tổng doanh thu cửa hàng hiện tại?' },
    });
    assert.equal(aiRes.status, 200);
    assert.equal(aiRes.data.usedAi, false);
    assert.equal(aiRes.data.aiStatus, 'AI_NOT_CONFIGURED');

    // 3. Webhook SePay sai chữ ký HMAC -> 401
    const whBad = await req('POST', '/api/webhooks/sepay', {
      rawBody: JSON.stringify({ id: 999, content: 'DH260001', transferAmount: 100000, transferType: 'in' }),
      headers: {
        'Content-Type': 'application/json',
        'X-SePay-Signature': 'deadbeef00000000000000000000000000000000000000000000000000000000',
      },
    });
    assert.equal(whBad.status, 401);
  });
});
