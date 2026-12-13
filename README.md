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

- **Chế độ dữ liệu:** Frontend kết nối trực tiếp **Backend Express + MySQL** (`API_URL = "/api"`) chạy chung origin trên cổng `4000` (không còn dữ liệu mock cục bộ trong `public/`).

---

## 2. Yêu cầu môi trường

- **Node.js** >= 18 (khuyến nghị Node 20 LTS / 22 LTS).
- **MySQL 8.0** hoặc **MariaDB 10.4+** (Docker, MySQL cài trực tiếp hoặc XAMPP).
- Trình duyệt hiện đại (Chrome, Edge, Firefox, Safari).

---

## 3. Hướng dẫn cài đặt & chạy dự án

#### Bước 1: Clone mã nguồn và khởi động MySQL / MariaDB
```bash
git clone <url-repo>
cd TMDT_Web-lam-banh
```
Chọn **một trong 3 cách** bật MySQL/MariaDB trên cổng `3306`:
- **XAMPP (Windows):** mở **XAMPP Control Panel** → bấm **Start** ở dòng **MySQL** (mặc định `user=root`, mật khẩu trống).
- **Docker:**
  ```bash
  docker run --name tbm-mysql -e MYSQL_ROOT_PASSWORD=root -p 3306:3306 -d mysql:8.0
  ```
- **MySQL 8 cài trực tiếp:** đảm bảo dịch vụ `MySQL80` đang chạy.

#### Bước 2: Nạp cơ sở dữ liệu (đúng thứ tự `01 -> 02 -> 03 -> 04`)
Luôn dùng `--default-character-set=utf8mb4` để không bị lỗi tiếng Việt:

- **Windows PowerShell (MySQL đã có trong PATH):**
  ```powershell
  cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\01_schema.sql"
  cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\02_seed.sql"
  cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\03_views.sql"
  # Tuỳ chọn cho demo (300 đơn lịch sử 12 tháng để biểu đồ đẹp hơn; bộ test tự động yêu cầu chỉ nạp 01..03):
  cmd /c "mysql -u root -p --default-character-set=utf8mb4 < database\04_demo_history.sql"
  ```
- **Windows PowerShell dùng XAMPP (mật khẩu root trống):**
  ```powershell
  cmd /c "C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4 < database\01_schema.sql"
  cmd /c "C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4 < database\02_seed.sql"
  cmd /c "C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4 < database\03_views.sql"
  cmd /c "C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4 < database\04_demo_history.sql"
  ```
- **Docker (`tbm-mysql`) — Windows PowerShell (tự đọc `DB_PASSWORD` từ `backend\.env`, khuyến nghị):**
  ```powershell
  $pw = (Select-String -Path backend\.env -Pattern '^DB_PASSWORD=' | Select-Object -First 1).Line.Substring(12).Trim()
  foreach ($f in '00_reset_dev.sql','01_schema.sql','02_seed.sql','03_views.sql','04_demo_history.sql') {
    Write-Host "Dang nap $f..."
    cmd /c "docker exec -i -e MYSQL_PWD=$pw tbm-mysql mysql -uroot --default-character-set=utf8mb4 < database\$f"
  }
  ```
- **Docker (`tbm-mysql`) — Linux / macOS / Git Bash:**
  ```bash
  for f in 00_reset_dev.sql 01_schema.sql 02_seed.sql 03_views.sql 04_demo_history.sql; do
    docker exec -i tbm-mysql mysql -uroot -proot --default-character-set=utf8mb4 < "database/$f"
  done
  ```
- **Linux / macOS / Git Bash:**
  ```bash
  mysql -u root -p --default-character-set=utf8mb4 < database/01_schema.sql
  mysql -u root -p --default-character-set=utf8mb4 < database/02_seed.sql
  mysql -u root -p --default-character-set=utf8mb4 < database/03_views.sql
  mysql -u root -p --default-character-set=utf8mb4 < database/04_demo_history.sql
  ```
- **Muốn xoá sạch nạp lại từ đầu (dev):** chạy `database/00_reset_dev.sql` rồi nạp lại từ `01_schema.sql`.

> **Ghi chú về 2 script hỗ trợ có sẵn (`setup-mysql.ps1` ở gốc và `backend/setup-db.ps1`):** hai script này có phần chức năng trùng nhau (`setup-mysql.ps1` tải MySQL 8 portable rồi nạp `01..03`; `backend/setup-db.ps1` nạp `00_reset_dev -> 01..03` vào MySQL đã cài sẵn). Trên Windows PowerShell 5.1, ưu tiên dùng lệnh `cmd /c` ở trên để đảm bảo bảng mã UTF-8 chuẩn.

