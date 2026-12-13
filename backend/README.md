# Backend – Tiệm Bánh Mây

Node.js 18+ / Express 4 / MySQL 8 & MariaDB 10.4+ (`mysql2`), JWT + bcrypt, RBAC 12 quyền theo `api-contract.md`.

## 1. Phạm vi API đã tích hợp

| Nhóm | Endpoint |
|---|---|
| Đăng ký / đăng nhập / JWT | `POST /api/auth/register`, `/login`, `/logout` · `GET/PATCH /api/auth/me` |
| Mật khẩu | `POST /api/auth/change-password`, `/forgot-password`, `/reset-password` |
| Sổ địa chỉ | `PUT /api/auth/addresses` |
| Phân quyền RBAC | middleware `requireAuth`, `requirePermission`, `requireAnyPermission` (admin / nhân sự / khách) |
| Vai trò & Nhân sự | `GET/POST/PUT/DELETE /api/admin/roles*`, `PATCH /api/admin/roles/:code/permissions`, `GET/POST /api/admin/staff`, `POST /api/admin/staff/:id/reset-password`, `PATCH .../role`, `.../toggle-lock` |
| Nhật ký hoạt động | `GET /api/admin/audit-logs` (`audit.view`) |
| Danh mục, bộ lọc & Bánh thiết kế | `GET /api/categories`, `/api/filters`, `/api/custom-cake/options` |
| Sản phẩm (công khai) | `GET /api/products` (tìm kiếm, lọc, sắp xếp, phân trang), `/products/:slug`, `/products/:slug/related` |
| Đánh giá | `GET/POST /api/products/:id/reviews` |
| Quản trị sản phẩm & danh mục | `CRUD /api/admin/products*`, `CRUD /api/admin/categories*`, `POST /api/admin/upload` |
| Giỏ hàng & Tồn kho | `CRUD /api/cart*`, `POST /api/inventory/check-cart`, `GET /api/inventory/custom-capacity`, `GET /api/admin/inventory*`, `POST /api/admin/inventory/adjust` |
| Đơn hàng, Thanh toán, Khách hàng & Mã giảm giá | `POST /api/orders`, `GET /api/orders/my\|:id\|next-code`, `POST /api/orders/lookup`, `POST /api/orders/:id/cancel`, `GET /api/payments/:code/status`, `POST /api/payments/:code/cancel`, `POST /api/payments/:code/simulate`, `POST /api/webhooks/sepay`, tác vụ tự huỷ quá hạn (`EXPIRE_SWEEP_SECONDS`), `GET/PATCH /api/admin/orders*`, `POST /api/admin/orders/:id/confirm-payment`, `GET/PATCH /api/admin/customers*`, `GET /api/coupons/public`, `POST /api/coupons/validate`, `CRUD /api/admin/coupons*` |
| Thống kê, Trợ lý AI & Cài đặt | `GET /api/admin/stats`, `GET /api/admin/statistics/*`, `POST /api/chat/customer`, `GET/DELETE /api/chat/customer/sessions*`, `POST /api/chat/admin`, `GET/DELETE /api/chat/admin/sessions*`, `GET /api/settings/public`, `/banners`, `/testimonials`, `POST /api/newsletter`, `GET/PUT /api/admin/settings`, `CRUD /api/admin/banners*` |
| Hệ thống & SEO động | `GET /health`, `GET /api/health`, `GET /robots.txt`, `GET /sitemap.xml` (sinh từ `SITE_URL` + DB) |

## 2. Chạy

```bash
# 1) Nạp DB (xem mục 6 – schema cần sửa 1 dòng)
mysql -u root -p --default-character-set=utf8mb4 < database/01_schema.sql
mysql -u root -p --default-character-set=utf8mb4 < database/02_seed.sql
mysql -u root -p --default-character-set=utf8mb4 < database/03_views.sql

# 2) Backend (đặt thư mục backend/ cạnh public/ và database/)
cd backend
npm install
cp .env.example .env          # rồi điền DB_PASSWORD và JWT_SECRET (>= 32 ký tự)
npm start                     # http://localhost:4000  (cũng phục vụ luôn giao diện trong ../public)
npm test                      # 83 test (api 48 + security 14 + hardening 16 + e2e 5), cô lập khỏi .env qua tests/_testEnv.js
npm run test:e2e              # 5 kịch bản E2E HTTP trên DB tạm tự tạo/tự xoá tiem_banh_may_e2e
npm run test:nguoi-d          # 18 test tích hợp Thống kê / AI (ai_readonly) / Lịch sử chat / Cài đặt
node --test tests/order.unit.test.js  # 22 unit test thuần cho logic đơn hàng & giảm giá
```

