# Tiệm Bánh Mây – Website Thương Mại Điện Tử Full-Stack

Website thương mại điện tử bán bánh kem **Tiệm Bánh Mây** (đồ án môn Thương mại điện tử), gồm đầy đủ **Frontend** (HTML/CSS/JS thuần ES Modules, không framework, không bước build), **Backend REST API** (Node.js 18+ / Express 4) và **Cơ sở dữ liệu quan hệ** (MySQL 8.0 / MariaDB 10.4+, chuẩn 3NF, 31 bảng & 9 view phân tích).

---

## 1. Kiến trúc tổng quan

```
Trình duyệt (Khách & Admin)
   │  HTML / CSS / JS thuần (public/)
   ▼
Express Server (backend/, cổng 4000)
   ├── Static & Clean URLs (public/, /uploads)
   ├── Dynamic SEO (/robots.txt, /sitemap.xml từ SITE_URL)
   ├── REST API (/api/*) + JWT + RBAC (12 quyền) + Rate Limit + Helmet CSP
   ├── Thanh toán VietQR / Sandbox / Webhook SePay (HMAC-SHA256)
   ├── Trợ lý AI Khách & Admin (Google Gemini API + fallback truy vấn DB thực tế)
   ▼
MySQL / MariaDB (database/)
   ├── Pool chính (ghi/đọc có transaction & khoá dòng FOR UPDATE)
   └── Pool chỉ đọc `ai_readonly` (chỉ SELECT trên 9 view báo cáo `v_*`)
```

- **Chế độ dữ liệu:** Frontend mặc định kết nối **API thật (`USE_MOCK = false`, `API_URL = "/api"`)** chạy chung origin trên cổng `4000`.
- **Chuyển nhanh chế độ Demo tĩnh (Mock `localStorage`):** thêm `?mock=1` vào URL (ví dụ `http://localhost:4000/?mock=1` hoặc `http://localhost:3000/?mock=1`); quay lại API thật bằng `?mock=0`. Lựa chọn được lưu vào `localStorage['tbm_mode']`.

---

## 2. Yêu cầu môi trường

- **Node.js** >= 18 (khuyến nghị Node 20 LTS / 22 LTS).
- **MySQL 8.0** hoặc **MariaDB 10.4+** (Docker, MySQL cài trực tiếp hoặc XAMPP).
- Trình duyệt hiện đại (Chrome, Edge, Firefox, Safari).

---

## 3. Hướng dẫn cài đặt & chạy nhanh (Full-Stack)

### Bước 1: Khởi động MySQL và nạp cơ sở dữ liệu
Chạy theo đúng thứ tự với bảng mã `utf8mb4` (PowerShell trên Windows dùng `cmd /c` vì PowerShell không hỗ trợ toán tử `<`):

```bash
# Linux / macOS / Git Bash
mysql -u root -p --default-character-set=utf8mb4 < database/01_schema.sql
mysql -u root -p --default-character-set=utf8mb4 < database/02_seed.sql
mysql -u root -p --default-character-set=utf8mb4 < database/03_views.sql
# (Tuỳ chọn cho môi trường dev/demo: nạp thêm 300 đơn lịch sử 12 tháng để biểu đồ đẹp hơn)
mysql -u root -p --default-character-set=utf8mb4 < database/04_demo_history.sql
```

```powershell
# Windows PowerShell
cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\01_schema.sql"
cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\02_seed.sql"
cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\03_views.sql"
# Tuỳ chọn cho demo (lưu ý: bộ test tự động yêu cầu DB chỉ nạp 01..03)
cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\04_demo_history.sql"
```

> **Ghi chú về 2 script hỗ trợ có sẵn (`setup-mysql.ps1` ở gốc và `backend/setup-db.ps1`):** hai script này có phần chức năng trùng nhau (`setup-mysql.ps1` tự tải MySQL 8 portable rồi nạp `01..03`; `backend/setup-db.ps1` nạp `00_reset_dev -> 01..03` vào MySQL đã cài sẵn). Khi chạy trên Windows PowerShell 5.1, ưu tiên dùng lệnh `cmd /c "mysql ... < ..."` ở trên để đảm bảo tiếng Việt UTF-8 không bị lỗi mã hoá.

### Bước 2: Cấu hình biến môi trường Backend
```bash
cd backend
npm install
cp .env.example .env
```
Mở `backend/.env` và điền ít nhất:
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME=tiem_banh_may`
- `AI_DB_USER=ai_readonly` và `AI_DB_PASSWORD=CHANGE_ME_STRONG_PASSWORD_2026!` (đổi mật khẩu mạnh khi deploy thật)
- `JWT_SECRET` (tạo ngẫu nhiên >= 32 ký tự: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`)
- `PAYMENT_SANDBOX=true` (chỉ bật ở dev để dùng nút mô phỏng "Tôi đã chuyển khoản")
- `AI_API_KEY` (Google Gemini API key — nếu bỏ trống, chatbot vẫn hoạt động ổn định bằng chế độ phân tích trực tiếp từ DB)

