# Tiệm Bánh Mây – Frontend

Website thương mại điện tử bán bánh kem (đồ án môn Thương mại điện tử). Frontend dùng **HTML + CSS + JavaScript thuần** (không framework, không npm, không bước build). Chạy được ngay bằng dữ liệu giả (mock); backend Node.js/Express sẽ nối sau.

## Cách chạy

Yêu cầu: Node.js 18 trở lên (chỉ để chạy server dev, không cài gói nào).

```bash
node server.js
# mở http://localhost:3000
```

## Tài khoản mock

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản trị | `admin@bakery.vn` | `Admin@123` |
| Khách hàng | `khach@bakery.vn` | `Khach@123` |

Dữ liệu mock lưu trong localStorage của trình duyệt (khoá `tbm_*`). Muốn đặt lại dữ liệu: mở DevTools > Application > Local Storage > xoá các khoá `tbm_*`.

## Cấu trúc thư mục và lý do

```
server.js                 server dev (module có sẵn của Node), hỗ trợ URL sạch
public/                   thư mục tĩnh gốc – BE có thể phục vụ trực tiếp bằng express.static
  index.html ...          mỗi trang là một thư mục có index.html để URL đẹp (/gio-hang)
  404.html, robots.txt, sitemap.xml
  admin/                  các trang quản trị
  assets/
    css/                  tokens (biến thiết kế), base, components, customer, admin
    js/
      config.js           USE_MOCK, API_URL, thông tin cửa hàng
      services/           MỌI lời gọi dữ liệu; mỗi hàm có nhánh mock và nhánh fetch API thật
      mocks/              dữ liệu mẫu + db giả lưu localStorage
      components/         hàm trả về HTML dùng chung (header, footer, thẻ sản phẩm, toast...)
      pages/customer/     mỗi trang khách một file JS
      pages/admin/        mỗi trang admin một file JS
      utils/              định dạng tiền/ngày, kiểm tra form, tiện ích DOM
    images/               ảnh sản phẩm + CREDITS.md
```

Lý do: tách theo trách nhiệm để dễ giải thích. Trang chỉ lo giao diện, `services/` lo dữ liệu, `mocks/` là "CSDL giả", `components/` tái sử dụng HTML.

## Chuyển sang API thật

1. Mở `public/assets/js/config.js`, đặt `USE_MOCK = false` và sửa `API_URL`.
2. BE làm các endpoint theo tài liệu API (`docs/api-contract.md`, thư mục `docs/` không nằm trong git, gửi riêng cho nhóm BE).
3. Không cần sửa trang hay component, vì chúng chỉ gọi hàm trong `services/`.
4. Khi dùng Express: `app.use(express.static('public'))` và trả đúng `index.html` cho các URL động (xem chú thích đầu `server.js`).

## Quy ước

- Icon chỉ dùng Google Material Symbols: `<span class="material-symbols-outlined" aria-hidden="true">shopping_cart</span>`.
- Dữ liệu người dùng nhập luôn escape (`escapeHtml`) hoặc gán bằng `textContent`.
- Commit theo Conventional Commits bằng tiếng Anh.
