-- ============================================================================
-- Tiệm Bánh Mây – Bộ câu truy vấn mẫu (Reference Queries) cho Backend Node.js
-- Lưu ý:
--   - Tất cả tham số dùng dấu `?` theo chuẩn Prepared Statement (mysql2/promise)
--     để chống SQL Injection.
--   - File này là tài liệu tham khảo cho backend, KHÔNG cần chạy khi cài đặt DB.
-- ============================================================================

USE tiem_banh_may;

-- ============================================================================
-- 1. DANH SÁCH SẢN PHẨM CÓ LỌC, TÌM KIẾM, SẮP XẾP VÀ PHÂN TRANG
--    Endpoint: GET /api/products?q=&category=&occasion=&flavor=&minPrice=&maxPrice=&sort=&page=&limit=
-- ============================================================================
-- 1a. Lấy danh sách sản phẩm theo bộ lọc động (NULL = không lọc điều kiện đó)
SELECT
  p.id,
  p.slug,
  p.name,
  p.short_description,
  p.base_price,
  p.original_price,
  p.is_bestseller,
  p.is_new,
  p.rating_avg,
  p.review_count,
  p.sold_count,
  c.slug AS category_slug,
  c.name AS category_name,
  f.slug AS flavor_slug,
  f.name AS flavor_name,
  (
    SELECT pi.image_url
    FROM product_images pi
    WHERE pi.product_id = p.id
    ORDER BY pi.is_primary DESC, pi.sort_order ASC
    LIMIT 1
  ) AS primary_image
FROM products p
INNER JOIN categories c ON c.id = p.category_id
LEFT JOIN flavors f ON f.id = p.flavor_id
WHERE p.is_active = 1
  AND c.is_active = 1
  AND (? IS NULL OR c.slug = ?)                                          -- lọc danh mục
  AND (? IS NULL OR f.slug = ?)                                          -- lọc hương vị
  AND (? IS NULL OR p.base_price >= ?)                                   -- giá tối thiểu
  AND (? IS NULL OR p.base_price <= ?)                                   -- giá tối đa
  AND (
    ? IS NULL
    OR EXISTS (
      SELECT 1
      FROM product_occasions po
      INNER JOIN occasions oc ON oc.id = po.occasion_id
      WHERE po.product_id = p.id AND oc.slug = ?
    )
  )                                                                      -- lọc dịp tặng
  AND (
    ? IS NULL
    OR MATCH(p.name, p.short_description) AGAINST (? IN BOOLEAN MODE)
    OR p.name LIKE CONCAT('%', ?, '%')
  )                                                                      -- tìm kiếm từ khoá
ORDER BY
  CASE WHEN ? = 'price-asc'  THEN p.base_price END ASC,
  CASE WHEN ? = 'price-desc' THEN p.base_price END DESC,
  CASE WHEN ? = 'newest'     THEN p.created_at END DESC,
  CASE WHEN ? = 'rating'     THEN p.rating_avg END DESC,
  p.sold_count DESC,
  p.id ASC
LIMIT ? OFFSET ?;

-- 1b. Đếm tổng số sản phẩm khớp bộ lọc (phục vụ tính totalPages)
SELECT COUNT(*) AS total
FROM products p
INNER JOIN categories c ON c.id = p.category_id
LEFT JOIN flavors f ON f.id = p.flavor_id
WHERE p.is_active = 1
  AND c.is_active = 1
  AND (? IS NULL OR c.slug = ?)
  AND (? IS NULL OR f.slug = ?)
  AND (? IS NULL OR p.base_price >= ?)
  AND (? IS NULL OR p.base_price <= ?);


-- ============================================================================
-- 2. CHI TIẾT SẢN PHẨM THEO SLUG (kèm ảnh, biến thể size, vị, dịp, đánh giá)
--    Endpoint: GET /api/products/:slug
-- ============================================================================
-- 2a. Thông tin sản phẩm chính
SELECT
  p.*,
  c.slug AS category_slug,
  c.name AS category_name,
  f.slug AS flavor_slug,
  f.name AS flavor_name
FROM products p
INNER JOIN categories c ON c.id = p.category_id
LEFT JOIN flavors f ON f.id = p.flavor_id
WHERE p.slug = ? AND p.is_active = 1
LIMIT 1;

-- 2b. Gallery ảnh của sản phẩm
SELECT id, image_url, alt_text, is_primary, sort_order
FROM product_images
WHERE product_id = ?
ORDER BY is_primary DESC, sort_order ASC;

-- 2c. Biến thể kích thước và giá
SELECT id, variant_code, size_label, servings, price_delta, price
FROM product_variants
WHERE product_id = ? AND is_active = 1
ORDER BY sort_order ASC;