### Bước 3: Chạy ứng dụng
```bash
# Trong thư mục backend/
npm start
# Mở trình duyệt: http://localhost:4000
```

Nếu chỉ muốn xem giao diện tĩnh bằng dữ liệu giả (không cần MySQL):
```bash
# Ở thư mục gốc
node server.js
# Mở: http://localhost:3000/?mock=1
```

---

## 4. Tài khoản demo (sau khi nạp `02_seed.sql`)

| Vai trò | Email | Mật khẩu | Trang mặc định | Quyền chính |
|---|---|---|---|---|
| Quản trị viên (`admin`) | `admin@bakery.vn` | `Admin@123` | `/admin` | Toàn quyền (12/12 quyền) |
| Quản lý cửa hàng (`manager`) | `quanly@bakery.vn` | `Staff@123` | `/admin` | Tổng quan, AI, Sản phẩm, Kho, Đơn, Khách, Marketing |
| Nhân viên bán hàng (`staff`) | `nhanvien@bakery.vn` | `Staff@123` | `/admin` | Tổng quan, Xem/Cập nhật đơn, Xem kho |
| Thợ làm bánh / Kho (`baker`) | `tho@bakery.vn` | `Staff@123` | `/admin/kho-hang` | Xem/Cập nhật đơn, Xem & Điều chỉnh tồn kho |
| Khách hàng (`customer`) | `khach@bakery.vn` | `Khach@123` | `/tai-khoan` | Mua sắm, thiết kế bánh, xem/huỷ đơn của mình |

*(Tài khoản `diem.vo@example.com` đang ở trạng thái `locked` để kiểm thử chặn đăng nhập.)*

---

## 5. Lệnh kiểm thử tự động

```bash
# 1. Frontend mock smoke tests (19 bài test) & DTO adapters (3 bài test) — chạy ở thư mục gốc
node tests/smoke.mjs
node --test tests/adapters.test.mjs

# 2. Backend integration, security, hardening & E2E tests — chạy trong thư mục backend/
#    (yêu cầu DB sạch chỉ nạp 01_schema -> 02_seed -> 03_views)
cd backend
npm test                    # api.test.js + security.test.js + hardening.test.js + e2e.flow.test.js
npm run test:e2e            # E2E riêng trên DB tạm tự tạo/tự xoá `tiem_banh_may_e2e`
npm run test:nguoi-d        # 15 test Thống kê, AI Khách/Admin (ai_readonly), Cài đặt
node --test tests/order.unit.test.js   # 22 unit test thuần logic đơn hàng & mã giảm giá
```

---

## 6. Chức năng chính

### Khách hàng
- **Trang chủ (`/`)**, **Danh mục & Tìm kiếm (`/banh-kem`)**, **Chi tiết bánh (`/san-pham/:slug`)**: tìm kiếm không dấu, lọc giá/dịp/hương vị/tồn kho, đánh giá, SEO JSON-LD + `/robots.txt` + `/sitemap.xml` động theo `SITE_URL`.
- **Xưởng thiết kế bánh theo yêu cầu (`/thiet-ke-banh`)**: chọn số tầng/kích thước, cốt bánh, kem, màu sắc, nhân, topping, chữ ghi, ảnh tham khảo, ngày giao (chặn ngày kín lịch theo `max_custom_cakes_per_day`); **giá luôn tính lại ở server từ bảng `custom_cake_options`**.
- **Giỏ hàng & Thanh toán (`/gio-hang`, `/thanh-toan`)**: mã giảm giá (`CHAOBAN10`, `MAY20K`, `FREESHIP`), 3 phương thức (`COD`, `Chuyển khoản`, `VietQR` kèm đếm ngược theo `expiresAt`, polling `/api/payments/:code/status`, nút sandbox khi dev bật `PAYMENT_SANDBOX=true`).
- **Đơn hàng (`/don-hang`)**: khách đăng nhập xem đơn của mình (`GET /orders/my`), huỷ đơn hoàn tồn; khách vãng lai tra cứu an toàn qua `POST /orders/lookup { orderCode, phone }` (che SĐT & địa chỉ).
- **Trợ lý AI Khách hàng**: tư vấn bánh theo ngân sách/dịp dựa trên dữ liệu DB thật.

