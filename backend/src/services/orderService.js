// orderService.js – tạo đơn, tra cứu, cập nhật trạng thái, huỷ đơn.
// Trừ tồn kho nguyên tử trong transaction (không trừ nửa chừng).
// Giới hạn bánh làm theo đơn theo ngày (maxCustomCakesPerDay từ bảng settings).
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId, parseId } from '../utils/ids.js';
import { validateCoupon, incrementCouponUsage, calcDiscount } from './couponService.js';
import { clearCart, removeOrderedItems } from './cartService.js';
import { recordAudit } from '../utils/audit.js';
import { getBankInfo } from './settingsService.js';

/* ======================================================================
   Tiện ích
   ====================================================================== */

function pad(n, len = 6) { return String(n).padStart(len, '0'); }

/** Sinh mã đơn tiếp theo dạng DH26XXXX (khoá bảng để tránh trùng) */
async function nextOrderCode(conn) {
  const [row] = await conn.query(
    'SELECT order_code FROM orders ORDER BY id DESC LIMIT 1 FOR UPDATE',
  );
  const last = row?.[0]?.order_code ?? 'DH260000';
  const m = /^DH(\d+)$/.exec(last);
  const nextNum = m ? Number(m[1]) + 1 : 260001;
  return `DH${nextNum}`;
}

/* ---------- Ánh xạ DB → DTO ---------- */

function itemDto(r) {
  return {
    id: toApiId('oi', r.id),
    itemType: r.item_type,
    productId: r.product_id ? toApiId('p', r.product_id) : null,
    variantId: r.variant_id ? toApiId('v', r.variant_id) : null,
    productName: r.product_name,
    productSlug: r.product_slug,
    productImage: r.product_image,
    sizeLabel: r.size_label,
    flavorLabel: r.flavor_label,
    cakeNote: r.cake_note,
    customOptions: r.custom_options_json ?? null,
    isMadeToOrder: Boolean(r.is_made_to_order),
    unitPrice: Number(r.unit_price),
    quantity: r.quantity,
    lineTotal: Number(r.line_total),
  };
}

function timelineDto(r) {
  return {
    status: r.status,
    at: String(r.created_at),
    note: r.note ?? undefined,
    changedBy: r.changed_by_user_id ? toApiId('u', r.changed_by_user_id) : undefined,
  };
}

function orderDto(o, items = [], timeline = []) {
  return {
    id: toApiId('o', o.id),
    orderCode: o.order_code,
    userId: o.user_id ? toApiId('u', o.user_id) : null,
    couponCode: o.coupon_code ?? null,
    customer: {
      fullName: o.customer_name,
      phone: o.customer_phone,
      email: o.customer_email,
    },
    shippingAddress: o.shipping_address,
    deliveryDate: String(o.delivery_date).slice(0, 10),
    deliverySlot: o.delivery_slot,
    note: o.note ?? '',
    subtotal: Number(o.subtotal),
    shippingFee: Number(o.shipping_fee),
    discount: Number(o.discount_amount),
    total: Number(o.total_amount),
    paymentMethod: o.payment_method,
    paymentStatus: o.payment_status,
    status: o.status,
    createdAt: String(o.created_at),
    updatedAt: String(o.updated_at),
    items,
    timeline,
  };
}

/* ---------- Đọc chi tiết 1 đơn ---------- */

async function fetchOrderById(orderId) {
  const o = await queryOne('SELECT * FROM orders WHERE id = ? LIMIT 1', [orderId]);
  if (!o) return null;
  const items = await query(`
    SELECT oi.*
    FROM order_items oi
    WHERE oi.order_id = ?
    ORDER BY oi.id`, [orderId]);
  const timeline = await query(`
    SELECT * FROM order_status_history
    WHERE order_id = ? ORDER BY created_at ASC`, [orderId]);
  const pay = await queryOne(
    'SELECT payment_method, amount, reference_code, bank_code, account_no, status FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1',
    [orderId],
  );
  const dto = orderDto(o, items.map(itemDto), timeline.map(timelineDto));
  // Thông tin thanh toán để FE hiển thị nội dung chuyển khoản / VietQR của đúng đơn này
  dto.payment = pay
    ? {
        method: pay.payment_method,
        amount: Number(pay.amount),
        referenceCode: pay.reference_code,
        bank: pay.bank_code
          ? { bankId: pay.bank_code, accountNo: pay.account_no, accountName: null }
          : null,
        status: pay.status,
      }
    : null;
  return dto;
}