-- 2d. Tuỳ chọn hương vị riêng của sản phẩm
SELECT id, flavor_code, flavor_label
FROM product_flavors
WHERE product_id = ?
ORDER BY sort_order ASC;

-- 2e. Danh sách đánh giá hiển thị của sản phẩm
SELECT id, author_name, rating, comment, created_at
FROM reviews
WHERE product_id = ? AND is_visible = 1
ORDER BY created_at DESC
LIMIT ? OFFSET ?;

-- 2f. Sản phẩm liên quan cùng danh mục
SELECT p.id, p.slug, p.name, p.short_description, p.base_price, p.original_price, p.rating_avg,
       (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1) AS primary_image
FROM products p
WHERE p.category_id = ? AND p.id <> ? AND p.is_active = 1
ORDER BY p.sold_count DESC
LIMIT 4;


-- ============================================================================
-- 3. GIỎ HÀNG PHÍA SERVER (khách đã đăng nhập)
--    Endpoints: GET/POST/PATCH/DELETE /api/cart
-- ============================================================================
-- 3a. Lấy danh sách món trong giỏ kèm thông tin bánh mới nhất
SELECT
  ci.id,
  ci.item_type,
  ci.product_id,
  ci.variant_id,
  COALESCE(p.name, JSON_UNQUOTE(JSON_EXTRACT(ci.custom_options_json, '$.sizeLabel'))) AS display_name,
  p.slug AS product_slug,
  COALESCE(
    (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.is_primary DESC, pi.sort_order ASC LIMIT 1),
    '/assets/images/custom-cake.jpg'
  ) AS image_url,
  pv.size_label,
  ci.flavor_label,
  ci.cake_note,
  ci.custom_options_json,
  COALESCE(pv.price, ci.unit_price) AS unit_price,
  ci.quantity,
  COALESCE(pv.price, ci.unit_price) * ci.quantity AS line_total
FROM cart_items ci
LEFT JOIN products p ON p.id = ci.product_id
LEFT JOIN product_variants pv ON pv.id = ci.variant_id
WHERE ci.user_id = ?
ORDER BY ci.created_at DESC;

-- 3b. Thêm món vào giỏ hàng
INSERT INTO cart_items (user_id, item_type, product_id, variant_id, flavor_label, cake_note, custom_options_json, unit_price, quantity)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);

-- 3c. Cập nhật số lượng dòng giỏ hàng (đảm bảo đúng chủ sở hữu)
UPDATE cart_items
SET quantity = ?
WHERE id = ? AND user_id = ?;

-- 3d. Xoá 1 dòng khỏi giỏ
DELETE FROM cart_items
WHERE id = ? AND user_id = ?;


-- ============================================================================
-- 4. TẠO ĐƠN HÀNG TRONG TRANSACTION (kiểm tra & trừ lượt mã giảm giá an toàn)
--    Endpoint: POST /api/orders
-- ============================================================================
START TRANSACTION;

-- Bước 4a. Nếu có áp mã giảm giá: khoá dòng mã giảm giá để chống race condition
SELECT id, code, type, value, max_discount, min_order, usage_limit, used_count, starts_at, expires_at, is_active
FROM coupons
WHERE code = ?
FOR UPDATE;
-- (Backend kiểm tra: is_active = 1, CURDATE() BETWEEN starts_at AND expires_at,
--  subtotal >= min_order, và usage_limit IS NULL OR used_count < usage_limit.
--  Nếu không hợp lệ -> ROLLBACK và trả lỗi 400 COUPON_INVALID.)

-- Bước 4b. Tăng lượt dùng của mã giảm giá (nếu có dùng mã)
UPDATE coupons
SET used_count = used_count + 1
WHERE id = ?
  AND (usage_limit IS NULL OR used_count < usage_limit);

-- Bước 4c. Chèn bản ghi đơn hàng chính
INSERT INTO orders (
  order_code, user_id, coupon_id, coupon_code,
  customer_name, customer_phone, customer_email, shipping_address,
  delivery_date, delivery_slot, note,
  subtotal, shipping_fee, discount_amount, total_amount,
  payment_method, payment_status, status
) VALUES (
  ?, ?, ?, ?,
  ?, ?, ?, ?,
  ?, ?, ?,
  ?, ?, ?, ?,
  ?, 'unpaid', 'pending'
);
-- Lấy @new_order_id = LAST_INSERT_ID();