#### Bước 3: Cài thư viện & cấu hình `backend/.env`
```powershell
# Windows PowerShell
cd backend
npm install
Copy-Item .env.example .env
```
```bash
# Linux / macOS / Git Bash
cd backend
npm install
cp .env.example .env
```

Tạo chuỗi `JWT_SECRET` ngẫu nhiên an toàn (copy kết quả dán vào `backend/.env`):
```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Mở `backend/.env` và kiểm tra các biến chính:

| Biến | Giá trị mẫu (dev) | Ghi chú |
|---|---|---|
| `PORT` | `4000` | Cổng chạy chung cả Backend API lẫn Frontend |
| `SITE_URL` | `http://localhost:4000` | Dùng sinh `/robots.txt` và `/sitemap.xml` |
| `DB_HOST` / `DB_PORT` | `127.0.0.1` / `3306` | Địa chỉ MySQL/MariaDB |
| `DB_USER` / `DB_PASSWORD` | `root` / *(theo máy bạn)* | XAMPP thường để trống; Docker ví dụ trên là `root` |
| `DB_NAME` | `tiem_banh_may` | Tên CSDL đã nạp ở Bước 2 |
| `AI_DB_USER` / `AI_DB_PASSWORD` | `ai_readonly` / `CHANGE_ME_STRONG_PASSWORD_2026!` | Tài khoản chỉ đọc tạo bởi `03_views.sql` (đổi mật khẩu khi deploy) |
| `JWT_SECRET` | *(chuỗi 96 ký tự vừa sinh)* | Bắt buộc >= 32 ký tự |
| `PAYMENT_SANDBOX` | `true` | Bật nút mô phỏng "Tôi đã chuyển khoản" ở dev (`production` tự chặn) |
| `EXPIRE_SWEEP_SECONDS` | `60` | Chu kỳ quét tự huỷ đơn VietQR/chuyển khoản quá hạn `expires_at` và hoàn tồn (đặt `0` để tắt) |
| `AI_API_KEY` | *(tuỳ chọn)* | Khoá Google Gemini API; để trống chatbot vẫn chạy bằng phân tích DB thật |
| `AI_MODEL` / `AI_TIMEOUT_MS` | `gemini-3.5-flash` / `25000` | Model Gemini Flash hiện hành (tự đặt `thinkingLevel: minimal` để trả JSON nhanh) |

#### Bước 4: Khởi động server & mở trình duyệt
```bash
# Trong thư mục backend/
npm start          # Chạy bình thường
# Hoặc: npm run dev  (tự khởi động lại khi sửa code backend)
```
Khi thấy log `Tiệm Bánh Mây chạy tại http://localhost:4000`, kiểm tra nhanh:
- **Kiểm tra server sống:** `http://localhost:4000/health` → trả `{"ok": true, ...}`
- **Trang khách hàng:** `http://localhost:4000`
- **Trang quản trị:** `http://localhost:4000/admin`
- **SEO động:** `http://localhost:4000/robots.txt` và `http://localhost:4000/sitemap.xml`

---

### Xử lý nhanh các lỗi thường gặp khi chạy
- **`[CẤU HÌNH] Thiếu JWT_SECRET hoặc quá ngắn`:** chưa điền `JWT_SECRET` (>= 32 ký tự) trong `backend/.env`.
- **`[DB] Không kết nối được MySQL (ECONNREFUSED)`:** MySQL/XAMPP chưa bật, hoặc sai `DB_PORT` / `DB_PASSWORD` trong `backend/.env`.
- **Lỗi `Access denied for user 'ai_readonly'` khi hỏi AI Admin:** chưa nạp `database/03_views.sql` hoặc sai `AI_DB_PASSWORD` trong `backend/.env`.
- **Lỗi `EADDRINUSE: address already in use :::4000`:** cổng `4000` đang có tiến trình khác chạy — tắt terminal cũ hoặc đổi `PORT=4001` trong `backend/.env`.
- **Chữ tiếng Việt trong DB bị lỗi dấu (`Ã¡`, `Ä‘`):** đã nạp file SQL bằng `Get-Content | mysql` thay vì `cmd /c "mysql ... --default-character-set=utf8mb4 < ..."`; hãy chạy `00_reset_dev.sql` rồi nạp lại theo đúng Bước 2.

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
# 1. Frontend DTO adapters (3 bài test) — chạy ở thư mục gốc
node --test tests/adapters.test.mjs