/* ======================================================================
   TẠO ĐƠN HÀNG (POST /orders)
   ====================================================================== */

/** Lấy giá trị setting từ DB, trả default nếu không có */
async function getSetting(key, defaultVal, conn = pool) {
  const row = await queryOne('SELECT setting_value, value_type FROM settings WHERE setting_key = ? LIMIT 1', [key], conn);
  if (!row) return defaultVal;
  if (row.value_type === 'number') return Number(row.setting_value) || defaultVal;
  if (row.value_type === 'boolean') return row.setting_value === 'true' || row.setting_value === '1';
  return row.setting_value ?? defaultVal;
}

export async function createOrder(body, userId, req = null) {
  const {
    items: rawItems = [],
    subtotal,
    couponCode,
    shippingFee = 30000,
    total,
    paymentMethod,
    paymentStatus = 'unpaid',
    customer = {},
    shippingAddress = '',
    note = '',
    deliveryDate,
    deliverySlot = '',
  } = body;

  if (!rawItems.length) throw new HttpError(400, 'EMPTY_CART', 'Giỏ hàng không có sản phẩm.');
  if (!['cod', 'bank', 'vietqr'].includes(paymentMethod)) {
    throw new HttpError(400, 'INVALID_PAYMENT_METHOD', 'Phương thức thanh toán không hợp lệ.');
  }
  if (!deliveryDate || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) {
    throw new HttpError(400, 'INVALID_DELIVERY_DATE', 'Ngày giao hàng không hợp lệ.');
  }

  const createdId = await withTransaction(async (conn) => {
    /* ---- 1. Validate và lock tồn kho ---- */
    const shortages = [];
    const stockUpdates = []; // { variantId, delta, stockAfter, productId }
    const orderItemsData = [];

    for (const item of rawItems) {
      const pid = parseId('p', item.productId);
      const vid = item.variantId ? parseId('v', item.variantId) : null;
      const sizeCode = typeof item.sizeId === 'string' && item.sizeId ? item.sizeId : null;
      const qty = Number(item.quantity) || 1;

      if (item.itemType === 'custom' || item.type === 'custom' || !pid) {
        // Bánh thiết kế riêng – không trừ tồn
        orderItemsData.push({
          itemType: 'custom',
          productId: null,
          variantId: null,
          productName: item.productName ?? item.name ?? 'Bánh thiết kế riêng',
          productSlug: null,
          productImage: item.productImage ?? item.image ?? null,
          sizeLabel: item.sizeLabel ?? null,
          flavorLabel: item.flavorLabel ?? null,
          cakeNote: item.cakeNote ?? item.note ?? null,
          customOptions: item.customOptions ?? item.customDetails ?? null,
          isMadeToOrder: 1,
          unitPrice: Number(item.unitPrice),
          quantity: qty,
          lineTotal: Number(item.unitPrice) * qty,
        });
        continue;
      }

      // Khoá dòng biến thể với SELECT ... FOR UPDATE để chống race condition.
      // Nhận cả id numeric (variantId) lẫn variant_code (sizeId: s16/box6...) từ FE.
      const variantWhere = vid ? 'AND pv.id = ?' : (sizeCode ? 'AND pv.variant_code = ?' : '');
      const variantParams = vid ? [pid, vid] : (sizeCode ? [pid, sizeCode] : [pid]);
      const [varRows] = await conn.query(
        `SELECT pv.id, pv.stock, pv.size_label, pv.variant_code,
                p.name AS product_name, p.slug AS product_slug, p.track_stock,
                (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = pv.product_id AND pi.is_primary = 1 LIMIT 1) AS product_image
         FROM product_variants pv
         INNER JOIN products p ON p.id = pv.product_id
         WHERE pv.product_id = ? ${variantWhere} AND pv.is_active = 1
         ORDER BY pv.sort_order ASC LIMIT 1 FOR UPDATE`,
        variantParams,
      );
      const pv = varRows?.[0];

      if (!pv) {
        shortages.push({ productId: item.productId, productName: item.productName ?? '?', sizeId: item.sizeId, sizeLabel: item.sizeLabel, requested: qty, available: 0 });
        continue;
      }

      const isMadeToOrder = !pv.track_stock;

      if (pv.track_stock && pv.stock < qty) {
        shortages.push({
          productId: toApiId('p', pid),
          productName: pv.product_name,
          sizeId: pv.variant_code,
          sizeLabel: pv.size_label,
          requested: qty,
          available: pv.stock,
        });
        continue;
      }

      if (pv.track_stock) {
        stockUpdates.push({ variantId: pv.id, delta: -qty, stockAfter: pv.stock - qty, productId: pid });
      }

      orderItemsData.push({
        itemType: 'product',
        productId: pid,
        variantId: pv.id,
        productName: pv.product_name,
        productSlug: pv.product_slug,
        productImage: pv.product_image ?? null,
        sizeLabel: pv.size_label,
        flavorLabel: item.flavorLabel ?? null,
        cakeNote: item.cakeNote ?? item.note ?? null,
        customOptions: item.customOptions ?? item.customDetails ?? null,
        isMadeToOrder: isMadeToOrder ? 1 : 0,
        unitPrice: Number(item.unitPrice),
        quantity: qty,
        lineTotal: Number(item.unitPrice) * qty,
      });
    }

    // Nếu có thiếu hàng → rollback ngay (không trừ nửa chừng)
    if (shortages.length > 0) {
      throw new HttpError(409, 'OUT_OF_STOCK',
        'Không đủ tồn kho cho một hoặc nhiều sản phẩm.', { shortages });
    }

    /* ---- 2. Kiểm tra giới hạn bánh làm theo đơn trong ngày ---- */
    const mtoCount = orderItemsData.filter((i) => i.isMadeToOrder).reduce((s, i) => s + i.quantity, 0);
    if (mtoCount > 0) {
      const maxPerDay = await getSetting('max_custom_cakes_per_day', 10, conn);
      const [countRows] = await conn.query(
        `SELECT COALESCE(SUM(oi.quantity), 0) AS cnt
         FROM order_items oi
         INNER JOIN orders o ON o.id = oi.order_id
         WHERE oi.is_made_to_order = 1 AND o.delivery_date = ? AND o.status <> 'cancelled'`,
        [deliveryDate],
      );
      const current = Number(countRows?.[0]?.cnt ?? 0);
      if (current + mtoCount > maxPerDay) {
        throw new HttpError(409, 'DAILY_CAPACITY_FULL',
          `Ngày ${deliveryDate} đã kín lịch bánh làm theo đơn.`,
          { deliveryDate, current, requested: mtoCount, limit: maxPerDay });
      }
    }

    /* ---- 3. Validate mã giảm giá (nếu có) ---- */
    let couponId = null;
    let discountAmount = 0;

    if (couponCode) {
      try {
        const coupon = await validateCoupon(couponCode, subtotal);
        couponId = parseId('cp', coupon.id);
        discountAmount = calcDiscount(coupon, subtotal, shippingFee);
      } catch (e) {
        // Nếu mã lỗi thì vẫn tạo đơn không có mã (FE đã validate trước)
        // nhưng API contract yêu cầu báo lỗi → re-throw
        throw e;
      }
    }

    /* ---- 4. Mã đơn: dùng mã khách đã thấy trên VietQR nếu còn свобод ---- */
    const previewCode = typeof body.orderCode === 'string' ? body.orderCode.trim().toUpperCase() : '';
    let orderCode;
    if (/^DH\d{4,12}$/.test(previewCode)) {
      const clash = await queryOne('SELECT id FROM orders WHERE order_code = ? LIMIT 1', [previewCode], conn);
      orderCode = clash ? await nextOrderCode(conn) : previewCode;
    } else {
      orderCode = await nextOrderCode(conn);
    }

    /* ---- 5. Tính tổng tiền server-side để tránh giả mạo ---- */
    const serverSubtotal = orderItemsData.reduce((s, i) => s + i.lineTotal, 0);
    const serverShipping = Number(shippingFee);
    const serverTotal = Math.max(0, serverSubtotal + serverShipping - discountAmount);

    /* ---- 6. Lưu đơn hàng ---- */
    const [orderResult] = await conn.query(
      `INSERT INTO orders
         (order_code, user_id, coupon_id, coupon_code,
          customer_name, customer_phone, customer_email,
          shipping_address, delivery_date, delivery_slot, note,
          subtotal, shipping_fee, discount_amount, total_amount,
          payment_method, payment_status, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
      [
        orderCode, userId ?? null, couponId, couponCode?.toUpperCase() ?? null,
        customer.fullName ?? '', customer.phone ?? '', customer.email ?? '',
        shippingAddress, deliveryDate, deliverySlot, note,
        serverSubtotal, serverShipping, discountAmount, serverTotal,
        paymentMethod, paymentStatus,
      ],
    );
    const orderId = orderResult.insertId;

    /* ---- 7. Lưu order_items ---- */
    for (const item of orderItemsData) {
      await conn.query(
        `INSERT INTO order_items
           (order_id, item_type, product_id, variant_id, product_name, product_slug,
            product_image, size_label, flavor_label, cake_note, custom_options_json,
            is_made_to_order, unit_price, quantity, line_total)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderId, item.itemType, item.productId, item.variantId,
          item.productName, item.productSlug, item.productImage,
          item.sizeLabel, item.flavorLabel, item.cakeNote,
          item.customOptions ? JSON.stringify(item.customOptions) : null,
          item.isMadeToOrder, item.unitPrice, item.quantity, item.lineTotal,
        ],
      );
    }

    /* ---- 8. Trừ tồn kho + ghi nhật ký inventory ---- */
    for (const { variantId, delta, stockAfter, productId } of stockUpdates) {
      await conn.query(
        'UPDATE product_variants SET stock = stock + ? WHERE id = ?',
        [delta, variantId], // delta âm → trừ
      );
      await conn.query(
        `INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, created_by)
         VALUES (?, ?, ?, 'sale', ?, ?)`,
        [variantId, delta, stockAfter, orderId, userId ?? null],
      );
    }

    /* ---- 9. Tăng lượt dùng coupon ---- */
    if (couponId) await incrementCouponUsage(couponId, conn);

    /* ---- 10. Ghi timeline trạng thái ban đầu ---- */
    await conn.query(
      'INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, ?, ?, ?)',
      [orderId, 'pending', userId ?? null, 'Đơn hàng mới được tạo.'],
    );

    /* ---- 11. Tạo bản ghi payments (đủ thông tin đối soát từng đơn) ---- */
    const bankInfo = await getBankInfo();
    const refCode = `TBM ${orderCode}`;
    await conn.query(
      `INSERT INTO payments (order_id, payment_method, amount, reference_code, bank_code, account_no, status, confirmed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, IF(? = 'paid', NOW(), NULL))`,
      [orderId, paymentMethod, serverTotal, refCode,
       paymentMethod === 'cod' ? null : bankInfo.bankId,
       paymentMethod === 'cod' ? null : bankInfo.accountNo,
       paymentStatus === 'paid' ? 'paid' : 'pending',
       paymentStatus],
    );

    /* ---- 12. Xoá các dòng đã đặt khỏi cart_items (nếu user đăng nhập) ---- */
    if (userId) {
      const orderedPairs = orderItemsData
        .filter((i) => i.itemType === 'product')
        .map((i) => ({ productId: i.productId, variantId: i.variantId }));
      await removeOrderedItems(userId, orderedPairs, conn);
    }

    /* ---- 13. Ghi audit log ---- */
    recordAudit({
      userId, action: 'order.create', targetType: 'order', targetId: String(orderId),
      detail: { orderCode, total: serverTotal, paymentMethod, itemCount: orderItemsData.length },
    }, req);

    return orderId;
  });
  // Fetch sau khi transaction đã COMMIT (SELECT từ pool mới thấy dữ liệu)
  return fetchOrderById(createdId);
}