-- Bước 4d. Chèn từng dòng order_items (lặp theo giỏ hàng)
--   is_made_to_order = 1 nếu là bánh thiết kế riêng hoặc sản phẩm có products.track_stock = 0
INSERT INTO order_items (
  order_id, item_type, product_id, variant_id,
  product_name, product_slug, product_image,
  size_label, flavor_label, cake_note, custom_options_json,
  is_made_to_order, unit_price, quantity, line_total
) VALUES (
  LAST_INSERT_ID(), ?, ?, ?,
  ?, ?, ?,
  ?, ?, ?, ?,
  ?, ?, ?, ?
);

-- Bước 4d2. TRỪ TỒN KHO NGUYÊN TỬ cho từng dòng có variant_id của sản phẩm track_stock = 1
--   (xem giải thích chi tiết ở mục 8a bên dưới). Nếu 1 dòng không đủ tồn -> ROLLBACK toàn bộ đơn.
UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?;
-- Kiểm tra ROW_COUNT(): = 0 thì ROLLBACK và trả lỗi 409 OUT_OF_STOCK.
INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, note, created_by)
SELECT v.id, -?, v.stock, 'sale', LAST_INSERT_ID(), CONCAT('Trừ tồn khi đặt đơn ', ?), ?
FROM product_variants v WHERE v.id = ?;

-- Bước 4e. Cập nhật số lượng bán (sold_count) cho từng sản phẩm thường trong đơn
UPDATE products
SET sold_count = sold_count + ?
WHERE id = ?;

-- Bước 4f. Ghi nhận mốc đầu tiên trong lịch sử trạng thái
INSERT INTO order_status_history (order_id, status, changed_by_user_id, note)
VALUES (LAST_INSERT_ID(), 'pending', ?, 'Khách hàng đặt đơn');

-- Bước 4g. Tạo bản ghi thanh toán tương ứng (luôn ở trạng thái pending; không tin paymentStatus từ client)
INSERT INTO payments (order_id, payment_method, amount, reference_code, bank_code, account_no, status, expires_at)
VALUES (
  LAST_INSERT_ID(), ?, ?, CONCAT('TBM ', ?), ?, ?, 'pending',
  CASE
    WHEN ? = 'vietqr' THEN DATE_ADD(NOW(), INTERVAL 15 MINUTE)
    WHEN ? = 'bank'   THEN DATE_ADD(NOW(), INTERVAL 1440 MINUTE)
    ELSE NULL
  END
);

-- Bước 4g2. Xác nhận thanh toán nguyên tử & idempotent (Admin / Sandbox / Webhook SePay)
-- Kiểm tra trùng mã giao dịch cổng thanh toán trước (UNIQUE uq_payments_provider_tx):
-- SELECT id, order_id, status FROM payments WHERE provider = ? AND provider_tx_id = ? LIMIT 1;
-- Sau đó khoá dòng thanh toán + đơn hàng:
-- SELECT p.*, o.order_code, o.status AS order_status, o.payment_status AS order_payment_status
-- FROM payments p INNER JOIN orders o ON o.id = p.order_id
-- WHERE p.reference_code = ? LIMIT 1 FOR UPDATE;
-- Kiểm tra: o.status <> 'cancelled', p.expires_at IS NULL OR p.expires_at >= NOW(), p.amount = ?;
-- Nếu p.status = 'paid' -> trả idempotent (không cập nhật lại confirmed_at).
-- UPDATE payments SET status = 'paid', provider = ?, provider_tx_id = COALESCE(?, provider_tx_id), confirmed_at = NOW()
-- WHERE id = ? AND status = 'pending';
-- UPDATE orders SET payment_status = 'paid', updated_at = NOW() WHERE id = ?;

-- Bước 4h. Xoá giỏ hàng của người dùng sau khi đặt thành công (nếu đã đăng nhập)
DELETE FROM cart_items WHERE user_id = ?;

COMMIT;


-- ============================================================================
-- 5. CẬP NHẬT TRẠNG THÁI ĐƠN HÀNG & GHI LỊCH SỬ (Admin hoặc Khách huỷ)
--    Endpoints: PATCH /api/admin/orders/:id/status, POST /api/orders/:id/cancel
-- ============================================================================
START TRANSACTION;

-- Bước 5a. Khoá đơn hàng để kiểm tra trạng thái hiện tại
SELECT id, status, payment_status, coupon_id
FROM orders
WHERE order_code = ?
FOR UPDATE;

-- Bước 5b. Cập nhật trạng thái đơn (và payment_status nếu admin xác nhận thanh toán)
UPDATE orders
SET status = ?,
    payment_status = COALESCE(?, payment_status)
WHERE id = ?;

