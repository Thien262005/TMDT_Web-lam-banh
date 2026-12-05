# Tiệm Bánh Mây – Frontend

Website thương mại điện tử bán bánh kem **Tiệm Bánh Mây** (đồ án môn Thương mại điện tử). Toàn bộ giao diện viết bằng **HTML + CSS + JavaScript thuần (ES Modules)**, không dùng framework, không cần npm hay bước build nào — dễ đọc, dễ giải thích khi bảo vệ đồ án. Frontend chạy hoàn chỉnh với dữ liệu giả (`mock` lưu trong `localStorage`) và sẵn sàng chuyển sang backend Node.js/Express chỉ bằng một dòng cấu hình.

## Cách chạy

Yêu cầu: Node.js 18 trở lên (chỉ dùng module có sẵn `http`, `fs`, `path` — không cài gói nào).

```bash
node server.js
# Mở trình duyệt: http://localhost:3000
```

## Tài khoản thử nghiệm (mock)

| Vai trò | Email | Mật khẩu | Trang đích |
|---|---|---|---|
| Quản trị (Admin) | `admin@bakery.vn` | `Admin@123` | `/admin` |
| Khách hàng | `khach@bakery.vn` | `Khach@123` | `/tai-khoan` |

Dữ liệu mock được khởi tạo vào `localStorage` của trình duyệt (các khoá `tbm_*`) để F5 không mất thay đổi. Muốn đặt lại dữ liệu ban đầu: vào **Admin > Cài đặt > Khôi phục dữ liệu mẫu**, hoặc xoá khoá `tbm_*` trong DevTools > Application > Local Storage.

## Chức năng đã hoàn thiện

### Khách hàng
- **Trang chủ (`/`)**: Hero kể chuyện, danh mục bento, bánh bán chạy, bánh mới, khối giới thiệu thiết kế bánh, ưu đãi & sao chép mã, đánh giá khách hàng, đăng ký bản tin.
- **Danh mục & tìm kiếm (`/banh-kem`, `/banh-kem/:slug`)**: Tìm kiếm không dấu, lọc theo danh mục, khoảng giá, dịp, hương vị, sắp xếp, phân trang; đồng bộ bộ lọc lên URL.
- **Chi tiết bánh (`/san-pham/:slug`)**: Gallery ảnh, chọn kích thước & hương vị (cập nhật giá tức thì), lời chúc trên bánh, thêm vào giỏ / mua ngay, xem & viết đánh giá, bánh liên quan, dữ liệu cấu trúc JSON-LD `Product`.
- **Thiết kế bánh theo yêu cầu (`/thiet-ke-banh`)**: Chọn số tầng/kích thước, cốt bánh, loại kem, màu sắc, nhân, topping, chữ ghi trên bánh, tải ảnh tham khảo, chọn ngày giờ nhận (chặn ngày quá khứ và kiểm tra thời gian đặt trước tối thiểu), xem trước trực tiếp & tính giá tự động, xem hộp thoại tóm tắt trước khi thêm vào giỏ.
- **Giỏ hàng (`/gio-hang`)**: Tăng/giảm/xoá món, hiển thị đầy đủ thông số bánh thiết kế riêng, áp mã giảm giá (`CHAOBAN10`, `MAY20K`, `FREESHIP`, `GIANGSINH25`).
- **Tài khoản (`/dang-nhap`, `/dang-ky`, `/quen-mat-khau`, `/tai-khoan`)**: Đăng nhập, đăng ký, quên mật khẩu mô phỏng, sửa hồ sơ, đổi mật khẩu, quản lý sổ địa chỉ.
- **Thanh toán (`/thanh-toan`, `/dat-hang-thanh-cong/:id`)**: 3 phương thức (VietQR mô phỏng từ `img.vietqr.io` kèm đếm ngược 15 phút và nút xác nhận giả lập, Chuyển khoản ngân hàng, COD).
- **Đơn hàng (`/don-hang`, `/don-hang/:id`)**: Lịch sử đơn, tra cứu theo mã đơn / SĐT, timeline trạng thái trực quan, huỷ đơn khi còn chờ xác nhận.
- **Trợ lý AI khách hàng**: Khung chat nổi trên mọi trang khách, gợi ý bánh theo ngân sách/dịp kèm thẻ sản phẩm và hiệu ứng đang gõ.

### Quản trị (`/admin` – có guard chặn tài khoản khách)
- **Layout & Tổng quan (`/admin`)**: Sidebar thu gọn được, topbar, breadcrumb, chế độ Sáng/Tối, thẻ KPI, biểu đồ doanh thu theo ngày/tháng (Canvas thuần), biểu đồ tỷ lệ trạng thái đơn, top bánh bán chạy, đơn gần đây.
- **Sản phẩm & Danh mục (`/admin/san-pham`, `/admin/danh-muc`)**: Tìm kiếm, lọc, phân trang, thêm/sửa có upload ảnh, bật/tắt hiển thị, xác nhận trước khi xoá.
- **Đơn hàng & Khách hàng (`/admin/don-hang`, `/admin/khach-hang`)**: Lọc đơn theo trạng thái/ngày, cập nhật trạng thái xử lý & thanh toán, in phiếu giao bánh (`window.print()`), xem chi tiết và khoá/mở tài khoản khách hàng.
- **Marketing & Cài đặt (`/admin/ma-giam-gia`, `/admin/banner`, `/admin/cai-dat`)**: CRUD mã giảm giá, banner trang chủ, thông tin cửa hàng, tài khoản ngân hàng VietQR, phí giao hàng, SEO mặc định.
- **Trợ lý AI Admin (`/admin/tro-ly-ai`)**: Hỏi đáp phân tích doanh thu, sản phẩm bán chạy, đơn chờ, khách hàng chi tiêu cao kèm bảng số liệu và biểu đồ nhỏ.