/* ======================================================================
   TRA CỨU ĐƠN HÀNG
   ====================================================================== */

// GET /orders/next-code – mã đơn dự kiến để FE dựng nội dung VietQR trước khi đặt
export async function previewNextOrderCode() {
  const row = await queryOne('SELECT order_code FROM orders ORDER BY id DESC LIMIT 1');
  const last = row?.order_code ?? 'DH260000';
  const m = /^DH(\d+)$/.exec(last);
  return `DH${m ? Number(m[1]) + 1 : 260001}`;
}

export async function getOrderByPublicId(rawId) {
  // Chấp nhận cả 'o123' lẫn mã đơn 'DH260001'
  let order;
  if (/^DH\d+$/i.test(rawId)) {
    order = await queryOne('SELECT * FROM orders WHERE order_code = ? LIMIT 1', [rawId.toUpperCase()]);
  } else {
    const id = parseId('o', rawId);
    if (!id) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    order = await queryOne('SELECT * FROM orders WHERE id = ? LIMIT 1', [id]);
  }
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
  return fetchOrderById(order.id);
}

export async function listMyOrders(userId, phoneFilter = '') {
  let rows;
  if (userId) {
    rows = await query(
      'SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC',
      [userId],
    );
  } else if (phoneFilter) {
    const cleanPhone = String(phoneFilter).replace(/[\s.-]/g, '');
    rows = await query(
      'SELECT * FROM orders WHERE customer_phone = ? ORDER BY created_at DESC LIMIT 20',
      [cleanPhone],
    );
  } else {
    return [];
  }
  const result = [];
  for (const o of rows) {
    result.push(await fetchOrderById(o.id));
  }
  return result;
}