-- Bước 5c. Lưu lịch sử chuyển trạng thái
INSERT INTO order_status_history (order_id, status, changed_by_user_id, note)
VALUES (?, ?, ?, ?);

-- Bước 5d. Nếu chuyển sang 'cancelled': hoàn lại lượt dùng mã giảm giá, sold_count VÀ TỒN KHO (xem mục 8b)
-- UPDATE coupons SET used_count = GREATEST(used_count - 1, 0) WHERE id = ?;
-- UPDATE products p INNER JOIN order_items oi ON oi.product_id = p.id
--   SET p.sold_count = GREATEST(p.sold_count - oi.quantity, 0)
--   WHERE oi.order_id = ? AND oi.product_id IS NOT NULL;

COMMIT;


-- ============================================================================
-- 6. TRA CỨU ĐƠN HÀNG CHO KHÁCH VÃNG LAI (bắt buộc khớp đồng thời order_code + SĐT)
--    Endpoint: POST /api/orders/lookup  (body: { orderCode, phone }, rate-limit IP)
-- ============================================================================
SELECT id, order_code, status, payment_method, payment_status,
       customer_phone, shipping_address, delivery_date, delivery_slot,
       subtotal, shipping_fee, discount_amount, total_amount, created_at
FROM orders
WHERE order_code = UPPER(?)
  AND REPLACE(REPLACE(REPLACE(customer_phone, ' ', ''), '.', ''), '-', '') = REPLACE(REPLACE(REPLACE(?, ' ', ''), '.', ''), '-', '')
LIMIT 1;
-- Tầng ứng dụng chỉ trả dữ liệu tối thiểu: che customer_phone -> 0912***678,
-- cắt shipping_address chỉ giữ quận/thành phố, bỏ email / note / id nội bộ / changed_by_user_id.


-- ============================================================================
-- 7. THỐNG KÊ DASHBOARD QUẢN TRỊ & BÁO CÁO DOANH THU
--    Endpoint: GET /api/admin/stats?from=&to=&groupBy=
-- ============================================================================
-- 7a. 4 thẻ KPI tổng quan trong khoảng thời gian [?, ?]
SELECT
  COALESCE(SUM(CASE WHEN status = 'completed' AND payment_status = 'paid' THEN total_amount ELSE 0 END), 0) AS revenue,
  COUNT(*) AS total_orders,
  SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_orders,
  (SELECT COUNT(*) FROM users WHERE role = 'customer' AND created_at BETWEEN ? AND ?) AS new_customers
FROM orders
WHERE created_at BETWEEN ? AND ?;

-- 7b. Doanh thu theo khoảng ngày (đọc trực tiếp từ view v_revenue_daily)
SELECT order_date, completed_order_count, net_revenue, avg_order_value
FROM v_revenue_daily
WHERE order_date BETWEEN ? AND ?
ORDER BY order_date ASC;

-- 7c. Doanh thu theo tháng (đọc trực tiếp từ view v_revenue_monthly)
SELECT revenue_month, completed_order_count, net_revenue, avg_order_value
FROM v_revenue_monthly
WHERE revenue_month BETWEEN ? AND ?
ORDER BY revenue_month ASC;

-- 7d. Tỷ lệ trạng thái đơn (đọc từ view v_order_status_counts)
SELECT status, order_count, total_value, paid_count, unpaid_count
FROM v_order_status_counts;

-- 7e. Top 5 bánh bán chạy nhất (đọc từ view v_top_products)
SELECT product_id, slug, product_name, category_name, units_sold, gross_revenue, rating_avg
FROM v_top_products
ORDER BY units_sold DESC, gross_revenue DESC
LIMIT 5;

-- 7f. Top 10 khách hàng chi tiêu cao nhất (đọc từ view v_customer_summary)
SELECT user_id, full_name, email, phone, completed_orders, total_spent, last_order_at
FROM v_customer_summary
ORDER BY total_spent DESC
LIMIT 10;


