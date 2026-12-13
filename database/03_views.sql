-- ============================================================================
-- Tiệm Bánh Mây – Views báo cáo & Tài khoản chỉ đọc cho Trợ lý AI Admin
-- Chạy sau 01_schema.sql và 02_seed.sql:
--   mysql -u root -p < database/03_views.sql
--
-- QUY ƯỚC GHI NHẬN DOANH THU (áp dụng thống nhất cho mọi view doanh thu):
--   Chỉ ghi nhận các đơn đã hoàn thành và đã thanh toán:
--     orders.status = 'completed' AND orders.payment_status = 'paid'
--   Đơn đang chờ/làm/giao hoặc đã huỷ không được tính vào doanh thu thực thu.
-- ============================================================================

USE tiem_banh_may;
SET NAMES utf8mb4;

-- ----------------------------------------------------------------------------
-- 1. v_revenue_daily: Doanh thu thực thu theo ngày
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_revenue_daily AS
SELECT
  DATE(o.created_at) AS order_date,
  COUNT(*) AS completed_order_count,
  SUM(o.subtotal) AS subtotal_revenue,
  SUM(o.shipping_fee) AS shipping_revenue,
  SUM(o.discount_amount) AS discount_total,
  SUM(o.total_amount) AS net_revenue,
  ROUND(AVG(o.total_amount), 0) AS avg_order_value
FROM orders o
WHERE o.status = 'completed'
  AND o.payment_status = 'paid'
GROUP BY DATE(o.created_at)
ORDER BY order_date DESC;

-- ----------------------------------------------------------------------------
-- 2. v_revenue_monthly: Doanh thu thực thu theo tháng (YYYY-MM)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_revenue_monthly AS
SELECT
  DATE_FORMAT(o.created_at, '%Y-%m') AS revenue_month,
  COUNT(*) AS completed_order_count,
  SUM(o.subtotal) AS subtotal_revenue,
  SUM(o.shipping_fee) AS shipping_revenue,
  SUM(o.discount_amount) AS discount_total,
  SUM(o.total_amount) AS net_revenue,
  ROUND(AVG(o.total_amount), 0) AS avg_order_value
FROM orders o
WHERE o.status = 'completed'
  AND o.payment_status = 'paid'
GROUP BY DATE_FORMAT(o.created_at, '%Y-%m')
ORDER BY revenue_month ASC;