export async function lookupOrders(keyword) {
  const q = String(keyword ?? '').trim();
  if (!q) return [];
  const cleanPhone = q.replace(/[\s.-]/g, '');
  const rows = await query(
    `SELECT * FROM orders
     WHERE order_code = ? OR customer_phone = ?
     ORDER BY created_at DESC LIMIT 10`,
    [q.toUpperCase(), cleanPhone],
  );
  const result = [];
  for (const o of rows) {
    result.push(await fetchOrderById(o.id));
  }
  return result;
}

/* ======================================================================
   HUỶ ĐƠN (khách tự huỷ)
   ====================================================================== */

export async function cancelOrder(rawId, userId, reason = 'Khách hàng yêu cầu huỷ', req = null) {
  const cancelledId = await withTransaction(async (conn) => {
    const isCode = /^DH\d+$/i.test(rawId);
    const [rows] = await conn.query(
      isCode
        ? 'SELECT * FROM orders WHERE order_code = ? LIMIT 1 FOR UPDATE'
        : 'SELECT * FROM orders WHERE id = ? LIMIT 1 FOR UPDATE',
      [isCode ? rawId.toUpperCase() : parseId('o', rawId)],
    );
    const o = rows?.[0];
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');

    // Khách chỉ được huỷ đơn của mình
    if (userId && o.user_id && o.user_id !== userId) {
      throw new HttpError(403, 'FORBIDDEN', 'Bạn không có quyền huỷ đơn hàng này.');
    }
    if (o.status !== 'pending') {
      throw new HttpError(400, 'CANNOT_CANCEL', 'Đơn hàng đang được làm hoặc giao, không thể tự huỷ.');
    }

    await conn.query(
      "UPDATE orders SET status = 'cancelled', updated_at = NOW() WHERE id = ?",
      [o.id],
    );
    await conn.query(
      'INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, ?, ?, ?)',
      [o.id, 'cancelled', userId ?? null, reason],
    );

    // Hoàn tồn kho
    await _restoreStock(o.id, userId, reason, conn);

    recordAudit({
      userId, action: 'order.cancel', targetType: 'order', targetId: String(o.id),
      detail: { orderCode: o.order_code, before: 'pending', after: 'cancelled', reason },
    }, req);

    return o.id;
  });
  // Fetch sau khi transaction đã COMMIT
  return fetchOrderById(cancelledId);
}