-- ============================================================================
-- 8. QUẢN LÝ TỒN KHO (products.track_stock, product_variants.stock, inventory_movements)
--    Quy ước: chỉ bánh làm sẵn (products.track_stock = 1) mới theo dõi tồn theo từng
--    biến thể (size). Bánh làm theo đơn (track_stock = 0 hoặc bánh thiết kế riêng)
--    không giới hạn tồn nhưng bị giới hạn số bánh mỗi ngày giao (xem 8d).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 8a. TẠO ĐƠN + TRỪ TỒN NGUYÊN TỬ (chống bán quá số lượng khi nhiều người đặt cùng lúc)
--
-- VÌ SAO KHÔNG "SELECT stock rồi UPDATE stock = <số đã tính>"?
--   Hai khách cùng đọc stock = 1 rồi cùng ghi stock = 0 -> bán 2 cái trong khi chỉ còn 1.
-- CÁCH ĐÚNG: gộp kiểm tra và trừ vào MỘT câu UPDATE có điều kiện:
--       UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?
--   InnoDB khoá dòng (row lock) khi UPDATE, nên các transaction cùng trừ 1 biến thể sẽ
--   xếp hàng. Transaction đến sau thấy stock mới đã bị trừ, điều kiện stock >= ? sai
--   -> ROW_COUNT() = 0 -> backend ROLLBACK và trả 409 OUT_OF_STOCK. Không bao giờ âm.
-- LƯU Ý CHỐNG DEADLOCK: luôn trừ theo thứ tự variant_id tăng dần trong mọi đơn.
-- Nếu 1 dòng thiếu tồn thì ROLLBACK toàn bộ (kể cả các dòng đã trừ trước đó trong đơn),
-- không bao giờ trừ nửa chừng. Gợi ý trả về danh sách mục thiếu cho FE (details.shortages).
-- ----------------------------------------------------------------------------
START TRANSACTION;

-- (1) Nếu đơn có bánh làm theo đơn: dùng hàng settings làm "ổ khoá" để tuần tự hoá việc
--     kiểm tra sức chứa ngày giao (tránh 2 đơn cùng chiếm chỗ cuối cùng của 1 ngày).
SELECT CAST(setting_value AS UNSIGNED) AS max_per_day
FROM settings WHERE setting_key = 'max_custom_cakes_per_day' FOR UPDATE;

-- (2) Kiểm tra sức chứa ngày giao (xem 8d). Nếu đã đủ -> ROLLBACK, trả 409 DAILY_CAPACITY_FULL.

-- (3) Tạo đơn + order_items như mục 4 (4c, 4d), có is_made_to_order cho từng dòng.

-- (4) Với MỖI dòng thuộc sản phẩm track_stock = 1 (sắp theo variant_id tăng dần):
UPDATE product_variants
SET stock = stock - ?        -- số lượng khách đặt
WHERE id = ?                 -- variant_id
  AND stock >= ?;            -- chỉ trừ khi đủ tồn (cùng số lượng khách đặt)
-- Kiểm tra số dòng bị ảnh hưởng (mysql2: result.affectedRows):
--   affectedRows = 0 -> ROLLBACK; trả 409 { code: 'OUT_OF_STOCK', details: { shortages: [...] } }
--   affectedRows = 1 -> ghi nhật ký (dòng khoá đang do transaction này giữ nên stock đọc lại là chính xác):
INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, note, created_by)
SELECT v.id, -?, v.stock, 'sale', ?, CONCAT('Trừ tồn khi đặt đơn ', ?), ?   -- (số lượng, orders.id, order_code, users.id hoặc NULL)
FROM product_variants v
WHERE v.id = ?;

COMMIT;

-- ----------------------------------------------------------------------------
-- 8b. HUỶ ĐƠN VÀ HOÀN TỒN (khách huỷ hoặc admin đổi sang 'cancelled')
--     Chỉ hoàn khi đơn đang KHÁC 'cancelled' (khoá đơn FOR UPDATE để không hoàn 2 lần).
-- ----------------------------------------------------------------------------
START TRANSACTION;

SELECT id, status FROM orders WHERE order_code = ? FOR UPDATE;
-- Nếu status đã là 'cancelled' -> ROLLBACK (không hoàn lần nữa).

UPDATE orders SET status = 'cancelled' WHERE id = ?;
INSERT INTO order_status_history (order_id, status, changed_by_user_id, note) VALUES (?, 'cancelled', ?, ?);

-- Cộng trả tồn cho các dòng của sản phẩm theo dõi tồn (variant còn tồn tại)
UPDATE product_variants v
JOIN order_items oi ON oi.variant_id = v.id
JOIN products p ON p.id = oi.product_id AND p.track_stock = 1
SET v.stock = v.stock + oi.quantity
WHERE oi.order_id = ?;

-- Ghi nhật ký hoàn tồn (chạy ngay sau lệnh UPDATE trên, cùng transaction nên stock_after chính xác)
INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, note, created_by)
SELECT v.id, oi.quantity, v.stock, 'cancel_restore', oi.order_id, CONCAT('Hoàn tồn do huỷ đơn ', ?), ?
FROM order_items oi
JOIN product_variants v ON v.id = oi.variant_id
JOIN products p ON p.id = oi.product_id AND p.track_stock = 1
WHERE oi.order_id = ?;

COMMIT;

