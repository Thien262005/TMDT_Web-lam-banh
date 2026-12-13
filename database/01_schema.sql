-- ============================================================================
-- Tiệm Bánh Mây – MySQL 8.0 Schema (chuẩn 3NF, utf8mb4_unicode_ci, InnoDB)
-- Chạy file này đầu tiên: mysql -u root -p < database/01_schema.sql
-- ============================================================================

CREATE DATABASE IF NOT EXISTS tiem_banh_may
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE tiem_banh_may;

SET NAMES utf8mb4;

-- ----------------------------------------------------------------------------
-- 1. NHÓM PHÂN QUYỀN & TÀI KHOẢN: roles, permissions, role_permissions, users, addresses, password_reset_tokens
-- ----------------------------------------------------------------------------

CREATE TABLE roles (
  code VARCHAR(40) PRIMARY KEY COMMENT 'Mã vai trò duy nhất khớp FE (customer, admin, manager, staff, baker...)',
  name VARCHAR(80) NOT NULL COMMENT 'Tên vai trò hiển thị tiếng Việt',
  description VARCHAR(250) NOT NULL DEFAULT '' COMMENT 'Mô tả trách nhiệm của vai trò',
  badge VARCHAR(30) NOT NULL DEFAULT 'badge-gray' COMMENT 'Lớp huy hiệu hiển thị trên giao diện admin',
  is_system TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = vai trò hệ thống cốt lõi (customer, admin), không cho xoá',
  is_staff TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = vai trò nội bộ được vào khu vực /admin; 0 = khách hàng',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm tạo vai trò',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật gần nhất',
  KEY idx_roles_staff (is_staff)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Danh sách vai trò (RBAC) của khách hàng và nhân sự quản trị';

CREATE TABLE permissions (
  perm_key VARCHAR(60) PRIMARY KEY COMMENT 'Khoá quyền duy nhất khớp FE (dashboard.view, orders.update, inventory.adjust...)',
  group_code VARCHAR(40) NOT NULL COMMENT 'Mã nhóm quyền (overview, catalog, sales, system)',
  group_label VARCHAR(80) NOT NULL COMMENT 'Tên nhóm quyền hiển thị trên ma trận phân quyền',
  label VARCHAR(120) NOT NULL COMMENT 'Tên quyền hiển thị tiếng Việt',
  description VARCHAR(250) NOT NULL DEFAULT '' COMMENT 'Mô tả chi tiết phạm vi của quyền',
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Thứ tự hiển thị trên ma trận phân quyền',
  KEY idx_permissions_group_order (group_code, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Danh mục quyền hạn chi tiết trong khu vực quản trị';

CREATE TABLE permission_dependencies (
  perm_key VARCHAR(60) NOT NULL COMMENT 'Quyền con yêu cầu phải có quyền cha (permissions.perm_key)',
  requires_perm_key VARCHAR(60) NOT NULL COMMENT 'Quyền cha bắt buộc đi kèm (permissions.perm_key)',
  PRIMARY KEY (perm_key, requires_perm_key),
  CONSTRAINT fk_pdep_perm FOREIGN KEY (perm_key) REFERENCES permissions(perm_key) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_pdep_req FOREIGN KEY (requires_perm_key) REFERENCES permissions(perm_key) ON DELETE CASCADE ON UPDATE CASCADE,
  KEY idx_pdep_req (requires_perm_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Đồ thị ràng buộc phụ thuộc giữa các quyền (quyền con bắt buộc có quyền cha)';

CREATE TABLE role_permissions (
  role_code VARCHAR(40) NOT NULL COMMENT 'Mã vai trò (roles.code)',
  perm_key VARCHAR(60) NOT NULL COMMENT 'Mã quyền hạn (permissions.perm_key)',
  PRIMARY KEY (role_code, perm_key),
  CONSTRAINT fk_rp_role FOREIGN KEY (role_code) REFERENCES roles(code) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_rp_perm FOREIGN KEY (perm_key) REFERENCES permissions(perm_key) ON DELETE CASCADE ON UPDATE CASCADE,
  KEY idx_rp_perm (perm_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng trung gian N-N gán danh sách quyền cho từng vai trò';

CREATE TABLE users (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính tài khoản',
  full_name VARCHAR(100) NOT NULL COMMENT 'Họ và tên người dùng',
  email VARCHAR(120) NOT NULL COMMENT 'Email đăng nhập (duy nhất)',
  phone VARCHAR(20) NOT NULL COMMENT 'Số điện thoại Việt Nam',
  password_hash VARCHAR(255) NOT NULL COMMENT 'Mật khẩu đã băm bằng bcrypt (cost >= 10)',
  role VARCHAR(40) NOT NULL DEFAULT 'customer' COMMENT 'Mã vai trò (roles.code): customer, admin, manager, staff, baker...; RESTRICT chống xoá vai trò đang dùng',
  status ENUM('active', 'locked') NOT NULL DEFAULT 'active' COMMENT 'Trạng thái tài khoản: active | locked',
  must_change_password TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = bắt buộc đổi mật khẩu ở lần đăng nhập kế tiếp (nhân sự mới tạo hoặc vừa đặt lại mật khẩu)',
  avatar_url VARCHAR(500) NULL COMMENT 'Đường dẫn ảnh đại diện (tuỳ chọn)',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm đăng ký',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật gần nhất',
  CONSTRAINT fk_users_role FOREIGN KEY (role) REFERENCES roles(code) ON DELETE RESTRICT ON UPDATE CASCADE,
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role_status (role, status),
  KEY idx_users_phone (phone)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Danh sách tài khoản khách hàng và nhân sự quản trị';

CREATE TABLE addresses (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính địa chỉ giao hàng',
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Chủ sở hữu địa chỉ (users.id)',
  label VARCHAR(40) NOT NULL DEFAULT 'Nhà riêng' COMMENT 'Tên gợi nhớ (Nhà riêng, Công ty...)',
  recipient_name VARCHAR(100) NOT NULL COMMENT 'Họ tên người nhận hàng',
  recipient_phone VARCHAR(20) NOT NULL COMMENT 'Số điện thoại người nhận',
  address_line VARCHAR(200) NOT NULL COMMENT 'Số nhà, tên đường',
  ward VARCHAR(80) NOT NULL COMMENT 'Phường / Xã',
  district VARCHAR(80) NOT NULL COMMENT 'Quận / Huyện',
  city VARCHAR(80) NOT NULL DEFAULT 'TP. Hồ Chí Minh' COMMENT 'Tỉnh / Thành phố',
  is_default TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 nếu là địa chỉ mặc định của người dùng',
  default_slot TINYINT GENERATED ALWAYS AS (IF(is_default = 1, 1, NULL)) STORED COMMENT 'Cột sinh để ràng buộc mỗi user chỉ có tối đa 1 địa chỉ mặc định',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm tạo',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật',
  CONSTRAINT fk_addresses_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE KEY uq_addresses_user_default (user_id, default_slot),
  KEY idx_addresses_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Sổ địa chỉ giao hàng của khách hàng';

CREATE TABLE password_reset_tokens (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính yêu cầu đặt lại mật khẩu',
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Tài khoản yêu cầu đặt lại mật khẩu',
  token_hash CHAR(64) NOT NULL COMMENT 'Mã băm SHA-256 của mã OTP / token khôi phục',
  expires_at DATETIME NOT NULL COMMENT 'Thời điểm hết hạn mã khôi phục',
  used_at DATETIME NULL COMMENT 'Thời điểm đã sử dụng (NULL nếu chưa dùng)',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm tạo yêu cầu',
  CONSTRAINT fk_reset_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE KEY uq_reset_token_hash (token_hash),
  KEY idx_reset_tokens_user_exp (user_id, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Mã khôi phục mật khẩu (chỉ lưu hash, có hạn dùng)';

-- ----------------------------------------------------------------------------
-- 2. NHÓM SẢN PHẨM: categories, occasions, flavors, products, product_*, reviews
-- ----------------------------------------------------------------------------

CREATE TABLE categories (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính danh mục bánh',
  slug VARCHAR(100) NOT NULL COMMENT 'Đường dẫn thân thiện SEO (duy nhất)',
  name VARCHAR(100) NOT NULL COMMENT 'Tên danh mục hiển thị',
  description VARCHAR(300) NOT NULL DEFAULT '' COMMENT 'Mô tả ngắn danh mục',
  image_url VARCHAR(500) NOT NULL COMMENT 'Ảnh đại diện danh mục',
  sort_order INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Thứ tự hiển thị trên trang chủ',
  is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = đang hiển thị, 0 = đang ẩn',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm tạo',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật',
  UNIQUE KEY uq_categories_slug (slug),
  KEY idx_categories_active_order (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Danh mục bánh kem (sinh nhật, cưới, bánh lạnh...)';

CREATE TABLE occasions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính dịp tặng bánh',
  slug VARCHAR(60) NOT NULL COMMENT 'Mã slug khớp bộ lọc FE (sinh-nhat, cuoi-hoi...)',
  name VARCHAR(80) NOT NULL COMMENT 'Tên dịp hiển thị tiếng Việt',
  UNIQUE KEY uq_occasions_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Danh mục dịp sử dụng phục vụ bộ lọc /banh-kem';

CREATE TABLE flavors (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính hương vị chính',
  slug VARCHAR(60) NOT NULL COMMENT 'Mã slug khớp bộ lọc FE (dau-tay, socola...)',
  name VARCHAR(80) NOT NULL COMMENT 'Tên hương vị hiển thị tiếng Việt',
  UNIQUE KEY uq_flavors_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Danh mục hương vị chính phục vụ bộ lọc /banh-kem';

CREATE TABLE products (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính sản phẩm bánh',
  category_id BIGINT UNSIGNED NOT NULL COMMENT 'Danh mục chứa sản phẩm (categories.id)',
  flavor_id BIGINT UNSIGNED NULL COMMENT 'Hương vị chính phục vụ lọc (flavors.id)',
  slug VARCHAR(140) NOT NULL COMMENT 'Đường dẫn URL /san-pham/:slug (duy nhất)',
  name VARCHAR(160) NOT NULL COMMENT 'Tên bánh hiển thị',
  short_description VARCHAR(300) NOT NULL COMMENT 'Mô tả ngắn trên thẻ sản phẩm và meta',
  description TEXT NOT NULL COMMENT 'Mô tả chi tiết thành phần, bảo quản',
  base_price BIGINT NOT NULL COMMENT 'Giá bán hiện tại cỡ tiêu chuẩn (VND)',
  original_price BIGINT NULL COMMENT 'Giá gốc trước khuyến mãi (VND, NULL nếu không giảm)',
  is_bestseller TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = gắn cờ bánh bán chạy',
  is_new TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = gắn cờ bánh mới',
  is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = đang bán, 0 = ngừng bán/ẩn (soft delete)',
  rating_avg DECIMAL(3,2) NOT NULL DEFAULT 0.00 COMMENT 'Điểm đánh giá trung bình (0.00 - 5.00)',
  review_count INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Tổng số lượt đánh giá hiển thị',
  sold_count INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Tổng số sản phẩm đã bán',
  track_stock TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = bánh làm sẵn, theo dõi tồn kho theo size; 0 = bánh làm theo đơn, không giới hạn tồn',
  low_stock_threshold INT UNSIGNED NOT NULL DEFAULT 5 COMMENT 'Ngưỡng cảnh báo sắp hết hàng (tồn <= ngưỡng thì sắp hết, chỉ áp dụng khi track_stock = 1)',
  seo_title VARCHAR(160) NULL COMMENT 'Tiêu đề SEO tuỳ chỉnh cho trang chi tiết',
  seo_description VARCHAR(300) NULL COMMENT 'Mô tả SEO tuỳ chỉnh cho trang chi tiết',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm thêm sản phẩm',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật gần nhất',
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_products_flavor FOREIGN KEY (flavor_id) REFERENCES flavors(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_products_base_price CHECK (base_price >= 0),
  CONSTRAINT chk_products_original_price CHECK (original_price IS NULL OR original_price >= base_price),
  CONSTRAINT chk_products_rating CHECK (rating_avg >= 0.00 AND rating_avg <= 5.00),
  UNIQUE KEY uq_products_slug (slug),
  KEY idx_products_cat_active (category_id, is_active),
  KEY idx_products_flavor_active (flavor_id, is_active),
  KEY idx_products_active_price (is_active, base_price),
  KEY idx_products_active_sold (is_active, sold_count DESC),
  KEY idx_products_active_created (is_active, created_at DESC),
  FULLTEXT KEY ft_products_search (name, short_description)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Danh sách bánh kem và bánh ngọt của cửa hàng';

CREATE TABLE product_occasions (
  product_id BIGINT UNSIGNED NOT NULL COMMENT 'Mã sản phẩm (products.id)',
  occasion_id BIGINT UNSIGNED NOT NULL COMMENT 'Mã dịp tặng (occasions.id)',
  PRIMARY KEY (product_id, occasion_id),
  CONSTRAINT fk_po_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_po_occasion FOREIGN KEY (occasion_id) REFERENCES occasions(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  KEY idx_po_occasion (occasion_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng trung gian N-N giữa bánh và các dịp tặng';

CREATE TABLE product_images (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính ảnh sản phẩm',
  product_id BIGINT UNSIGNED NOT NULL COMMENT 'Sản phẩm sở hữu ảnh',
  image_url VARCHAR(500) NOT NULL COMMENT 'Đường dẫn ảnh (/assets/images/...)',
  alt_text VARCHAR(200) NOT NULL DEFAULT '' COMMENT 'Văn bản thay thế SEO & accessibility',
  is_primary TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = ảnh đại diện chính của bánh',
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Thứ tự hiển thị trong gallery',
  CONSTRAINT fk_pimg_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  KEY idx_pimg_product_order (product_id, is_primary DESC, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Thư viện ảnh chính và ảnh phụ (gallery) của từng bánh';

CREATE TABLE product_variants (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính biến thể kích thước',
  product_id BIGINT UNSIGNED NOT NULL COMMENT 'Sản phẩm cha (products.id)',
  variant_code VARCHAR(40) NOT NULL COMMENT 'Mã biến thể khớp FE (s16, s20, box6...)',
  size_label VARCHAR(80) NOT NULL COMMENT 'Nhãn kích thước hiển thị (vd 16 cm (4–6 người))',
  servings VARCHAR(40) NULL COMMENT 'Gợi ý số người ăn (vd 4–6 người)',
  price_delta BIGINT NOT NULL DEFAULT 0 COMMENT 'Giá cộng thêm so với base_price (VND)',
  price BIGINT NOT NULL COMMENT 'Đơn giá cuối cùng của biến thể (VND)',
  stock INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Số lượng tồn kho hiện tại của biến thể (chỉ có ý nghĩa khi products.track_stock = 1)',
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Thứ tự hiển thị nút chọn size',
  is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = đang bán biến thể này',
  CONSTRAINT fk_pvar_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_pvar_prices CHECK (price >= 0 AND price_delta >= 0),
  CONSTRAINT chk_pvar_stock CHECK (stock >= 0),
  UNIQUE KEY uq_pvar_product_code (product_id, variant_code),
  KEY idx_pvar_product_order (product_id, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Biến thể kích thước / quy cách hộp và giá theo từng bánh';

CREATE TABLE product_flavors (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính tuỳ chọn vị theo sản phẩm',
  product_id BIGINT UNSIGNED NOT NULL COMMENT 'Sản phẩm cha (products.id)',
  flavor_code VARCHAR(60) NOT NULL COMMENT 'Mã vị khớp FE trên trang chi tiết',
  flavor_label VARCHAR(80) NOT NULL COMMENT 'Tên tuỳ chọn vị hiển thị (vd Dâu và kem phô mai)',
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Thứ tự hiển thị',
  CONSTRAINT fk_pflav_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  UNIQUE KEY uq_pflav_product_code (product_id, flavor_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Các lựa chọn hương vị riêng của từng bánh ở trang chi tiết';

CREATE TABLE reviews (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính đánh giá',
  product_id BIGINT UNSIGNED NOT NULL COMMENT 'Sản phẩm được đánh giá',
  user_id BIGINT UNSIGNED NULL COMMENT 'Tài khoản đánh giá (NULL nếu khách vãng lai)',
  author_name VARCHAR(100) NOT NULL COMMENT 'Tên người đánh giá hiển thị',
  rating TINYINT UNSIGNED NOT NULL COMMENT 'Số sao đánh giá từ 1 đến 5',
  comment TEXT NOT NULL COMMENT 'Nội dung nhận xét của khách',
  is_visible TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = hiển thị công khai, 0 = quản trị ẩn',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm gửi đánh giá',
  CONSTRAINT fk_reviews_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_reviews_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5),
  KEY idx_reviews_product_visible (product_id, is_visible, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Đánh giá và bình luận của khách hàng về sản phẩm';

-- ----------------------------------------------------------------------------
-- 3. THIẾT KẾ BÁNH THEO YÊU CẦU: custom_cake_options
-- ----------------------------------------------------------------------------

CREATE TABLE custom_cake_options (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính tuỳ chọn thiết kế bánh',
  option_type ENUM('size', 'sponge', 'cream', 'color', 'filling', 'topping', 'time_slot') NOT NULL COMMENT 'Nhóm tuỳ chọn khớp FE customCake.js',
  option_code VARCHAR(40) NOT NULL COMMENT 'Mã định danh khớp FE (16cm-1, vani, kem-sua...)',
  label VARCHAR(120) NOT NULL COMMENT 'Tên hiển thị tiếng Việt',
  price_delta BIGINT NOT NULL DEFAULT 0 COMMENT 'Giá cơ bản hoặc giá cộng thêm (VND)',
  meta_json JSON NULL COMMENT 'Thuộc tính bổ sung dạng JSON (tiers, minLeadHours, hex, startHour...)',
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Thứ tự hiển thị trong nhóm',
  is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = đang mở chọn, 0 = tạm ẩn',
  CONSTRAINT chk_custom_opt_price CHECK (price_delta >= 0),
  UNIQUE KEY uq_custom_opt_type_code (option_type, option_code),
  KEY idx_custom_opt_active (option_type, is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng cấu hình kích thước, tầng, vị, kem, màu, nhân, topping, khung giờ cho Xưởng thiết kế bánh';

-- ----------------------------------------------------------------------------
-- 4. NHÓM MUA HÀNG: coupons, cart_items, orders, order_items, order_status_history, payments
-- ----------------------------------------------------------------------------

CREATE TABLE coupons (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính mã giảm giá',
  code VARCHAR(32) NOT NULL COMMENT 'Mã khuyến mãi in hoa duy nhất (vd CHAOBAN10)',
  description VARCHAR(200) NOT NULL COMMENT 'Mô tả điều kiện hiển thị cho khách',
  type ENUM('percent', 'fixed', 'shipping') NOT NULL COMMENT 'Loại giảm khớp FE: percent | fixed | shipping (miễn phí giao hàng)',
  value BIGINT NOT NULL COMMENT 'Phần trăm (1-100) hoặc số tiền giảm (VND)',
  max_discount BIGINT NULL COMMENT 'Mức giảm tối đa VND (áp dụng khi type = percent)',
  min_order BIGINT NOT NULL DEFAULT 0 COMMENT 'Giá trị đơn hàng tối thiểu để áp mã (VND)',
  usage_limit INT UNSIGNED NULL COMMENT 'Giới hạn tổng số lượt dùng (NULL = không giới hạn)',
  used_count INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Số lượt đã sử dụng thành công',
  starts_at DATE NOT NULL COMMENT 'Ngày bắt đầu hiệu lực',
  expires_at DATE NOT NULL COMMENT 'Ngày hết hạn hiệu lực',
  is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = đang bật, 0 = tạm tắt',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm tạo mã',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật',
  CONSTRAINT chk_coupons_values CHECK (value > 0 AND min_order >= 0 AND (max_discount IS NULL OR max_discount >= 0)),
  CONSTRAINT chk_coupons_dates CHECK (expires_at >= starts_at),
  CONSTRAINT chk_coupons_percent CHECK (type <> 'percent' OR value <= 100),
  UNIQUE KEY uq_coupons_code (code),
  KEY idx_coupons_active_dates (is_active, starts_at, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Mã giảm giá và chương trình khuyến mãi';

CREATE TABLE cart_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính dòng giỏ hàng',
  user_id BIGINT UNSIGNED NOT NULL COMMENT 'Khách hàng đã đăng nhập (users.id)',
  item_type ENUM('product', 'custom') NOT NULL DEFAULT 'product' COMMENT 'Loại món: bánh có sẵn hay bánh thiết kế riêng',
  product_id BIGINT UNSIGNED NULL COMMENT 'Sản phẩm bánh (NULL nếu item_type = custom)',
  variant_id BIGINT UNSIGNED NULL COMMENT 'Biến thể kích thước đã chọn (product_variants.id)',
  flavor_label VARCHAR(80) NULL COMMENT 'Nhãn hương vị đã chọn',
  cake_note VARCHAR(120) NULL COMMENT 'Lời chúc ngắn ghi trên bánh',
  custom_options_json JSON NULL COMMENT 'Chi tiết thiết kế bánh riêng (cốt, kem, màu, nhân, topping, ảnh tham khảo, ngày giờ)',
  unit_price BIGINT NOT NULL COMMENT 'Đơn giá tại thời điểm thêm (VND)',
  quantity INT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Số lượng đặt mua (> 0)',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm thêm vào giỏ',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm sửa số lượng',
  CONSTRAINT fk_cart_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_cart_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_cart_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_cart_qty_price CHECK (quantity > 0 AND unit_price >= 0),
  KEY idx_cart_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Giỏ hàng lưu phía server cho khách hàng đã đăng nhập';

CREATE TABLE orders (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính nội bộ đơn hàng',
  order_code VARCHAR(32) NOT NULL COMMENT 'Mã đơn hàng hiển thị duy nhất (vd DH260001)',
  user_id BIGINT UNSIGNED NULL COMMENT 'Khách đặt hàng (NULL nếu khách vãng lai hoặc tài khoản đã xoá)',
  coupon_id BIGINT UNSIGNED NULL COMMENT 'Mã giảm giá đã áp dụng (coupons.id)',
  coupon_code VARCHAR(32) NULL COMMENT 'Snapshot mã giảm giá tại thời điểm đặt',
  customer_name VARCHAR(100) NOT NULL COMMENT 'Snapshot họ tên người nhận tại thời điểm đặt',
  customer_phone VARCHAR(20) NOT NULL COMMENT 'Snapshot số điện thoại người nhận',
  customer_email VARCHAR(120) NOT NULL COMMENT 'Snapshot email nhận thông báo đơn',
  shipping_address VARCHAR(400) NOT NULL COMMENT 'Snapshot địa chỉ giao hàng đầy đủ',
  delivery_date DATE NOT NULL COMMENT 'Ngày dự kiến nhận / giao bánh',
  delivery_slot VARCHAR(40) NOT NULL COMMENT 'Khung giờ giao bánh (vd 10:00 – 12:00)',
  note VARCHAR(500) NOT NULL DEFAULT '' COMMENT 'Ghi chú giao hàng hoặc lời chúc của khách',
  subtotal BIGINT NOT NULL COMMENT 'Tổng tiền hàng trước ship và giảm giá (VND)',
  shipping_fee BIGINT NOT NULL DEFAULT 0 COMMENT 'Phí giao hàng (VND)',
  discount_amount BIGINT NOT NULL DEFAULT 0 COMMENT 'Số tiền giảm giá (VND)',
  total_amount BIGINT NOT NULL COMMENT 'Tổng thanh toán = subtotal + shipping_fee - discount_amount (VND)',
  payment_method ENUM('cod', 'bank', 'vietqr') NOT NULL COMMENT 'Phương thức thanh toán khớp FE: cod | bank | vietqr',
  payment_status ENUM('unpaid', 'paid', 'refunded') NOT NULL DEFAULT 'unpaid' COMMENT 'Trạng thái thanh toán khớp FE: unpaid | paid | refunded',
  status ENUM('pending', 'making', 'shipping', 'completed', 'cancelled') NOT NULL DEFAULT 'pending' COMMENT 'Trạng thái xử lý đơn khớp FE',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm đặt đơn',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật đơn gần nhất',
  CONSTRAINT fk_orders_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_orders_coupon FOREIGN KEY (coupon_id) REFERENCES coupons(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_orders_money CHECK (
    subtotal >= 0 AND shipping_fee >= 0 AND discount_amount >= 0 AND total_amount >= 0
    AND total_amount = (subtotal + shipping_fee - discount_amount)
  ),
  UNIQUE KEY uq_orders_code (order_code),
  KEY idx_orders_status_created (status, created_at DESC),
  KEY idx_orders_user_created (user_id, created_at DESC),
  KEY idx_orders_phone (customer_phone),
  KEY idx_orders_created (created_at DESC),
  KEY idx_orders_delivery (delivery_date, delivery_slot),
  KEY idx_orders_delivery_status (delivery_date, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Đơn đặt bánh kèm snapshot người nhận, địa chỉ và tổng tiền';

CREATE TABLE order_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính chi tiết dòng đơn hàng',
  order_id BIGINT UNSIGNED NOT NULL COMMENT 'Đơn hàng cha (orders.id)',
  item_type ENUM('product', 'custom') NOT NULL DEFAULT 'product' COMMENT 'Loại món: product (có sẵn) | custom (thiết kế riêng)',
  product_id BIGINT UNSIGNED NULL COMMENT 'Tham chiếu sản phẩm (NULL nếu bánh thiết kế riêng; RESTRICT để không xoá bánh đã bán)',
  variant_id BIGINT UNSIGNED NULL COMMENT 'Tham chiếu biến thể kích thước (SET NULL nếu biến thể bị xoá)',
  product_name VARCHAR(160) NOT NULL COMMENT 'Snapshot tên bánh tại thời điểm đặt',
  product_slug VARCHAR(140) NULL COMMENT 'Snapshot slug bánh để mở lại liên kết',
  product_image VARCHAR(500) NULL COMMENT 'Snapshot ảnh bánh tại thời điểm đặt',
  size_label VARCHAR(80) NULL COMMENT 'Snapshot kích thước / quy cách',
  flavor_label VARCHAR(80) NULL COMMENT 'Snapshot hương vị',
  cake_note VARCHAR(120) NULL COMMENT 'Lời chúc viết trên bánh',
  custom_options_json JSON NULL COMMENT 'Snapshot cấu hình bánh thiết kế riêng (cốt, kem, màu, nhân, topping, ảnh tham khảo)',
  is_made_to_order TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = bánh làm theo đơn (thiết kế riêng hoặc sản phẩm track_stock = 0), tính vào giới hạn bánh mỗi ngày; snapshot lúc đặt',
  unit_price BIGINT NOT NULL COMMENT 'Snapshot đơn giá tại thời điểm đặt (VND)',
  quantity INT UNSIGNED NOT NULL COMMENT 'Số lượng đặt (> 0)',
  line_total BIGINT NOT NULL COMMENT 'Thành tiền dòng = unit_price * quantity (VND)',
  CONSTRAINT fk_oitems_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_oitems_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_oitems_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_oitems_money CHECK (unit_price >= 0 AND quantity > 0 AND line_total = unit_price * quantity),
  KEY idx_oitems_order (order_id),
  KEY idx_oitems_product (product_id),
  KEY idx_oitems_mto (is_made_to_order, order_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Chi tiết từng sản phẩm hoặc bánh thiết kế riêng trong đơn hàng';

CREATE TABLE order_status_history (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính lịch sử trạng thái đơn',
  order_id BIGINT UNSIGNED NOT NULL COMMENT 'Đơn hàng liên quan (orders.id)',
  status ENUM('pending', 'making', 'shipping', 'completed', 'cancelled') NOT NULL COMMENT 'Trạng thái mới của đơn',
  changed_by_user_id BIGINT UNSIGNED NULL COMMENT 'Người thực hiện đổi trạng thái (NULL nếu hệ thống/khách vãng lai)',
  note VARCHAR(250) NULL COMMENT 'Ghi chú lý do đổi trạng thái hoặc lý do huỷ',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm ghi nhận trạng thái',
  CONSTRAINT fk_osh_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_osh_actor FOREIGN KEY (changed_by_user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  KEY idx_osh_order_time (order_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Timeline theo dõi trạng thái xử lý của từng đơn hàng';

CREATE TABLE payments (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính giao dịch thanh toán',
  order_id BIGINT UNSIGNED NOT NULL COMMENT 'Đơn hàng được thanh toán (orders.id)',
  payment_method ENUM('cod', 'bank', 'vietqr') NOT NULL COMMENT 'Phương thức thanh toán',
  amount BIGINT NOT NULL COMMENT 'Số tiền cần thanh toán / đã thanh toán (VND)',
  reference_code VARCHAR(64) NOT NULL COMMENT 'Nội dung chuyển khoản / mã tham chiếu duy nhất (vd TBM DH260001)',
  bank_code VARCHAR(20) NULL COMMENT 'Mã ngân hàng nhận cho chuyển khoản/VietQR (vd VCB)',
  account_no VARCHAR(40) NULL COMMENT 'Số tài khoản nhận tiền',
  status ENUM('pending', 'paid', 'failed', 'expired') NOT NULL DEFAULT 'pending' COMMENT 'Trạng thái giao dịch thanh toán',
  provider VARCHAR(32) NULL COMMENT 'Nguồn xác nhận thanh toán: admin | sandbox | sepay',
  provider_tx_id VARCHAR(100) NULL COMMENT 'Mã giao dịch duy nhất từ cổng thanh toán (chống xác nhận trùng khi webhook retry)',
  expires_at DATETIME NULL COMMENT 'Thời hạn hiệu lực thanh toán (NULL với COD); quá hạn không cho xác nhận',
  confirmed_at DATETIME NULL COMMENT 'Thời điểm xác nhận đã nhận tiền',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm tạo giao dịch',
  CONSTRAINT fk_payments_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT chk_payments_amount CHECK (amount >= 0),
  UNIQUE KEY uq_payments_ref (reference_code),
  UNIQUE KEY uq_payments_provider_tx (provider, provider_tx_id),
  KEY idx_payments_order (order_id),
  KEY idx_payments_status (status),
  KEY idx_payments_expires (status, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bản ghi thanh toán COD, chuyển khoản, VietQR và đối soát webhook';

CREATE TABLE inventory_movements (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính dòng nhật ký biến động tồn kho',
  variant_id BIGINT UNSIGNED NOT NULL COMMENT 'Biến thể (size) bị thay đổi tồn (product_variants.id); RESTRICT để không xoá biến thể còn nhật ký',
  change_qty INT NOT NULL COMMENT 'Số lượng thay đổi: dương = tăng tồn, âm = giảm tồn (khác 0)',
  stock_after INT UNSIGNED NOT NULL COMMENT 'Tồn kho của biến thể ngay sau khi áp dụng thay đổi này',
  reason ENUM('restock', 'sale', 'cancel_restore', 'adjustment', 'damaged') NOT NULL COMMENT 'Lý do: restock nhập hàng | sale bán (trừ khi đặt đơn) | cancel_restore hoàn từ đơn huỷ | adjustment kiểm kê/điều chỉnh | damaged hỏng/huỷ',
  order_id BIGINT UNSIGNED NULL COMMENT 'Đơn hàng liên quan (NULL nếu nhập hàng/kiểm kê thủ công); SET NULL khi đơn bị xoá',
  note VARCHAR(250) NULL COMMENT 'Ghi chú của người thực hiện',
  created_by BIGINT UNSIGNED NULL COMMENT 'Người thực hiện (users.id); NULL nếu hệ thống hoặc khách vãng lai',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm ghi nhận biến động',
  CONSTRAINT fk_invmov_variant FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_invmov_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_invmov_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_invmov_change CHECK (change_qty <> 0),
  KEY idx_invmov_variant_time (variant_id, created_at),
  KEY idx_invmov_order (order_id),
  KEY idx_invmov_reason_time (reason, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Nhật ký biến động tồn kho theo từng biến thể (nhập, bán, hoàn, kiểm kê, hỏng)';

-- ----------------------------------------------------------------------------
-- 5. MARKETING, NỘI DUNG & CÀI ĐẶT: banners, testimonials, settings, newsletter_subscribers
-- ----------------------------------------------------------------------------

CREATE TABLE banners (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính banner trang chủ',
  title VARCHAR(140) NOT NULL COMMENT 'Tiêu đề chính hiển thị trên banner',
  subtitle VARCHAR(220) NOT NULL DEFAULT '' COMMENT 'Mô tả phụ',
  image_url VARCHAR(500) NOT NULL COMMENT 'Đường dẫn ảnh banner (tỉ lệ 16:9)',
  link_url VARCHAR(300) NOT NULL DEFAULT '/banh-kem' COMMENT 'Đường dẫn khi bấm vào banner',
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Thứ tự hiển thị ưu tiên',
  is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = đang hiển thị, 0 = ẩn',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm tạo',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật',
  KEY idx_banners_active_order (is_active, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Banner quảng bá trên trang chủ';

CREATE TABLE testimonials (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính lời khen nổi bật trên trang chủ',
  customer_name VARCHAR(100) NOT NULL COMMENT 'Tên khách hàng',
  content VARCHAR(500) NOT NULL COMMENT 'Nội dung nhận xét nổi bật',
  rating TINYINT UNSIGNED NOT NULL DEFAULT 5 COMMENT 'Số sao từ 1 đến 5',
  product_label VARCHAR(140) NOT NULL COMMENT 'Tên bánh hoặc dịch vụ khách đã đặt',
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 1 COMMENT 'Thứ tự hiển thị',
  is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = hiển thị trên trang chủ',
  CONSTRAINT chk_testimonials_rating CHECK (rating BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Lời nhận xét tiêu biểu hiển thị ở mục Đánh giá trên trang chủ';

CREATE TABLE settings (
  setting_key VARCHAR(64) PRIMARY KEY COMMENT 'Khoá cấu hình duy nhất (shop_name, shipping_base_fee, bank_id...)',
  setting_value TEXT NOT NULL COMMENT 'Giá trị cấu hình (chuỗi, số hoặc JSON)',
  value_type ENUM('string', 'number', 'boolean', 'json') NOT NULL DEFAULT 'string' COMMENT 'Kiểu dữ liệu để backend parse đúng kiểu',
  description VARCHAR(200) NOT NULL DEFAULT '' COMMENT 'Giải thích ý nghĩa cấu hình',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật gần nhất'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Cấu hình cửa hàng: thông tin liên hệ, giờ mở cửa, phí ship, VietQR, SEO mặc định';

CREATE TABLE newsletter_subscribers (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính người đăng ký bản tin',
  email VARCHAR(120) NOT NULL COMMENT 'Email nhận ưu đãi (duy nhất)',
  is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT '1 = đang nhận tin, 0 = đã huỷ đăng ký',
  subscribed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm đăng ký',
  UNIQUE KEY uq_newsletter_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Danh sách email đăng ký nhận bản tin khuyến mãi';

-- ----------------------------------------------------------------------------
-- 6. TRỢ LÝ AI CHAT: chat_sessions, chat_messages
-- ----------------------------------------------------------------------------

CREATE TABLE chat_sessions (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính phiên hội thoại AI',
  user_id BIGINT UNSIGNED NULL COMMENT 'Người dùng đang chat (NULL nếu khách chưa đăng nhập)',
  scope ENUM('customer', 'admin') NOT NULL DEFAULT 'customer' COMMENT 'Phạm vi trợ lý: customer (tư vấn) | admin (phân tích)',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm bắt đầu phiên chat',
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm có tin nhắn gần nhất',
  CONSTRAINT fk_chat_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  KEY idx_chat_sessions_user_scope (user_id, scope, updated_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Phiên hội thoại của trợ lý AI cho khách hàng và quản trị viên';

CREATE TABLE chat_messages (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính tin nhắn chat',
  session_id BIGINT UNSIGNED NOT NULL COMMENT 'Phiên chat cha (chat_sessions.id)',
  sender ENUM('user', 'assistant') NOT NULL COMMENT 'Người gửi: user | assistant',
  content TEXT NOT NULL COMMENT 'Nội dung tin nhắn dạng văn bản',
  metadata_json JSON NULL COMMENT 'Dữ liệu đính kèm của AI (danh sách sản phẩm gợi ý, bảng số liệu, biểu đồ)',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm gửi tin nhắn',
  CONSTRAINT fk_chat_messages_session FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE ON UPDATE CASCADE,
  KEY idx_chat_messages_session_time (session_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Lịch sử tin nhắn trong từng phiên hội thoại AI';

-- ----------------------------------------------------------------------------
-- 7. NHẬT KÝ HOẠT ĐỘNG QUẢN TRỊ: audit_logs
-- ----------------------------------------------------------------------------

CREATE TABLE audit_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Khoá chính dòng nhật ký hoạt động',
  user_id BIGINT UNSIGNED NULL COMMENT 'Người thực hiện thao tác (users.id); NULL nếu hệ thống hoặc chưa xác thực',
  action VARCHAR(60) NOT NULL COMMENT 'Mã hành động (auth.login_success, role.update, order.status_change, inventory.adjust, settings.update...)',
  target_type VARCHAR(40) NOT NULL COMMENT 'Loại đối tượng chịu tác động (user, role, order, product, product_variant, category, settings)',
  target_id VARCHAR(64) NULL COMMENT 'Mã định danh đối tượng chịu tác động',
  detail JSON NULL COMMENT 'Chi tiết trước/sau đã rút gọn dạng JSON (TUYỆT ĐỐI không lưu mật khẩu hay token)',
  result ENUM('success', 'failed') NOT NULL DEFAULT 'success' COMMENT 'Kết quả thực hiện: success | failed',
  ip VARCHAR(45) NULL COMMENT 'Địa chỉ IPv4 / IPv6 của client',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm ghi nhận hành động',
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE,
  KEY idx_audit_created (created_at DESC),
  KEY idx_audit_user (user_id, created_at DESC),
  KEY idx_audit_action (action, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Nhật ký kiểm toán các thao tác nhạy cảm của nhân sự quản trị';
