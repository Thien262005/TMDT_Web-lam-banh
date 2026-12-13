// security.test.js – kiểm thử tích hợp bảo mật đơn hàng, thanh toán, tra cứu và định giá bánh thiết kế riêng.
// Chạy trên MySQL/MariaDB thật đã nạp database/01..03. Tự dọn sạch toàn bộ dữ liệu tạo ra sau khi chạy.
import './_testEnv.js';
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

  it('M3: GET /api/payments/:code/status công khai chỉ trả {orderCode, status, amount, expiresAt}, dùng mã tham chiếu khó đoán và GET /settings/public trả paymentSandbox', async () => {
    process.env.PAYMENT_SANDBOX = 'true';
    try {
      const pubOn = await call('GET', '/api/settings/public');
      assert.equal(pubOn.status, 200);
      assert.equal(pubOn.data.paymentSandbox, true);
      assert.ok(pubOn.data.bank?.bankId && pubOn.data.bank?.accountNo);

      process.env.PAYMENT_SANDBOX = 'false';
      const pubOff = await call('GET', '/api/settings/public');
      assert.equal(pubOff.status, 200);
      assert.equal(pubOff.data.paymentSandbox, false);

      const ord = await call('POST', '/api/orders', {
        token: custTok,
        body: sampleProductOrder({ paymentMethod: 'vietqr' }),
      });
      assert.equal(ord.status, 201);
      trackOrder(ord.data);

      // Mã tham chiếu phải có hậu tố ngẫu nhiên khó đoán (không chỉ 'TBM DH26xxxx')
      const refCode = ord.data.payment.referenceCode;
      assert.match(refCode, /^TBM DH\d+ [A-Z0-9]{6}$/, `referenceCode phải có hậu tố ngẫu nhiên 6 ký tự, nhận: ${refCode}`);

      // Gọi bằng mã đơn tuần tự (dễ đoán) -> 404
      const byOrderCode = await call('GET', `/api/payments/${encodeURIComponent(ord.data.orderCode)}/status`);
      assert.equal(byOrderCode.status, 404);

      // Gọi bằng mã tham chiếu đúng (không cần đăng nhập) -> 200, chỉ 4 trường, không lộ PII
      const st = await call('GET', `/api/payments/${encodeURIComponent(refCode)}/status`);
      assert.equal(st.status, 200);
      assert.deepEqual(Object.keys(st.data).sort(), ['amount', 'expiresAt', 'orderCode', 'status']);
      assert.equal(st.data.orderCode, ord.data.orderCode);
      assert.equal(st.data.status, 'pending');
      assert.equal(st.data.amount, ord.data.total);
      assert.ok(st.data.expiresAt);
      const raw = JSON.stringify(st.data);
      assert.ok(!raw.includes('0912345678') && !raw.includes('khach@bakery.vn') && !raw.includes('Lê Lợi'));
    } finally {
      process.env.PAYMENT_SANDBOX = 'false';
    }
  });

  it('POST /api/payments/:code/cancel cho phép khách vãng lai huỷ đúng đơn QR chưa thanh toán, hoàn tồn 1 lần (idempotent), chặn mã sai 404 và chặn đơn đã thanh toán', async () => {
    const tracked = await query(
      `SELECT p.id AS product_id, pv.id AS variant_id, pv.variant_code, pv.stock
       FROM products p INNER JOIN product_variants pv ON pv.product_id = p.id
       WHERE p.is_active = 1 AND p.track_stock = 1 AND pv.stock >= 4
       ORDER BY pv.stock DESC LIMIT 1`,
    );
    assert.ok(tracked.length > 0, 'Cần ít nhất 1 biến thể theo dõi tồn có stock >= 4');
    const v = tracked[0];
    const stockBefore = Number(v.stock);

    // 1. Khách vãng lai (không token) đặt đơn VietQR mua 2 sản phẩm có track_stock
    const ord = await call('POST', '/api/orders', {
      body: {
        items: [{ itemType: 'product', productId: `p${v.product_id}`, sizeId: v.variant_code, quantity: 2 }],
        paymentMethod: 'vietqr',
        customer: { fullName: 'Khách QR Vãng Lai', phone: '0987654321', email: 'guestqr@example.com' },
        shippingAddress: '10 Hai Bà Trưng, Quận 1, TP. Hồ Chí Minh',
        deliveryDate: futureDate(3),
        deliverySlot: '14:00 – 16:00',
      },
    });
    assert.equal(ord.status, 201);
    trackOrder(ord.data);
    const refCode = ord.data.payment.referenceCode;
    const dbOrderId = Number(ord.data.id.slice(1));

    const stockAfterOrder = Number((await query('SELECT stock FROM product_variants WHERE id = ?', [v.variant_id]))[0].stock);
    assert.equal(stockAfterOrder, stockBefore - 2);

    // 2. Mã sai / mã đơn tuần tự -> 404 (không thể đoán để huỷ đơn người khác)
    const badCode = await call('POST', `/api/payments/${encodeURIComponent(ord.data.orderCode)}/cancel`, {
      body: { reason: 'Thử đoán mã đơn' },
    });
    assert.equal(badCode.status, 404);
    const wrongSuffix = await call('POST', `/api/payments/${encodeURIComponent(refCode.slice(0, -1) + (refCode.endsWith('A') ? 'B' : 'A'))}/cancel`);
    assert.equal(wrongSuffix.status, 404);

    // 3. Khách vãng lai huỷ đúng bằng mã tham chiếu khó đoán -> 200, hoàn tồn khớp + ghi inventory_movements & audit_logs
    const cancel1 = await call('POST', `/api/payments/${encodeURIComponent(refCode)}/cancel`, {
      body: { reason: 'Khách đóng cửa sổ QR' },
    });
    assert.equal(cancel1.status, 200);
    assert.equal(cancel1.data.ok, true);
    assert.equal(cancel1.data.alreadyCancelled, false);
    assert.equal(cancel1.data.status, 'cancelled');

    const stockAfterCancel1 = Number((await query('SELECT stock FROM product_variants WHERE id = ?', [v.variant_id]))[0].stock);
    assert.equal(stockAfterCancel1, stockBefore);

    const restores1 = await query(
      "SELECT COUNT(*) AS cnt FROM inventory_movements WHERE order_id = ? AND reason = 'cancel_restore'",
      [dbOrderId],
    );
    assert.equal(Number(restores1[0].cnt), 1);

    const audits1 = await query(
      "SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = 'order.cancel' AND target_id = ?",
      [String(dbOrderId)],
    );
    assert.ok(Number(audits1[0].cnt) >= 1);

    // 4. Gọi huỷ lần 2 -> idempotent, KHÔNG hoàn tồn thêm
    const cancel2 = await call('POST', `/api/payments/${encodeURIComponent(refCode)}/cancel`);
    assert.equal(cancel2.status, 200);
    assert.equal(cancel2.data.alreadyCancelled, true);
    const stockAfterCancel2 = Number((await query('SELECT stock FROM product_variants WHERE id = ?', [v.variant_id]))[0].stock);
    assert.equal(stockAfterCancel2, stockBefore);
    const restores2 = await query(
      "SELECT COUNT(*) AS cnt FROM inventory_movements WHERE order_id = ? AND reason = 'cancel_restore'",
      [dbOrderId],
    );
    assert.equal(Number(restores2[0].cnt), 1);

    // 5. Đơn đã thanh toán -> không thể huỷ qua endpoint này (400 ALREADY_PAID)
    process.env.PAYMENT_SANDBOX = 'true';
    try {
      const paidOrd = await call('POST', '/api/orders', {
        body: sampleProductOrder({ paymentMethod: 'vietqr' }),
      });
      assert.equal(paidOrd.status, 201);
      trackOrder(paidOrd.data);
      const paidRef = paidOrd.data.payment.referenceCode;
      const sim = await call('POST', `/api/payments/${encodeURIComponent(paidRef)}/simulate`, {
        body: { amount: paidOrd.data.total, referenceCode: paidRef },
      });
      assert.equal(sim.status, 200);

      const cancelPaid = await call('POST', `/api/payments/${encodeURIComponent(paidRef)}/cancel`);
      assert.equal(cancelPaid.status, 400);
      assert.equal(cancelPaid.data.code, 'ALREADY_PAID');
    } finally {
      process.env.PAYMENT_SANDBOX = 'false';
    }
  });

  it('auto-cancel sweep: đơn QR/bank quá hạn expires_at tự chuyển cancelled + expired, hoàn tồn 1 lần, giữ nguyên đơn đã thanh toán & COD', async () => {
    const { sweepExpiredUnpaidOrders } = await import('../src/services/paymentService.js');
    assert.equal(typeof sweepExpiredUnpaidOrders, 'function', 'paymentService phải export sweepExpiredUnpaidOrders');

    const tracked = await query(
      `SELECT p.id AS product_id, pv.id AS variant_id, pv.variant_code, pv.stock
       FROM products p INNER JOIN product_variants pv ON pv.product_id = p.id
       WHERE p.is_active = 1 AND p.track_stock = 1 AND pv.stock >= 5
       ORDER BY pv.stock DESC LIMIT 1`,
    );
    assert.ok(tracked.length > 0);
    const v = tracked[0];
    const stockStart = Number(v.stock);

    // 1. Tạo đơn VietQR chưa thanh toán (trừ 2) và đặt expires_at về quá khứ
    const expOrd = await call('POST', '/api/orders', {
      token: custTok,
      body: {
        items: [{ itemType: 'product', productId: `p${v.product_id}`, sizeId: v.variant_code, quantity: 2 }],
        paymentMethod: 'vietqr',
        customer: { fullName: 'Khách Hết Hạn', phone: '0912345678', email: 'khach@bakery.vn' },
        shippingAddress: '12 Lê Lợi, Quận 1, TP. Hồ Chí Minh',
        deliveryDate: futureDate(3),
        deliverySlot: '14:00 – 16:00',
      },
    });
    assert.equal(expOrd.status, 201);
    trackOrder(expOrd.data);
    const expOrderId = Number(expOrd.data.id.slice(1));

    // 2. Tạo đơn COD (trừ 1) — không được đụng tới khi sweep
    const codOrd = await call('POST', '/api/orders', {
      token: custTok,
      body: {
        items: [{ itemType: 'product', productId: `p${v.product_id}`, sizeId: v.variant_code, quantity: 1 }],
        paymentMethod: 'cod',
        customer: { fullName: 'Khách COD', phone: '0912345678', email: 'khach@bakery.vn' },
        shippingAddress: '12 Lê Lợi, Quận 1, TP. Hồ Chí Minh',
        deliveryDate: futureDate(3),
        deliverySlot: '14:00 – 16:00',
      },
    });
    assert.equal(codOrd.status, 201);
    trackOrder(codOrd.data);
    const codOrderId = Number(codOrd.data.id.slice(1));

    // 3. Tạo đơn VietQR ĐÃ thanh toán (trừ 1) rồi ép expires_at về quá khứ — vẫn phải giữ nguyên
    process.env.PAYMENT_SANDBOX = 'true';
    let paidOrderId;
    try {
      const paidOrd = await call('POST', '/api/orders', {
        token: custTok,
        body: {
          items: [{ itemType: 'product', productId: `p${v.product_id}`, sizeId: v.variant_code, quantity: 1 }],
          paymentMethod: 'vietqr',
          customer: { fullName: 'Khách Đã Trả', phone: '0912345678', email: 'khach@bakery.vn' },
          shippingAddress: '12 Lê Lợi, Quận 1, TP. Hồ Chí Minh',
          deliveryDate: futureDate(3),
          deliverySlot: '14:00 – 16:00',
        },
      });
      assert.equal(paidOrd.status, 201);
      trackOrder(paidOrd.data);
      paidOrderId = Number(paidOrd.data.id.slice(1));
      const paidRef = paidOrd.data.payment.referenceCode;
      const sim = await call('POST', `/api/payments/${encodeURIComponent(paidRef)}/simulate`, {
        body: { amount: paidOrd.data.total, referenceCode: paidRef },
      });
      assert.equal(sim.status, 200);
      await query('UPDATE payments SET expires_at = DATE_SUB(NOW(), INTERVAL 10 MINUTE) WHERE order_id = ?', [paidOrderId]);
    } finally {
      process.env.PAYMENT_SANDBOX = 'false';
    }

    // Đặt đơn VietQR chưa thanh toán hết hạn 5 phút trước
    await query('UPDATE payments SET expires_at = DATE_SUB(NOW(), INTERVAL 5 MINUTE) WHERE order_id = ?', [expOrderId]);

    const stockBeforeSweep = Number((await query('SELECT stock FROM product_variants WHERE id = ?', [v.variant_id]))[0].stock);
    assert.equal(stockBeforeSweep, stockStart - 4);

    // Chạy sweep lần 1
    const r1 = await sweepExpiredUnpaidOrders();
    assert.ok(r1.cancelled >= 1);

    const [expOrderRow] = await query('SELECT status, payment_status FROM orders WHERE id = ?', [expOrderId]);
    assert.equal(expOrderRow.status, 'cancelled');
    assert.equal(expOrderRow.payment_status, 'unpaid');
    const [expPayRow] = await query('SELECT status FROM payments WHERE order_id = ?', [expOrderId]);
    assert.equal(expPayRow.status, 'expired');

    // Tồn kho hoàn đúng +2 (từ stockStart - 4 -> stockStart - 2)
    const stockAfterSweep1 = Number((await query('SELECT stock FROM product_variants WHERE id = ?', [v.variant_id]))[0].stock);
    assert.equal(stockAfterSweep1, stockStart - 2);

    const restores1 = await query("SELECT COUNT(*) AS cnt FROM inventory_movements WHERE order_id = ? AND reason = 'cancel_restore'", [expOrderId]);
    assert.equal(Number(restores1[0].cnt), 1);
    const audits1 = await query("SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = 'order.cancel' AND target_id = ?", [String(expOrderId)]);
    assert.ok(Number(audits1[0].cnt) >= 1);

    // Chạy sweep lần 2 -> idempotent, KHÔNG hoàn thêm
    const r2 = await sweepExpiredUnpaidOrders();
    assert.equal(r2.cancelled, 0);
    const stockAfterSweep2 = Number((await query('SELECT stock FROM product_variants WHERE id = ?', [v.variant_id]))[0].stock);
    assert.equal(stockAfterSweep2, stockStart - 2);

    // Đơn COD và đơn đã thanh toán giữ nguyên trạng thái pending
    const [codRow] = await query('SELECT status FROM orders WHERE id = ?', [codOrderId]);
    assert.equal(codRow.status, 'pending');
    const [paidRow] = await query('SELECT status, payment_status FROM orders WHERE id = ?', [paidOrderId]);
    assert.equal(paidRow.status, 'pending');
    assert.equal(paidRow.payment_status, 'paid');

    // Kiểm tra tự huỷ ngay khi gọi GET /api/payments/:code/status trên đơn quá hạn mới
    const expOrd2 = await call('POST', '/api/orders', {
      token: custTok,
      body: {
        items: [{ itemType: 'product', productId: `p${v.product_id}`, sizeId: v.variant_code, quantity: 1 }],
        paymentMethod: 'vietqr',
        customer: { fullName: 'Khách Hết Hạn 2', phone: '0912345678', email: 'khach@bakery.vn' },
        shippingAddress: '12 Lê Lợi, Quận 1, TP. Hồ Chí Minh',
        deliveryDate: futureDate(3),
        deliverySlot: '14:00 – 16:00',
      },
    });
    assert.equal(expOrd2.status, 201);
    trackOrder(expOrd2.data);
    const expOrderId2 = Number(expOrd2.data.id.slice(1));
    await query('UPDATE payments SET expires_at = DATE_SUB(NOW(), INTERVAL 2 MINUTE) WHERE order_id = ?', [expOrderId2]);

    const stRes = await call('GET', `/api/payments/${encodeURIComponent(expOrd2.data.payment.referenceCode)}/status`);
    assert.equal(stRes.status, 200);
    assert.equal(stRes.data.status, 'expired');
    const [expRow2] = await query('SELECT status FROM orders WHERE id = ?', [expOrderId2]);
    assert.equal(expRow2.status, 'cancelled');
    const stockFinal = Number((await query('SELECT stock FROM product_variants WHERE id = ?', [v.variant_id]))[0].stock);
    assert.equal(stockFinal, stockStart - 2);
  });
});