Tạo `JWT_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

**Nối Frontend:** `public/assets/js/config.js` sử dụng `API_URL = '/api'`, mở trực tiếp qua Express (`http://localhost:4000`) là chạy API thật cùng origin không cần CORS (toàn bộ dữ liệu mock cục bộ đã được gỡ bỏ).

Tài khoản thử (seed): `admin@bakery.vn / Admin@123`, `quanly@bakery.vn`, `nhanvien@bakery.vn`, `tho@bakery.vn` / `Staff@123`, `khach@bakery.vn / Khach@123`.

## 3. Quy ước chung cho cả nhóm

- **ID công khai có tiền tố** (đúng contract & `audit_logs.target_id` của seed): người dùng `u7`, sản phẩm `p7`, danh mục `c3`, đánh giá `r12`, địa chỉ `a5`. Kích thước dùng `variant_code` (`s16`). Dùng `parseId('p', value)` trong `src/utils/ids.js` để đọc (nhận cả `p7` lẫn `7`) và `toApiId('p', 7)` để xuất.
- **Lỗi** luôn là `{ code, message, details? }`. Ném bằng `throw new HttpError(status, code, message)`; bọc handler bằng `asyncHandler`.
- **`req.user`** sau `requireAuth`: `{ id (số, dùng làm tham số SQL), publicId: 'u7', role, fullName, email, phone, status, isStaff, mustChangePassword, permissions[] }`. Quyền/khoá tài khoản được **tải lại từ DB mỗi request** nên có hiệu lực ngay.
- **Gắn quyền cho route của bạn:**
  ```js
  router.use(requireAuth);
  router.get('/orders', requirePermission('orders.view'), handler);
  router.patch('/orders/:id', requirePermission('orders.update'), handler);
  ```
  (`admin` luôn qua; `mustChangePassword` bị chặn `PASSWORD_CHANGE_REQUIRED`; khách gọi `/admin/*` bị `FORBIDDEN`.)
- **Ghi nhật ký:** `recordAudit({ userId: req.user.id, action, targetType, targetId, detail }, req)` trong `src/utils/audit.js` – tự lọc mọi khoá chứa `pass|token|secret|hash|otp`, không bao giờ làm hỏng request chính.
- Thêm router của bạn tại `src/routes/index.js`. Mọi truy vấn dùng `?` placeholder; **không đưa thẳng `req.query`/`req.body` (object/mảng) vào SQL** – mysql2 sẽ bung object thành mệnh đề SQL (xem `qstr()` trong `catalogService.js`).

## 4. Hành vi đáng chú ý