-- ----------------------------------------------------------------------------
-- 8c. NHẬP HÀNG / ĐIỀU CHỈNH / HỎNG HUỶ CÓ GHI NHẬT KÝ (admin: POST /admin/inventory/adjust)
--     delta dương = nhập thêm, âm = trừ. Không cho tồn âm nhờ điều kiện (stock + delta) >= 0.
--     Backend ánh xạ lý do FE -> enum DB: import -> restock, audit -> adjustment,
--     damaged -> damaged, sale -> sale, cancel_return -> cancel_restore.
-- ----------------------------------------------------------------------------
START TRANSACTION;

UPDATE product_variants
SET stock = stock + ?                 -- delta (có thể âm)
WHERE id = ?
  AND CAST(stock AS SIGNED) + ? >= 0; -- delta lần nữa; thiếu tồn -> affectedRows = 0
-- affectedRows = 0 -> ROLLBACK, trả 400 NEGATIVE_STOCK. Lý do bắt buộc: kiểm tra reason ở backend
-- (hoặc dựa vào cột reason NOT NULL + ENUM).

INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, note, created_by)
SELECT v.id, ?, v.stock, ?, ?, ?      -- (delta, reason enum, note, admin users.id)
FROM product_variants v
WHERE v.id = ?;

COMMIT;

-- Nhật ký tồn kho có lọc + phân trang (GET /admin/inventory/logs)
SELECT m.id, m.created_at, p.name AS product_name, v.size_label, m.change_qty, m.stock_after,
       m.reason, o.order_code, m.note, u.full_name AS actor
FROM inventory_movements m
JOIN product_variants v ON v.id = m.variant_id
JOIN products p ON p.id = v.product_id
LEFT JOIN orders o ON o.id = m.order_id
LEFT JOIN users u ON u.id = m.created_by
WHERE (? IS NULL OR p.id = ?)
  AND (? IS NULL OR m.reason = ?)
  AND (? IS NULL OR m.created_at >= ?)
  AND (? IS NULL OR m.created_at < DATE_ADD(?, INTERVAL 1 DAY))
ORDER BY m.created_at DESC, m.id DESC
LIMIT ? OFFSET ?;

-- ----------------------------------------------------------------------------
-- 8d. ĐẾM SỐ BÁNH LÀM THEO ĐƠN THEO NGÀY GIAO (chặn ngày kín lịch)
--     GET /inventory/custom-capacity?date=YYYY-MM-DD ; chỉ tính đơn chưa huỷ.
-- ----------------------------------------------------------------------------
-- Một ngày cụ thể: cake_count = số bánh đã nhận; so với max_custom_cakes_per_day
SELECT COALESCE(SUM(oi.quantity), 0) AS cake_count
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
WHERE o.delivery_date = ?
  AND o.status <> 'cancelled'
  AND oi.is_made_to_order = 1;

-- Kiểm tra trước khi đặt: isFull khi cake_count + số bánh khách đặt thêm > giới hạn
SELECT CAST(setting_value AS UNSIGNED) AS daily_limit
FROM settings WHERE setting_key = 'max_custom_cakes_per_day';

-- Danh sách các ngày sắp tới (FE tô "Đã kín lịch"), đọc từ view
SELECT delivery_date, cake_count, daily_limit, remaining, is_full
FROM v_custom_cake_load_daily
WHERE delivery_date >= CURDATE()
ORDER BY delivery_date ASC;

-- ----------------------------------------------------------------------------
-- 8e. DANH SÁCH SẮP HẾT / HẾT HÀNG (dashboard, trang Kho hàng, trợ lý AI)
-- ----------------------------------------------------------------------------
SELECT product_id, product_name, category_name, variant_id, size_label,
       stock, low_stock_threshold, stock_status
FROM v_low_stock
ORDER BY stock ASC, product_name ASC
LIMIT ?;

-- Số lượng cảnh báo cho thẻ KPI "Sắp hết / hết hàng"
SELECT COUNT(*) AS alert_count FROM v_low_stock;

-- Bảng tồn đầy đủ theo size (GET /admin/inventory) kèm trạng thái, sắp tăng dần theo tồn
SELECT p.id AS product_id, p.name AS product_name, v.id AS variant_id, v.size_label,
       v.stock, p.low_stock_threshold AS threshold,
       CASE WHEN v.stock = 0 THEN 'out_of_stock'
            WHEN v.stock <= p.low_stock_threshold THEN 'low_stock'
            ELSE 'in_stock' END AS status
FROM product_variants v
JOIN products p ON p.id = v.product_id
WHERE p.track_stock = 1
ORDER BY v.stock ASC, p.name ASC;