/** Hoàn tồn kho cho đơn bị huỷ */
async function _restoreStock(orderId, userId, note, conn) {
  const [items] = await conn.query(
    `SELECT oi.variant_id, oi.quantity
     FROM order_items oi
     INNER JOIN product_variants pv ON pv.id = oi.variant_id
     INNER JOIN products p ON p.id = pv.product_id
     WHERE oi.order_id = ? AND oi.variant_id IS NOT NULL AND p.track_stock = 1`,
    [orderId],
  );
  for (const item of items) {
    await conn.query(
      'UPDATE product_variants SET stock = stock + ? WHERE id = ?',
      [item.quantity, item.variant_id],
    );
    const [pvRows] = await conn.query('SELECT stock FROM product_variants WHERE id = ? LIMIT 1', [item.variant_id]);
    const stockAfter = pvRows?.[0]?.stock ?? 0;
    await conn.query(
      `INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, created_by, note)
       VALUES (?, ?, ?, 'cancel_restore', ?, ?, ?)`,
      [item.variant_id, item.quantity, stockAfter, orderId, userId ?? null, note ?? null],
    );
  }
}

/* ======================================================================
   ADMIN: Danh sách và cập nhật đơn hàng
   ====================================================================== */

export async function adminListOrders({ q = '', status = 'all', dateFrom = '', dateTo = '', page = 1, pageSize = 10 } = {}) {
  const p = Math.max(1, Number(page));
  const ps = Math.min(50, Math.max(1, Number(pageSize)));
  const offset = (p - 1) * ps;

  const wheres = [];
  const params = [];

  if (status && status !== 'all') { wheres.push('o.status = ?'); params.push(status); }
  if (dateFrom) { wheres.push('DATE(o.created_at) >= ?'); params.push(dateFrom); }
  if (dateTo)   { wheres.push('DATE(o.created_at) <= ?'); params.push(dateTo); }
  if (q) {
    const kw = `%${q}%`;
    wheres.push('(o.order_code LIKE ? OR o.customer_name LIKE ? OR o.customer_phone LIKE ?)');
    params.push(kw, kw, kw);
  }

  const where = wheres.length ? `WHERE ${wheres.join(' AND ')}` : '';

  const countRow = await queryOne(
    `SELECT COUNT(*) AS cnt FROM orders o ${where}`, params,
  );
  const total = Number(countRow?.cnt ?? 0);

  const rows = await query(
    `SELECT * FROM orders o ${where} ORDER BY o.created_at DESC LIMIT ? OFFSET ?`,
    [...params, ps, offset],
  );

  const items = [];
  for (const o of rows) {
    items.push(await fetchOrderById(o.id));
  }

  return { items, total, page: p, pageSize: ps, totalPages: Math.max(1, Math.ceil(total / ps)) };
}