- **Tìm kiếm** không dấu, không phân biệt hoa thường, nhiều từ khoá (AND), kể cả `đ` (`dao` tìm ra "Đào"). Lọc: `category`, `occasion`, `flavor`, `minPrice`, `maxPrice`, `featured`, `inStockOnly`. Sắp xếp theo danh sách trắng: `popular|newest|price-asc|price-desc|rating`. Phân trang `page`, `pageSize` (mặc định 12, tối đa 48) → `{items,total,page,pageSize,totalPages}`.
- Khách chỉ thấy bánh đang bán **và** thuộc danh mục đang hiện. Bánh hết hàng xếp cuối; ẩn hẳn khi `inStockOnly=1` hoặc cài đặt `show_out_of_stock = 0`.
- **Admin sản phẩm:** `PUT` kiểu gộp (trường không gửi thì giữ nguyên). Đổi giá gốc → giá từng size tính lại. Sửa `sizeStocks` trên form → ghi `inventory_movements` để tồn luôn khớp sổ cái. Kích thước không bao giờ bị xoá cứng (chỉ `is_active = 0`). Xoá bánh đã có đơn **hoặc** đã có lịch sử kho ⇒ chỉ ẩn (`hiddenInstead: true`) để giữ lịch sử. Hỗ trợ thêm `sizes[]`, `occasions[]`, `flavorOptions[]`, `gallery[]` (form hiện tại của FE chưa gửi các trường này).
- **Ảnh:** nhận PNG/JPEG/WebP, kiểm tra bằng "chữ ký" file (không tin Content-Type/đuôi), tối đa `UPLOAD_MAX_MB`, tên file ngẫu nhiên, không nhận SVG. Ảnh cũ không còn ai dùng (kể cả snapshot trong `order_items`) sẽ được dọn.
- **Xác nhận thanh toán & Webhook:** `POST /api/orders` luôn bỏ qua `paymentStatus` / `paid` / `paidAt` / số tiền do client gửi và khởi tạo `payment_status = 'unpaid'`, kèm bản ghi `payments` có nội dung chuyển khoản duy nhất (`reference_code`) và thời hạn (`expires_at`). Chỉ có 3 đường xác nhận thanh toán (đều chạy trong transaction, khớp đúng mã + đúng số tiền, chống hết hạn và idempotent):
  1. `POST /api/admin/orders/:id/confirm-payment` (cần quyền `orders.view` và `orders.update`, ghi `audit_logs`).
  2. `POST /api/payments/:code/simulate` — mô phỏng nút "Tôi đã chuyển khoản", **chỉ bật khi `PAYMENT_SANDBOX=true`** (mặc định `false`; ở `NODE_ENV=production` luôn trả `404`).
  3. `POST /api/webhooks/sepay` — không dùng JWT, xác thực chữ ký HMAC-SHA256 trên raw body bằng `SEPAY_WEBHOOK_SECRET` (chưa cấu hình secret thì trả `503`, không bao giờ bỏ qua xác thực; xử lý xong hoặc trùng giao dịch đều trả `{"success": true}`).
- **Bảo mật:** bcrypt, đăng nhập chống dò email (so khớp hash giả), rate-limit đăng nhập/đăng ký/quên mật khẩu/đánh giá, OTP lưu dạng HMAC (không lưu mã gốc), sai OTP 5 lần thì huỷ mã, helmet, CORS theo danh sách, JSON giới hạn 5 MB (đủ cho ảnh nén Base64 trong form sản phẩm/danh mục).

## 5. Hạn chế đã biết / việc nên làm tiếp

1. **Gửi email OTP chưa có**: `src/utils/mailer.js` chỉ in ra console. Khi `NODE_ENV != production` và `EXPOSE_RESET_CODE=true`, API trả thêm `demoCode` để demo. Muốn dùng thật hãy cắm `nodemailer` vào đó.
2. **Đăng xuất là stateless**: `POST /auth/logout` trả 204, token cũ vẫn hợp lệ tới khi hết hạn (`JWT_EXPIRES_IN`, mặc định 7 ngày). Khoá tài khoản/đổi quyền thì có hiệu lực ngay. Nếu cần thu hồi từng token cần thêm bảng/cột (vd. `token_version`).
3. Thông tin `forgot-password` trả `404 USER_NOT_FOUND` theo đúng contract (cho phép dò email đã đăng ký); đổi sang luôn trả `ok` nếu muốn chặt hơn.
4. In-memory: bộ đếm sai OTP mất khi restart; rate-limit tính theo từng tiến trình (chạy nhiều instance cần store chung như Redis).
5. **Lưu trữ ảnh upload trên production:** mặc định ảnh tải lên lưu vào `UPLOAD_DIR` (hoặc `PUBLIC_DIR/uploads`) trên ổ đĩa cục bộ của máy chủ. Trên các nền tảng PaaS dùng ổ đĩa tạm (như Render Free), **ảnh upload sẽ bị mất sau mỗi lần deploy lại hoặc restart container** — khi triển khai thật cần gắn Persistent Disk trỏ `UPLOAD_DIR` vào đó, hoặc chuyển sang dịch vụ lưu trữ đối tượng (Cloudinary / S3 / R2).

## 6. Ghi chú về `database/01_schema.sql`

Bản gốc có dòng `CONSTRAINT chk_pdep_not_self CHECK (perm_key <> requires_perm_key)` trong bảng `permission_dependencies` khiến MySQL 8.0 báo `ERROR 3823` (cột nằm trong khoá ngoại có `CASCADE`). **Dòng này đã được xoá** để nạp được; ràng buộc "quyền không phụ thuộc chính nó" nếu cần thì kiểm tra ở tầng backend hoặc dùng trigger.
