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
INSERT INTO order_items (
  order_id, item_type, product_id, variant_id,
  product_name, product_slug, product_image,
  size_label, flavor_label, cake_note, custom_options_json,
  unit_price, quantity, line_total
) VALUES (
  LAST_INSERT_ID(), ?, ?, ?,
  ?, ?, ?,
  ?, ?, ?, ?,
  ?, ?, ?
);

-- Bước 4e. Cập nhật số lượng bán (sold_count) cho từng sản phẩm thường trong đơn
UPDATE products
SET sold_count = sold_count + ?
WHERE id = ?;

-- Bước 4f. Ghi nhận mốc đầu tiên trong lịch sử trạng thái
INSERT INTO order_status_history (order_id, status, changed_by_user_id, note)
VALUES (LAST_INSERT_ID(), 'pending', ?, 'Khách hàng đặt đơn');

-- Bước 4g. Tạo bản ghi thanh toán tương ứng
INSERT INTO payments (order_id, payment_method, amount, reference_code, bank_code, account_no, status)
VALUES (LAST_INSERT_ID(), ?, ?, CONCAT('TBM ', ?), ?, ?, 'pending');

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

-- Bước 5d. Nếu chuyển sang 'cancelled': hoàn lại lượt dùng mã giảm giá và sold_count
-- UPDATE coupons SET used_count = GREATEST(used_count - 1, 0) WHERE id = ?;
-- UPDATE products p INNER JOIN order_items oi ON oi.product_id = p.id
--   SET p.sold_count = GREATEST(p.sold_count - oi.quantity, 0)
--   WHERE oi.order_id = ? AND oi.product_id IS NOT NULL;

COMMIT;


-- ============================================================================
-- 6. TRA CỨU ĐƠN HÀNG THEO MÃ ĐƠN HOẶC SỐ ĐIỆN THOẠI (khách vãng lai)
--    Endpoint: GET /api/orders/lookup?q=
-- ============================================================================
SELECT id, order_code, status, payment_method, payment_status,
       customer_name, customer_phone, delivery_date, delivery_slot,
       subtotal, shipping_fee, discount_amount, total_amount, created_at
FROM orders
WHERE order_code = UPPER(?)
   OR REPLACE(REPLACE(customer_phone, ' ', ''), '.', '') = REPLACE(REPLACE(?, ' ', ''), '.', '')
ORDER BY created_at DESC;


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
