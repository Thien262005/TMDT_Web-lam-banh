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
-- 6. TÀI KHOẢN CHỈ ĐỌC CHO TRỢ LÝ AI ADMIN (ai_readonly)
--    Chỉ được phép SELECT trên đúng 5 view báo cáo ở trên; KHÔNG đọc được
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

-- Nếu backend Node.js chạy trong container Docker hoặc máy chủ khác localhost,
-- bỏ chú thích 6 dòng bên dưới và đổi mật khẩu mạnh tương ứng:
-- CREATE USER IF NOT EXISTS 'ai_readonly'@'%'
--   IDENTIFIED BY 'CHANGE_ME_STRONG_PASSWORD_2026!';
-- GRANT SELECT ON tiem_banh_may.v_revenue_daily TO 'ai_readonly'@'%';
-- GRANT SELECT ON tiem_banh_may.v_revenue_monthly TO 'ai_readonly'@'%';
-- GRANT SELECT ON tiem_banh_may.v_top_products TO 'ai_readonly'@'%';
-- GRANT SELECT ON tiem_banh_may.v_order_status_counts TO 'ai_readonly'@'%';
-- GRANT SELECT ON tiem_banh_may.v_customer_summary TO 'ai_readonly'@'%';

FLUSH PRIVILEGES;
