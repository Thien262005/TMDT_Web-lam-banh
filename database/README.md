# Cơ sở dữ liệu MySQL 8.0 – Tiệm Bánh Mây

Tài liệu thiết kế, cài đặt và tra cứu cơ sở dữ liệu quan hệ (`tiem_banh_may`) cho hệ thống thương mại điện tử bán bánh kem **Tiệm Bánh Mây** (chuẩn hoá 3NF, InnoDB, `utf8mb4_unicode_ci`, 31 bảng & 9 view báo cáo, khớp 100% hợp đồng API và dữ liệu mẫu của Frontend).

## Mục lục
1. [Cấu trúc thư mục & Hướng dẫn nạp file](#1-cấu-trúc-thư-mục--hướng-dẫn-nạp-file)
2. [Sơ đồ thực thể liên kết (ERD)](#2-sơ-đồ-thực-thể-liên-kết-erd)
3. [Từ điển dữ liệu (31 bảng & 9 view)](#3-từ-điển-dữ-liệu-31-bảng--9-view)
4. [Ánh xạ API Contract sang Bảng và View](#4-ánh-xạ-api-contract-sang-bảng-và-view)
5. [Bảng quy ước giá trị ENUM khớp Frontend](#5-bảng-quy-ước-giá-trị-enum-khớp-frontend)
6. [Giải thích các quyết định thiết kế](#6-giải-thích-các-quyết-định-thiết-kế)

---

## 1. Cấu trúc thư mục & Hướng dẫn nạp file

| Thứ tự | Tệp SQL | Mục đích | Bắt buộc |
|---|---|---|---|
| (Reset) | [`00_reset_dev.sql`](./00_reset_dev.sql) | Xoá toàn bộ bảng và view để nạp lại sạch (CHỈ dùng môi trường dev) | Khi cần reset |
| 1 | [`01_schema.sql`](./01_schema.sql) | Tạo database `tiem_banh_may` và 31 bảng chuẩn 3NF kèm khoá ngoại, RBAC (`roles`, `permissions`, `permission_dependencies`, `role_permissions`), `audit_logs`, ràng buộc `CHECK`, tồn kho và chỉ mục | Bắt buộc |
| 2 | [`02_seed.sql`](./02_seed.sql) | Nạp dữ liệu mẫu khớp FE (5 vai trò, 12 quyền, 4 phụ thuộc quyền, 9 tài khoản gồm 4 nội bộ + 5 khách, 24 dòng nhật ký hoạt động, 6 danh mục, 14 bánh, tồn kho từng size, nhật ký kho, 42 ảnh, 38 tuỳ chọn bánh thiết kế, 16 đơn hàng, 5 mã giảm giá, 29 đánh giá, banner, cài đặt, chat mẫu) | Bắt buộc (dev/demo) |
| 3 | [`03_views.sql`](./03_views.sql) | Tạo 9 view báo cáo (gồm `v_low_stock`, `v_custom_cake_load_daily`, `v_product_stock`, `v_coupon_performance`) và tài khoản chỉ đọc `ai_readonly` cho trợ lý AI Admin | Bắt buộc |
| 4 | [`04_demo_history.sql`](./04_demo_history.sql) | Nạp thêm 8 khách hàng, 300 đơn hàng lịch sử 12 tháng năm 2026 và nhật ký tồn kho tương ứng cho biểu đồ & AI phân tích | Tuỳ chọn (demo) |
| Tham khảo | [`queries.sql`](./queries.sql) | Tập hợp câu lệnh SQL mẫu dùng `?` (prepared statement), gồm transaction trừ tồn nguyên tử và truy vấn RBAC cho nhóm Backend Node.js | Không chạy trực tiếp |

### Tài khoản đăng nhập mẫu (sau khi nạp `02_seed.sql`)
- **Quản trị viên (`admin`):** `admin@bakery.vn` / `Admin@123`
- **Nhân sự nội bộ (`manager`, `staff`, `baker`):** `quanly@bakery.vn`, `nhanvien@bakery.vn`, `tho@bakery.vn` — mật khẩu `Staff@123`
- **Khách hàng (`customer`):** `khach@bakery.vn` / `Khach@123` (tài khoản `diem.vo@example.com` có trạng thái `locked` để kiểm thử đăng nhập bị khoá)
- **Tài khoản chỉ đọc cho AI Admin:** `ai_readonly`@`localhost` — mật khẩu placeholder trong `03_views.sql` là `CHANGE_ME_STRONG_PASSWORD_2026!`, **bắt buộc đổi trước khi chạy thật**.

### Cách 1: Nạp bằng dòng lệnh `mysql` CLI (Windows PowerShell / Linux / macOS)

```bash
# Chạy đúng thứ tự 01 -> 02 -> 03 -> (tuỳ chọn 04)
mysql -u root -p --default-character-set=utf8mb4 < database/01_schema.sql
mysql -u root -p --default-character-set=utf8mb4 < database/02_seed.sql
mysql -u root -p --default-character-set=utf8mb4 < database/03_views.sql

# (Tuỳ chọn) Nạp thêm 300 đơn lịch sử 12 tháng để biểu đồ doanh thu đầy đặn
mysql -u root -p --default-character-set=utf8mb4 < database/04_demo_history.sql
```

Trong **PowerShell trên Windows**, do PowerShell không hỗ trợ toán tử `<`, dùng `Get-Content` hoặc `cmd /c`:

```powershell
cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\01_schema.sql"
cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\02_seed.sql"
cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\03_views.sql"
cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\04_demo_history.sql"
```

### Cách 2: Nạp bằng MySQL Workbench hoặc DBeaver
1. Mở kết nối tới MySQL 8.0 bằng tài khoản có quyền tạo database và user (vd `root`).
2. Vào **File > Open SQL Script** (Workbench) hoặc **SQL Editor > Open SQL Script** (DBeaver).
3. Mở và nhấn **Execute All** lần lượt theo đúng thứ tự: `01_schema.sql` -> `02_seed.sql` -> `03_views.sql` -> (tuỳ chọn) `04_demo_history.sql`.
4. Làm mới (Refresh) danh sách Schema để thấy `tiem_banh_may` gồm 31 bảng và 9 view.
5. Khi cần làm lại từ đầu ở môi trường dev, chạy `00_reset_dev.sql` rồi nạp lại từ bước `01_schema.sql`.

---

## 2. Sơ đồ thực thể liên kết (ERD)

```mermaid
erDiagram
    roles ||--o{ users : "gán vai trò"
    roles ||--o{ role_permissions : "có quyền"
    permissions ||--o{ role_permissions : "thuộc vai trò"
    permissions ||--o{ permission_dependencies : "quyền con"
    permissions ||--o{ permission_dependencies : "quyền cha bắt buộc"

    users ||--o{ addresses : "có sổ địa chỉ"
    users ||--o{ password_reset_tokens : "yêu cầu đặt lại MK"
    users ||--o{ reviews : "viết đánh giá"
    users ||--o{ cart_items : "lưu giỏ hàng"
    users ||--o{ orders : "đặt đơn hàng"
    users ||--o{ order_status_history : "cập nhật trạng thái"
    users ||--o{ inventory_movements : "thực hiện nhập/xuất kho"
    users ||--o{ audit_logs : "ghi nhật ký hoạt động"
    users ||--o{ chat_sessions : "hội thoại AI"

    categories ||--o{ products : "chứa sản phẩm"
    flavors ||--o{ products : "hương vị chính"
    products ||--o{ product_occasions : "thuộc dịp"
    occasions ||--o{ product_occasions : "gắn với bánh"
    products ||--o{ product_images : "có gallery ảnh"
    products ||--o{ product_variants : "có kích thước/giá"
    products ||--o{ product_flavors : "có tuỳ chọn vị"
    products ||--o{ reviews : "nhận đánh giá"
    products ||--o{ cart_items : "nằm trong giỏ"
    products ||--o{ order_items : "được đặt mua"
    product_variants ||--o{ cart_items : "chọn biến thể"
    product_variants ||--o{ order_items : "đặt biến thể"
    product_variants ||--o{ inventory_movements : "biến động tồn kho"

    coupons ||--o{ orders : "áp mã giảm giá"
    orders ||--|{ order_items : "gồm các dòng món"
    orders ||--|{ order_status_history : "có timeline trạng thái"
    orders ||--o{ payments : "có giao dịch thanh toán"
    orders ||--o{ inventory_movements : "gắn nhật ký tồn"

    chat_sessions ||--o{ chat_messages : "chứa tin nhắn"

    roles {
        VARCHAR code PK
        VARCHAR name
        VARCHAR badge
        TINYINT is_system
        TINYINT is_staff
    }

    permissions {
        VARCHAR perm_key PK
        VARCHAR group_code
        VARCHAR label
        SMALLINT sort_order
    }

    permission_dependencies {
        VARCHAR perm_key PK,FK
        VARCHAR requires_perm_key PK,FK
    }

    role_permissions {
        VARCHAR role_code PK,FK
        VARCHAR perm_key PK,FK
    }

    users {
        BIGINT id PK
        VARCHAR full_name
        VARCHAR email UK
        VARCHAR phone
        VARCHAR password_hash
        VARCHAR role FK
        ENUM status
        TINYINT must_change_password
        VARCHAR avatar_url
        DATETIME created_at
    }

    addresses {
        BIGINT id PK
        BIGINT user_id FK
        VARCHAR label
        VARCHAR recipient_name
        VARCHAR recipient_phone
        VARCHAR address_line
        VARCHAR ward
        VARCHAR district
        VARCHAR city
        TINYINT is_default
    }

    password_reset_tokens {
        BIGINT id PK
        BIGINT user_id FK
        CHAR token_hash UK
        DATETIME expires_at
        DATETIME used_at
    }

    categories {
        BIGINT id PK
        VARCHAR slug UK
        VARCHAR name
        VARCHAR image_url
        INT sort_order
        TINYINT is_active
    }

    occasions {
        BIGINT id PK
        VARCHAR slug UK
        VARCHAR name
    }

    flavors {
        BIGINT id PK
        VARCHAR slug UK
        VARCHAR name
    }

    products {
        BIGINT id PK
        BIGINT category_id FK
        BIGINT flavor_id FK
        VARCHAR slug UK
        VARCHAR name
        BIGINT base_price
        BIGINT original_price
        TINYINT is_bestseller
        TINYINT is_new
        TINYINT is_active
        DECIMAL rating_avg
        INT review_count
        INT sold_count
        TINYINT track_stock
        INT low_stock_threshold
    }

    product_occasions {
        BIGINT product_id PK,FK
        BIGINT occasion_id PK,FK
    }

    product_images {
        BIGINT id PK
        BIGINT product_id FK
        VARCHAR image_url
        TINYINT is_primary
        SMALLINT sort_order
    }

    product_variants {
        BIGINT id PK
        BIGINT product_id FK
        VARCHAR variant_code
        VARCHAR size_label
        VARCHAR servings
        BIGINT price_delta
        BIGINT price
        INT stock
    }

    product_flavors {
        BIGINT id PK
        BIGINT product_id FK
        VARCHAR flavor_code
        VARCHAR flavor_label
    }

    reviews {
        BIGINT id PK
        BIGINT product_id FK
        BIGINT user_id FK
        VARCHAR author_name
        TINYINT rating
        TEXT comment
        TINYINT is_visible
    }

    custom_cake_options {
        BIGINT id PK
        ENUM option_type
        VARCHAR option_code
        VARCHAR label
        BIGINT price_delta
        JSON meta_json
        TINYINT is_active
    }

    coupons {
        BIGINT id PK
        VARCHAR code UK
        ENUM type
        BIGINT value
        BIGINT max_discount
        BIGINT min_order
        INT usage_limit
        INT used_count
        DATE starts_at
        DATE expires_at
        TINYINT is_active
    }

    cart_items {
        BIGINT id PK
        BIGINT user_id FK
        ENUM item_type
        BIGINT product_id FK
        BIGINT variant_id FK
        JSON custom_options_json
        BIGINT unit_price
        INT quantity
    }

    orders {
        BIGINT id PK
        VARCHAR order_code UK
        BIGINT user_id FK
        BIGINT coupon_id FK
        VARCHAR customer_name
        VARCHAR customer_phone
        DATE delivery_date
        VARCHAR delivery_slot
        BIGINT subtotal
        BIGINT shipping_fee
        BIGINT discount_amount
        BIGINT total_amount
        ENUM payment_method
        ENUM payment_status
        ENUM status
    }

    order_items {
        BIGINT id PK
        BIGINT order_id FK
        ENUM item_type
        BIGINT product_id FK
        BIGINT variant_id FK
        VARCHAR product_name
        JSON custom_options_json
        TINYINT is_made_to_order
        BIGINT unit_price
        INT quantity
        BIGINT line_total
    }

    order_status_history {
        BIGINT id PK
        BIGINT order_id FK
        ENUM status
        BIGINT changed_by_user_id FK
        VARCHAR note
        DATETIME created_at
    }

    payments {
        BIGINT id PK
        BIGINT order_id FK
        ENUM payment_method
        BIGINT amount
        VARCHAR reference_code UK
        ENUM status
        VARCHAR provider
        VARCHAR provider_tx_id UK
        DATETIME expires_at
        DATETIME confirmed_at
    }

    inventory_movements {
        BIGINT id PK
        BIGINT variant_id FK
        INT change_qty
        INT stock_after
        ENUM reason
        BIGINT order_id FK
        VARCHAR note
        BIGINT created_by FK
        DATETIME created_at
    }

    banners {
        BIGINT id PK
        VARCHAR title
        VARCHAR image_url
        VARCHAR link_url
        SMALLINT sort_order
        TINYINT is_active
    }

    testimonials {
        BIGINT id PK
        VARCHAR customer_name
        VARCHAR content
        TINYINT rating
        VARCHAR product_label
    }

    settings {
        VARCHAR setting_key PK
        TEXT setting_value
        ENUM value_type
    }

    newsletter_subscribers {
        BIGINT id PK
        VARCHAR email UK
        TINYINT is_active
    }

    audit_logs {
        BIGINT id PK
        BIGINT user_id FK
        VARCHAR action
        VARCHAR target_type
        VARCHAR target_id
        JSON detail
        ENUM result
        VARCHAR ip
        DATETIME created_at
    }

    chat_sessions {
        BIGINT id PK
        BIGINT user_id FK
        ENUM scope
        DATETIME created_at
    }

    chat_messages {
        BIGINT id PK
        BIGINT session_id FK
        ENUM sender
        TEXT content
        JSON metadata_json
    }
```

---

## 3. Từ điển dữ liệu (31 bảng & 9 view)

### Nhóm 1: Phân quyền RBAC & Tài khoản

#### 1. `roles` – Danh sách vai trò (RBAC)
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `code` | `VARCHAR(40)` | PK | Mã vai trò duy nhất khớp FE (`customer`, `admin`, `manager`, `staff`, `baker`...) |
| `name` | `VARCHAR(80)` | NOT NULL | Tên vai trò tiếng Việt |
| `description` | `VARCHAR(250)` | NOT NULL, DEFAULT `''` | Mô tả trách nhiệm |
| `badge` | `VARCHAR(30)` | NOT NULL, DEFAULT `'badge-gray'` | Huy hiệu hiển thị trên giao diện admin |
| `is_system` | `TINYINT(1)` | NOT NULL, DEFAULT `0` | `1` = vai trò hệ thống (`customer`, `admin`), không cho xoá |
| `is_staff` | `TINYINT(1)` | NOT NULL, DEFAULT `1` | `1` = vai trò nội bộ được vào `/admin`, `0` = khách hàng |
| `created_at` / `updated_at` | `DATETIME` | NOT NULL | Thời điểm tạo / cập nhật |

#### 2. `permissions` – Danh mục quyền hạn quản trị
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `perm_key` | `VARCHAR(60)` | PK | Khoá quyền duy nhất (`dashboard.view`, `orders.update`, `inventory.adjust`, `roles.manage`...) |
| `group_code` / `group_label` | `VARCHAR` | NOT NULL | Nhóm quyền hiển thị trên ma trận phân quyền |
| `label` / `description` | `VARCHAR` | NOT NULL | Tên và mô tả chi tiết quyền |
| `sort_order` | `SMALLINT UNSIGNED` | NOT NULL, DEFAULT `0` | Thứ tự hiển thị |

#### 2b. `permission_dependencies` – Ràng buộc phụ thuộc giữa các quyền
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `perm_key` | `VARCHAR(60)` | PK, FK -> `permissions.perm_key` (CASCADE), CHECK `<> requires_perm_key` | Quyền con (vd `orders.update`, `inventory.adjust`, `customers.manage`, `ai.use`) |
| `requires_perm_key` | `VARCHAR(60)` | PK, FK -> `permissions.perm_key` (CASCADE) | Quyền cha bắt buộc đi kèm (`orders.view`, `inventory.view`, `dashboard.view`) |

#### 3. `role_permissions` – Bảng nối N-N Vai trò & Quyền hạn
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `role_code` | `VARCHAR(40)` | PK, FK -> `roles.code` (CASCADE) | Mã vai trò |
| `perm_key` | `VARCHAR(60)` | PK, FK -> `permissions.perm_key` (CASCADE) | Khoá quyền được cấp |

#### 4. `users` – Tài khoản khách hàng và nhân sự quản trị
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính tài khoản |
| `full_name` | `VARCHAR(100)` | NOT NULL | Họ và tên hiển thị |
| `email` | `VARCHAR(120)` | NOT NULL, UNIQUE | Email đăng nhập duy nhất |
| `phone` | `VARCHAR(20)` | NOT NULL, INDEX | Số điện thoại Việt Nam |
| `password_hash` | `VARCHAR(255)` | NOT NULL | Mật khẩu đã băm bằng bcrypt (cost >= 10) |
| `role` | `VARCHAR(40)` | NOT NULL, DEFAULT `'customer'`, FK -> `roles.code` (RESTRICT) | Mã vai trò (`RESTRICT` chặn xoá vai trò đang có người dùng) |
| `status` | `ENUM('active','locked')` | NOT NULL, DEFAULT `'active'` | Trạng thái hoạt động hay bị khoá |
| `must_change_password` | `TINYINT(1)` | NOT NULL, DEFAULT `0` | `1` = bắt buộc đổi mật khẩu ở lần đăng nhập kế tiếp (nhân sự mới tạo / vừa đặt lại mật khẩu) |
| `avatar_url` | `VARCHAR(500)` | NULL | Đường dẫn ảnh đại diện |
| `created_at` | `DATETIME` | NOT NULL, DEFAULT CURRENT_TIMESTAMP | Thời điểm đăng ký |
| `updated_at` | `DATETIME` | NOT NULL, ON UPDATE | Thời điểm cập nhật gần nhất |

#### 2. `addresses` – Sổ địa chỉ giao hàng
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính địa chỉ |
| `user_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `users.id` (CASCADE) | Chủ sở hữu địa chỉ |
| `label` | `VARCHAR(40)` | NOT NULL, DEFAULT `'Nhà riêng'` | Nhãn gợi nhớ (Nhà riêng, Công ty...) |
| `recipient_name` | `VARCHAR(100)` | NOT NULL | Họ tên người nhận hàng |
| `recipient_phone` | `VARCHAR(20)` | NOT NULL | Số điện thoại người nhận |
| `address_line` | `VARCHAR(200)` | NOT NULL | Số nhà, tên đường |
| `ward` | `VARCHAR(80)` | NOT NULL | Phường / Xã |
| `district` | `VARCHAR(80)` | NOT NULL | Quận / Huyện |
| `city` | `VARCHAR(80)` | NOT NULL, DEFAULT `'TP. Hồ Chí Minh'` | Tỉnh / Thành phố |
| `is_default` | `TINYINT(1)` | NOT NULL, DEFAULT `0` | `1` nếu là địa chỉ mặc định |
| `default_slot` | `TINYINT` (STORED) | UNIQUE `(user_id, default_slot)` | Cột sinh tự động (`1` hoặc `NULL`) để đảm bảo mỗi user tối đa 1 địa chỉ mặc định |
| `created_at` / `updated_at` | `DATETIME` | NOT NULL | Thời điểm tạo / sửa |

#### 3. `password_reset_tokens` – Mã khôi phục mật khẩu
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính |
| `user_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `users.id` (CASCADE) | Tài khoản yêu cầu đặt lại mật khẩu |
| `token_hash` | `CHAR(64)` | NOT NULL, UNIQUE | Mã băm SHA-256 của OTP/token (không lưu plaintext) |
| `expires_at` | `DATETIME` | NOT NULL | Thời điểm hết hạn |
| `used_at` | `DATETIME` | NULL | Thời điểm đã dùng (`NULL` = chưa dùng) |
| `created_at` | `DATETIME` | NOT NULL | Thời điểm tạo |

### Nhóm 2: Danh mục & Sản phẩm

#### 4. `categories` – Danh mục bánh
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính danh mục |
| `slug` | `VARCHAR(100)` | NOT NULL, UNIQUE | Đường dẫn SEO `/banh-kem/:slug` |
| `name` | `VARCHAR(100)` | NOT NULL | Tên danh mục |
| `description` | `VARCHAR(300)` | NOT NULL, DEFAULT `''` | Mô tả ngắn |
| `image_url` | `VARCHAR(500)` | NOT NULL | Ảnh đại diện danh mục |
| `sort_order` | `INT UNSIGNED` | NOT NULL, DEFAULT `0` | Thứ tự hiển thị |
| `is_active` | `TINYINT(1)` | NOT NULL, DEFAULT `1` | `1` hiển thị, `0` ẩn |
| `created_at` / `updated_at` | `DATETIME` | NOT NULL | Thời điểm tạo / sửa |

#### 5. `occasions` – Dịp tặng bánh
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính dịp tặng |
| `slug` | `VARCHAR(60)` | NOT NULL, UNIQUE | Slug khớp FE (`sinh-nhat`, `cuoi-hoi`, `ky-niem`, `qua-tang`, `le-tet`, `tiec-tra`) |
| `name` | `VARCHAR(80)` | NOT NULL | Tên dịp hiển thị |

#### 6. `flavors` – Hương vị chính (bộ lọc)
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính hương vị |
| `slug` | `VARCHAR(60)` | NOT NULL, UNIQUE | Slug khớp FE (`vani`, `socola`, `dau-tay`, `xoai`, `chanh-day`, `cafe`, `bo-sua`, `hoa-qua`) |
| `name` | `VARCHAR(80)` | NOT NULL | Tên hương vị hiển thị |

#### 7. `products` – Sản phẩm bánh
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính sản phẩm |
| `category_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `categories.id` (RESTRICT) | Danh mục chứa bánh (chặn xoá danh mục đang có bánh) |
| `flavor_id` | `BIGINT UNSIGNED` | NULL, FK -> `flavors.id` (SET NULL) | Hương vị chính phục vụ bộ lọc |
| `slug` | `VARCHAR(140)` | NOT NULL, UNIQUE | Đường dẫn `/san-pham/:slug` |
| `name` | `VARCHAR(160)` | NOT NULL, FULLTEXT | Tên bánh |
| `short_description` | `VARCHAR(300)` | NOT NULL, FULLTEXT | Mô tả ngắn trên thẻ bánh |
| `description` | `TEXT` | NOT NULL | Mô tả chi tiết thành phần, bảo quản |
| `base_price` | `BIGINT` | NOT NULL, CHECK `>= 0` | Giá bán cỡ tiêu chuẩn (VND) |
| `original_price` | `BIGINT` | NULL, CHECK `>= base_price` | Giá gốc trước khuyến mãi (VND) |
| `is_bestseller` | `TINYINT(1)` | NOT NULL, DEFAULT `0` | Gắn cờ bánh bán chạy |
| `is_new` | `TINYINT(1)` | NOT NULL, DEFAULT `0` | Gắn cờ bánh mới |
| `is_active` | `TINYINT(1)` | NOT NULL, DEFAULT `1` | `1` đang bán, `0` ẩn/ngừng bán (soft delete) |
| `rating_avg` | `DECIMAL(3,2)` | NOT NULL, CHECK `0..5` | Điểm đánh giá trung bình |
| `review_count` | `INT UNSIGNED` | NOT NULL, DEFAULT `0` | Số lượng đánh giá hiển thị |
| `sold_count` | `INT UNSIGNED` | NOT NULL, DEFAULT `0` | Tổng số lượng đã bán |
| `track_stock` | `TINYINT(1)` | NOT NULL, DEFAULT `0` | `1` = bánh làm sẵn (theo dõi tồn kho theo size); `0` = bánh làm theo đơn (không giới hạn tồn) |
| `low_stock_threshold` | `INT UNSIGNED` | NOT NULL, DEFAULT `5` | Ngưỡng cảnh báo sắp hết hàng (`stock <= threshold`) |
| `seo_title` | `VARCHAR(160)` | NULL | Tiêu đề SEO trang chi tiết |
| `seo_description` | `VARCHAR(300)` | NULL | Mô tả SEO trang chi tiết |
| `created_at` / `updated_at` | `DATETIME` | NOT NULL | Thời điểm thêm / sửa |

#### 8. `product_occasions` – Bảng nối N-N Bánh & Dịp tặng
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `product_id` | `BIGINT UNSIGNED` | PK, FK -> `products.id` (CASCADE) | Mã bánh |
| `occasion_id` | `BIGINT UNSIGNED` | PK, FK -> `occasions.id` (RESTRICT) | Mã dịp tặng |

#### 9. `product_images` – Thư viện ảnh sản phẩm
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính ảnh |
| `product_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `products.id` (CASCADE) | Bánh sở hữu ảnh |
| `image_url` | `VARCHAR(500)` | NOT NULL | Đường dẫn ảnh |
| `alt_text` | `VARCHAR(200)` | NOT NULL, DEFAULT `''` | Văn bản thay thế SEO & accessibility |
| `is_primary` | `TINYINT(1)` | NOT NULL, DEFAULT `0` | `1` là ảnh đại diện chính |
| `sort_order` | `SMALLINT UNSIGNED` | NOT NULL, DEFAULT `0` | Thứ tự trong gallery |

#### 10. `product_variants` – Biến thể kích thước / quy cách
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính biến thể |
| `product_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `products.id` (CASCADE) | Bánh cha |
| `variant_code` | `VARCHAR(40)` | NOT NULL, UNIQUE `(product_id, variant_code)` | Mã biến thể khớp FE (`s16`, `s20`, `box6`...) |
| `size_label` | `VARCHAR(80)` | NOT NULL | Nhãn hiển thị (`16 cm (4–6 người)`) |
| `servings` | `VARCHAR(40)` | NULL | Gợi ý số người ăn |
| `price_delta` | `BIGINT` | NOT NULL, CHECK `>= 0` | Giá cộng thêm so với `base_price` (VND) |
| `price` | `BIGINT` | NOT NULL, CHECK `>= 0` | Đơn giá cuối cùng của biến thể (VND) |
| `stock` | `INT UNSIGNED` | NOT NULL, DEFAULT `0`, CHECK `>= 0` | Số lượng tồn kho hiện tại của biến thể (áp dụng khi `products.track_stock = 1`) |
| `sort_order` | `SMALLINT UNSIGNED` | NOT NULL, DEFAULT `0` | Thứ tự hiển thị |
| `is_active` | `TINYINT(1)` | NOT NULL, DEFAULT `1` | Trạng thái mở bán biến thể |

#### 11. `product_flavors` – Tuỳ chọn hương vị riêng của từng bánh
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính |
| `product_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `products.id` (CASCADE) | Bánh cha |
| `flavor_code` | `VARCHAR(60)` | NOT NULL, UNIQUE `(product_id, flavor_code)` | Mã vị ở trang chi tiết |
| `flavor_label` | `VARCHAR(80)` | NOT NULL | Tên vị hiển thị |
| `sort_order` | `SMALLINT UNSIGNED` | NOT NULL, DEFAULT `0` | Thứ tự hiển thị |

#### 12. `reviews` – Đánh giá & nhận xét sản phẩm
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính đánh giá |
| `product_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `products.id` (CASCADE) | Bánh được đánh giá |
| `user_id` | `BIGINT UNSIGNED` | NULL, FK -> `users.id` (SET NULL) | Tài khoản đánh giá (`NULL` nếu khách vãng lai) |
| `author_name` | `VARCHAR(100)` | NOT NULL | Tên người viết hiển thị |
| `rating` | `TINYINT UNSIGNED` | NOT NULL, CHECK `1..5` | Số sao từ 1 đến 5 |
| `comment` | `TEXT` | NOT NULL | Nội dung bình luận |
| `is_visible` | `TINYINT(1)` | NOT NULL, DEFAULT `1` | `1` hiển thị, `0` ẩn (kiểm duyệt) |
| `created_at` | `DATETIME` | NOT NULL | Thời điểm gửi đánh giá |

### Nhóm 3: Xưởng thiết kế bánh theo yêu cầu

#### 13. `custom_cake_options` – Cấu hình tuỳ chọn thiết kế bánh
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính tuỳ chọn |
| `option_type` | `ENUM('size','sponge','cream','color','filling','topping','time_slot')` | NOT NULL | Nhóm tuỳ chọn khớp `customCake.js` |
| `option_code` | `VARCHAR(40)` | NOT NULL, UNIQUE `(option_type, option_code)` | Mã định danh tuỳ chọn |
| `label` | `VARCHAR(120)` | NOT NULL | Tên tiếng Việt hiển thị |
| `price_delta` | `BIGINT` | NOT NULL, CHECK `>= 0` | Giá cơ bản hoặc giá cộng thêm (VND) |
| `meta_json` | `JSON` | NULL | Thuộc tính bổ sung (`tiers`, `minLeadHours`, `widthPct`, `hex`, `textDark`, `style`, `startHour`) |
| `sort_order` | `SMALLINT UNSIGNED` | NOT NULL, DEFAULT `0` | Thứ tự hiển thị |
| `is_active` | `TINYINT(1)` | NOT NULL, DEFAULT `1` | `1` mở chọn, `0` tạm ẩn |

### Nhóm 4: Mua hàng & Thanh toán

#### 14. `coupons` – Mã giảm giá
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính mã giảm giá |
| `code` | `VARCHAR(32)` | NOT NULL, UNIQUE | Mã khuyến mãi in hoa |
| `description` | `VARCHAR(200)` | NOT NULL | Mô tả điều kiện áp dụng |
| `type` | `ENUM('percent','fixed','shipping')` | NOT NULL | Loại giảm khớp FE (`shipping` = miễn phí ship) |
| `value` | `BIGINT` | NOT NULL, CHECK `> 0` (và `<= 100` nếu `percent`) | Phần trăm hoặc số tiền giảm (VND) |
| `max_discount` | `BIGINT` | NULL, CHECK `>= 0` | Mức giảm tối đa (VND) |
| `min_order` | `BIGINT` | NOT NULL, DEFAULT `0`, CHECK `>= 0` | Đơn tối thiểu để áp dụng (VND) |
| `usage_limit` | `INT UNSIGNED` | NULL | Tổng số lượt tối đa (`NULL` = không giới hạn) |
| `used_count` | `INT UNSIGNED` | NOT NULL, DEFAULT `0` | Số lượt đã sử dụng thành công |
| `starts_at` / `expires_at` | `DATE` | NOT NULL, CHECK `expires_at >= starts_at` | Thời gian hiệu lực |
| `is_active` | `TINYINT(1)` | NOT NULL, DEFAULT `1` | Trạng thái bật/tắt |
| `created_at` / `updated_at` | `DATETIME` | NOT NULL | Thời điểm tạo / sửa |

#### 15. `cart_items` – Giỏ hàng phía server
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính dòng giỏ |
| `user_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `users.id` (CASCADE) | Chủ giỏ hàng |
| `item_type` | `ENUM('product','custom')` | NOT NULL, DEFAULT `'product'` | Bánh có sẵn hay bánh thiết kế riêng |
| `product_id` | `BIGINT UNSIGNED` | NULL, FK -> `products.id` (CASCADE) | Sản phẩm (`NULL` nếu bánh thiết kế) |
| `variant_id` | `BIGINT UNSIGNED` | NULL, FK -> `product_variants.id` (SET NULL) | Biến thể kích thước đã chọn |
| `flavor_label` | `VARCHAR(80)` | NULL | Hương vị đã chọn |
| `cake_note` | `VARCHAR(120)` | NULL | Chữ ghi trên bánh |
| `custom_options_json` | `JSON` | NULL | Thông số bánh thiết kế riêng |
| `unit_price` | `BIGINT` | NOT NULL, CHECK `>= 0` | Đơn giá tại thời điểm thêm (VND) |
| `quantity` | `INT UNSIGNED` | NOT NULL, CHECK `> 0` | Số lượng |
| `created_at` / `updated_at` | `DATETIME` | NOT NULL | Thời điểm thêm / sửa |

#### 16. `orders` – Đơn hàng
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính nội bộ |
| `order_code` | `VARCHAR(32)` | NOT NULL, UNIQUE | Mã đơn hiển thị (`DH260001`...) |
| `user_id` | `BIGINT UNSIGNED` | NULL, FK -> `users.id` (SET NULL) | Khách đặt (`NULL` nếu khách vãng lai) |
| `coupon_id` | `BIGINT UNSIGNED` | NULL, FK -> `coupons.id` (SET NULL) | Tham chiếu mã giảm giá |
| `coupon_code` | `VARCHAR(32)` | NULL | Snapshot mã giảm giá |
| `customer_name` / `customer_phone` / `customer_email` | `VARCHAR` | NOT NULL | Snapshot thông tin người nhận |
| `shipping_address` | `VARCHAR(400)` | NOT NULL | Snapshot địa chỉ giao hàng đầy đủ |
| `delivery_date` | `DATE` | NOT NULL | Ngày giao bánh |
| `delivery_slot` | `VARCHAR(40)` | NOT NULL | Khung giờ giao (`10:00 – 12:00`...) |
| `note` | `VARCHAR(500)` | NOT NULL, DEFAULT `''` | Ghi chú giao hàng / lời chúc |
| `subtotal` / `shipping_fee` / `discount_amount` / `total_amount` | `BIGINT` | NOT NULL, CHECK `total_amount = subtotal + shipping_fee - discount_amount` | Các khoản tiền VND luôn khớp công thức |
| `payment_method` | `ENUM('cod','bank','vietqr')` | NOT NULL | Phương thức thanh toán khớp FE |
| `payment_status` | `ENUM('unpaid','paid','refunded')` | NOT NULL, DEFAULT `'unpaid'` | Trạng thái thanh toán khớp FE |
| `status` | `ENUM('pending','making','shipping','completed','cancelled')` | NOT NULL, DEFAULT `'pending'` | Trạng thái xử lý đơn khớp FE |
| `created_at` / `updated_at` | `DATETIME` | NOT NULL | Thời điểm đặt / cập nhật |

#### 17. `order_items` – Chi tiết dòng đơn hàng
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính dòng đơn |
| `order_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `orders.id` (CASCADE) | Đơn hàng cha |
| `item_type` | `ENUM('product','custom')` | NOT NULL, DEFAULT `'product'` | Bánh có sẵn hay bánh thiết kế riêng |
| `product_id` | `BIGINT UNSIGNED` | NULL, FK -> `products.id` (RESTRICT) | Tham chiếu bánh (`RESTRICT` chống xoá cứng bánh đã có đơn) |
| `variant_id` | `BIGINT UNSIGNED` | NULL, FK -> `product_variants.id` (SET NULL) | Biến thể kích thước |
| `product_name` / `product_slug` / `product_image` | `VARCHAR` | Snapshot | Tên, slug, ảnh bánh tại thời điểm đặt |
| `size_label` / `flavor_label` / `cake_note` | `VARCHAR` | NULL | Kích thước, vị, lời chúc trên bánh |
| `custom_options_json` | `JSON` | NULL | Snapshot cấu hình bánh thiết kế riêng |
| `is_made_to_order` | `TINYINT(1)` | NOT NULL, DEFAULT `0` | `1` = bánh làm theo đơn (thiết kế riêng hoặc `products.track_stock = 0`), dùng để đếm sức chứa theo ngày giao |
| `unit_price` / `quantity` / `line_total` | `BIGINT` / `INT UNSIGNED` | CHECK `line_total = unit_price * quantity` | Đơn giá, số lượng, thành tiền (VND) |

#### 18. `order_status_history` – Timeline trạng thái đơn
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính |
| `order_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `orders.id` (CASCADE) | Đơn hàng liên quan |
| `status` | `ENUM('pending','making','shipping','completed','cancelled')` | NOT NULL | Trạng thái mới |
| `changed_by_user_id` | `BIGINT UNSIGNED` | NULL, FK -> `users.id` (SET NULL) | Người đổi trạng thái |
| `note` | `VARCHAR(250)` | NULL | Ghi chú hoặc lý do huỷ |
| `created_at` | `DATETIME` | NOT NULL | Thời điểm ghi nhận |

#### 19. `payments` – Giao dịch thanh toán
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính giao dịch |
| `order_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `orders.id` (CASCADE) | Đơn hàng liên quan |
| `payment_method` | `ENUM('cod','bank','vietqr')` | NOT NULL | Phương thức thanh toán |
| `amount` | `BIGINT` | NOT NULL, CHECK `>= 0` | Số tiền giao dịch (VND) |
| `reference_code` | `VARCHAR(64)` | NOT NULL, UNIQUE | Nội dung chuyển khoản duy nhất (`TBM DH260001`) |
| `bank_code` / `account_no` | `VARCHAR` | NULL | Ngân hàng & STK nhận (`VCB`, `0123456789`) |
| `status` | `ENUM('pending','paid','failed','expired')` | NOT NULL, DEFAULT `'pending'` | Trạng thái giao dịch |
| `provider` | `VARCHAR(32)` | NULL | Nguồn xác nhận thanh toán (`admin` \| `sandbox` \| `sepay`) |
| `provider_tx_id` | `VARCHAR(100)` | NULL, UNIQUE `(provider, provider_tx_id)` | Mã giao dịch duy nhất từ cổng thanh toán để chống xử lý trùng (idempotent) |
| `expires_at` | `DATETIME` | NULL, INDEX `(status, expires_at)` | Thời hạn thanh toán (`NULL` với COD); quá hạn không cho xác nhận |
| `confirmed_at` / `created_at` | `DATETIME` | NULL / NOT NULL | Thời điểm xác nhận / tạo giao dịch |

#### 20. `inventory_movements` – Nhật ký biến động tồn kho
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính dòng nhật ký tồn |
| `variant_id` | `BIGINT UNSIGNED` | NOT NULL, FK -> `product_variants.id` (RESTRICT), INDEX `(variant_id, created_at)` | Biến thể (size) thay đổi tồn (`RESTRICT` chặn xoá biến thể còn lịch sử kho) |
| `change_qty` | `INT` | NOT NULL, CHECK `change_qty <> 0` | Số lượng thay đổi (`+` tăng tồn, `-` giảm tồn) |
| `stock_after` | `INT UNSIGNED` | NOT NULL | Tồn kho ngay sau biến động này |
| `reason` | `ENUM('restock','sale','cancel_restore','adjustment','damaged')` | NOT NULL | Lý do: nhập hàng, bán, hoàn từ đơn huỷ, kiểm kê/điều chỉnh, hỏng/huỷ |
| `order_id` | `BIGINT UNSIGNED` | NULL, FK -> `orders.id` (SET NULL) | Đơn hàng liên quan (`NULL` nếu nhập/kiểm kê thủ công) |
| `note` | `VARCHAR(250)` | NULL | Ghi chú chi tiết |
| `created_by` | `BIGINT UNSIGNED` | NULL, FK -> `users.id` (SET NULL) | Người thực hiện (`NULL` nếu hệ thống/khách vãng lai) |
| `created_at` | `DATETIME` | NOT NULL, DEFAULT CURRENT_TIMESTAMP | Thời điểm ghi nhận |

### Nhóm 5: Marketing, Nội dung & Cài đặt

#### 21. `banners` – Banner trang chủ
`id` (PK), `title`, `subtitle`, `image_url`, `link_url`, `sort_order`, `is_active`, `created_at`, `updated_at`.

#### 22. `testimonials` – Lời nhận xét nổi bật trên trang chủ
`id` (PK), `customer_name`, `content`, `rating` (`CHECK 1..5`), `product_label`, `sort_order`, `is_active`.

#### 23. `settings` – Cấu hình cửa hàng (key-value)
`setting_key` (PK), `setting_value` (`TEXT`), `value_type` (`ENUM('string','number','boolean','json')`), `description`, `updated_at`. Bao gồm cả `max_custom_cakes_per_day` (mặc định `10`) và `show_out_of_stock` (mặc định `1`).

#### 24. `newsletter_subscribers` – Đăng ký bản tin khuyến mãi
`id` (PK), `email` (UNIQUE), `is_active`, `subscribed_at`.

### Nhóm 6: Trợ lý AI Chat

#### 25. `chat_sessions` – Phiên hội thoại AI
`id` (PK), `user_id` (FK -> `users.id`, SET NULL), `scope` (`ENUM('customer','admin')`), `created_at`, `updated_at`.

#### 26. `chat_messages` – Tin nhắn hội thoại AI
`id` (PK), `session_id` (FK -> `chat_sessions.id`, CASCADE), `sender` (`ENUM('user','assistant')`), `content` (`TEXT`), `metadata_json` (`JSON` – gợi ý bánh, bảng số liệu, biểu đồ), `created_at`.

#### 27. `audit_logs` – Nhật ký hoạt động quản trị (bảng thứ 31)
| Cột | Kiểu dữ liệu | Ràng buộc | Ý nghĩa |
|---|---|---|---|
| `id` | `BIGINT UNSIGNED` | PK, AUTO_INCREMENT | Khoá chính dòng nhật ký |
| `user_id` | `BIGINT UNSIGNED` | NULL, FK -> `users.id` (SET NULL), INDEX `(user_id, created_at)` | Nhân sự thực hiện (`NULL` nếu hệ thống hoặc chưa xác định) |
| `action` | `VARCHAR(60)` | NOT NULL, INDEX `(action, created_at)` | Mã hành động (`auth.login_success`, `auth.login_failed`, `role.create`, `staff.password_reset`, `order.cancel`, `inventory.adjust`, `settings.update`, `product.delete`...) |
| `target_type` | `VARCHAR(40)` | NOT NULL | Loại đối tượng (`user`, `role`, `order`, `product_variant`, `settings`, `product`, `category`...) |
| `target_id` | `VARCHAR(64)` | NULL | Định danh đối tượng tác động |
| `detail` | `JSON` | NULL | Chi tiết trước/sau rút gọn (**tuyệt đối không lưu mật khẩu, token, hash hay dữ liệu bí mật**) |
| `result` | `ENUM('success','failed')` | NOT NULL, DEFAULT `'success'` | Kết quả thao tác |
| `ip` | `VARCHAR(45)` | NULL | Địa chỉ IPv4/IPv6 của người thực hiện |
| `created_at` | `DATETIME` | NOT NULL, DEFAULT CURRENT_TIMESTAMP, INDEX `created_at` | Thời điểm ghi nhận |

### Nhóm 7: 9 View báo cáo & phân tích (`03_views.sql`)

| View | Quy ước lọc dữ liệu | Cột chính | Mục đích |
|---|---|---|---|
| `v_revenue_daily` | `status = 'completed' AND payment_status = 'paid'` | `order_date`, `completed_order_count`, `subtotal_revenue`, `shipping_revenue`, `discount_total`, `net_revenue`, `avg_order_value` | Biểu đồ doanh thu theo ngày & AI Admin |
| `v_revenue_monthly` | `status = 'completed' AND payment_status = 'paid'` | `revenue_month`, `completed_order_count`, `net_revenue`, `avg_order_value` | Biểu đồ doanh thu 12 tháng & AI Admin |
| `v_top_products` | Cộng dồn đơn `completed` & `paid` | `product_id`, `slug`, `product_name`, `category_name`, `units_sold`, `gross_revenue`, `rating_avg` | Top bánh bán chạy ở Dashboard & AI Admin |
| `v_order_status_counts` | Mọi đơn hàng trong `orders` | `status`, `order_count`, `total_value`, `paid_count`, `unpaid_count`, `refunded_count` | Biểu đồ donut trạng thái đơn & đếm đơn chờ |
| `v_customer_summary` | `users.role = 'customer'` (ẩn `password_hash`) | `user_id`, `full_name`, `email`, `phone`, `status`, `total_orders`, `completed_orders`, `total_spent`, `last_order_at` | Quản lý khách hàng & xếp hạng khách VIP |
| `v_low_stock` | `track_stock = 1 AND is_active = 1 AND stock <= low_stock_threshold` | `product_id`, `product_name`, `variant_id`, `size_label`, `stock`, `low_stock_threshold`, `stock_status` (`out_of_stock\|low_stock`) | Cảnh báo Dashboard, trang Kho hàng & AI Admin |
| `v_custom_cake_load_daily` | `order_items.is_made_to_order = 1 AND orders.status <> 'cancelled'` | `delivery_date`, `cake_count`, `order_count`, `daily_limit`, `remaining`, `is_full` | Chặn ngày kín lịch ở Xưởng thiết kế bánh & AI Admin |
| `v_product_stock` | `products.is_active = 1` + `LEFT JOIN product_variants (is_active = 1)` | `product_id`, `slug`, `product_name`, `track_stock`, `low_stock_threshold`, `variant_id`, `size_label`, `stock` | AI Admin tra cứu tồn kho theo tên bánh và đếm bánh đang bán qua `ai_readonly` |
| `v_coupon_performance` | Toàn bộ bảng `coupons` (chỉ cột thống kê) | `coupon_id`, `code`, `type`, `value`, `min_order`, `usage_limit`, `used_count`, `is_active`, `starts_at`, `expires_at` | AI Admin phân tích hiệu quả mã giảm giá qua `ai_readonly` |

---

## 4. Ánh xạ API Contract sang Bảng và View

| Nhóm API (`docs/api-contract.md`) | Bảng / View sử dụng |
|---|---|
| `GET /categories`, `GET /filters` | `categories`, `occasions`, `flavors` |
| `GET /products`, `GET /products/:slug`, `GET /products/:slug/related` | `products`, `categories`, `flavors`, `occasions`, `product_occasions`, `product_images`, `product_variants`, `product_flavors` |
| `GET/POST /products/:id/reviews` | `reviews`, cập nhật `products.rating_avg` và `products.review_count` |
| `GET /custom-cake/options` | `custom_cake_options` |
| `POST /auth/login`, `/register`, `/logout`, `GET/PATCH /auth/me`, `POST /auth/change-password` | `users` |
| `POST /auth/forgot-password`, `POST /auth/reset-password` | `users`, `password_reset_tokens` |
| `PUT /auth/addresses` | `addresses` |
| `GET/POST/PATCH/DELETE /cart` (mở rộng server-side) | `cart_items`, `products`, `product_variants` |
| `POST /orders`, `GET /orders/:id`, `GET /orders/my`, `POST /orders/lookup`, `POST /orders/:id/cancel` | `orders`, `order_items`, `order_status_history`, `payments`, `coupons`, `products`, `product_variants`, `inventory_movements`, `cart_items`, `settings` |
| `POST /inventory/check-cart`, `GET /inventory/custom-capacity` | `products`, `product_variants`, `v_custom_cake_load_daily`, `settings` |
| `GET /settings/public`, `GET /banners`, `GET /testimonials`, `GET /coupons/public`, `POST /coupons/validate`, `POST /newsletter` | `settings`, `banners`, `testimonials`, `coupons`, `newsletter_subscribers` |
| `POST /chat/customer` | `chat_sessions`, `chat_messages`, `products`, `product_variants`, `categories`, `occasions`, `flavors` |
| `GET /admin/stats` | `v_revenue_daily`, `v_revenue_monthly`, `v_top_products`, `v_order_status_counts`, `v_low_stock`, `orders`, `users` |
| `GET /admin/inventory`, `POST /admin/inventory/adjust`, `GET /admin/inventory/logs` | `products`, `product_variants`, `inventory_movements`, `v_low_stock`, `orders`, `users` |
| `CRUD /admin/roles`, `PATCH /admin/roles/:code/permissions`, `GET/POST /admin/staff`, `POST /admin/staff/:id/reset-password`, `PATCH /admin/staff/:id/role`, `toggle-lock` | `roles`, `permissions`, `permission_dependencies`, `role_permissions`, `users`, `audit_logs` |
| `GET /admin/audit-logs` | `audit_logs`, `users` |
| `CRUD /admin/products`, `/admin/categories`, `/admin/coupons`, `/admin/banners`, `/admin/settings` | `products` (+ bảng con), `categories`, `coupons`, `banners`, `settings`, `inventory_movements` |
| `POST /admin/orders/:id/confirm-payment`, `POST /payments/:code/simulate`, `POST /webhooks/sepay` | `payments`, `orders`, `audit_logs` |
| `GET/PATCH /admin/orders`, `GET/PATCH /admin/customers` | `orders`, `order_items`, `order_status_history`, `payments`, `product_variants`, `inventory_movements`, `users`, `addresses`, `v_customer_summary` |
| `POST /chat/admin` | `chat_sessions`, `chat_messages` + truy vấn bằng user `ai_readonly` trên 9 view `v_*` |

---

## 5. Bảng quy ước giá trị ENUM khớp Frontend

Toàn bộ giá trị `ENUM` được đặt trùng khớp với Frontend (`public/assets/js/mocks/` và `services/`) để Backend không cần ánh xạ lại:

| Cột | Giá trị hợp lệ | Ghi chú tương thích FE |
|---|---|---|
| `users.role` | Tham chiếu `roles.code` (`customer`, `admin`, `manager`, `staff`, `baker` hoặc vai trò tự tạo) | Đổi từ `ENUM` sang FK -> `roles.code` để tạo vai trò tuỳ chỉnh không cần `ALTER TABLE` |
| `users.status` | `'active'`, `'locked'` | FE dùng `isLocked: user.status === 'locked'` |
| `orders.status` | `'pending'`, `'making'`, `'shipping'`, `'completed'`, `'cancelled'` | Khớp 5 trạng thái timeline & donut chart |
| `orders.payment_method` | `'cod'`, `'bank'`, `'vietqr'` | Khớp 3 phương thức ở `/thanh-toan` |
| `orders.payment_status` | `'unpaid'`, `'paid'`, `'refunded'` | FE dùng `unpaid`, `paid` và mở rộng sẵn `refunded` |
| `coupons.type` | `'percent'`, `'fixed'`, `'shipping'` | **Lưu ý:** FE dùng `'shipping'` (không dùng `'free_ship'`) để biểu diễn mã miễn phí giao hàng |
| `custom_cake_options.option_type` | `'size'`, `'sponge'`, `'cream'`, `'color'`, `'filling'`, `'topping'`, `'time_slot'` | Khớp 7 mảng trong `CUSTOM_CAKE_OPTIONS` |
| `payments.status` | `'pending'`, `'paid'`, `'failed'`, `'expired'` | Quản lý vòng đời giao dịch VietQR / chuyển khoản / COD |
| `inventory_movements.reason` | `'restock'`, `'sale'`, `'cancel_restore'`, `'adjustment'`, `'damaged'` | Backend ánh xạ với FE mock (`import` -> `restock`, `audit` -> `adjustment`, `cancel_return` -> `cancel_restore`, `sale` -> `sale`, `damaged` -> `damaged`) |
| `chat_sessions.scope` | `'customer'`, `'admin'` | Phân biệt trợ lý tư vấn khách và trợ lý phân tích admin |
| `chat_messages.sender` | `'user'`, `'assistant'` | Khớp luồng hội thoại |
| `audit_logs.result` | `'success'`, `'failed'` | Kết quả thao tác ghi trong Nhật ký hoạt động |

---

## 6. Giải thích các quyết định thiết kế

1. **Snapshot dữ liệu trong đơn hàng (`orders`, `order_items`):**
   - Các cột `customer_name`, `customer_phone`, `shipping_address`, `product_name`, `product_image`, `size_label`, `unit_price`, `custom_options_json` được sao chụp cố định vào đơn hàng tại thời điểm khách bấm đặt.
   - Lý do: Nếu sau này tiệm đổi giá bánh, đổi tên bánh, hoặc khách đổi địa chỉ mặc định trong sổ địa chỉ, hoá đơn và lịch sử đơn cũ vẫn giữ đúng số tiền và thông tin tại lúc giao dịch.
2. **Xoá mềm (`is_active`) kết hợp `ON DELETE RESTRICT`:**
   - `products.category_id` dùng `ON DELETE RESTRICT` để ngăn xoá danh mục đang còn bánh (khớp lỗi `CATEGORY_IN_USE` của FE).
   - `order_items.product_id` dùng `ON DELETE RESTRICT` để không thể xoá cứng sản phẩm đã từng bán ra; thay vào đó, admin chuyển `products.is_active = 0` (ngừng bán/ẩn) để bảo toàn dữ liệu thống kê và hoá đơn cũ.
3. **Chuẩn hoá 3NF cho bộ lọc và thiết kế bánh:**
   - Thay vì lưu danh sách dịp tặng dạng chuỗi ngăn cách dấu phẩy, tách thành `occasions` + bảng nối `product_occasions`.
   - Tách bảng `flavors` (hương vị chính để lọc danh mục), `product_flavors` (biến thể hương vị chọn trên trang chi tiết), `product_variants` (size & giá), `product_images` (gallery ảnh).
   - Bổ sung bảng `testimonials` (phục vụ endpoint `GET /testimonials` của FE) và bảng `newsletter_subscribers` (phục vụ `POST /newsletter`).
   - Sử dụng cột sinh `addresses.default_slot` + `UNIQUE (user_id, default_slot)` để cưỡng chế ở mức CSDL rằng mỗi khách hàng chỉ có tối đa 1 địa chỉ mặc định.
4. **An toàn cho Trợ lý AI Admin (`ai_readonly` + 9 View + lọc theo quyền người gọi):**
   - Thay vì cấp quyền đọc trực tiếp các bảng gốc (có chứa `users.password_hash`, `password_reset_tokens`, `audit_logs` hay chi tiết vận hành), trợ lý AI chỉ kết nối bằng tài khoản `ai_readonly` chỉ có quyền `SELECT` trên đúng 9 view tổng hợp (`v_revenue_daily`, `v_revenue_monthly`, `v_top_products`, `v_order_status_counts`, `v_customer_summary`, `v_low_stock`, `v_custom_cake_load_daily`, `v_product_stock`, `v_coupon_performance`). Ở `NODE_ENV=production`, thiếu `AI_DB_USER` sẽ tắt Trợ lý AI Admin (`503 AI_READONLY_NOT_CONFIGURED`) và không bao giờ fallback về pool ghi.
   - Trước khi cho AI gọi công cụ hoặc thực thi câu truy vấn trên view, Backend **bắt buộc kiểm tra tập quyền (`permissions`) của người đang đăng nhập**: chỉ cho phép gọi tool doanh thu khi có `dashboard.view`, tồn kho khi có `inventory.view`, đơn hàng khi có `orders.view`, khách hàng khi có `customers.manage`, khuyến mãi khi có `marketing.manage`. Nếu thiếu quyền, từ chối lịch sự và không truy vấn/không lộ bất kỳ số liệu nào.
   - Nhờ kết hợp 2 lớp (lọc tool theo quyền + chỉ đọc qua `ai_readonly`), hệ thống vừa chống rò rỉ dữ liệu liên vai trò vừa tuyệt đối không thể rò rỉ mật khẩu hay thực hiện `UPDATE`/`DELETE`/`DROP`.
5. **Quản lý tồn kho nguyên tử & chống bán vượt tồn (`product_variants.stock`, `inventory_movements`):**
   - Phân tách hai mô hình kinh doanh bằng `products.track_stock`: bánh làm sẵn (`1`) trừ tồn theo từng size; bánh làm theo đơn (`0`) và bánh thiết kế riêng đánh dấu `order_items.is_made_to_order = 1` để đếm sức chứa theo `orders.delivery_date` so với `settings.max_custom_cakes_per_day`.
   - Khi đặt đơn, trừ tồn bằng một câu lệnh nguyên tử `UPDATE product_variants SET stock = stock - ? WHERE id = ? AND stock >= ?` trong transaction (InnoDB khoá dòng), kiểm tra `affectedRows = 0` thì `ROLLBACK` trả `OUT_OF_STOCK` — loại bỏ hoàn toàn race condition khi nhiều khách đặt cùng lúc và không bao giờ trừ nửa chừng.
   - Mọi thay đổi tồn đều ghi vào sổ cái `inventory_movements` (với `ON DELETE RESTRICT` trên `variant_id`) đảm bảo tồn hiện tại luôn đối soát khớp tổng biến động (`SUM(change_qty) = stock`).
6. **Phân quyền RBAC chuẩn 3NF (`roles`, `permissions`, `role_permissions`):**
   - Tách danh mục vai trò và quyền hạn thay vì cố định `ENUM('customer','admin')` giúp quản trị viên tạo thêm vai trò tuỳ chỉnh (vd Thu ngân, Marketing) và bật/tắt quyền trực tiếp trên ma trận mà không cần sửa cấu trúc bảng.
   - Ràng buộc `fk_users_role` (`ON DELETE RESTRICT`) chặn xoá vai trò đang có nhân sự sử dụng ở ngay tầng CSDL (khớp lỗi `ROLE_IN_USE` của FE).
7. **Tiền tệ VND dùng `BIGINT`:**
   - Mọi cột tiền tệ lưu số nguyên VND (`BIGINT`) thay vì `FLOAT`/`DOUBLE` để tránh sai số dấu phẩy động khi cộng tổng doanh thu và kiểm tra ràng buộc `total_amount = subtotal + shipping_fee - discount_amount`.