## Cấu trúc thư mục và lý do

```
server.js                   dev server dùng module có sẵn của Node, hỗ trợ URL sạch
public/                     thư mục tĩnh gốc – BE dùng express.static('public') là chạy ngay
  index.html ...            mỗi trang nằm trong một thư mục có index.html để URL đẹp (/gio-hang)
  404.html, robots.txt, sitemap.xml
  admin/                    các trang quản trị (đều gắn meta robots noindex)
  assets/
    css/                    tokens.css (CSS variables), base.css, components.css, customer.css, admin.css
    js/
      config.js             USE_MOCK, API_URL, thông tin cửa hàng
      services/             MỌI lời gọi dữ liệu; mỗi hàm có nhánh mock và nhánh fetch API thật
      mocks/                dữ liệu mẫu (14 bánh, 6 danh mục, 6 tài khoản, 15 đơn, 5 mã, 12 tháng) + db.js
      components/           HTML helpers dùng chung (layout, admin-layout, product-card, charts, chat-widget...)
      pages/customer/       mỗi trang khách một file JS
      pages/admin/          mỗi trang admin một file JS
      utils/                format VND/ngày/slug, validate form, escapeHtml chống XSS, nén ảnh
    images/                 ảnh sản phẩm + CREDITS.md
```

Lý do: tách bạch rõ tầng **Giao diện (`pages/`, `components/`)** với tầng **Dữ liệu (`services/`)**. Trang HTML/JS không đọc trực tiếp `localStorage` hay gọi `fetch` rải rác mà đều đi qua `services/`.

## Chuyển sang API thật (Backend Node.js/Express)

1. Mở `public/assets/js/config.js`, đổi `USE_MOCK = false` và chỉnh `API_URL` trỏ về địa chỉ backend (mặc định `http://localhost:4000/api`).
2. Backend cài đặt các endpoint JSON theo tài liệu `docs/api-contract.md` (thư mục `docs/` không nằm trong git, gửi riêng cho thành viên BE).
3. Khi chạy trên Express, thêm `app.use(express.static('public'))` và ánh xạ các đường dẫn động (`/banh-kem/*`, `/san-pham/*`, `/don-hang/*`, `/dat-hang-thanh-cong/*`, `/admin/don-hang/*`, `/admin/khach-hang/*`) về file `index.html` tương ứng giống `server.js`.

## Cơ sở dữ liệu (MySQL 8.0)

Thư mục [`database/`](./database/README.md) chứa toàn bộ thiết kế CSDL MySQL 8.0 chuẩn 3NF cho nhóm Backend:
- `database/01_schema.sql` — 29 bảng InnoDB `utf8mb4_unicode_ci` kèm khoá ngoại, phân quyền RBAC (`roles`, `permissions`, `role_permissions`), `CHECK`, tồn kho (`inventory_movements`) và chỉ mục.
- `database/02_seed.sql` — dữ liệu mẫu khớp Frontend (5 vai trò, 11 quyền, 9 tài khoản gồm 4 nội bộ + 5 khách có hash bcrypt, 6 danh mục, 14 bánh, tồn kho theo size, nhật ký kho, 38 tuỳ chọn thiết kế bánh, 16 đơn hàng, 5 mã giảm giá, 29 đánh giá, banner, cài đặt).
- `database/03_views.sql` — 7 view báo cáo (gồm `v_low_stock`, `v_custom_cake_load_daily`) và tài khoản chỉ đọc `ai_readonly` cho trợ lý AI Admin.
- `database/04_demo_history.sql` — (tuỳ chọn) 300 đơn hàng lịch sử 12 tháng cho biểu đồ và AI phân tích.
- `database/queries.sql` — bộ câu truy vấn mẫu dùng prepared statement (`?`) cho Backend Node.js.
- Xem hướng dẫn nạp file, sơ đồ ERD và từ điển dữ liệu đầy đủ tại [`database/README.md`](./database/README.md).

## Quy ước kỹ thuật

- Icon: chỉ dùng Google Material Symbols qua `<span class="material-symbols-outlined" aria-hidden="true">ten_icon</span>` (không dùng emoji hay SVG dán tay).
- Bảo mật XSS: mọi dữ liệu nhập vào đều đi qua `escapeHtml()` hoặc `.textContent`.
- Commit theo chuẩn Conventional Commits bằng tiếng Anh.