# 2. Backend integration, security, hardening, E2E & unit tests (123 bài test) — chạy trong thư mục backend/
#    Bộ test tự cô lập hoàn toàn khỏi backend/.env và chặn gọi mạng ngoài (tests/_testEnv.js),
#    chỉ cần truyền TEST_DB_* trỏ tới DB sạch nạp 01_schema -> 02_seed -> 03_views.
cd backend
npm test                              # 83 test: api (48) + security (14) + hardening (16) + e2e (5)
npm run test:e2e                      # 5 kịch bản E2E HTTP trên DB tạm tự tạo/tự xoá `tiem_banh_may_e2e`
npm run test:nguoi-d                  # 18 test Thống kê, AI Khách/Admin (ai_readonly), Lịch sử chat, Cài đặt
node --test tests/order.unit.test.js  # 22 unit test thuần logic đơn hàng & mã giảm giá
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
server.js                     Server tĩnh FE cổng 3000 (chỉ kiểm tra HTML/CSS tĩnh; chạy thật qua backend/)
api-contract.md               Hợp đồng REST API chuẩn khớp code hiện tại
public/                       Giao diện tĩnh (HTML/CSS/JS thuần, Express phục vụ trực tiếp)
  admin/                      Trang quản trị (noindex)
  assets/css/                 tokens.css, base.css, components.css, customer.css, admin.css
  assets/js/                  config.js, services/ (gọi REST API + DTO adapters), components/, pages/, utils/
backend/                      REST API Node.js/Express 4
  src/config/                 env.js, db.js (pool + aiPool), prodGuards.js
  src/middlewares/            auth.js, rbac.js, rateLimit.js, upload.js, errorHandler.js
  src/routes/                 auth, catalog, orders, payments, seo, admin/*, chat
  src/services/               Nghiệp vụ + transaction + AI + RBAC + audit
  tests/                      api.test.js, security.test.js, hardening.test.js, e2e.flow.test.js, nguoi_d.test.js
database/                     00_reset_dev.sql, 01_schema.sql, 02_seed.sql, 03_views.sql, 04_demo_history.sql, queries.sql
tests/                        adapters.test.mjs (unit test DTO adapters cho FE)
```

---

## 8. Bảo mật, Phân quyền & Lưu ý Production

- **Không tin dữ liệu giá/thanh toán từ client:** giá bánh thường & bánh thiết kế riêng, phí ship, mã giảm giá, tồn kho (`UPDATE ... SET stock = stock - ? WHERE id = ? AND stock >= ?` trong transaction) và trạng thái thanh toán đều do server tính và kiểm soát.
- **Xác nhận thanh toán an toàn & idempotent:** chỉ qua 3 đường hợp lệ (`admin confirm-payment`, `sandbox simulate` tắt hẳn ở production, `SePay webhook` xác thực HMAC-SHA256 trên raw body).
- **Bảo vệ khởi động production (`prodGuards.js`):** khi `NODE_ENV=production`, server tự động **từ chối khởi động** nếu `JWT_SECRET` yếu, `PAYMENT_SANDBOX=true`, `EXPOSE_RESET_CODE=true`, hoặc tài khoản nhân sự/admin vẫn dùng mật khẩu mẫu của seed (`Admin@123`, `Staff@123`). Thiếu `AI_DB_USER` ở production sẽ tắt Trợ lý AI Admin (`503 AI_READONLY_NOT_CONFIGURED`).
- **Múi giờ Việt Nam (`+07:00`) nhất quán:** `backend/src/config/db.js` tự động đặt `timezone: '+07:00'` và chạy `SET time_zone = '+07:00'` trên mọi kết nối MySQL (cả `pool` lẫn `aiPool`), kết hợp `backend/src/utils/time.js` nên mọi hạn thanh toán `expires_at`, thời gian đặt trước, mã giảm giá, thống kê ngày/tháng và nhật ký đều chạy chính xác ngay cả trên Docker UTC hay máy chủ cloud nước ngoài.
- **Lưu trữ ảnh upload trên production:** ảnh upload mặc định nằm ở `UPLOAD_DIR` (hoặc `public/uploads`) trên ổ đĩa cục bộ của máy chủ. Trên các host PaaS dùng ổ đĩa tạm (như Render Free), **ảnh tải lên sẽ mất khi deploy lại hoặc restart** — cần gắn Persistent Disk trỏ `UPLOAD_DIR` vào đó, hoặc dùng Cloudinary / S3 / R2.

Chi tiết từng phần xem thêm tại [`api-contract.md`](./api-contract.md), [`backend/README.md`](./backend/README.md) và [`database/README.md`](./database/README.md).