### Quản trị (`/admin`)
- **Tổng quan (`/admin`)**: KPI, biểu đồ doanh thu ngày/tháng (Canvas thuần), tỷ lệ đơn, top bán chạy, cảnh báo hết/sắp hết hàng.
- **Sản phẩm, Kho hàng & Danh mục**: CRUD có upload ảnh multipart (`POST /api/admin/upload`), tồn kho theo kích thước, nhập/kiểm kê/hỏng huỷ không âm, nhật ký biến động tồn.
- **Đơn hàng & Khách hàng**: lọc/cập nhật trạng thái theo quy tắc chuyển trạng thái, xác nhận thanh toán riêng qua `POST /admin/orders/:id/confirm-payment`, in phiếu giao bánh, khoá/mở khách hàng.
- **Marketing & Cài đặt**: CRUD mã giảm giá, banner trang chủ (có validate + `audit_logs`), cấu hình cửa hàng & VietQR đồng bộ trực tiếp ra header/footer/checkout của khách.
- **Phân quyền RBAC & Nhân sự (`/admin/phan-quyen`, `/admin/doi-mat-khau`)**: 12 quyền + đồ thị phụ thuộc (`permission_dependencies`), mật khẩu tạm 12 ký tự hiện 1 lần, bắt buộc đổi mật khẩu lần đầu (`mustChangePassword`), chống tự khoá và bảo vệ Quản trị viên cuối cùng.
- **Nhật ký hoạt động (`/admin/nhat-ky`)** & **Trợ lý AI Admin (`/admin/tro-ly-ai`)**: AI chỉ truy vấn 9 view qua tài khoản chỉ đọc `ai_readonly` và lọc chặt theo quyền của người hỏi.

---

## 7. Cấu trúc thư mục

```
server.js                     Server tĩnh FE cổng 3000 (gợi ý ?mock=1 khi không chạy backend)
api-contract.md               Hợp đồng REST API chuẩn khớp code hiện tại
public/                       Giao diện tĩnh (HTML/CSS/JS thuần, Express phục vụ trực tiếp)
  admin/                      Trang quản trị (noindex)
  assets/css/                 tokens.css, base.css, components.css, customer.css, admin.css
  assets/js/                  config.js, services/ (adapter + _mock.js động), components/, pages/, utils/
backend/                      REST API Node.js/Express 4
  src/config/                 env.js, db.js (pool + aiPool), prodGuards.js
  src/middlewares/            auth.js, rbac.js, rateLimit.js, upload.js, errorHandler.js
  src/routes/                 auth, catalog, orders, payments, seo, admin/*, chat
  src/services/               Nghiệp vụ + transaction + AI + RBAC + audit
  tests/                      api.test.js, security.test.js, hardening.test.js, e2e.flow.test.js, nguoi_d.test.js
database/                     00_reset_dev.sql, 01_schema.sql, 02_seed.sql, 03_views.sql, 04_demo_history.sql, queries.sql
tests/                        smoke.mjs (mock FE), adapters.test.mjs (DTO adapters)
```

---

## 8. Bảo mật, Phân quyền & Lưu ý Production

- **Không tin dữ liệu giá/thanh toán từ client:** giá bánh thường & bánh thiết kế riêng, phí ship, mã giảm giá, tồn kho (`UPDATE ... SET stock = stock - ? WHERE id = ? AND stock >= ?` trong transaction) và trạng thái thanh toán đều do server tính và kiểm soát.
- **Xác nhận thanh toán an toàn & idempotent:** chỉ qua 3 đường hợp lệ (`admin confirm-payment`, `sandbox simulate` tắt hẳn ở production, `SePay webhook` xác thực HMAC-SHA256 trên raw body).
- **Bảo vệ khởi động production (`prodGuards.js`):** khi `NODE_ENV=production`, server tự động **từ chối khởi động** nếu `JWT_SECRET` yếu, `PAYMENT_SANDBOX=true`, `EXPOSE_RESET_CODE=true`, hoặc tài khoản nhân sự/admin vẫn dùng mật khẩu mẫu của seed (`Admin@123`, `Staff@123`). Thiếu `AI_DB_USER` ở production sẽ tắt Trợ lý AI Admin (`503 AI_READONLY_NOT_CONFIGURED`).
- **Lưu trữ ảnh upload trên production:** ảnh upload mặc định nằm ở `UPLOAD_DIR` (hoặc `public/uploads`) trên ổ đĩa cục bộ của máy chủ. Trên các host PaaS dùng ổ đĩa tạm (như Render Free), **ảnh tải lên sẽ mất khi deploy lại hoặc restart** — cần gắn Persistent Disk trỏ `UPLOAD_DIR` vào đó, hoặc dùng Cloudinary / S3 / R2.

Chi tiết từng phần xem thêm tại [`api-contract.md`](./api-contract.md), [`backend/README.md`](./backend/README.md) và [`database/README.md`](./database/README.md).