describe('2. Bảo vệ API tra cứu đơn hàng: không lộ PII khách hàng', () => {
  it('GET /api/orders/my bắt buộc đăng nhập (401), bỏ qua tham số phone/email và chỉ trả đơn của chính user', async () => {
    // Không token (kể cả truyền ?phone=... hay ?email=...) -> 401
    assert.equal((await call('GET', '/api/orders/my')).status, 401);
    assert.equal((await call('GET', '/api/orders/my?phone=0912345678')).status, 401);
    assert.equal((await call('GET', '/api/orders/my?email=khach@bakery.vn')).status, 401);

    // Đăng nhập khách 2 mới tạo (chưa có đơn nào), truyền ?phone của khách 1 -> vẫn chỉ trả []
    const otherEmail = `othercust.${Date.now()}@example.com`;
    const reg = await call('POST', '/api/auth/register', {
      body: { fullName: 'Khách Khác', email: otherEmail, phone: '0988777666', password: 'Password123!' },
    });
    assert.equal(reg.status, 201);
    createdUserIds.push(Number(reg.data.user.id.slice(1)));

    const otherMy = await call('GET', '/api/orders/my?phone=0912345678&email=khach@bakery.vn', {
      token: reg.data.token,
    });
    assert.equal(otherMy.status, 200);
    assert.deepEqual(otherMy.data, []);

    // Khách seed (khach@bakery.vn) chỉ thấy đơn của mình, không có password_hash hay changedBy nội bộ
    const custMy = await call('GET', '/api/orders/my', { token: custTok });
    assert.equal(custMy.status, 200);
    assert.ok(Array.isArray(custMy.data) && custMy.data.length > 0);
    const rawJson = JSON.stringify(custMy.data);
    assert.ok(!rawJson.includes('password_hash'), 'không được lộ password_hash');
    assert.ok(!rawJson.includes('"changedBy"'), 'không được lộ changedBy nội bộ cho khách');
  });

  it('GET /api/orders/:id bắt buộc đăng nhập (401); user khác / thiếu orders.view nhận 404; chủ đơn và staff có orders.view nhận 200', async () => {
    const ord = await call('POST', '/api/orders', { token: custTok, body: sampleProductOrder() });
    assert.equal(ord.status, 201);
    trackOrder(ord.data);

    // Không token -> 401
    assert.equal((await call('GET', `/api/orders/${ord.data.orderCode}`)).status, 401);
    assert.equal((await call('GET', `/api/orders/${ord.data.id}`)).status, 401);

    // User khác -> 404 (không phân biệt "không tồn tại" vs "không phải của bạn")
    const otherEmail = `peek.${Date.now()}@example.com`;
    const reg = await call('POST', '/api/auth/register', {
      body: { fullName: 'Người Khác', email: otherEmail, phone: '0977111222', password: 'Password123!' },
    });
    assert.equal(reg.status, 201);
    createdUserIds.push(Number(reg.data.user.id.slice(1)));

    const otherView = await call('GET', `/api/orders/${ord.data.orderCode}`, { token: reg.data.token });
    assert.equal(otherView.status, 404);
    assert.equal(otherView.data.code, 'ORDER_NOT_FOUND');

    // Nhân sự KHÔNG có quyền orders.view -> 404
    const noOrdRole = await call('POST', '/api/admin/roles', {
      token: adminTok,
      body: { name: 'Chỉ xem tổng quan', permissions: ['dashboard.view'] },
    });
    assert.equal(noOrdRole.status, 201);
    createdRoleCodes.push(noOrdRole.data.code);
    const noOrdEmail = `noord.${Date.now()}@bakery.vn`;
    const noOrdStaff = await call('POST', '/api/admin/staff', {
      token: adminTok,
      body: { fullName: 'Nhân sự không xem đơn', email: noOrdEmail, phone: '0909333444', password: 'TempPassword1!', role: noOrdRole.data.code },
    });
    createdUserIds.push(Number(noOrdStaff.data.id.slice(1)));
    const noOrdTok = await tokenOf(noOrdEmail, 'TempPassword1!');
    await call('POST', '/api/auth/change-password', {
      token: noOrdTok,
      body: { currentPassword: 'TempPassword1!', newPassword: 'NewPassword2@' },
    });
    assert.equal((await call('GET', `/api/orders/${ord.data.orderCode}`, { token: noOrdTok })).status, 404);

    // Đúng chủ đơn -> 200 (không chứa changedBy hay password_hash)
    const ownerView = await call('GET', `/api/orders/${ord.data.orderCode}`, { token: custTok });
    assert.equal(ownerView.status, 200);
    assert.equal(ownerView.data.orderCode, ord.data.orderCode);
    assert.ok(!JSON.stringify(ownerView.data).includes('"changedBy"'));

    // Nhân sự có orders.view -> 200
    const staffView = await call('GET', `/api/orders/${ord.data.orderCode}`, { token: staffTok });
    assert.equal(staffView.status, 200);
    assert.equal(staffView.data.orderCode, ord.data.orderCode);
  });

  it('POST /api/orders/lookup chỉ trả dữ liệu tối thiểu khi khớp cả orderCode + phone, che SĐT và địa chỉ; GET cũ bị chặn; spam bị rate-limit 429', async () => {
    const ord = await call('POST', '/api/orders', {
      body: sampleProductOrder({
        customer: { fullName: 'Khách Vãng Lai', phone: '0912345678', email: 'secret.guest@example.com' },
        shippingAddress: '12 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
        note: 'Ghi chú riêng tư của khách',
      }),
    });
    assert.equal(ord.status, 201);
    trackOrder(ord.data);

    // GET /api/orders/lookup không còn mở công khai (hoặc đòi auth 401 / 404)
    const oldGet = await call('GET', `/api/orders/lookup?q=${encodeURIComponent(ord.data.orderCode)}`);
    assert.ok(oldGet.status === 401 || oldGet.status === 404 || oldGet.status === 405, `GET /lookup phải bị chặn, nhận ${oldGet.status}`);

    // Thiếu phone hoặc sai phone hoặc sai orderCode -> 404 chung chung
    const missingPhone = await call('POST', '/api/orders/lookup', { body: { orderCode: ord.data.orderCode } });
    assert.equal(missingPhone.status, 404);
    const wrongPhone = await call('POST', '/api/orders/lookup', { body: { orderCode: ord.data.orderCode, phone: '0999999999' } });
    assert.equal(wrongPhone.status, 404);
    const wrongCode = await call('POST', '/api/orders/lookup', { body: { orderCode: 'DH999999', phone: '0912345678' } });
    assert.equal(wrongCode.status, 404);
    assert.equal(wrongPhone.data.message, wrongCode.data.message);

    // Khớp cả orderCode + phone -> 200 với dữ liệu tối thiểu đã che PII
    const ok = await call('POST', '/api/orders/lookup', {
      body: { orderCode: ord.data.orderCode, phone: '0912-345-678' },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.orderCode, ord.data.orderCode);
    assert.equal(ok.data.status, 'pending');
    assert.equal(ok.data.total, ord.data.total);
    assert.equal(ok.data.paymentMethod, 'vietqr');
    assert.equal(ok.data.paymentStatus, 'unpaid');
    assert.equal(ok.data.phoneMasked, '0912***678');
    assert.equal(ok.data.shippingArea, 'Quận 1, TP. Hồ Chí Minh');
    assert.ok(Array.isArray(ok.data.items) && ok.data.items.length === 1);

    const raw = JSON.stringify(ok.data);
    assert.ok(!raw.includes('0912345678'), 'không được chứa số điện thoại đầy đủ');
    assert.ok(!raw.includes('12 Lê Lợi'), 'không được chứa số nhà/tên đường chi tiết');
    assert.ok(!raw.includes('secret.guest@example.com'), 'không được trả email');
    assert.ok(!raw.includes('Ghi chú riêng tư'), 'không được trả ghi chú');
    assert.equal(ok.data.id, undefined, 'không trả id nội bộ');
    assert.equal(ok.data.userId, undefined, 'không trả userId');
    assert.equal(ok.data.email, undefined, 'không trả email');
    assert.equal(ok.data.note, undefined, 'không trả note');
    assert.equal(ok.data.payment, undefined, 'không trả chi tiết tài khoản/thanh toán nhạy cảm');

    // Spam quá giới hạn theo IP -> 429 TOO_MANY_REQUESTS
    process.env.RATE_LIMIT_DISABLED = 'false';
    try {
      let got429 = false;
      for (let i = 0; i < 15; i++) {
        const res = await call('POST', '/api/orders/lookup', {
          body: { orderCode: 'DH999999', phone: '0900000000' },
        });
        if (res.status === 429) {
          got429 = true;
          assert.equal(res.data.code, 'TOO_MANY_REQUESTS');
          break;
        }
      }
      assert.ok(got429, 'POST /api/orders/lookup phải bị rate-limit 429 khi spam');
    } finally {
      process.env.RATE_LIMIT_DISABLED = 'true';
    }
  });
});

describe('3. Định giá bánh thiết kế riêng hoàn toàn ở server', () => {
  function sampleCustomItem(optionOverrides = {}, itemOverrides = {}) {
    return {
      itemType: 'custom',
      quantity: 1,
      customOptions: {
        sizeId: '20cm-1',       // 520,000 (tiers: 1, minLeadHours: 4)
        spongeId: 'socola',     // +30,000
        creamId: 'cream-cheese',// +70,000
        colorId: 'hong-phan',   // +0
        fillingId: 'mut-dau',   // +45,000
        toppingIds: ['dau-tay', 'macaron'], // +60,000 + 80,000 = +140,000
        inscription: 'Chúc mừng sinh nhật',
        notes: 'Ít ngọt',
        deliveryDate: futureDate(6),
        deliverySlot: '10:00 – 12:00',
        ...optionOverrides,
      },
      ...itemOverrides,
    };
  }

  it('gửi unitPrice/price giả không ảnh hưởng kết quả; tổng tiền khớp công thức từ custom_cake_options và lưu snapshot JSON', async () => {
    // 520,000 + 30,000 + 70,000 + 0 + 45,000 + 60,000 + 80,000 = 805,000 VND / bánh
    const r = await call('POST', '/api/orders', {
      token: custTok,
      body: {
        items: [sampleCustomItem({}, { unitPrice: 1, price: 500, quantity: 2 })],
        subtotal: 2,
        shippingFee: 0,
        total: 2,
        paymentMethod: 'vietqr',
        customer: { fullName: 'Khách Thiết Kế', phone: '0912345678', email: 'khach@bakery.vn' },
        shippingAddress: '12 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
        deliveryDate: futureDate(6),
        deliverySlot: '10:00 – 12:00',
      },
    });
    assert.equal(r.status, 201);
    trackOrder(r.data);

    assert.equal(r.data.items.length, 1);
    assert.equal(r.data.items[0].unitPrice, 805000);
    assert.equal(r.data.items[0].lineTotal, 1610000);
    assert.equal(r.data.subtotal, 1610000);
    assert.equal(r.data.shippingFee, 0); // >= 500,000 miễn phí giao hàng
    assert.equal(r.data.total, 1610000);

    // Kiểm tra snapshot JSON lưu trong order_items
    const snap = typeof r.data.items[0].customOptions === 'string'
      ? JSON.parse(r.data.items[0].customOptions)
      : r.data.items[0].customOptions;
    assert.equal(snap.sizeId, '20cm-1');
    assert.equal(snap.spongeId, 'socola');
    assert.equal(snap.computedUnitPrice, 805000);
    assert.deepEqual(snap.toppingIds, ['dau-tay', 'macaron']);
  });

  it('từ chối 400 khi mã tuỳ chọn không tồn tại, đã tắt (is_active=0), thiếu nhóm bắt buộc, trùng topping hoặc dư khoá lạ', async () => {
    const baseDelivery = futureDate(6);
    const baseOrder = (item) => ({
      items: [item],
      paymentMethod: 'cod',
      customer: { fullName: 'Test Validate', phone: '0912345678', email: 'khach@bakery.vn' },
      shippingAddress: '12 Lê Lợi, Q1, TP.HCM',
      deliveryDate: baseDelivery,
      deliverySlot: '10:00 – 12:00',
    });

    // Mã không tồn tại
    const badCode = await call('POST', '/api/orders', {
      token: custTok,
      body: baseOrder(sampleCustomItem({ sizeId: '99cm-fake' })),
    });
    assert.equal(badCode.status, 400);
    assert.equal(badCode.data.code, 'INVALID_CUSTOM_OPTION');

    // Thiếu nhóm bắt buộc (fillingId)
    const missingReq = await call('POST', '/api/orders', {
      token: custTok,
      body: baseOrder(sampleCustomItem({ fillingId: undefined })),
    });
    assert.equal(missingReq.status, 400);
    assert.equal(missingReq.data.code, 'INVALID_CUSTOM_OPTION');

    // Trùng topping
    const dupTop = await call('POST', '/api/orders', {
      token: custTok,
      body: baseOrder(sampleCustomItem({ toppingIds: ['dau-tay', 'dau-tay'] })),
    });
    assert.equal(dupTop.status, 400);
    assert.equal(dupTop.data.code, 'INVALID_CUSTOM_OPTION');

    // Dư khoá tuỳ chọn lạ
    const extraKey = await call('POST', '/api/orders', {
      token: custTok,
      body: baseOrder(sampleCustomItem({ unknownOptionGroup: 'abc' })),
    });
    assert.equal(extraKey.status, 400);
    assert.equal(extraKey.data.code, 'INVALID_CUSTOM_OPTION');

    // Tuỳ chọn đã bị tắt (is_active = 0)
    await query("UPDATE custom_cake_options SET is_active = 0 WHERE option_type = 'topping' AND option_code = 'macaron'");
    try {
      const inactiveRes = await call('POST', '/api/orders', {
        token: custTok,
        body: baseOrder(sampleCustomItem({ toppingIds: ['macaron'] })),
      });
      assert.equal(inactiveRes.status, 400);
      assert.equal(inactiveRes.data.code, 'INVALID_CUSTOM_OPTION');
    } finally {
      await query("UPDATE custom_cake_options SET is_active = 1 WHERE option_type = 'topping' AND option_code = 'macaron'");
    }
  });

  it('kiểm tra thời gian đặt trước tối thiểu (lead time) và giới hạn số bánh mỗi ngày ngay ở server', async () => {
    // Bánh 3 tầng (3t-24-18-12) cần đặt trước tối thiểu 48 giờ -> đặt ngày hôm nay/ngày mai (< 48h) phải bị 400 LEAD_TIME_TOO_SHORT
    const tooSoonDate = futureDate(1);
    const leadRes = await call('POST', '/api/orders', {
      token: custTok,
      body: {
        items: [sampleCustomItem({ sizeId: '3t-24-18-12', deliveryDate: tooSoonDate, deliverySlot: '08:00 – 10:00' })],
        paymentMethod: 'cod',
        customer: { fullName: 'Test LeadTime', phone: '0912345678', email: 'khach@bakery.vn' },
        shippingAddress: '12 Lê Lợi, Q1, TP.HCM',
        deliveryDate: tooSoonDate,
        deliverySlot: '08:00 – 10:00',
      },
    });
    assert.equal(leadRes.status, 400);
    assert.equal(leadRes.data.code, 'LEAD_TIME_TOO_SHORT');

    // Ngày đã kín lịch (max_custom_cakes_per_day = 10): đặt 10 cái -> OK, đặt thêm 1 cái cùng ngày -> 409 DAILY_CAPACITY_FULL
    const busyDate = futureDate(12);
    const fill10 = await call('POST', '/api/orders', {
      token: custTok,
      body: {
        items: [sampleCustomItem({ deliveryDate: busyDate }, { quantity: 10 })],
        paymentMethod: 'cod',
        customer: { fullName: 'Đặt 10 bánh', phone: '0912345678', email: 'khach@bakery.vn' },
        shippingAddress: '12 Lê Lợi, Q1, TP.HCM',
        deliveryDate: busyDate,
        deliverySlot: '14:00 – 16:00',
      },
    });
    assert.equal(fill10.status, 201);
    trackOrder(fill10.data);

    const overflow = await call('POST', '/api/orders', {
      token: custTok,
      body: {
        items: [sampleCustomItem({ deliveryDate: busyDate }, { quantity: 1 })],
        paymentMethod: 'cod',
        customer: { fullName: 'Đặt cái thứ 11', phone: '0912345678', email: 'khach@bakery.vn' },
        shippingAddress: '12 Lê Lợi, Q1, TP.HCM',
        deliveryDate: busyDate,
        deliverySlot: '14:00 – 16:00',
      },
    });
    assert.equal(overflow.status, 409);
    assert.equal(overflow.data.code, 'DAILY_CAPACITY_FULL');
  });
});