-- ----------------------------------------------------------------------------
-- 8f. KIỂM TRA TỒN GIỎ HÀNG TRƯỚC KHI THANH TOÁN (POST /inventory/check-cart)
--     Gộp số lượng theo variant_id ở backend rồi truy vấn danh sách các biến thể thiếu hàng.
-- ----------------------------------------------------------------------------
SELECT v.id AS variant_id, p.name AS product_name, v.size_label, v.stock AS available
FROM product_variants v
JOIN products p ON p.id = v.product_id
WHERE p.track_stock = 1
  AND v.id IN (?)            -- danh sách variant_id trong giỏ
  AND v.stock < ?;           -- áp dụng so khớp số lượng đặt ở tầng ứng dụng (mỗi variant 1 lần)

-- Đối soát nhanh: tồn hiện tại phải bằng tổng biến động (dùng khi kiểm tra dữ liệu)
SELECT v.id, v.stock, COALESCE(SUM(m.change_qty), 0) AS ledger_sum
FROM product_variants v
JOIN products p ON p.id = v.product_id AND p.track_stock = 1
LEFT JOIN inventory_movements m ON m.variant_id = v.id
GROUP BY v.id, v.stock
HAVING v.stock <> ledger_sum;   -- phải trả về 0 dòng


-- ============================================================================
-- 9. PHÂN QUYỀN THEO VAI TRÒ – RBAC (roles, permissions, role_permissions, users)
-- ============================================================================

-- 9a. Lấy thông tin người dùng kèm danh sách quyền khi đăng nhập / middleware auth
SELECT u.id, u.full_name, u.email, u.phone, u.role, u.status, u.must_change_password,
       r.name AS role_name, r.badge AS role_badge, r.is_staff,
       COALESCE(JSON_ARRAYAGG(rp.perm_key), JSON_ARRAY()) AS permissions
FROM users u
INNER JOIN roles r ON r.code = u.role
LEFT JOIN role_permissions rp ON rp.role_code = r.code
WHERE u.id = ?
GROUP BY u.id, u.full_name, u.email, u.phone, u.role, u.status, u.must_change_password, r.name, r.badge, r.is_staff;

-- Kiểm tra nhanh 1 quyền cụ thể trong middleware Express (trả về 1 nếu có quyền)
SELECT 1
FROM users u
INNER JOIN role_permissions rp ON rp.role_code = u.role
WHERE u.id = ? AND u.status = 'active' AND rp.perm_key = ?
LIMIT 1;

-- 9b. Danh sách vai trò nội bộ kèm số nhân sự và số quyền (GET /api/admin/roles)
SELECT r.code, r.name, r.description, r.badge, r.is_system,
       COUNT(DISTINCT u.id) AS user_count,
       COUNT(DISTINCT rp.perm_key) AS permission_count
FROM roles r
LEFT JOIN users u ON u.role = r.code
LEFT JOIN role_permissions rp ON rp.role_code = r.code
WHERE r.is_staff = 1
GROUP BY r.code, r.name, r.description, r.badge, r.is_system
ORDER BY r.is_system DESC, r.created_at ASC;

-- 9c. Ma trận phân quyền (GET /api/admin/roles/matrix)
SELECT p.perm_key, p.group_code, p.group_label, p.label, p.description, p.sort_order,
       rp.role_code
FROM permissions p
LEFT JOIN role_permissions rp ON rp.perm_key = p.perm_key
ORDER BY p.sort_order ASC, rp.role_code ASC;

-- 9d. Tạo / cập nhật vai trò kèm danh sách quyền trong TRANSACTION (POST/PUT /api/admin/roles)
--     Kiểm tra ràng buộc phụ thuộc quyền (permission_dependencies) trước khi COMMIT!
START TRANSACTION;
INSERT INTO roles (code, name, description, badge, is_system, is_staff)
VALUES (?, ?, ?, ?, 0, 1)
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  description = VALUES(description),
  badge = VALUES(badge);
-- Xoá quyền cũ và chèn tập quyền mới (chỉ cho phép khi role_code <> 'admin')
DELETE FROM role_permissions WHERE role_code = ? AND role_code <> 'admin';
INSERT INTO role_permissions (role_code, perm_key) VALUES (?, ?); -- lặp theo danh sách quyền

-- Kiểm tra tổ hợp quyền vừa lưu có thiếu quyền cha nào không (trả về > 0 dòng -> ROLLBACK, báo 400 INVALID_PERMISSION_DEPENDENCY)
SELECT pd.perm_key AS child_perm, pd.requires_perm_key AS missing_parent_perm
FROM role_permissions rp
INNER JOIN permission_dependencies pd ON pd.perm_key = rp.perm_key
LEFT JOIN role_permissions req
  ON req.role_code = rp.role_code AND req.perm_key = pd.requires_perm_key