export async function adminUpdateOrder(rawId, { status, paymentStatus, note = '' }, actorId, req = null) {
  const updatedId = await withTransaction(async (conn) => {
    const id = parseId('o', rawId);
    if (!id) throw new HttpError(400, 'INVALID_ID', 'ID đơn hàng không hợp lệ.');

    const [rows] = await conn.query('SELECT * FROM orders WHERE id = ? LIMIT 1 FOR UPDATE', [id]);
    const o = rows?.[0];
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');

    const prevStatus = o.status;
    const prevPay = o.payment_status;

    if (status && status !== prevStatus) {
      await conn.query(
        "UPDATE orders SET status = ?, updated_at = NOW() WHERE id = ?",
        [status, id],
      );
      await conn.query(
        'INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, ?, ?, ?)',
        [id, status, actorId ?? null, note || null],
      );

      // Hoàn tồn kho khi admin huỷ đơn
      if (status === 'cancelled' && prevStatus !== 'cancelled') {
        await _restoreStock(id, actorId, note || `Admin huỷ đơn ${o.order_code}`, conn);
      }
    }

    if (paymentStatus && paymentStatus !== prevPay) {
      await conn.query(
        'UPDATE orders SET payment_status = ?, updated_at = NOW() WHERE id = ?',
        [paymentStatus, id],
      );
      // Cập nhật bản ghi payments nếu chuyển sang paid
      if (paymentStatus === 'paid') {
        await conn.query(
          "UPDATE payments SET status = 'paid', confirmed_at = NOW() WHERE order_id = ? AND status = 'pending'",
          [id],
        );
      }
    }

    if ((status && status !== prevStatus) || (paymentStatus && paymentStatus !== prevPay)) {
      recordAudit({
        userId: actorId, action: status === 'cancelled' ? 'order.cancel' : 'order.status_change',
        targetType: 'order', targetId: String(id),
        detail: { orderCode: o.order_code, statusBefore: prevStatus, statusAfter: status ?? prevStatus,
                  payBefore: prevPay, payAfter: paymentStatus ?? prevPay, note },
      }, req);
    }

    return id;
  });
  // Fetch sau khi transaction đã COMMIT
  return fetchOrderById(updatedId);
}

