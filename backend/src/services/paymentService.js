// paymentService.js – 3 đường xác nhận thanh toán duy nhất (đều chạy trong transaction, kiểm tra đúng mã + đúng số tiền + idempotent):
//   1. POST /api/admin/orders/:id/confirm-payment  (nhân sự có orders.view + orders.update, ghi audit_logs)
//   2. POST /api/payments/:code/simulate           (chỉ chạy khi PAYMENT_SANDBOX=true và NODE_ENV !== 'production')
//   3. POST /api/webhooks/sepay                    (không JWT, xác thực HMAC-SHA256 trên raw body)
import { query, queryOne, withTransaction } from '../config/db.js';
import { isPaymentSandboxEnabled, getSepayWebhookSecret } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';
import { parseId } from '../utils/ids.js';
import { recordAudit } from '../utils/audit.js';
import { verifySepaySignature } from './sepayVerifier.js';
import { fetchOrderById, restoreOrderStockTx } from './orderService.js';

function normalizeCode(v) {
  return String(v || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

function extractOrderCodeFromText(text) {
  const m = /\b(DH\d{4,12})\b/i.exec(String(text || ''));
  return m ? m[1].toUpperCase() : null;
}

/**
 * Hàm lõi xác nhận thanh toán trong cùng transaction.
 * Khoá dòng payment + order bằng FOR UPDATE, kiểm tra:
 *   - chống trùng provider_tx_id (nếu có)
 *   - đơn chưa bị huỷ
 *   - thanh toán chưa hết hạn (expires_at)
 *   - đúng mã/nội dung tham chiếu
 *   - đúng số tiền nguyên khớp payments.amount
 *   - idempotent nếu đã thanh toán trước đó (không đổi confirmed_at, không ghi trùng audit)
 */
async function confirmPaymentTx(conn, {
  orderLookup,       // { orderId?, orderCode?, referenceCode? }
  expectedAmount,
  expectedRef,
  provider,          // 'admin' | 'sandbox' | 'sepay'
  providerTxId = null,
  actorId = null,
  note = '',
  req = null,
}) {
  // 1. Chống xử lý trùng theo mã giao dịch cổng thanh toán (idempotent tuyệt đối)
  if (provider && providerTxId) {
    const [dupRows] = await conn.query(
      'SELECT id, order_id, status FROM payments WHERE provider = ? AND provider_tx_id = ? LIMIT 1 FOR UPDATE',
      [provider, providerTxId],
    );
    if (dupRows?.[0]) {
      return { orderId: dupRows[0].order_id, alreadyPaid: true };
    }
  }

  // 2. Khoá đơn hàng theo id / orderCode / referenceCode (tránh JOIN trong FOR UPDATE để tương thích MariaDB 10.4)
  let orderId = null;
  if (orderLookup.orderId) {
    const [oRows] = await conn.query('SELECT id FROM orders WHERE id = ? LIMIT 1 FOR UPDATE', [orderLookup.orderId]);
    orderId = oRows?.[0]?.id || null;
  } else if (orderLookup.orderCode) {
    const [oRows] = await conn.query('SELECT id FROM orders WHERE order_code = ? LIMIT 1 FOR UPDATE', [orderLookup.orderCode]);
    orderId = oRows?.[0]?.id || null;
  } else if (orderLookup.referenceCode) {
    const [pRows] = await conn.query(
      'SELECT order_id FROM payments WHERE reference_code = ? LIMIT 1 FOR UPDATE',
      [orderLookup.referenceCode],
    );
    if (pRows?.[0]?.order_id) {
      const [oRows] = await conn.query('SELECT id FROM orders WHERE id = ? LIMIT 1 FOR UPDATE', [pRows[0].order_id]);
      orderId = oRows?.[0]?.id || null;
    }
  }

  if (!orderId) {
    throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán khớp mã đơn.');
  }

  const [oDetailRows] = await conn.query(
    'SELECT id, order_code, status, payment_method, payment_status, total_amount FROM orders WHERE id = ? LIMIT 1 FOR UPDATE',
    [orderId],
  );
  const order = oDetailRows?.[0];
  if (!order) {
    throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
  }

  const [payRows] = await conn.query(
    `SELECT id, order_id, payment_method, amount, reference_code, status, provider, provider_tx_id,
            expires_at, confirmed_at,
            (expires_at IS NOT NULL AND expires_at < NOW()) AS is_expired_now
     FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE`,
    [order.id],
  );
  const payment = payRows?.[0];
  if (!payment) {
    throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy bản ghi thanh toán của đơn hàng.');
  }

  // 3. Kiểm tra đơn đã bị huỷ
  if (order.status === 'cancelled') {
    throw new HttpError(400, 'ORDER_CANCELLED', 'Đơn hàng đã bị huỷ, không thể xác nhận thanh toán.');
  }

  // 4. Kiểm tra đúng nội dung chuyển khoản / mã tham chiếu (nếu có truyền lên)
  if (expectedRef !== undefined && expectedRef !== null && String(expectedRef).trim() !== '') {
    const normIn = normalizeCode(expectedRef);
    const normRef = normalizeCode(payment.reference_code);
    const normOrder = normalizeCode(order.order_code);
    if (normIn !== normRef && normIn !== normOrder) {
      throw new HttpError(400, 'INVALID_REFERENCE', 'Nội dung chuyển khoản / mã tham chiếu không khớp đơn hàng.');
    }
  }

  // 5. Kiểm tra ĐÚNG số tiền (từ server payments.amount)
  const amtNum = Number(expectedAmount);
  if (!Number.isInteger(amtNum) || amtNum <= 0 || amtNum !== Number(payment.amount)) {
    throw new HttpError(400, 'AMOUNT_MISMATCH', 'Số tiền thanh toán không khớp với tổng tiền đơn hàng.', {
      expected: Number(payment.amount),
      received: Number.isFinite(amtNum) ? amtNum : null,
    });
  }

  // 6. Idempotent: nếu giao dịch đã ở trạng thái paid thì trả thành công, không ghi đè confirmed_at hay audit trùng
  if (payment.status === 'paid' && order.payment_status === 'paid') {
    return { orderId: order.id, alreadyPaid: true };
  }

  // 7. Kiểm tra thời hạn thanh toán (expires_at)
  if (payment.status === 'expired' || Number(payment.is_expired_now) === 1) {
    throw new HttpError(
      400,
      'PAYMENT_EXPIRED',
      'Giao dịch thanh toán đã hết hạn, không thể xác nhận.',
      { _expiredPaymentId: payment.id },
    );
  }

  if (payment.status !== 'pending') {
    throw new HttpError(400, 'INVALID_PAYMENT_STATE', `Không thể xác nhận giao dịch đang ở trạng thái ${payment.status}.`);
  }

  // 8. Cập nhật nguyên tử payments + orders
  await conn.query(
    `UPDATE payments
     SET status = 'paid',
         provider = ?,
         provider_tx_id = COALESCE(?, provider_tx_id),
         confirmed_at = NOW()
     WHERE id = ? AND status = 'pending'`,
    [provider, providerTxId || null, payment.id],
  );
  await conn.query(
    "UPDATE orders SET payment_status = 'paid', updated_at = NOW() WHERE id = ?",
    [order.id],
  );

  // 9. Ghi audit_logs trong cùng transaction
  await recordAudit({
    userId: actorId,
    action: 'payment.confirm',
    targetType: 'order',
    targetId: String(order.id),
    detail: {
      orderCode: order.order_code,
      referenceCode: payment.reference_code,
      amount: Number(payment.amount),
      provider,
      providerTxId: providerTxId || undefined,
      note: note || undefined,
    },
  }, req, conn);

  return { orderId: order.id, alreadyPaid: false };
}

/* ======================================================================
   0a. Tự động huỷ đơn chuyển khoản/VietQR quá hạn expires_at và hoàn tồn 1 lần
   ====================================================================== */
const EXPIRE_REASON = 'Hết hạn thanh toán';
let sweepInProgress = false;

export async function expireSinglePaymentIfOverdue(paymentId, req = null) {
  if (!paymentId) return false;
  return withTransaction(async (conn) => {
    const [payRows] = await conn.query(
      `SELECT id, order_id, payment_method, reference_code, status, expires_at,
              (expires_at IS NOT NULL AND expires_at < NOW()) AS is_expired_now
       FROM payments WHERE id = ? LIMIT 1 FOR UPDATE`,
      [paymentId],
    );
    const payment = payRows?.[0];
    if (!payment || payment.payment_method === 'cod' || payment.status === 'paid') {
      return false;
    }
    if (payment.status !== 'expired' && Number(payment.is_expired_now) !== 1) {
      return false;
    }

    const [orderRows] = await conn.query(
      'SELECT id, order_code, status, payment_status FROM orders WHERE id = ? LIMIT 1 FOR UPDATE',
      [payment.order_id],
    );
    const order = orderRows?.[0];
    if (!order || order.payment_status === 'paid') {
      return false;
    }

    if (payment.status === 'pending') {
      await conn.query("UPDATE payments SET status = 'expired' WHERE id = ? AND status = 'pending'", [payment.id]);
    }

    // Chỉ huỷ và hoàn tồn nếu đơn vẫn đang pending + unpaid (idempotent, chống chạy trùng)
    if (order.status !== 'pending') {
      return false;
    }

    const [upd] = await conn.query(
      "UPDATE orders SET status = 'cancelled', updated_at = NOW() WHERE id = ? AND status = 'pending' AND payment_status = 'unpaid'",
      [order.id],
    );
    if (!upd.affectedRows) return false;

    await conn.query(
      'INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, ?, NULL, ?)',
      [order.id, 'cancelled', EXPIRE_REASON],
    );

    await restoreOrderStockTx(order.id, null, EXPIRE_REASON, conn);

    await recordAudit({
      userId: null,
      action: 'order.cancel',
      targetType: 'order',
      targetId: String(order.id),
      detail: {
        orderCode: order.order_code,
        referenceCode: payment.reference_code,
        source: 'payment_expired_auto',
        before: 'pending',
        after: 'cancelled',
        reason: EXPIRE_REASON,
      },
    }, req, conn);

    return true;
  });
}

export async function sweepExpiredUnpaidOrders({ batchSize = 20 } = {}) {
  if (sweepInProgress) return { scanned: 0, cancelled: 0, skipped: true };
  sweepInProgress = true;
  try {
    const safeBatch = Math.min(100, Math.max(1, Number(batchSize) || 20));
    const candidates = await query(
      `SELECT p.id
       FROM payments p
       INNER JOIN orders o ON o.id = p.order_id
       WHERE p.payment_method IN ('vietqr', 'bank')
         AND p.status IN ('pending', 'expired')
         AND p.expires_at IS NOT NULL
         AND p.expires_at < NOW()
         AND o.status = 'pending'
         AND o.payment_status = 'unpaid'
       ORDER BY p.expires_at ASC
       LIMIT ?`,
      [safeBatch],
    );

    let cancelled = 0;
    for (const c of candidates) {
      const didCancel = await expireSinglePaymentIfOverdue(c.id);
      if (didCancel) cancelled += 1;
    }
    return { scanned: candidates.length, cancelled };
  } finally {
    sweepInProgress = false;
  }
}

async function runConfirmPayment(txOptions) {
  try {
    return await withTransaction((conn) => confirmPaymentTx(conn, txOptions));
  } catch (error) {
    if (error?.code === 'PAYMENT_EXPIRED' && error?.details?._expiredPaymentId) {
      const pid = error.details._expiredPaymentId;
      delete error.details._expiredPaymentId;
      if (Object.keys(error.details).length === 0) error.details = undefined;
      try {
        await expireSinglePaymentIfOverdue(pid, txOptions.req || null);
      } catch (e) {
        console.warn('[payment] Không thể tự huỷ đơn hết hạn:', e?.message || e);
      }
    }
    throw error;
  }
}

/* ======================================================================
   0. Kiểm tra trạng thái thanh toán công khai: GET /api/payments/:code/status
      Chỉ tra theo đúng mã tham chiếu khó đoán (reference_code), trả tối thiểu
      { orderCode, status, amount, expiresAt }, tuyệt đối KHÔNG trả PII khách.
   ====================================================================== */
export async function getPublicPaymentStatus(codeParam) {
  const norm = normalizeCode(codeParam);
  // Từ chối mã quá ngắn hoặc chỉ là mã đơn tuần tự (DH260001) không có hậu tố tham chiếu
  if (!norm || norm.length < 10 || /^DH\d{4,12}$/.test(norm)) {
    throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán.');
  }

  const row = await queryOne(
    `SELECT p.id AS payment_id, p.payment_method, p.status, p.amount, p.expires_at,
            o.order_code, o.status AS order_status, o.payment_status,
            (p.expires_at IS NOT NULL AND p.expires_at < NOW()) AS is_expired_now
     FROM payments p
     INNER JOIN orders o ON o.id = p.order_id
     WHERE p.reference_code = ?
     LIMIT 1`,
    [norm],
  );
  if (!row) {
    throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán.');
  }

  let status = row.status;
  if (row.order_status === 'cancelled' && status === 'pending') {
    status = 'failed';
  } else if (
    row.payment_method !== 'cod'
    && row.payment_status === 'unpaid'
    && (status === 'pending' || status === 'expired')
    && Number(row.is_expired_now) === 1
  ) {
    await expireSinglePaymentIfOverdue(row.payment_id);
    status = 'expired';
  }

  return {
    orderCode: row.order_code,
    status,
    amount: Number(row.amount),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
  };
}

/* ======================================================================
   0b. Huỷ đơn chuyển khoản/VietQR chưa thanh toán theo mã tham chiếu khó đoán:
       POST /api/payments/:code/cancel (công khai, rate-limit, idempotent)
   ====================================================================== */
export async function cancelPendingPaymentByCode(codeParam, body = {}, req = null) {
  const norm = normalizeCode(codeParam);
  // Từ chối mã quá ngắn hoặc mã đơn tuần tự (DH260001) để không thể đoán huỷ đơn người khác
  if (!norm || norm.length < 10 || /^DH\d{4,12}$/.test(norm)) {
    throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán.');
  }

  const reason = String(body?.reason || 'Khách huỷ thanh toán trước khi chuyển khoản').trim().slice(0, 250)
    || 'Khách huỷ thanh toán trước khi chuyển khoản';

  return withTransaction(async (conn) => {
    const [payRows] = await conn.query(
      `SELECT id, order_id, payment_method, amount, reference_code, status
       FROM payments WHERE reference_code = ? LIMIT 1 FOR UPDATE`,
      [norm],
    );
    const payment = payRows?.[0];
    if (!payment) {
      throw new HttpError(404, 'PAYMENT_NOT_FOUND', 'Không tìm thấy giao dịch thanh toán.');
    }
    if (payment.payment_method === 'cod') {
      throw new HttpError(400, 'CANNOT_CANCEL', 'Đơn COD không huỷ qua đường thanh toán trực tuyến.');
    }

    const [orderRows] = await conn.query(
      'SELECT id, order_code, status, payment_status FROM orders WHERE id = ? LIMIT 1 FOR UPDATE',
      [payment.order_id],
    );
    const order = orderRows?.[0];
    if (!order) {
      throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    }

    if (payment.status === 'paid' || order.payment_status === 'paid') {
      throw new HttpError(400, 'ALREADY_PAID', 'Đơn hàng đã được thanh toán, không thể huỷ qua mã QR.');
    }

    // Idempotent: nếu đơn đã bị huỷ trước đó, không hoàn tồn kho lần thứ hai
    if (order.status === 'cancelled') {
      if (payment.status === 'pending') {
        await conn.query("UPDATE payments SET status = 'failed' WHERE id = ?", [payment.id]);
      }
      return { ok: true, alreadyCancelled: true, orderCode: order.order_code, status: 'cancelled' };
    }

    if (order.status !== 'pending') {
      throw new HttpError(400, 'CANNOT_CANCEL', 'Đơn hàng đang được xử lý, không thể huỷ qua mã QR.');
    }

    if (payment.status !== 'pending' && payment.status !== 'expired') {
      throw new HttpError(400, 'CANNOT_CANCEL', 'Giao dịch không ở trạng thái có thể huỷ.');
    }

    await conn.query(
      "UPDATE orders SET status = 'cancelled', updated_at = NOW() WHERE id = ?",
      [order.id],
    );
    await conn.query(
      "UPDATE payments SET status = IF(status = 'expired', 'expired', 'failed') WHERE id = ?",
      [payment.id],
    );
    await conn.query(
      'INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, ?, NULL, ?)',
      [order.id, 'cancelled', reason],
    );

    await restoreOrderStockTx(order.id, null, reason, conn);

    await recordAudit({
      userId: null,
      action: 'order.cancel',
      targetType: 'order',
      targetId: String(order.id),
      detail: {
        orderCode: order.order_code,
        referenceCode: payment.reference_code,
        source: 'payment_qr_cancel',
        before: 'pending',
        after: 'cancelled',
        reason,
      },
    }, req, conn);

    return { ok: true, alreadyCancelled: false, orderCode: order.order_code, status: 'cancelled' };
  });
}

/* ======================================================================
   1. Admin xác nhận thanh toán: POST /api/admin/orders/:id/confirm-payment
   ====================================================================== */
export async function adminConfirmPayment(rawOrderId, body = {}, actorId, req = null) {
  const raw = String(rawOrderId || '').trim();
  const isCode = /^DH\d+$/i.test(raw);
  const orderId = isCode ? null : parseId('o', raw);
  if (!isCode && !orderId) {
    throw new HttpError(400, 'INVALID_ID', 'ID đơn hàng không hợp lệ.');
  }

  const { amount, referenceCode, note = '' } = body || {};
  const result = await runConfirmPayment({
    orderLookup: isCode ? { orderCode: raw.toUpperCase() } : { orderId },
    expectedAmount: amount,
    expectedRef: referenceCode,
    provider: 'admin',
    actorId,
    note: String(note || '').slice(0, 250),
    req,
  });

  const order = await fetchOrderById(result.orderId, { includeInternal: true });
  return { ...order, alreadyPaid: result.alreadyPaid };
}

/* ======================================================================
   2. Mô phỏng "Tôi đã chuyển khoản": POST /api/payments/:code/simulate
      CHỈ bật khi PAYMENT_SANDBOX=true (production luôn trả 404).
   ====================================================================== */
export async function simulatePayment(codeParam, body = {}, req = null) {
  if (!isPaymentSandboxEnabled()) {
    throw new HttpError(404, 'NOT_FOUND', 'Không tìm thấy đường dẫn yêu cầu.');
  }

  const rawCode = normalizeCode(codeParam);
  if (!rawCode) {
    throw new HttpError(400, 'INVALID_PAYMENT_CODE', 'Thiếu mã thanh toán.');
  }

  const isOrderCode = /^DH\d{4,12}$/.test(rawCode);
  const orderLookup = isOrderCode ? { orderCode: rawCode } : { referenceCode: rawCode };

  const result = await runConfirmPayment({
    orderLookup,
    expectedAmount: body?.amount,
    expectedRef: body?.referenceCode ?? rawCode,
    provider: 'sandbox',
    providerTxId: body?.txId ? String(body.txId).slice(0, 100) : null,
    actorId: null,
    note: 'Mô phỏng thanh toán sandbox',
    req,
  });

  const order = await fetchOrderById(result.orderId);
  return {
    ok: true,
    alreadyPaid: result.alreadyPaid,
    orderCode: order.orderCode,
    paymentStatus: order.paymentStatus,
    payment: order.payment,
  };
}

/* ======================================================================
   3. Webhook SePay: POST /api/webhooks/sepay (KHÔNG JWT, HMAC-SHA256)
   ====================================================================== */
export async function handleSepayWebhook(rawBody, body = {}, headers = {}, req = null) {
  const secret = getSepayWebhookSecret();
  // Không bao giờ bỏ qua xác thực chữ ký: thiếu secret -> 503, sai chữ ký -> 401
  verifySepaySignature({ rawBody, headers, secret });

  if (!body || typeof body !== 'object') {
    throw new HttpError(400, 'INVALID_PAYLOAD', 'Dữ liệu webhook SePay không hợp lệ.');
  }

  // Bỏ qua giao dịch tiền ra (chỉ xử lý tiền vào 'in')
  if (body.transferType && String(body.transferType).toLowerCase() !== 'in') {
    return { success: true, ignored: true };
  }

  const providerTxId = body.id !== undefined && body.id !== null ? String(body.id).trim() : '';
  const extractedCode =
    extractOrderCodeFromText(body.code) ||
    extractOrderCodeFromText(body.content) ||
    extractOrderCodeFromText(body.description);

  if (!extractedCode) {
    throw new HttpError(400, 'INVALID_PAYMENT_CODE', 'Không tìm thấy mã đơn hàng hợp lệ trong nội dung giao dịch SePay.');
  }

  const transferAmount = Number(body.transferAmount);
  const result = await runConfirmPayment({
    orderLookup: { orderCode: extractedCode },
    expectedAmount: transferAmount,
    expectedRef: extractedCode,
    provider: 'sepay',
    providerTxId: providerTxId || null,
    actorId: null,
    note: `SePay ${body.gateway || ''} ${body.referenceCode || ''}`.trim().slice(0, 250),
    req,
  });

  // Đúng quy ước SePay: trả { "success": true } kể cả khi giao dịch đã được xử lý trước đó
  return {
    success: true,
    alreadyProcessed: result.alreadyPaid,
  };
}
