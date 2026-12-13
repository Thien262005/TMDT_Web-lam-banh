// inventory.public.routes.js – các endpoint tồn kho công khai.
// POST /inventory/check-cart         – kiểm tra tồn kho cho giỏ hàng
// GET  /inventory/custom-capacity    – xem giới hạn bánh làm theo đơn trong ngày
import { Router } from 'express';
import { asyncHandler } from '../utils/httpError.js';
import { queryOne, query } from '../config/db.js';
import { checkCartStock } from '../services/inventoryAdminService.js';

const router = Router();

/* ---------- POST /inventory/check-cart ---------- */
router.post('/check-cart', asyncHandler(async (req, res) => {
  res.json(await checkCartStock(req.body?.items));
}));

/* ---------- GET /inventory/custom-capacity ---------- */
router.get('/custom-capacity', asyncHandler(async (req, res) => {
  // Lấy giới hạn từ settings
  const setting = await queryOne(
    "SELECT setting_value FROM settings WHERE setting_key = 'max_custom_cakes_per_day' LIMIT 1",
  );
  const limit = setting ? Number(setting.setting_value) || 10 : 10;

  const dateParam = typeof req.query.date === 'string' ? req.query.date.trim() : null;

  if (dateParam) {
    // Trả số liệu cho 1 ngày cụ thể
    const row = await queryOne(
      `SELECT COALESCE(SUM(oi.quantity), 0) AS cnt
       FROM order_items oi
       INNER JOIN orders o ON o.id = oi.order_id
       WHERE oi.is_made_to_order = 1 AND o.delivery_date = ? AND o.status <> 'cancelled'`,
      [dateParam],
    );
    const count = Number(row?.cnt ?? 0);
    return res.json({
      date: dateParam,
      count,
      limit,
      remaining: Math.max(0, limit - count),
      isFull: count >= limit,
    });
  }

  // Trả tổng quan 30 ngày tới
  const rows = await query(
    `SELECT o.delivery_date, COALESCE(SUM(oi.quantity), 0) AS cnt
     FROM order_items oi
     INNER JOIN orders o ON o.id = oi.order_id
     WHERE oi.is_made_to_order = 1
       AND o.delivery_date BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 30 DAY)
       AND o.status <> 'cancelled'
     GROUP BY o.delivery_date`,
  );

  const byDate = {};
  for (const r of rows) {
    const d = String(r.delivery_date).slice(0, 10);
    const count = Number(r.cnt);
    byDate[d] = {
      date: d,
      count,
      limit,
      remaining: Math.max(0, limit - count),
      isFull: count >= limit,
    };
  }

  res.json({ limit, byDate });
}));

export default router;