/* ======================================================================
   ADMIN: Thống kê (GET /admin/stats)
   ====================================================================== */

export async function adminGetStats({ range = '30d', groupBy = 'day' } = {}) {
  // Tính khoảng thời gian
  const rangeMap = { '7d': 7, '30d': 30, '90d': 90, '12m': 365 };
  const days = rangeMap[range] ?? 30;

  // KPIs
  const kpi = await queryOne(
    `SELECT
       COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total_amount ELSE 0 END), 0) AS revenue,
       COUNT(CASE WHEN status <> 'cancelled' THEN 1 END) AS orderCount,
       COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pendingCount
     FROM orders
     WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)`,
    [days],
  );

  const newCustomers = await queryOne(
    `SELECT COUNT(*) AS cnt FROM users
     WHERE role = 'customer' AND created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)`,
    [days],
  );

  // Biểu đồ theo ngày hoặc tháng
  const dateFmt = groupBy === 'month' ? '%Y-%m' : '%Y-%m-%d';
  const chartRows = await query(
    `SELECT DATE_FORMAT(created_at, ?) AS label,
            COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total_amount ELSE 0 END), 0) AS value
     FROM orders
     WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
     GROUP BY label ORDER BY label ASC`,
    [dateFmt, days],
  );

  // Thống kê theo trạng thái
  const statusRows = await query(
    `SELECT status, COUNT(*) AS cnt FROM orders
     WHERE created_at >= DATE_SUB(NOW(), INTERVAL ? DAY)
     GROUP BY status`,
    [days],
  );
  const statusCounts = Object.fromEntries(statusRows.map((r) => [r.status, Number(r.cnt)]));

  // Top sản phẩm
  const topProducts = await query(
    `SELECT oi.product_id, oi.product_name, oi.product_image,
            SUM(oi.quantity) AS sold, SUM(oi.line_total) AS revenue
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     WHERE o.created_at >= DATE_SUB(NOW(), INTERVAL ? DAY) AND o.status <> 'cancelled'
     GROUP BY oi.product_id, oi.product_name, oi.product_image
     ORDER BY sold DESC LIMIT 5`,
    [days],
  );

  // Đơn gần nhất
  const recentOrders = await query(
    `SELECT id, order_code, customer_name, customer_phone, total_amount, status, payment_status, created_at
     FROM orders ORDER BY created_at DESC LIMIT 10`,
  );

  return {
    kpis: {
      revenue: Number(kpi?.revenue ?? 0),
      orderCount: Number(kpi?.orderCount ?? 0),
      newCustomers: Number(newCustomers?.cnt ?? 0),
      pendingCount: Number(kpi?.pendingCount ?? 0),
    },
    chart: {
      labels: chartRows.map((r) => r.label),
      values: chartRows.map((r) => Number(r.value)),
    },
    statusCounts,
    topProducts: topProducts.map((r) => ({
      productId: r.product_id ? toApiId('p', r.product_id) : null,
      productName: r.product_name,
      productImage: r.product_image,
      sold: Number(r.sold),
      revenue: Number(r.revenue),
    })),
    recentOrders: recentOrders.map((r) => ({
      id: toApiId('o', r.id),
      orderCode: r.order_code,
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      total: Number(r.total_amount),
      status: r.status,
      paymentStatus: r.payment_status,
      createdAt: String(r.created_at),
    })),
  };
}
