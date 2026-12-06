-- ============================================================================
--  !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
--  !!  CẢNH BÁO: CHỈ DÙNG KHI DEV, MẤT HẾT DỮ LIỆU                        !!
--  !!  File này sẽ XOÁ TOÀN BỘ bảng, view và dữ liệu trong tiem_banh_may.  !!
--  !!  TUYỆT ĐỐI KHÔNG CHẠY TRÊN MÔI TRƯỜNG PRODUCTION / SERVER THẬT.      !!
--  !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!
-- ============================================================================

USE tiem_banh_may;

SET FOREIGN_KEY_CHECKS = 0;

-- Xoá các view thống kê / AI
DROP VIEW IF EXISTS v_custom_cake_load_daily;
DROP VIEW IF EXISTS v_low_stock;
DROP VIEW IF EXISTS v_customer_summary;
DROP VIEW IF EXISTS v_order_status_counts;
DROP VIEW IF EXISTS v_top_products;
DROP VIEW IF EXISTS v_revenue_monthly;
DROP VIEW IF EXISTS v_revenue_daily;

-- Xoá toàn bộ bảng (từ bảng con tới bảng cha)
DROP TABLE IF EXISTS audit_logs;
DROP TABLE IF EXISTS chat_messages;
DROP TABLE IF EXISTS chat_sessions;
DROP TABLE IF EXISTS newsletter_subscribers;
DROP TABLE IF EXISTS settings;
DROP TABLE IF EXISTS testimonials;
DROP TABLE IF EXISTS banners;
DROP TABLE IF EXISTS inventory_movements;
DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS order_status_history;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS coupons;
DROP TABLE IF EXISTS cart_items;
DROP TABLE IF EXISTS custom_cake_options;
DROP TABLE IF EXISTS reviews;
DROP TABLE IF EXISTS product_flavors;
DROP TABLE IF EXISTS product_variants;
DROP TABLE IF EXISTS product_images;
DROP TABLE IF EXISTS product_occasions;
DROP TABLE IF EXISTS products;
DROP TABLE IF EXISTS flavors;
DROP TABLE IF EXISTS occasions;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS password_reset_tokens;
DROP TABLE IF EXISTS addresses;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS role_permissions;
DROP TABLE IF EXISTS permission_dependencies;
DROP TABLE IF EXISTS permissions;
DROP TABLE IF EXISTS roles;

SET FOREIGN_KEY_CHECKS = 1;