-- ----------------------------------------------------------------------------
-- 3. v_top_products: Xếp hạng sản phẩm bán chạy và doanh thu theo bánh
--    (Tính trên các đơn đã hoàn thành và đã thanh toán)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_top_products AS
SELECT
  p.id AS product_id,
  p.slug,
  p.name AS product_name,
  c.name AS category_name,
  p.base_price,
  p.rating_avg,
  p.review_count,
  COALESCE(SUM(CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' THEN oi.quantity ELSE 0 END), 0) AS units_sold,
  COUNT(DISTINCT CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' THEN o.id ELSE NULL END) AS completed_order_count,
  COALESCE(SUM(CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' THEN oi.line_total ELSE 0 END), 0) AS gross_revenue
FROM products p
INNER JOIN categories c ON c.id = p.category_id
LEFT JOIN order_items oi ON oi.product_id = p.id
LEFT JOIN orders o ON o.id = oi.order_id
GROUP BY p.id, p.slug, p.name, c.name, p.base_price, p.rating_avg, p.review_count
ORDER BY units_sold DESC, gross_revenue DESC;

-- ----------------------------------------------------------------------------
-- 4. v_order_status_counts: Phân bổ số lượng và giá trị đơn theo trạng thái
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_order_status_counts AS
SELECT
  o.status,
  COUNT(*) AS order_count,
  SUM(o.total_amount) AS total_value,
  SUM(CASE WHEN o.payment_status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
  SUM(CASE WHEN o.payment_status = 'unpaid' THEN 1 ELSE 0 END) AS unpaid_count,
  SUM(CASE WHEN o.payment_status = 'refunded' THEN 1 ELSE 0 END) AS refunded_count
FROM orders o
GROUP BY o.status
ORDER BY FIELD(o.status, 'pending', 'making', 'shipping', 'completed', 'cancelled');

-- ----------------------------------------------------------------------------
-- 5. v_customer_summary: Tổng hợp khách hàng và mức chi tiêu (KHÔNG lộ mật khẩu)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_customer_summary AS
SELECT
  u.id AS user_id,
  u.full_name,
  u.email,
  u.phone,
  u.status,
  u.created_at AS registered_at,
  COUNT(o.id) AS total_orders,
  SUM(CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' THEN 1 ELSE 0 END) AS completed_orders,
  SUM(CASE WHEN o.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_orders,
  COALESCE(SUM(CASE WHEN o.status = 'completed' AND o.payment_status = 'paid' THEN o.total_amount ELSE 0 END), 0) AS total_spent,
  MAX(o.created_at) AS last_order_at
FROM users u
LEFT JOIN orders o ON o.user_id = u.id
WHERE u.role = 'customer'
GROUP BY u.id, u.full_name, u.email, u.phone, u.status, u.created_at
ORDER BY total_spent DESC, total_orders DESC;

-- ----------------------------------------------------------------------------
-- 5b. v_low_stock: các biến thể bánh làm sẵn (track_stock = 1) hết hàng hoặc sắp hết
--     stock_status: out_of_stock (stock = 0) | low_stock (0 < stock <= low_stock_threshold)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_low_stock AS
SELECT
  p.id AS product_id,
  p.slug,
  p.name AS product_name,
  c.name AS category_name,
  v.id AS variant_id,
  v.variant_code,
  v.size_label,
  v.stock,
  p.low_stock_threshold,
  CASE WHEN v.stock = 0 THEN 'out_of_stock' ELSE 'low_stock' END AS stock_status
FROM product_variants v
INNER JOIN products p ON p.id = v.product_id
INNER JOIN categories c ON c.id = p.category_id
WHERE p.track_stock = 1
  AND p.is_active = 1
  AND v.is_active = 1
  AND v.stock <= p.low_stock_threshold
ORDER BY v.stock ASC, p.name ASC, v.sort_order ASC;

-- ----------------------------------------------------------------------------
-- 5c. v_custom_cake_load_daily: số bánh làm theo đơn theo ngày giao (chỉ đơn chưa huỷ)
--     Bánh làm theo đơn = order_items.is_made_to_order = 1 (thiết kế riêng hoặc track_stock = 0).
--     daily_limit đọc từ settings.max_custom_cakes_per_day (mặc định 10).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_custom_cake_load_daily AS
SELECT
  o.delivery_date,
  SUM(oi.quantity) AS cake_count,
  COUNT(DISTINCT o.id) AS order_count,
  COALESCE((SELECT CAST(s.setting_value AS UNSIGNED) FROM settings s WHERE s.setting_key = 'max_custom_cakes_per_day'), 10) AS daily_limit,
  GREATEST(COALESCE((SELECT CAST(s.setting_value AS UNSIGNED) FROM settings s WHERE s.setting_key = 'max_custom_cakes_per_day'), 10) - SUM(oi.quantity), 0) AS remaining,
  CASE WHEN SUM(oi.quantity) >= COALESCE((SELECT CAST(s.setting_value AS UNSIGNED) FROM settings s WHERE s.setting_key = 'max_custom_cakes_per_day'), 10) THEN 1 ELSE 0 END AS is_full
FROM orders o
INNER JOIN order_items oi ON oi.order_id = o.id
WHERE oi.is_made_to_order = 1
  AND o.status <> 'cancelled'
GROUP BY o.delivery_date
ORDER BY o.delivery_date ASC;

-- ----------------------------------------------------------------------------
-- 5d. v_product_stock: tồn kho toàn bộ bánh đang bán (phục vụ Trợ lý AI Admin chỉ đọc)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_product_stock AS
SELECT
  p.id AS product_id,
  p.slug,
  p.name AS product_name,
  p.track_stock,
  p.low_stock_threshold,
  pv.id AS variant_id,
  pv.variant_code,
  pv.size_label,
  pv.stock,
  pv.sort_order
FROM products p
LEFT JOIN product_variants pv ON pv.product_id = p.id AND pv.is_active = 1
WHERE p.is_active = 1;

-- ----------------------------------------------------------------------------
-- 5e. v_coupon_performance: hiệu quả sử dụng mã giảm giá (chỉ đọc cho AI Admin)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_coupon_performance AS
SELECT
  c.id AS coupon_id,
  c.code,
  c.type,
  c.value,
  c.min_order,
  c.usage_limit,
  c.used_count,
  c.is_active,
  c.starts_at,
  c.expires_at
FROM coupons c;

-- ----------------------------------------------------------------------------
-- 6. TÀI KHOẢN CHỈ ĐỌC CHO TRỢ LÝ AI ADMIN (ai_readonly)
--    Chỉ được phép SELECT trên đúng 9 view báo cáo ở trên; KHÔNG đọc được
--    bảng users (chứa password_hash), KHÔNG sửa/xoá bất kỳ dữ liệu nào.
--
--    LƯU Ý BẢO MẬT: Đổi mật khẩu placeholder trước khi triển khai thật!
-- ----------------------------------------------------------------------------
CREATE USER IF NOT EXISTS 'ai_readonly'@'localhost'
  IDENTIFIED BY 'CHANGE_ME_STRONG_PASSWORD_2026!';

GRANT SELECT ON tiem_banh_may.v_revenue_daily TO 'ai_readonly'@'localhost';
GRANT SELECT ON tiem_banh_may.v_revenue_monthly TO 'ai_readonly'@'localhost';
GRANT SELECT ON tiem_banh_may.v_top_products TO 'ai_readonly'@'localhost';
GRANT SELECT ON tiem_banh_may.v_order_status_counts TO 'ai_readonly'@'localhost';
GRANT SELECT ON tiem_banh_may.v_customer_summary TO 'ai_readonly'@'localhost';
GRANT SELECT ON tiem_banh_may.v_low_stock TO 'ai_readonly'@'localhost';
GRANT SELECT ON tiem_banh_may.v_custom_cake_load_daily TO 'ai_readonly'@'localhost';
GRANT SELECT ON tiem_banh_may.v_product_stock TO 'ai_readonly'@'localhost';
GRANT SELECT ON tiem_banh_may.v_coupon_performance TO 'ai_readonly'@'localhost';

-- Hỗ trợ kết nối từ host Windows/Linux vào MySQL chạy trong Docker (bridge IP như 172.17.0.1)
-- hoặc máy chủ khác; vẫn chỉ cấp đúng quyền SELECT trên 9 view báo cáo.
-- LƯU Ý BẢO MẬT: Đổi mật khẩu và giới hạn host cụ thể trước khi triển khai production!
CREATE USER IF NOT EXISTS 'ai_readonly'@'%'
  IDENTIFIED BY 'CHANGE_ME_STRONG_PASSWORD_2026!';
GRANT SELECT ON tiem_banh_may.v_revenue_daily TO 'ai_readonly'@'%';
GRANT SELECT ON tiem_banh_may.v_revenue_monthly TO 'ai_readonly'@'%';
GRANT SELECT ON tiem_banh_may.v_top_products TO 'ai_readonly'@'%';
GRANT SELECT ON tiem_banh_may.v_order_status_counts TO 'ai_readonly'@'%';
GRANT SELECT ON tiem_banh_may.v_customer_summary TO 'ai_readonly'@'%';
GRANT SELECT ON tiem_banh_may.v_low_stock TO 'ai_readonly'@'%';
GRANT SELECT ON tiem_banh_may.v_custom_cake_load_daily TO 'ai_readonly'@'%';
GRANT SELECT ON tiem_banh_may.v_product_stock TO 'ai_readonly'@'%';
GRANT SELECT ON tiem_banh_may.v_coupon_performance TO 'ai_readonly'@'%';

FLUSH PRIVILEGES;