WHERE rp.role_code = ?
  AND req.perm_key IS NULL;

COMMIT;

-- 9e. Xoá vai trò an toàn (DELETE /api/admin/roles/:code)
--     Chỉ xoá khi is_system = 0; FK fk_users_role (ON DELETE RESTRICT) tự chặn nếu còn nhân sự (ROLE_IN_USE).
DELETE FROM roles
WHERE code = ? AND is_system = 0;

-- 9f. Danh sách nhân sự nội bộ (GET /api/admin/staff)
SELECT u.id, u.full_name, u.email, u.phone, u.role, u.status, u.created_at,
       r.name AS role_name, r.badge AS role_badge
FROM users u
INNER JOIN roles r ON r.code = u.role
WHERE r.is_staff = 1
  AND (? IS NULL OR u.role = ?)
  AND (? IS NULL OR u.status = ?)
  AND (? IS NULL OR u.full_name LIKE CONCAT('%', ?, '%') OR u.email LIKE CONCAT('%', ?, '%'))
ORDER BY u.id ASC;

-- 9g. Đổi vai trò hoặc khoá nhân sự trong TRANSACTION
--     Chặn 2 rủi ro: (1) tự khoá / tự hạ quyền của chính mình (target_id = actor_id -> 400 CANNOT_CHANGE_SELF / CANNOT_LOCK_SELF)
--                    (2) khoá hoặc hạ quyền Quản trị viên hoạt động cuối cùng (active_admin_count <= 1 -> 400 LAST_ADMIN)
START TRANSACTION;
SELECT COUNT(*) AS active_admin_count
FROM users
WHERE role = 'admin' AND status = 'active'
FOR UPDATE;
-- Đổi vai trò: chặn tự đổi (id <> :actor_id) và nếu user đích là admin active cuối cùng thì ROLLBACK
UPDATE users
SET role = ?
WHERE id = ? AND id <> ?;
-- Khoá tài khoản: chặn tự khoá (id <> :actor_id) và nếu user đích là admin active cuối cùng thì ROLLBACK
UPDATE users
SET status = 'locked'
WHERE id = ? AND id <> ?;
COMMIT;

-- 9h. Tạo nhân sự nội bộ với mật khẩu tạm (must_change_password = 1) & đặt lại / đổi mật khẩu
-- Tạo nhân sự (POST /api/admin/staff) — password_hash đã băm bằng bcrypt ở backend
INSERT INTO users (full_name, email, phone, password_hash, role, status, must_change_password)
VALUES (?, ?, ?, ?, ?, 'active', 1);

-- Admin đặt lại mật khẩu tạm (POST /api/admin/staff/:id/reset-password)
UPDATE users
SET password_hash = ?, must_change_password = 1
WHERE id = ? AND role <> 'customer';

-- Nhân sự tự đổi mật khẩu lần đầu (POST /api/auth/change-password)
UPDATE users
SET password_hash = ?, must_change_password = 0
WHERE id = ?;


-- ============================================================================
-- 10. NHẬT KÝ HOẠT ĐỘNG QUẢN TRỊ (audit_logs) – chỉ người có quyền audit.view
-- ============================================================================

-- 10a. Ghi 1 dòng nhật ký thao tác nhạy cảm (detail đã loại bỏ mọi trường mật khẩu/token)
INSERT INTO audit_logs (user_id, action, target_type, target_id, detail, result, ip)
VALUES (?, ?, ?, ?, ?, ?, ?);

-- 10b. Tra cứu nhật ký hoạt động có lọc theo người thực hiện, hành động, khoảng ngày và phân trang
--      Endpoint: GET /api/admin/audit-logs?actorId=&action=&dateFrom=&dateTo=&page=&pageSize=
SELECT a.id, a.created_at, a.user_id, COALESCE(u.full_name, 'Hệ thống') AS actor_name,
       u.role AS actor_role, a.action, a.target_type, a.target_id, a.detail, a.result, a.ip
FROM audit_logs a
LEFT JOIN users u ON u.id = a.user_id
WHERE (? IS NULL OR a.user_id = ?)
  AND (? IS NULL OR a.action = ?)
  AND (? IS NULL OR a.created_at >= ?)
  AND (? IS NULL OR a.created_at < DATE_ADD(?, INTERVAL 1 DAY))
ORDER BY a.created_at DESC, a.id DESC
LIMIT ? OFFSET ?;
