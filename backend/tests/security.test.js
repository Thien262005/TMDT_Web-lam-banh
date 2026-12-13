// security.test.js – kiểm thử tích hợp bảo mật đơn hàng, thanh toán, tra cứu và định giá bánh thiết kế riêng.
// Chạy trên MySQL/MariaDB thật đã nạp database/01..03. Tự dọn sạch toàn bộ dữ liệu tạo ra sau khi chạy.
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpPublic = fs.mkdtempSync(path.join(os.tmpdir(), 'tbm-sec-pub-'));
process.env.JWT_SECRET = process.env.JWT_SECRET || 'security-test-secret-key-minimum-32-chars-123456';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.PUBLIC_DIR = tmpPublic;
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');
const { pool, query } = await import('../src/config/db.js');

let server;
let base;
let auditMarker = 0;
let initialStockMap = new Map();
const createdOrderIds = [];
const createdRoleCodes = [];
const createdUserIds = [];

async function call(method, url, { token, body, rawBody, headers: extraHeaders } = {}) {
  const headers = { ...(extraHeaders || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (rawBody !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
    payload = rawBody;
  } else if (body !== undefined) {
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
  assert.equal(r.status, 200, `Login failed for ${email}: ${JSON.stringify(r.data)}`);
  return r.data.token;
}

function trackOrder(orderDto) {
  if (!orderDto?.id) return;
  const numId = Number(String(orderDto.id).replace(/^o/, ''));
  if (Number.isInteger(numId) && numId > 0) createdOrderIds.push(numId);
}

function signSepay(rawBody, secret, timestamp = Math.floor(Date.now() / 1000)) {
  const sig = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  return {
    'X-SePay-Signature': `sha256=${sig}`,
    'X-SePay-Timestamp': String(timestamp),
  };
}

function futureDate(daysAhead = 5) {
  const d = new Date(Date.now() + daysAhead * 86400 * 1000);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function sampleProductOrder(overrides = {}) {
  return {
    items: [{ itemType: 'product', productId: 'p9', sizeId: 'one', quantity: 1 }],
    paymentMethod: 'vietqr',
    customer: { fullName: 'Nguyễn Bảo Mật', phone: '0912345678', email: 'khach@bakery.vn' },
    shippingAddress: '12 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
    deliveryDate: futureDate(5),
    deliverySlot: '10:00 – 12:00',
    ...overrides,
  };
}

let adminTok;
let staffTok;
let bakerTok;
let custTok;

before(async () => {
  auditMarker = Number((await query('SELECT COALESCE(MAX(id), 0) m FROM audit_logs'))[0].m);
  const stockRows = await query('SELECT id, stock FROM product_variants');
  initialStockMap = new Map(stockRows.map((r) => [r.id, Number(r.stock)]));

  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;

  adminTok = await tokenOf('admin@bakery.vn', 'Admin@123');
  staffTok = await tokenOf('nhanvien@bakery.vn', 'Staff@123');
  bakerTok = await tokenOf('tho@bakery.vn', 'Staff@123');
  custTok = await tokenOf('khach@bakery.vn', 'Khach@123');
});

after(async () => {
  for (const oid of createdOrderIds) {
    await query('DELETE FROM inventory_movements WHERE order_id = ?', [oid]);
    await query('DELETE FROM payments WHERE order_id = ?', [oid]);
    await query('DELETE FROM order_status_history WHERE order_id = ?', [oid]);
    await query('DELETE FROM order_items WHERE order_id = ?', [oid]);
    await query('DELETE FROM orders WHERE id = ?', [oid]);
  }
  for (const [vid, stock] of initialStockMap.entries()) {
    await query('UPDATE product_variants SET stock = ? WHERE id = ?', [stock, vid]);
  }
  for (const uid of createdUserIds) {
    await query('DELETE FROM audit_logs WHERE user_id = ?', [uid]);
    await query('DELETE FROM users WHERE id = ?', [uid]);
  }
  for (const code of createdRoleCodes) {
    await query('DELETE FROM roles WHERE code = ?', [code]);
  }
  await query('DELETE FROM audit_logs WHERE id > ?', [auditMarker]);
  if (server) await new Promise((r) => server.close(r));
  await pool.end();
  fs.rmSync(tmpPublic, { recursive: true, force: true });
});

describe('1. Bảo mật thanh toán: không tin trạng thái thanh toán từ client', () => {
  it('client gửi paymentStatus=paid, paid=true, paidAt, paidAmount vẫn ra đơn chưa thanh toán (unpaid) và payment có expiresAt', async () => {
    const r = await call('POST', '/api/orders', {
      token: custTok,
      body: sampleProductOrder({
        paymentMethod: 'vietqr',
        paymentStatus: 'paid',
        paid: true,
        paidAt: '2026-12-01T00:00:00Z',
        paidAmount: 9999999,
      }),
    });
    assert.equal(r.status, 201);
    trackOrder(r.data);
    assert.equal(r.data.paymentStatus, 'unpaid');
    assert.equal(r.data.payment.status, 'pending');
    assert.equal(r.data.payment.amount, 68000);
    assert.ok(r.data.payment.referenceCode, 'phải có nội dung chuyển khoản duy nhất');
    assert.ok(r.data.payment.expiresAt, 'đơn chuyển khoản/VietQR phải có thời hạn expiresAt');
  });

  it('POST /api/payments/:code/simulate bị chặn 404 khi PAYMENT_SANDBOX=false hoặc NODE_ENV=production', async () => {
    const ord = await call('POST', '/api/orders', { token: custTok, body: sampleProductOrder() });
    assert.equal(ord.status, 201);
    trackOrder(ord.data);

    process.env.PAYMENT_SANDBOX = 'false';
    const r1 = await call('POST', `/api/payments/${encodeURIComponent(ord.data.orderCode)}/simulate`, {
      body: { amount: ord.data.total },
    });
    assert.equal(r1.status, 404);

    const prevEnv = process.env.NODE_ENV;
    process.env.PAYMENT_SANDBOX = 'true';
    process.env.NODE_ENV = 'production';
    const r2 = await call('POST', `/api/payments/${encodeURIComponent(ord.data.orderCode)}/simulate`, {
      body: { amount: ord.data.total },
    });
    process.env.NODE_ENV = prevEnv;
    process.env.PAYMENT_SANDBOX = 'false';
    assert.equal(r2.status, 404);
  });

  it('POST /api/payments/:code/simulate (khi PAYMENT_SANDBOX=true) từ chối sai số tiền, sai mã, hết hạn; gọi 2 lần là idempotent', async () => {
    process.env.PAYMENT_SANDBOX = 'true';
    try {
      const ord = await call('POST', '/api/orders', { token: custTok, body: sampleProductOrder() });
      assert.equal(ord.status, 201);
      trackOrder(ord.data);

      // Sai số tiền -> 400
      const wrongAmt = await call('POST', `/api/payments/${encodeURIComponent(ord.data.orderCode)}/simulate`, {
        body: { amount: ord.data.total - 1000 },
      });
      assert.equal(wrongAmt.status, 400);

      // Sai mã -> 404
      const wrongCode = await call('POST', '/api/payments/DH999999/simulate', {
        body: { amount: ord.data.total },
      });
      assert.equal(wrongCode.status, 404);

      // Đúng mã & đúng số tiền -> 200
      const ok1 = await call('POST', `/api/payments/${encodeURIComponent(ord.data.orderCode)}/simulate`, {
        body: { amount: ord.data.total },
      });
      assert.equal(ok1.status, 200);
      assert.equal(ok1.data.paymentStatus, 'paid');
      assert.equal(ok1.data.alreadyPaid, false);

      const payRow1 = (await query('SELECT status, confirmed_at FROM payments WHERE order_id = ?', [Number(ord.data.id.slice(1))]))[0];
      assert.equal(payRow1.status, 'paid');

      // Gọi lặp lần 2 -> idempotent (200, alreadyPaid=true, confirmed_at không đổi)
      const ok2 = await call('POST', `/api/payments/${encodeURIComponent(ord.data.orderCode)}/simulate`, {
        body: { amount: ord.data.total },
      });
      assert.equal(ok2.status, 200);
      assert.equal(ok2.data.alreadyPaid, true);
      const payRow2 = (await query('SELECT status, confirmed_at FROM payments WHERE order_id = ?', [Number(ord.data.id.slice(1))]))[0];
      assert.equal(String(payRow2.confirmed_at), String(payRow1.confirmed_at));

      // Đơn hết hạn -> bị từ chối 400 PAYMENT_EXPIRED
      const ordExp = await call('POST', '/api/orders', { token: custTok, body: sampleProductOrder() });
      assert.equal(ordExp.status, 201);
      trackOrder(ordExp.data);
      const expOrderNumId = Number(ordExp.data.id.slice(1));
      await query('UPDATE payments SET expires_at = DATE_SUB(NOW(), INTERVAL 5 MINUTE) WHERE order_id = ?', [expOrderNumId]);

      const expRes = await call('POST', `/api/payments/${encodeURIComponent(ordExp.data.orderCode)}/simulate`, {
        body: { amount: ordExp.data.total },
      });
      assert.equal(expRes.status, 400);
      assert.equal(expRes.data.code, 'PAYMENT_EXPIRED');
    } finally {
      process.env.PAYMENT_SANDBOX = 'false';
    }
  });

  it('POST /api/admin/orders/:id/confirm-payment yêu cầu quyền orders.view + orders.update, kiểm tra số tiền/mã, idempotent và ghi audit_logs', async () => {
    const ord = await call('POST', '/api/orders', { token: custTok, body: sampleProductOrder({ paymentMethod: 'bank' }) });
    assert.equal(ord.status, 201);
    trackOrder(ord.data);

    // Tạo nhân sự chỉ có orders.view (thiếu orders.update) để test chặt quyền
    const viewOnlyRole = await call('POST', '/api/admin/roles', {
      token: adminTok,
      body: { name: 'Chỉ xem đơn', permissions: ['orders.view'] },
    });
    assert.equal(viewOnlyRole.status, 201);
    createdRoleCodes.push(viewOnlyRole.data.code);

    const viewOnlyEmail = `viewonly.${Date.now()}@bakery.vn`;
    const viewOnlyStaff = await call('POST', '/api/admin/staff', {
      token: adminTok,
      body: { fullName: 'Nhân sự xem đơn', email: viewOnlyEmail, phone: '0909888777', password: 'TempPassword1!', role: viewOnlyRole.data.code },
    });
    assert.equal(viewOnlyStaff.status, 201);
    createdUserIds.push(Number(viewOnlyStaff.data.id.slice(1)));
    const viewTok = await tokenOf(viewOnlyEmail, 'TempPassword1!');
    await call('POST', '/api/auth/change-password', {
      token: viewTok,
      body: { currentPassword: 'TempPassword1!', newPassword: 'NewPassword2@' },
    });

    // Không token -> 401; khách -> 403; nhân sự chỉ có orders.view (thiếu orders.update) -> 403
    assert.equal((await call('POST', `/api/admin/orders/${ord.data.id}/confirm-payment`, { body: { amount: ord.data.total } })).status, 401);
    assert.equal((await call('POST', `/api/admin/orders/${ord.data.id}/confirm-payment`, { token: custTok, body: { amount: ord.data.total } })).status, 403);
    assert.equal((await call('POST', `/api/admin/orders/${ord.data.id}/confirm-payment`, { token: viewTok, body: { amount: ord.data.total } })).status, 403);

    // PATCH /admin/orders/:id không cho đổi thẳng paymentStatus='paid'
    const patchPaid = await call('PATCH', `/api/admin/orders/${ord.data.id}`, {
      token: adminTok,
      body: { paymentStatus: 'paid' },
    });
    assert.equal(patchPaid.status, 400);
    assert.equal(patchPaid.data.code, 'USE_CONFIRM_PAYMENT_ENDPOINT');

    // Sai số tiền -> 400
    const badAmt = await call('POST', `/api/admin/orders/${ord.data.id}/confirm-payment`, {
      token: adminTok,
      body: { amount: ord.data.total + 5000, referenceCode: ord.data.payment.referenceCode },
    });
    assert.equal(badAmt.status, 400);

    // Sai nội dung tham chiếu -> 400
    const badRef = await call('POST', `/api/admin/orders/${ord.data.id}/confirm-payment`, {
      token: adminTok,
      body: { amount: ord.data.total, referenceCode: 'TBM DH000000' },
    });
    assert.equal(badRef.status, 400);

    // Đúng -> 200 & ghi audit_logs
    const ok1 = await call('POST', `/api/admin/orders/${ord.data.id}/confirm-payment`, {
      token: adminTok,
      body: { amount: ord.data.total, referenceCode: ord.data.payment.referenceCode, note: 'Đã nhận tiền VCB' },
    });
    assert.equal(ok1.status, 200);
    assert.equal(ok1.data.paymentStatus, 'paid');
    assert.equal(ok1.data.alreadyPaid, false);

    const auditsBefore = await query(
      "SELECT id FROM audit_logs WHERE action = 'payment.confirm' AND target_id = ?",
      [String(Number(ord.data.id.slice(1)))],
    );
    assert.equal(auditsBefore.length, 1);

    // Gọi lại lần 2 -> idempotent, không ghi thêm audit xác nhận thanh toán trùng
    const ok2 = await call('POST', `/api/admin/orders/${ord.data.id}/confirm-payment`, {
      token: adminTok,
      body: { amount: ord.data.total, referenceCode: ord.data.payment.referenceCode },
    });
    assert.equal(ok2.status, 200);
    assert.equal(ok2.data.alreadyPaid, true);

    const auditsAfter = await query(
      "SELECT id FROM audit_logs WHERE action = 'payment.confirm' AND target_id = ?",
      [String(Number(ord.data.id.slice(1)))],
    );
    assert.equal(auditsAfter.length, 1);
  });

  it('POST /api/webhooks/sepay trả 503 khi chưa cấu hình secret, 401 khi sai chữ ký, 200 {success:true} khi hợp lệ và idempotent khi gửi lại', async () => {
    const ord = await call('POST', '/api/orders', { token: custTok, body: sampleProductOrder({ paymentMethod: 'vietqr' }) });
    assert.equal(ord.status, 201);
    trackOrder(ord.data);

    const rawBody = JSON.stringify({
      id: 900001 + Math.floor(Math.random() * 90000),
      gateway: 'Vietcombank',
      transactionDate: '2026-12-13 10:00:00',
      accountNumber: '0123456789',
      code: ord.data.orderCode,
      content: `${ord.data.payment.referenceCode} thanh toan banh`,
      transferType: 'in',
      transferAmount: ord.data.total,
      referenceCode: 'FT261213001',
    });

    // Chưa cấu hình secret -> 503
    delete process.env.SEPAY_WEBHOOK_SECRET;
    const unconf = await call('POST', '/api/webhooks/sepay', { rawBody });
    assert.equal(unconf.status, 503);

    // Cấu hình secret -> sai chữ ký -> 401
    const secret = 'sepay_test_webhook_secret_32_chars_min_abc';
    process.env.SEPAY_WEBHOOK_SECRET = secret;
    try {
      const badSig = await call('POST', '/api/webhooks/sepay', {
        rawBody,
        headers: { 'X-SePay-Signature': 'sha256=deadbeef', 'X-SePay-Timestamp': String(Math.floor(Date.now() / 1000)) },
      });
      assert.equal(badSig.status, 401);

      // Thiếu chữ ký -> 401
      const noSig = await call('POST', '/api/webhooks/sepay', { rawBody });
      assert.equal(noSig.status, 401);

      // Sai số tiền (có chữ ký đúng) -> 400
      const wrongAmtRaw = JSON.stringify({ ...JSON.parse(rawBody), id: 999888, transferAmount: ord.data.total - 5000 });
      const badAmt = await call('POST', '/api/webhooks/sepay', {
        rawBody: wrongAmtRaw,
        headers: signSepay(wrongAmtRaw, secret),
      });
      assert.equal(badAmt.status, 400);

      // Đúng chữ ký + đúng số tiền + đúng mã -> 200 { success: true }
      const ok1 = await call('POST', '/api/webhooks/sepay', {
        rawBody,
        headers: signSepay(rawBody, secret),
      });
      assert.equal(ok1.status, 200);
      assert.equal(ok1.data.success, true);

      const dbOrd = (await query('SELECT payment_status FROM orders WHERE id = ?', [Number(ord.data.id.slice(1))]))[0];
      assert.equal(dbOrd.payment_status, 'paid');

      // Gửi lại đúng webhook đó -> vẫn 200 { success: true } (idempotent)
      const ok2 = await call('POST', '/api/webhooks/sepay', {
        rawBody,
        headers: signSepay(rawBody, secret),
      });
      assert.equal(ok2.status, 200);
      assert.equal(ok2.data.success, true);
    } finally {
      delete process.env.SEPAY_WEBHOOK_SECRET;
    }
  });
});
