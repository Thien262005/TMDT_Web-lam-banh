// orderService.js – tạo đơn, tra cứu, cập nhật trạng thái, huỷ đơn.
// Trừ tồn kho nguyên tử trong transaction (không trừ nửa chừng).
// Giới hạn bánh làm theo đơn theo ngày (maxCustomCakesPerDay từ bảng settings).
import crypto from 'node:crypto';
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId, parseId } from '../utils/ids.js';
import { validateCoupon, incrementCouponUsage, calcDiscount } from './couponService.js';
import { clearCart, removeOrderedItems } from './cartService.js';
import { recordAudit } from '../utils/audit.js';
import { getBankInfo } from './settingsService.js';
import { getDashboardStats } from './statisticsService.js';
import { priceAndValidateCustomCake } from './customCakeService.js';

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

export async function fetchOrderById(orderId, { includeInternal = false } = {}) {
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
    `SELECT payment_method, amount, reference_code, bank_code, account_no, status,
            provider, expires_at, confirmed_at,
            IF(expires_at IS NULL, NULL, TIMESTAMPDIFF(SECOND, NOW(), expires_at)) AS remaining_seconds
     FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1`,
    [orderId],
  );
  const timelineMapped = timeline.map((r) => {
    const t = timelineDto(r);
    if (!includeInternal) delete t.changedBy;
    return t;
  });
  const dto = orderDto(o, items.map(itemDto), timelineMapped);
  // Thông tin thanh toán để FE hiển thị nội dung chuyển khoản / VietQR của đúng đơn này
  let bankDetail = null;
  if (pay && pay.bank_code) {
    const bankCfg = await getBankInfo();
    bankDetail = {
      bankId: pay.bank_code,
      bankName: bankCfg.bankName,
      bankBin: bankCfg.bankBin,
      accountNo: pay.account_no,
      accountName: bankCfg.accountName,
      qrTemplate: bankCfg.qrTemplate,
    };
  }
  dto.payment = pay
    ? {
        method: pay.payment_method,
        amount: Number(pay.amount),
        referenceCode: pay.reference_code,
        bank: bankDetail,
        status: pay.status,
        expiresAt: pay.expires_at ? String(pay.expires_at) : null,
        remainingSeconds: pay.expires_at !== null && pay.remaining_seconds !== null
          ? Math.max(0, Number(pay.remaining_seconds) || 0)
          : null,
        confirmedAt: pay.confirmed_at ? String(pay.confirmed_at) : null,
        ...(includeInternal && pay.provider ? { provider: pay.provider } : {}),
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
  // Bỏ qua mọi trường paymentStatus / paid / paidAt / paidAmount do client gửi lên.
  const {
    items: rawItems = [],
    couponCode,
    paymentMethod,
    customer = {},
    shippingAddress = '',
    note = '',
    deliveryDate,
    deliverySlot = '',
  } = body;

  if (!Array.isArray(rawItems) || !rawItems.length) throw new HttpError(400, 'EMPTY_CART', 'Giỏ hàng không có sản phẩm.');
  if (!['cod', 'bank', 'vietqr'].includes(paymentMethod)) {
    throw new HttpError(400, 'INVALID_PAYMENT_METHOD', 'Phương thức thanh toán không hợp lệ.');
  }
  if (!deliveryDate || !/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate)) {
    throw new HttpError(400, 'INVALID_DELIVERY_DATE', 'Ngày giao hàng không hợp lệ.');
  }

  // Server tự quyết định trạng thái thanh toán ban đầu: bank/VietQR và COD đều khởi tạo 'unpaid'.
  const serverPaymentStatus = 'unpaid';

  const createdId = await withTransaction(async (conn) => {
    /* ---- 1. Validate và tính giá server-side từ CSDL ---- */
    const shortages = [];
    const trackedNeed = new Map(); // variantId -> { variantId, productId, productName, sizeId, sizeLabel, available, requested }
    const orderItemsData = [];
    const minLeadHoursBase = await getSetting('shipping_min_lead_hours', 4, conn);

    for (const item of rawItems) {
      const isCustom = item.itemType === 'custom' || item.type === 'custom';
      const pid = isCustom ? null : parseId('p', item.productId);
      const vid = item.variantId ? parseId('v', item.variantId) : null;
      const sizeCode = typeof item.sizeId === 'string' && item.sizeId ? item.sizeId : null;
      const qty = Number(item.quantity);
      if (!Number.isInteger(qty) || qty <= 0 || qty > 99) {
        throw new HttpError(400, 'INVALID_QUANTITY', 'Số lượng sản phẩm phải là số nguyên từ 1 đến 99.');
      }

      if (isCustom || !pid) {
        // Bánh thiết kế riêng – KHÔNG nhận unitPrice/price từ client; tra custom_cake_options & kiểm tra lead time ở server
        const rawOpt = item.customOptions ?? item.customDetails;
        const priced = await priceAndValidateCustomCake(rawOpt, {
          conn,
          minLeadHoursBase,
          orderDeliveryDate: deliveryDate,
          orderDeliverySlot: deliverySlot,
          requireSchedule: true,
        });
        orderItemsData.push({
          itemType: 'custom',
          productId: null,
          variantId: null,
          productName: priced.productName,
          productSlug: null,
          productImage: priced.productImage,
          sizeLabel: priced.sizeLabel,
          flavorLabel: priced.flavorLabel,
          cakeNote: priced.cakeNote,
          customOptions: priced.snapshot,
          isMadeToOrder: 1,
          unitPrice: priced.unitPrice,
          quantity: qty,
          lineTotal: priced.unitPrice * qty,
        });
        continue;
      }

      // Đọc đơn giá & tồn kho thực tế từ CSDL (không tin giá FE gửi lên)
      const variantWhere = vid ? 'AND pv.id = ?' : (sizeCode ? 'AND pv.variant_code = ?' : '');
      const variantParams = vid ? [pid, vid] : (sizeCode ? [pid, sizeCode] : [pid]);
      const [varRows] = await conn.query(
        `SELECT pv.id, pv.price, pv.stock, pv.size_label, pv.variant_code,
                p.name AS product_name, p.slug AS product_slug, p.track_stock,
                (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = pv.product_id AND pi.is_primary = 1 LIMIT 1) AS product_image
         FROM product_variants pv
         INNER JOIN products p ON p.id = pv.product_id
         WHERE pv.product_id = ? ${variantWhere} AND pv.is_active = 1 AND p.is_active = 1
         ORDER BY pv.sort_order ASC LIMIT 1`,
        variantParams,
      );
      const pv = varRows?.[0];

      if (!pv) {
        shortages.push({ productId: item.productId, productName: item.productName ?? '?', sizeId: item.sizeId, sizeLabel: item.sizeLabel, requested: qty, available: 0 });
        continue;
      }

      const isMadeToOrder = !pv.track_stock;
      const serverUnitPrice = Number(pv.price);

      if (pv.track_stock) {
        const prev = trackedNeed.get(pv.id) || {
          variantId: pv.id,
          productId: toApiId('p', pid),
          productName: pv.product_name,
          sizeId: pv.variant_code,
          sizeLabel: pv.size_label,
          available: Number(pv.stock),
          requested: 0,
        };
        prev.requested += qty;
        trackedNeed.set(pv.id, prev);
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
        unitPrice: serverUnitPrice,
        quantity: qty,
        lineTotal: serverUnitPrice * qty,
      });
    }

    // Gom kiểm tra tồn kho theo từng variant (xử lý cả trường hợp 1 biến thể xuất hiện nhiều dòng)
    for (const entry of trackedNeed.values()) {
      if (entry.available < entry.requested) {
        shortages.push({
          productId: entry.productId,
          productName: entry.productName,
          sizeId: entry.sizeId,
          sizeLabel: entry.sizeLabel,
          requested: entry.requested,
          available: entry.available,
        });
      }
    }

    // Nếu có thiếu hàng → rollback ngay (không trừ nửa chừng)
    if (shortages.length > 0) {
      throw new HttpError(409, 'OUT_OF_STOCK',
        'Không đủ tồn kho cho một hoặc nhiều sản phẩm.', { shortages });
    }

    /* ---- 2. Kiểm tra giới hạn bánh làm theo đơn trong ngày (khoá setting FOR UPDATE trong transaction) ---- */
    const mtoCount = orderItemsData.filter((i) => i.isMadeToOrder).reduce((s, i) => s + i.quantity, 0);
    if (mtoCount > 0) {
      const [limitRows] = await conn.query(
        "SELECT setting_value FROM settings WHERE setting_key = 'max_custom_cakes_per_day' LIMIT 1 FOR UPDATE",
      );
      const maxPerDay = Number(limitRows?.[0]?.setting_value) || 10;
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

    /* ---- 3. Tính tạm tính & phí ship server-side từ bảng settings ---- */
    const serverSubtotal = orderItemsData.reduce((s, i) => s + i.lineTotal, 0);
    const baseShipFee = await getSetting('shipping_base_fee', 30000, conn);
    const freeShipFrom = await getSetting('shipping_free_from', 500000, conn);
    const serverShipping = serverSubtotal >= freeShipFrom ? 0 : baseShipFee;

    /* ---- 4. Validate mã giảm giá trong transaction (FOR UPDATE) bằng serverSubtotal ---- */
    let couponId = null;
    let discountAmount = 0;

    if (couponCode) {
      const coupon = await validateCoupon(couponCode, serverSubtotal, conn, { forUpdate: true });
      couponId = parseId('cp', coupon.id);
      discountAmount = calcDiscount(coupon, serverSubtotal, serverShipping);
    }

    /* ---- 5. Mã đơn: dùng mã khách đã thấy trên VietQR nếu còn trống ---- */
    const previewCode = typeof body.orderCode === 'string' ? body.orderCode.trim().toUpperCase() : '';
    let orderCode;
    if (/^DH\d{4,12}$/.test(previewCode)) {
      const clash = await queryOne('SELECT id FROM orders WHERE order_code = ? LIMIT 1', [previewCode], conn);
      orderCode = clash ? await nextOrderCode(conn) : previewCode;
    } else {
      orderCode = await nextOrderCode(conn);
    }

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
        paymentMethod, serverPaymentStatus,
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

    /* ---- 8. Trừ tồn kho nguyên tử (WHERE id = ? AND stock >= ?) + ghi sổ kho ---- */
    for (const entry of trackedNeed.values()) {
      const [upd] = await conn.query(
        'UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?',
        [entry.requested, entry.variantId, entry.requested],
      );
      if (upd.affectedRows === 0) {
        const fresh = await queryOne('SELECT stock FROM product_variants WHERE id = ? LIMIT 1', [entry.variantId], conn);
        throw new HttpError(409, 'OUT_OF_STOCK', 'Không đủ tồn kho cho một hoặc nhiều sản phẩm.', {
          shortages: [{
            productId: entry.productId,
            productName: entry.productName,
            sizeId: entry.sizeId,
            sizeLabel: entry.sizeLabel,
            requested: entry.requested,
            available: Number(fresh?.stock ?? 0),
          }],
        });
      }
      const afterRow = await queryOne('SELECT stock FROM product_variants WHERE id = ? LIMIT 1', [entry.variantId], conn);
      const stockAfter = Number(afterRow?.stock ?? 0);
      await conn.query(
        `INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, created_by)
         VALUES (?, ?, ?, 'sale', ?, ?)`,
        [entry.variantId, -entry.requested, stockAfter, orderId, userId ?? null],
      );
    }

    /* ---- 9. Tăng lượt dùng coupon ---- */
    if (couponId) await incrementCouponUsage(couponId, conn);

    /* ---- 10. Ghi timeline trạng thái ban đầu ---- */
    await conn.query(
      'INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, ?, ?, ?)',
      [orderId, 'pending', userId ?? null, 'Đơn hàng mới được tạo.'],
    );

    /* ---- 11. Tạo bản ghi payments (nội dung chuyển khoản duy nhất có hậu tố ngẫu nhiên khó đoán, số tiền server, thời hạn expires_at) ---- */
    const bankInfo = await getBankInfo();
    const prefix = String(bankInfo.transferPrefix || 'TBM').trim().toUpperCase() || 'TBM';
    const randSuffix = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
    const refCode = `${prefix} ${orderCode} ${randSuffix}`;
    const expireMinutes = paymentMethod === 'vietqr'
      ? env.payment.vietqrExpireMinutes
      : paymentMethod === 'bank'
        ? env.payment.bankExpireMinutes
        : null;
    await conn.query(
      `INSERT INTO payments (order_id, payment_method, amount, reference_code, bank_code, account_no, status, expires_at, confirmed_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ${expireMinutes ? 'DATE_ADD(NOW(), INTERVAL ? MINUTE)' : 'NULL'}, NULL)`,
      expireMinutes
        ? [orderId, paymentMethod, serverTotal, refCode,
           bankInfo.bankId, bankInfo.accountNo, expireMinutes]
        : [orderId, paymentMethod, serverTotal, refCode, null, null],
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

function normalizePhone(phone) {
  return String(phone || '').replace(/[\s.-]/g, '').trim();
}

function maskPhone(phone) {
  const digits = normalizePhone(phone);
  if (!digits) return '';
  if (digits.length <= 6) return `${digits.slice(0, 2)}***`;
  return `${digits.slice(0, 4)}***${digits.slice(-3)}`;
}

function extractDistrictCity(address) {
  const parts = String(address || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return parts.slice(-2).join(', ');
  }
  return '';
}

function canStaffViewOrders(user) {
  if (!user || !user.isStaff || user.mustChangePassword) return false;
  if (user.role === 'admin') return true;
  const perms = new Set(user.permissions || []);
  return perms.has('orders.view');
}

export async function getOrderForUser(rawId, user) {
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để xem đơn hàng.');
  let order;
  if (/^DH\d+$/i.test(String(rawId || ''))) {
    order = await queryOne('SELECT id, user_id FROM orders WHERE order_code = ? LIMIT 1', [String(rawId).toUpperCase()]);
  } else {
    const id = parseId('o', rawId);
    if (!id) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    order = await queryOne('SELECT id, user_id FROM orders WHERE id = ? LIMIT 1', [id]);
  }
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');

  const isOwner = Boolean(order.user_id && Number(order.user_id) === Number(user.id));
  const isStaffViewer = canStaffViewOrders(user);
  // Không phân biệt "không tồn tại" và "không phải của bạn" -> cùng trả 404 ORDER_NOT_FOUND
  if (!isOwner && !isStaffViewer) {
    throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
  }
  return fetchOrderById(order.id, { includeInternal: isStaffViewer });
}

export async function listMyOrders(userId) {
  if (!userId) throw new HttpError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để xem đơn hàng của bạn.');
  const rows = await query(
    'SELECT id FROM orders WHERE user_id = ? ORDER BY created_at DESC',
    [userId],
  );
  const result = [];
  for (const o of rows) {
    result.push(await fetchOrderById(o.id, { includeInternal: false }));
  }
  return result;
}

const GENERIC_LOOKUP_ERR = 'Không tìm thấy đơn hàng khớp thông tin.';

export async function lookupOrderPublic({ orderCode, phone } = {}) {
  const code = String(orderCode || '').trim().toUpperCase();
  const cleanPhone = normalizePhone(phone);
  if (!/^DH\d{4,12}$/.test(code) || cleanPhone.length < 8) {
    throw new HttpError(404, 'ORDER_NOT_FOUND', GENERIC_LOOKUP_ERR);
  }

  const o = await queryOne('SELECT * FROM orders WHERE order_code = ? LIMIT 1', [code]);
  if (!o || normalizePhone(o.customer_phone) !== cleanPhone) {
    throw new HttpError(404, 'ORDER_NOT_FOUND', GENERIC_LOOKUP_ERR);
  }

  const items = await query(
    `SELECT item_type, product_name, product_slug, product_image, size_label, flavor_label,
            cake_note, unit_price, quantity, line_total
     FROM order_items WHERE order_id = ? ORDER BY id`,
    [o.id],
  );
  const timeline = await query(
    'SELECT status, created_at FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC',
    [o.id],
  );

  // Chỉ trả dữ liệu tối thiểu cho khách vãng lai: che SĐT, chỉ quận/thành phố, không email/ghi chú/ID nội bộ/chi tiết thanh toán nhạy cảm
  return {
    orderCode: o.order_code,
    status: o.status,
    items: items.map((r) => ({
      itemType: r.item_type,
      productName: r.product_name,
      productSlug: r.product_slug,
      productImage: r.product_image,
      sizeLabel: r.size_label,
      flavorLabel: r.flavor_label,
      cakeNote: r.cake_note,
      unitPrice: Number(r.unit_price),
      quantity: r.quantity,
      lineTotal: Number(r.line_total),
    })),
    subtotal: Number(o.subtotal),
    shippingFee: Number(o.shipping_fee),
    discount: Number(o.discount_amount),
    total: Number(o.total_amount),
    paymentMethod: o.payment_method,
    paymentStatus: o.payment_status,
    deliveryDate: String(o.delivery_date).slice(0, 10),
    deliverySlot: o.delivery_slot,
    phoneMasked: maskPhone(o.customer_phone),
    shippingArea: extractDistrictCity(o.shipping_address),
    createdAt: String(o.created_at),
    timeline: timeline.map((t) => ({ status: t.status, at: String(t.created_at) })),
  };
}

/* ======================================================================
   HUỶ ĐƠN (khách tự huỷ)
   ====================================================================== */

export async function cancelOrder(rawId, userId, reason = 'Khách hàng yêu cầu huỷ', req = null, phone = '') {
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

    // Kiểm tra quyền sở hữu: đơn của tài khoản đã đăng ký bắt buộc đúng chủ sở hữu;
    // đơn khách vãng lai (user_id IS NULL) khi không đăng nhập phải khớp số điện thoại đặt hàng.
    if (o.user_id) {
      if (!userId) {
        throw new HttpError(401, 'UNAUTHORIZED', 'Vui lòng đăng nhập để huỷ đơn hàng này.');
      }
      if (o.user_id !== userId) {
        throw new HttpError(403, 'FORBIDDEN', 'Bạn không có quyền huỷ đơn hàng này.');
      }
    } else if (!userId) {
      const cleanIn = String(phone || '').replace(/[\s.-]/g, '');
      const cleanOrder = String(o.customer_phone || '').replace(/[\s.-]/g, '');
      if (!cleanIn || cleanIn !== cleanOrder) {
        throw new HttpError(403, 'FORBIDDEN', 'Cần xác nhận đúng số điện thoại đặt hàng để huỷ đơn.');
      }
    }
    if (o.status !== 'pending') {
      throw new HttpError(400, 'CANNOT_CANCEL', 'Đơn hàng đang được làm hoặc giao, không thể tự huỷ.');
    }

    await conn.query(
      "UPDATE orders SET status = 'cancelled', updated_at = NOW() WHERE id = ?",
      [o.id],
    );
    await conn.query(
      "UPDATE payments SET status = 'failed' WHERE order_id = ? AND status = 'pending'",
      [o.id],
    );
    await conn.query(
      'INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, ?, ?, ?)',
      [o.id, 'cancelled', userId ?? null, reason],
    );

    // Hoàn tồn kho
    await restoreOrderStockTx(o.id, userId, reason, conn);

    recordAudit({
      userId, action: 'order.cancel', targetType: 'order', targetId: String(o.id),
      detail: { orderCode: o.order_code, before: 'pending', after: 'cancelled', reason },
    }, req);

    return o.id;
  });
  // Fetch sau khi transaction đã COMMIT
  return fetchOrderById(cancelledId);
}

/** Hoàn tồn kho cho đơn bị huỷ (dùng chung cho khách huỷ, admin huỷ, huỷ QR công khai và auto-expire) */
export async function restoreOrderStockTx(orderId, userId, note, conn) {
  const [items] = await conn.query(
    `SELECT oi.variant_id, oi.quantity
     FROM order_items oi
     INNER JOIN product_variants pv ON pv.id = oi.variant_id
     INNER JOIN products p ON p.id = pv.product_id
     WHERE oi.order_id = ? AND oi.variant_id IS NOT NULL AND p.track_stock = 1`,
    [orderId],
  );
  for (const item of items) {
    await conn.query('SELECT id FROM product_variants WHERE id = ? FOR UPDATE', [item.variant_id]);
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
const _restoreStock = restoreOrderStockTx;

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
    items.push(await fetchOrderById(o.id, { includeInternal: true }));
  }

  return { items, total, page: p, pageSize: ps, totalPages: Math.max(1, Math.ceil(total / ps)) };
}

const VALID_ORDER_STATUSES = new Set(['pending', 'making', 'shipping', 'completed', 'cancelled']);
const VALID_PAYMENT_STATUSES = new Set(['unpaid', 'paid', 'refunded']);

export async function adminUpdateOrder(rawId, { status, paymentStatus, note = '' }, actorId, req = null) {
  if (status !== undefined && status !== '' && !VALID_ORDER_STATUSES.has(status)) {
    throw new HttpError(400, 'INVALID_STATUS', 'Trạng thái đơn hàng không hợp lệ.');
  }
  if (paymentStatus !== undefined && paymentStatus !== '' && !VALID_PAYMENT_STATUSES.has(paymentStatus)) {
    throw new HttpError(400, 'INVALID_PAYMENT_STATUS', 'Trạng thái thanh toán không hợp lệ.');
  }
  if (paymentStatus === 'paid') {
    throw new HttpError(
      400,
      'USE_CONFIRM_PAYMENT_ENDPOINT',
      'Vui lòng xác nhận thanh toán qua POST /api/admin/orders/:id/confirm-payment kèm số tiền và mã tham chiếu.',
    );
  }

  const updatedId = await withTransaction(async (conn) => {
    const isCode = /^DH\d+$/i.test(String(rawId || ''));
    const id = isCode ? null : parseId('o', rawId);
    if (!isCode && !id) throw new HttpError(400, 'INVALID_ID', 'ID đơn hàng không hợp lệ.');

    const [rows] = await conn.query(
      isCode
        ? 'SELECT * FROM orders WHERE order_code = ? LIMIT 1 FOR UPDATE'
        : 'SELECT * FROM orders WHERE id = ? LIMIT 1 FOR UPDATE',
      [isCode ? String(rawId).toUpperCase() : id],
    );
    const o = rows?.[0];
    if (!o) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');

    const orderId = o.id;
    const prevStatus = o.status;
    const prevPay = o.payment_status;

    if (status && status !== prevStatus) {
      if (prevStatus === 'cancelled') {
        throw new HttpError(400, 'CANNOT_REOPEN_CANCELLED', 'Đơn hàng đã huỷ và hoàn tồn, không thể mở lại.');
      }
      await conn.query(
        "UPDATE orders SET status = ?, updated_at = NOW() WHERE id = ?",
        [status, orderId],
      );
      await conn.query(
        'INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, ?, ?, ?)',
        [orderId, status, actorId ?? null, note || null],
      );

      // Hoàn tồn kho đúng 1 lần khi admin huỷ đơn
      if (status === 'cancelled' && prevStatus !== 'cancelled') {
        await _restoreStock(orderId, actorId, note || `Admin huỷ đơn ${o.order_code}`, conn);
      }
    }

    if (paymentStatus && paymentStatus !== prevPay) {
      await conn.query(
        'UPDATE orders SET payment_status = ?, updated_at = NOW() WHERE id = ?',
        [paymentStatus, orderId],
      );
    }

    if ((status && status !== prevStatus) || (paymentStatus && paymentStatus !== prevPay)) {
      await recordAudit({
        userId: actorId, action: status === 'cancelled' ? 'order.cancel' : 'order.status_change',
        targetType: 'order', targetId: String(orderId),
        detail: { orderCode: o.order_code, statusBefore: prevStatus, statusAfter: status ?? prevStatus,
                  payBefore: prevPay, payAfter: paymentStatus ?? prevPay, note },
      }, req, conn);
    }

    return orderId;
  });
  // Fetch sau khi transaction đã COMMIT
  return fetchOrderById(updatedId, { includeInternal: true });
}

/* ======================================================================
   ADMIN: Thống kê (GET /admin/stats) – uỷ quyền về statisticsService
   ====================================================================== */

export async function adminGetStats({ range = '12m', groupBy = 'month' } = {}) {
  return getDashboardStats({ range, groupBy });
}
