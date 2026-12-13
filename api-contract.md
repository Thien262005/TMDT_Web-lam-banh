# API Contract (FE cần BE Node.js/Express cung cấp)

Base URL: `API_URL` trong `public/assets/js/config.js` (mặc định `/api` cùng origin với Express ở cổng `4000`). JSON UTF-8. Xác thực: header `Authorization: Bearer <token>`.
Lỗi thống nhất: `{ "code": "STRING_CODE", "message": "Thông báo tiếng Việt" }` kèm HTTP status.

_Cập nhật khớp toàn bộ code hiện tại: danh mục, sản phẩm, upload multipart, thiết kế bánh (tính giá server), tồn kho, đơn hàng, 3 đường xác nhận thanh toán, tra cứu khách vãng lai che PII, RBAC 12 quyền + phụ thuộc quyền, mật khẩu tạm, nhật ký hoạt động, SEO động (`/robots.txt`, `/sitemap.xml`), `/health`, và AI phân quyền qua `ai_readonly`._

## Danh mục & sản phẩm (công khai)

### GET /categories
200:
```json
[{ "id": "c1", "slug": "banh-sinh-nhat", "name": "Bánh sinh nhật", "description": "...", "image": "/assets/images/banh-kem-dau-tay.jpg", "isActive": true }]
```

### GET /filters
200:
```json
{
  "occasions": [{ "slug": "sinh-nhat", "name": "Sinh nhật" }],
  "flavors": [{ "slug": "dau-tay", "name": "Dâu tây" }]
}
```

### GET /products
Query: `q`, `category` (slug), `occasion`, `flavor`, `minPrice`, `maxPrice`, `inStockOnly` (`1|0`), `sort` (`popular|newest|price-asc|price-desc|rating`), `page`=1, `pageSize`=12, `featured` (`bestseller|new`).
200:
```json
{
  "items": [{
    "id": "p1", "slug": "banh-kem-dau-tay-tuoi", "name": "Bánh kem dâu tây tươi", "categorySlug": "banh-sinh-nhat",
    "occasions": ["sinh-nhat"], "flavor": "dau-tay", "price": 420000, "originalPrice": 480000,
    "image": "/assets/images/banh-kem-dau-tay.jpg", "gallery": ["/assets/images/banh-kem-dau-tay.jpg"],
    "shortDescription": "...", "description": "...",
    "sizes": [{ "id": "s16", "label": "16 cm (4–6 người)", "priceDelta": 0, "stock": 14 }],
    "flavorOptions": [{ "id": "dau-tay", "label": "Dâu tây" }],
    "trackStock": true, "lowStockThreshold": 5,
    "rating": 4.9, "reviewCount": 128, "sold": 640, "isNew": false, "isBestseller": true, "isActive": true, "createdAt": "2026-02-10"
  }],
  "total": 14, "page": 1, "pageSize": 12, "totalPages": 2
}
```

### GET /products/:slug
200: một object sản phẩm như trên. 404: `{ "code": "PRODUCT_NOT_FOUND", "message": "Không tìm thấy sản phẩm." }`

### GET /products/:slug/related
Query: `limit`=4. 200: mảng sản phẩm cùng danh mục.

### GET /products/:id/reviews
200: `[{ "id": "r1", "productId": "p1", "author": "Nguyễn Thu Hà", "rating": 5, "comment": "...", "createdAt": "2026-11-18" }]`

### POST /products/:id/reviews
Body: `{ "author": "...", "rating": 5, "comment": "..." }`
201: object đánh giá vừa tạo.

## Thiết kế bánh theo yêu cầu

### GET /custom-cake/options
200: `{ "sizes": [...], "sponges": [...], "creams": [...], "colors": [...], "fillings": [...], "toppings": [...], "timeSlots": [...] }`

## Xác thực

### POST /auth/login
Body: `{ "email": "khach@bakery.vn", "password": "Khach@123" }`
200: `{ "user": { "id": "u2", "role": "customer", "fullName": "...", "email": "...", "phone": "...", "isLocked": false, "mustChangePassword": false, "isStaff": false, "permissions": [], "addresses": [] }, "token": "jwt..." }`
Lỗi: 401 `INVALID_CREDENTIALS`, 403 `ACCOUNT_LOCKED`.
*(Ghi chú: nhân sự mới tạo hoặc vừa đặt lại mật khẩu trả `mustChangePassword: true`; Frontend bắt buộc chuyển hướng sang `/admin/doi-mat-khau` cho đến khi đổi xong.)*

### GET /auth/me (cần token)
200: object `user`. 401 `UNAUTHORIZED`.

### POST /auth/logout (cần token)
204.

### POST /auth/register
Body: `{ "fullName": "...", "email": "...", "phone": "0912345678", "password": "..." }`
201: `{ "user": {...}, "token": "jwt..." }`. Lỗi: 409 `EMAIL_EXISTS`.

### POST /auth/forgot-password
Body: `{ "email": "..." }`. 200: `{ "ok": true }`. Lỗi: 404 `USER_NOT_FOUND`.

### POST /auth/reset-password
Body: `{ "email": "...", "code": "246810", "newPassword": "..." }`. 200: `{ "ok": true }`.

### PATCH /auth/me (cần token)
Body: `{ "fullName": "...", "phone": "..." }`. 200: object `user`.

### POST /auth/change-password (cần token)
Body: `{ "currentPassword": "...", "newPassword": "..." }`. 200: `{ "ok": true, "user": { ..., "mustChangePassword": false } }`.
Lỗi: `400 WEAK_PASSWORD` (dưới 8 ký tự hoặc thiếu chữ/số), `400 SAME_PASSWORD`, `400 WRONG_PASSWORD`.

### PUT /auth/addresses (cần token)
Body: `{ "addresses": [...] }`. 200: object `user`.

## Đơn hàng

### POST /orders
Body: `{ "items": [...], "couponCode": null, "paymentMethod": "cod|bank|vietqr", "customer": {...}, "shippingAddress": "...", "note": "...", "deliveryDate": "2026-12-05", "deliverySlot": "10:00 – 12:00" }`
- Server tự tính `subtotal`, `shippingFee`, `discount`, `total` từ CSDL và cài đặt.
- Với mục `itemType = "custom"` (bánh thiết kế riêng): server **không nhận** `unitPrice` từ client. Client gửi `customOptions: { sizeId, spongeId, creamId, colorId, fillingId, toppingIds, inscription, notes, referenceImage, deliveryDate, deliverySlot }` kèm `quantity`. Server tra bảng `custom_cake_options` (`is_active = 1`), bắt buộc mỗi nhóm bắt buộc có đúng 1 mã hợp lệ, tính `unitPrice = tổng price_delta`, lưu snapshot JSON vào `order_items.custom_options_json`, kiểm tra thời gian đặt trước tối thiểu (`minLeadHours`) và giới hạn số bánh mỗi ngày (`max_custom_cakes_per_day`) ngay trong transaction tạo đơn.
- Server **bỏ qua** mọi trường `paymentStatus`, `paid`, `paidAt`, `paidAmount` từ client; luôn khởi tạo `paymentStatus = "unpaid"` và tạo bản ghi `payments` với `referenceCode` duy nhất (`TBM DH...`), `amount` từ server và thời hạn `expiresAt` (`15` phút cho `vietqr`, `24` giờ cho `bank`, `null` cho `cod`).
201: object `order` kèm `payment` (đã trừ tồn kho nguyên tử cho các mục `trackStock = true` và ghi nhật ký `sale`).
Lỗi:
- `400 INVALID_CUSTOM_OPTION`: mã tuỳ chọn bánh thiết kế không tồn tại, đã tắt (`is_active = 0`), thiếu nhóm bắt buộc, trùng topping hoặc dư khoá lạ.
- `400 LEAD_TIME_TOO_SHORT`: ngày/khung giờ giao sớm hơn thời gian đặt trước tối thiểu (`minLeadHours`) của mẫu bánh.
- `409 OUT_OF_STOCK`: `{ "code": "OUT_OF_STOCK", "message": "Không đủ tồn kho...", "details": { "shortages": [{ "productId": "p7", "productName": "...", "sizeId": "s16", "sizeLabel": "16 cm", "requested": 5, "available": 3 }] } }` (tuyệt đối không trừ nửa chừng).
- `409 DAILY_CAPACITY_FULL`: `{ "code": "DAILY_CAPACITY_FULL", "message": "Ngày ... đã kín lịch bánh làm theo đơn...", "details": { "deliveryDate": "2026-12-10", "current": 10, "requested": 1, "limit": 10 } }`.

### GET /payments/:code/status (công khai, rate-limit theo IP)
Kiểm tra trạng thái thanh toán theo mã tham chiếu khó đoán (`referenceCode`, dạng `TBM DH260017 A1B2C3` — từ chối mã đơn tuần tự `DH...`). Nếu đơn chuyển khoản/VietQR quá `expires_at` và chưa thanh toán, server tự huỷ đơn, chuyển `payments.status = expired` và hoàn tồn kho ngay lập tức.
200: `{ "orderCode": "DH260017", "status": "pending|paid|expired|failed", "amount": 68000, "expiresAt": "2026-12-13 18:15:00" }` (tuyệt đối không trả thông tin khách hàng).
Lỗi: `404 PAYMENT_NOT_FOUND`, `429 TOO_MANY_REQUESTS`.

### POST /payments/:code/cancel (công khai, rate-limit theo IP, idempotent)
Cho phép cả khách vãng lai lẫn khách đăng nhập huỷ đúng đơn chuyển khoản/VietQR chưa thanh toán bằng mã tham chiếu khó đoán (`referenceCode`, từ chối mã đơn tuần tự `DH...`). Chạy trong transaction với khoá dòng `FOR UPDATE`, hoàn tồn kho đúng 1 lần (`inventory_movements` `cancel_restore`) và ghi `audit_logs` (`order.cancel`).
Body: `{ "reason": "Khách đóng cửa sổ thanh toán trước khi chuyển khoản" }` (tuỳ chọn).
200: `{ "ok": true, "alreadyCancelled": false, "orderCode": "DH260017", "status": "cancelled" }` (gọi lặp trả `alreadyCancelled: true`, không hoàn tồn thêm).
Lỗi: `404 PAYMENT_NOT_FOUND` (mã sai / mã đơn tuần tự), `400 ALREADY_PAID` (đơn đã thanh toán), `400 CANNOT_CANCEL`, `429 TOO_MANY_REQUESTS`.

### POST /payments/:code/simulate (chỉ bật khi `PAYMENT_SANDBOX=true`, production luôn trả 404)
Mô phỏng xác nhận "Tôi đã chuyển khoản" trong môi trường dev.
Body: `{ "amount": 68000, "referenceCode": "TBM DH260017" }`.
Kiểm tra đúng mã/nội dung, đúng số tiền, chưa hết hạn (`expires_at`), đơn chưa huỷ; gọi lặp trả `200` idempotent (`alreadyPaid: true`).
Lỗi: `404 NOT_FOUND` (khi tắt sandbox / production), `404 PAYMENT_NOT_FOUND`, `400 AMOUNT_MISMATCH`, `400 INVALID_REFERENCE`, `400 PAYMENT_EXPIRED`, `400 ORDER_CANCELLED`.

### POST /webhooks/sepay (KHÔNG JWT — xác thực HMAC-SHA256 trên raw body)
Header bắt buộc: `X-SePay-Signature: sha256=<hex_hmac>` và `X-SePay-Timestamp: <unix_seconds>`, ký `HMAC-SHA256("${timestamp}.${rawBody}", SEPAY_WEBHOOK_SECRET)`.
Body: payload giao dịch từ SePay (`id`, `code`, `content`, `transferType`, `transferAmount`, `gateway`, `referenceCode`).
200: `{ "success": true }` (kể cả khi giao dịch trùng `id` hoặc đơn đã thanh toán trước đó).
Lỗi: `503 WEBHOOK_NOT_CONFIGURED` (khi chưa đặt `SEPAY_WEBHOOK_SECRET`), `401 INVALID_SIGNATURE`, `400 AMOUNT_MISMATCH`, `400 PAYMENT_EXPIRED`, `404 PAYMENT_NOT_FOUND`.

### GET /orders/:id (bắt buộc token)
Khách hàng chỉ xem được đơn của chính mình; nhân sự cần quyền `orders.view`. Người không đủ quyền hoặc đơn không tồn tại đều nhận `404 ORDER_NOT_FOUND` (không tiết lộ sự tồn tại đơn hàng).
200: chi tiết đơn hàng kèm `timeline` (không trả `changedBy` nội bộ cho khách). 401: `UNAUTHORIZED`. 404: `ORDER_NOT_FOUND`.

### GET /orders/my (bắt buộc token)
Chỉ trả mảng đơn hàng của chính user trong token (`req.user.id`); **không nhận** tham số `phone` hay `email`. 401: `UNAUTHORIZED`.

### POST /orders/lookup (tra cứu khách vãng lai, rate-limit chặt theo IP)
Body: `{ "orderCode": "DH260012", "phone": "0912345678" }` (bắt buộc khớp đồng thời cả mã đơn và số điện thoại).
200: dữ liệu tối thiểu gồm `orderCode`, `status`, `items`, `subtotal`, `shippingFee`, `discount`, `total`, `paymentMethod`, `paymentStatus`, `deliveryDate`, `deliverySlot`, `phoneMasked` (`0912***678`), `shippingArea` (chỉ quận/thành phố), `createdAt`, `timeline` (chỉ `status`, `at`). Không trả email, địa chỉ chi tiết, ghi chú nội bộ, ID nội bộ hay thông tin thanh toán nhạy cảm.
Lỗi: `404 ORDER_NOT_FOUND` (thông báo chung chung khi sai mã hoặc sai SĐT), `429 TOO_MANY_REQUESTS`.

### POST /orders/:id/cancel
Body: `{ "reason": "..." }`. 200: object `order` đã đổi sang `cancelled`. Lỗi: 400 `CANNOT_CANCEL`.

## Trợ lý AI & Lịch sử phiên chat (mã phiên khó đoán `cs_<44 ký tự>`, giới hạn 60 tin/phiên, rate-limit)

### POST /chat/customer (công khai hoặc JWT, `chatLimiter`)
Body: `{ "message": "Gợi ý bánh sinh nhật dưới 500k", "history": [...], "sessionId": "cs_..." }` (`message` tối đa 500 ký tự).
200: `{ "sessionId": "cs_...", "reply": "...", "products": [...], "actions": [{ "label": "...", "href": "..." }], "usedAi": true, "aiStatus": "ok" }`
Lỗi: `400 VALIDATION_ERROR`, `400 CHAT_SESSION_LIMIT` (vượt 60 tin/phiên), `404 CHAT_SESSION_NOT_FOUND` (mã phiên sai/thuộc người khác), `429 TOO_MANY_REQUESTS`.

### GET /chat/customer/sessions (bắt buộc token, `chatLimiter`)
Trả danh sách phiên chat gần nhất của chính người dùng đang đăng nhập (`user_id = req.user.id`, `scope = 'customer'`). Khách vãng lai gọi bị `401`.
200: `{ "items": [{ "id": "cs_...", "scope": "customer", "title": "...", "lastMessage": "...", "messageCount": 4, "createdAt": "...", "updatedAt": "..." }] }`.

### GET /chat/customer/sessions/:id (`optionalAuth`, `chatLimiter`)
Đọc chi tiết tin nhắn trong phiên (kèm `products` và `actions`). Phiên gắn `user_id` chỉ đúng chủ sở hữu đọc được; phiên khách vãng lai chỉ đọc được khi truyền đúng mã phiên khó đoán; mọi truy cập trái phép trả `404 CHAT_SESSION_NOT_FOUND`.

### DELETE /chat/customer/sessions/:id (bắt buộc token, `chatLimiter`)
Xoá phiên chat của chính chủ sở hữu (cascade `chat_messages`). Phiên của người khác hoặc mã sai trả `404`.

## Quản trị (cần token nhân sự `is_staff = 1` + quyền tương ứng)

### GET /admin/stats
Query: `range` (`7d|30d|90d|12m`), `groupBy` (`day|month`).
200: `{ "kpis": { "revenue": 0, "orderCount": 0, "newCustomers": 0, "pendingCount": 0 }, "chart": { "labels": [], "values": [] }, "statusCounts": {...}, "topProducts": [...], "recentOrders": [...] }`

### GET /admin/products | POST /admin/products | PUT /admin/products/:id | PATCH /admin/products/:id/toggle | DELETE /admin/products/:id
CRUD sản phẩm và bật/tắt `isActive`. Lỗi: 409 `DUPLICATE_SLUG`.

### GET /admin/categories | POST /admin/categories | PUT /admin/categories/:id | PATCH /admin/categories/:id/toggle | DELETE /admin/categories/:id
CRUD danh mục. Lỗi: 400 `CATEGORY_IN_USE` nếu còn sản phẩm thuộc danh mục.

### GET /admin/orders | PATCH /admin/orders/:id | POST /admin/orders/:id/confirm-payment
- `GET /admin/orders` (`orders.view` hoặc `orders.update`): lọc đơn (`q`, `status`, `dateFrom`, `dateTo`, `page`).
- `PATCH /admin/orders/:id` (`orders.update`): cập nhật `{ "status": "...", "note": "..." }` (không cho đổi thẳng `paymentStatus: "paid"` — trả `400 USE_CONFIRM_PAYMENT_ENDPOINT`).
- `POST /admin/orders/:id/confirm-payment` (bắt buộc đủ `orders.view` VÀ `orders.update`): body `{ "amount": 68000, "referenceCode": "TBM DH260017", "note": "..." }`. Xác nhận trong transaction, kiểm tra đúng mã + đúng số tiền + chưa hết hạn, idempotent và ghi `audit_logs` (`payment.confirm`).

### GET /admin/customers | GET /admin/customers/:id | PATCH /admin/customers/:id/toggle-lock
Quản lý khách hàng và khoá/mở tài khoản.

### GET /admin/coupons | POST /admin/coupons | PUT /admin/coupons/:id | PATCH /admin/coupons/:id/toggle | DELETE /admin/coupons/:id
CRUD mã giảm giá (quyền `marketing.manage`, ghi `audit_logs`). Trường lượt đã dùng trả nhất quán là `usedCount` (số nguyên). Validate: `code` (3–32 ký tự `A-Z0-9_-`), `type` (`percent|fixed|shipping`), `value` (`percent` 1..100, `fixed` > 0), `minOrder >= 0`, `usageLimit >= 1` hoặc `null`, `startsAt <= expiresAt` (`YYYY-MM-DD`). Lỗi: 400 `VALIDATION_ERROR`, 404 `COUPON_NOT_FOUND`, 409 `DUPLICATE_COUPON`.

### GET /admin/banners | POST /admin/banners | PUT /admin/banners/:id | PATCH /admin/banners/:id/toggle | DELETE /admin/banners/:id
CRUD banner trang chủ (quyền `marketing.manage`, ghi `audit_logs`). Validate `title` (2–140 ký tự), `link` (đường dẫn nội bộ `/` hoặc `http(s)://`), `image` xử lý qua `resolveImageInput`. Lỗi: 400 `VALIDATION_ERROR` / `INVALID_IMAGE`, 413 `FILE_TOO_LARGE`.

### GET /admin/settings | PUT /admin/settings
Đọc và cập nhật thông tin cửa hàng, ngân hàng VietQR, phí giao hàng, `maxCustomCakesPerDay`, `showOutOfStock`, SEO mặc định.

### GET /admin/inventory
Query: `q`, `status` (`all|out_of_stock|low_stock|in_stock`), `sort` (`stock-asc|stock-desc|name-asc`).
200:
```json
{
  "items": [{ "productId": "p9", "productName": "Croissant bơ Pháp", "slug": "croissant-bo-phap", "image": "...", "sizeId": "one", "sizeLabel": "1 cái", "price": 38000, "stock": 24, "threshold": 5, "status": "in_stock" }],
  "summary": { "totalSkus": 15, "outOfStock": 3, "lowStock": 5, "inStock": 7, "alertCount": 8 }
}
```

### POST /admin/inventory/adjust
Body: `{ "productId": "p9", "sizeId": "one", "delta": 10, "reason": "import|audit|damaged", "note": "Mẻ nướng sáng" }`
200: `{ "product": {...}, "size": {...}, "log": {...} }`.
Lỗi: `400 INVALID_DELTA`, `400 REASON_REQUIRED`, `400 NEGATIVE_STOCK`, `400 NOT_TRACKED`.

### GET /admin/inventory/logs
Query: `productId`, `reason` (`all|import|audit|damaged|sale|cancel_return`), `dateFrom`, `dateTo`, `page`=1, `pageSize`=10.
200: `{ "items": [{ "id": "inv_1", "createdAt": "...", "productId": "p9", "productName": "...", "sizeId": "one", "sizeLabel": "1 cái", "delta": 10, "stockAfter": 34, "reason": "import", "note": "...", "orderId": null, "actor": "..." }], "total": 9, "page": 1, "pageSize": 10, "totalPages": 1 }`.

### POST /inventory/check-cart (công khai)
Body: `{ "items": [{ "productId": "p7", "sizeId": "s16", "sizeLabel": "16 cm", "quantity": 5 }] }`
200: `{ "ok": false, "shortages": [{ "productId": "p7", "productName": "Cheesecake chanh dây", "sizeId": "s16", "sizeLabel": "16 cm", "requested": 5, "available": 3 }] }`.

### GET /inventory/custom-capacity (công khai)
Query: `date` (tuỳ chọn, `YYYY-MM-DD`).
- Có `date`: `{ "date": "2026-12-10", "count": 4, "limit": 10, "remaining": 6, "isFull": false }`.
- Không truyền `date`: `{ "limit": 10, "byDate": { "2026-12-10": { "date": "2026-12-10", "count": 4, "limit": 10, "remaining": 6, "isFull": false } } }`.

### Phân quyền & Vai trò (cần quyền `roles.manage`)
- `GET /admin/roles`: danh sách vai trò nội bộ kèm `permissions[]` và `userCount`.
- `POST /admin/roles` | `PUT /admin/roles/:code`: tạo / cập nhật vai trò (`{ "code", "name", "description", "badge", "permissions": [...] }`). Lỗi: `409 DUPLICATE_ROLE`, `400 EMPTY_PERMISSIONS`, `400 INVALID_PERMISSION_DEPENDENCY` (kèm `details.violations`), `400 SYSTEM_ROLE`.
- `PATCH /admin/roles/:code/permissions`: bật/tắt 1 quyền trên ma trận (`{ "permKey": "orders.update" }`) — tự động bật quyền cha / bỏ quyền con theo `permission_dependencies`, trả về `{ "role", "addedParents": [...], "removedChildren": [...] }`.
- `DELETE /admin/roles/:code`: xoá vai trò. Lỗi: `400 SYSTEM_ROLE`, `400 ROLE_IN_USE`.
- `GET /admin/staff`: danh sách nhân sự nội bộ (`q`, `role`, `status`).
- `POST /admin/staff`: tạo nhân sự mới (`{ "fullName", "email", "phone", "password", "role" }`) — tự gán `mustChangePassword = true`. Lỗi: `400 WEAK_PASSWORD`, `409 EMAIL_EXISTS`.
- `POST /admin/staff/:id/reset-password`: đặt lại mật khẩu tạm mới (12 ký tự nếu bỏ trống `password`), tự gán `mustChangePassword = true`, trả `{ "user", "temporaryPassword" }` một lần duy nhất. Lỗi: `400 CANNOT_RESET_SELF`, `400 WEAK_PASSWORD`, `404 USER_NOT_FOUND`.
- `PATCH /admin/staff/:id/role`: đổi vai trò (`{ "role": "manager" }`). Lỗi: `400 CANNOT_CHANGE_SELF`, `400 LAST_ADMIN`.
- `PATCH /admin/staff/:id/toggle-lock`: khoá/mở tài khoản nhân sự. Lỗi: `400 CANNOT_LOCK_SELF`, `400 LAST_ADMIN`.

### Nhật ký hoạt động (cần quyền `audit.view`)
- `GET /admin/audit-logs`: Query `actorId`, `action`, `dateFrom`, `dateTo`, `page`=1, `pageSize`=12.
  200: `{ "items": [{ "id": "aud_1", "createdAt": "...", "userId": "u1", "actorName": "...", "actorRole": "admin", "action": "role.permission_toggle", "targetType": "role", "targetId": "staff", "targetLabel": "...", "detail": {...}, "result": "success|failed", "ip": "..." }], "total": 24, "page": 1, "pageSize": 12, "totalPages": 2, "actors": [{ "id": "u1", "name": "..." }] }`.
  *(Quy tắc bảo mật: `detail` phải lọc bỏ mọi trường liên quan tới `password`, `token`, `secret`, `hash`, `otp`.)*

### POST /chat/admin (cần quyền `ai.use`, `chatLimiter`)
Body: `{ "question": "Doanh thu tuần này?", "history": [...], "sessionId": "cs_..." }` (chấp nhận cả `message`, tối đa 500 ký tự).
200: `{ "sessionId": "cs_...", "reply": "...", "intent": "...", "chart": { "title": "...", "labels": [], "values": [] }, "table": { "headers": [], "rows": [[]] }, "relatedData": {...}, "denied": false, "usedAi": false, "aiStatus": "ok|AI_NOT_CONFIGURED|AI_QUOTA_EXCEEDED|AI_TIMEOUT|AI_PROVIDER_ERROR", "aiNotice": "..." }`
Lỗi: `403 FORBIDDEN` (thiếu `ai.use`), `400 CHAT_SESSION_LIMIT`, `404 CHAT_SESSION_NOT_FOUND`, `503 AI_READONLY_NOT_CONFIGURED` (ở `NODE_ENV=production` nếu chưa cấu hình `AI_DB_USER`).

### GET /chat/admin/sessions | GET /chat/admin/sessions/:id | DELETE /chat/admin/sessions/:id (cần quyền `ai.use`, `chatLimiter`)
Liệt kê, mở lại (kèm đầy đủ `table` và `chart` đã lưu trong `metadata_json`) và xoá phiên chat phân tích của chính nhân sự đang đăng nhập (`user_id = req.user.id`, `scope = 'admin'`). Nhân sự khác (dù có `ai.use`) gọi tới phiên không phải của mình đều nhận `404 CHAT_SESSION_NOT_FOUND`.
**Quy tắc bảo mật Backend cho AI Admin:**
- Phải kiểm tra quyền `ai.use` trước tiên (thiếu -> `403 FORBIDDEN`).
- Chỉ bật công cụ / truy vấn ứng với quyền người dùng sở hữu (`dashboard.view` -> `v_revenue_*`; `inventory.view` -> `v_low_stock`, `v_product_stock`; `orders.view` -> `v_order_status_counts`, `v_custom_cake_load_daily`; `customers.manage` -> `v_customer_summary`; `marketing.manage` -> `v_coupon_performance`). Thiếu quyền -> trả `{ "reply": "Vai trò của bạn chưa có quyền xem thông tin này...", "denied": true }` và tuyệt đối không gửi số liệu cho mô hình AI.
- Mọi truy vấn phân tích của AI phải chạy qua kết nối MySQL chỉ đọc `ai_readonly` (`aiPool`), không fallback về pool ghi ở production.

## Hệ thống & SEO động (ngoài tiền tố `/api`)
- `GET /health` (và `GET /api/health`): trả `200 { "ok": true, "env": "...", "time": "..." }` phục vụ health-check khi deploy.
- `GET /robots.txt`: sinh động từ `SITE_URL`, chặn `/admin`, `/api`, `/tai-khoan`, `/gio-hang`, `/thanh-toan`, `/dat-hang-thanh-cong`, `/don-hang`, `/dang-nhap`, `/dang-ky`, `/quen-mat-khau`.
- `GET /sitemap.xml`: sinh XML động từ `SITE_URL` + danh mục & sản phẩm `is_active = 1` trong DB.

## Cài đặt, ưu đãi & bản tin

### GET /settings/public
Trả về thông tin công khai của cửa hàng (`shopName`, `phone`, `email`, `address`, `openingHours`, `shipping`, `bank` gồm `bankId`/`bankName`/`bankBin`/`accountNo`/`accountName`/`qrTemplate`/`transferPrefix`, `maxCustomCakesPerDay`, `showOutOfStock`, `paymentSandbox`, `seo`). Tuyệt đối không lộ khoá bí mật hay ghi chú nội bộ.
200: `{ "shopName": "Tiệm Bánh Mây", "phone": "...", "email": "...", "address": "...", "openingHours": [{ "day": "...", "hours": "07:00 – 21:00" }], "shipping": { "baseFee": 30000, "freeFrom": 500000, "minLeadHours": 4 }, "maxCustomCakesPerDay": 10, "showOutOfStock": true, "seo": { "title": "...", "description": "..." } }`

### GET /banners
200: `[{ "id": "b1", "title": "...", "subtitle": "...", "image": "...", "link": "/banh-kem", "order": 1 }]`

### GET /testimonials
200: `[{ "id": "t1", "name": "...", "text": "...", "rating": 5, "product": "..." }]`

### GET /coupons/public
200: `[{ "id": "cp1", "code": "CHAOBAN10", "description": "...", "type": "percent", "value": 10, "maxDiscount": 60000, "minOrder": 200000, "startsAt": "2026-01-01", "expiresAt": "2027-12-31" }]`

### POST /coupons/validate
Body: `{ "code": "CHAOBAN10", "subtotal": 420000 }`
200: object coupon. Lỗi: 400 `EMPTY_COUPON`, `COUPON_EXPIRED`, `COUPON_LIMIT`, `COUPON_MIN_ORDER`; 404 `COUPON_NOT_FOUND`.

### POST /newsletter
Body: `{ "email": "ten@gmail.com" }`
200: `{ "ok": true }`

---

## Phân quyền cho backend

Mọi kiểm tra ẩn nút/route trên Frontend chỉ phục vụ trải nghiệm người dùng. Backend Node.js/Express **bắt buộc** thực thi kiểm tra quyền ở tầng middleware cho mọi route `/api/admin/*` và `/api/chat/admin`.

### 1. Danh sách 12 `permission_key` & ràng buộc phụ thuộc

| `permission_key` | Nhóm | Quyền cha bắt buộc (`permission_dependencies`) | Endpoint áp dụng |
|---|---|---|---|
| `dashboard.view` | Tổng quan & Phân tích | — | `GET /admin/stats` |
| `ai.use` | Tổng quan & Phân tích | `dashboard.view` | `POST /chat/admin` (cùng lọc chủ đề theo từng quyền) |
| `products.manage` | Sản phẩm & Kho hàng | — | `GET/POST/PUT/PATCH/DELETE /admin/products*`, `/admin/categories*` |
| `inventory.view` | Sản phẩm & Kho hàng | — | `GET /admin/inventory`, `GET /admin/inventory/logs`, `GET /admin/products` (chỉ đọc) |
| `inventory.adjust` | Sản phẩm & Kho hàng | `inventory.view` | `POST /admin/inventory/adjust` |
| `orders.view` | Đơn hàng & Khách hàng | — | `GET /admin/orders`, `GET /orders/:id` |
| `orders.update` | Đơn hàng & Khách hàng | `orders.view` | `PATCH /admin/orders/:id` |
| `customers.manage` | Đơn hàng & Khách hàng | `orders.view` | `GET /admin/customers*`, `PATCH /admin/customers/:id/toggle-lock` |
| `marketing.manage` | Marketing & Hệ thống | — | `CRUD /admin/coupons*`, `CRUD /admin/banners*` |
| `settings.manage` | Marketing & Hệ thống | — | `GET/PUT /admin/settings` |
| `roles.manage` | Marketing & Hệ thống | — | `CRUD /admin/roles*`, `CRUD /admin/staff*` |
| `audit.view` | Marketing & Hệ thống | — | `GET /admin/audit-logs` |

- Khi lưu vai trò (`POST/PUT /admin/roles`), backend kiểm tra tổ hợp quyền với bảng `permission_dependencies` trong transaction; nếu thiếu quyền cha -> `ROLLBACK` và trả `400 INVALID_PERMISSION_DEPENDENCY`.
- Không cho tự khoá (`CANNOT_LOCK_SELF`), tự đổi vai trò (`CANNOT_CHANGE_SELF`), hoặc khoá/hạ quyền Quản trị viên hoạt động cuối cùng (`LAST_ADMIN`, dùng `SELECT COUNT(*) ... FOR UPDATE` trong `database/queries.sql` mục `9g`).

### 2. Luồng lấy quyền khi đăng nhập & kiểm tra `mustChangePassword`

1. Khi gọi `POST /auth/login` (hoặc `GET /auth/me`), backend truy vấn `users JOIN roles LEFT JOIN role_permissions` (`database/queries.sql` mục `9a`) để lấy `role`, `is_staff`, `must_change_password` và mảng `permissions[]`.
2. Ký JWT chứa `{ sub: user.id, role: user.role, isStaff: Boolean(is_staff) }`. **Không chỉ tin danh sách quyền cũ trong JWT** — khi middleware xác thực chạy, tải lại `status`, `must_change_password` và `permissions` hiện hành từ DB (hoặc cache ngắn hạn có xoá cache khi admin sửa vai trò/khoá nhân sự) để việc thu hồi quyền hoặc khoá tài khoản có hiệu lực tức thì.
3. Nếu `user.must_change_password === 1`, middleware chỉ cho phép truy cập duy nhất `POST /auth/change-password` và `POST /auth/logout`; mọi route `/api/admin/*` khác trả `403 PASSWORD_CHANGE_REQUIRED`.

### 3. Middleware mẫu cho Express (`requireAuth`, `requirePermission`, `requireAnyPermission`)

```js
// middlewares/rbac.js
export function requirePermission(...requiredKeys) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Vui lòng đăng nhập để tiếp tục.' });
    }
    if (req.user.status === 'locked') {
      return res.status(403).json({ code: 'ACCOUNT_LOCKED', message: 'Tài khoản đã bị khoá.' });
    }
    if (req.user.mustChangePassword) {
      return res.status(403).json({ code: 'PASSWORD_CHANGE_REQUIRED', message: 'Vui lòng đổi mật khẩu tạm trước khi sử dụng hệ thống.' });
    }
    if (!req.user.isStaff) {
      return res.status(403).json({ code: 'FORBIDDEN', message: 'Tài khoản khách hàng không có quyền quản trị.' });
    }
    const perms = new Set(req.user.permissions || []);
    const ok = req.user.role === 'admin' || requiredKeys.every((k) => perms.has(k));
    if (!ok) {
      return res.status(403).json({
        code: 'FORBIDDEN',
        message: 'Bạn không có quyền thực hiện thao tác này.',
        details: { required: requiredKeys },
      });
    }
    return next();
  };
}

// Ví dụ gắn lên route:
// router.get('/admin/orders', requireAuth, requirePermission('orders.view'), orderCtrl.list);
// router.patch('/admin/orders/:id', requireAuth, requirePermission('orders.update'), orderCtrl.update);
// router.get('/admin/audit-logs', requireAuth, requirePermission('audit.view'), auditCtrl.list);
```

### 4. Mã lỗi xác thực & phân quyền chuẩn

| HTTP | `code` | Ý nghĩa |
|---|---|---|
| `401` | `UNAUTHORIZED` | Thiếu header `Authorization: Bearer <token>`, token hết hạn hoặc không hợp lệ |
| `403` | `FORBIDDEN` | Đã đăng nhập nhưng thiếu quyền `permission_key` yêu cầu hoặc là tài khoản `customer` gọi `/admin/*` |
| `403` | `ACCOUNT_LOCKED` | Tài khoản đang ở trạng thái `locked` |
| `403` | `PASSWORD_CHANGE_REQUIRED` | Tài khoản nội bộ có `must_change_password = 1`, chưa đổi mật khẩu tạm |
| `400` | `INVALID_PERMISSION_DEPENDENCY` | Tập quyền gửi lên thiếu quyền cha bắt buộc |
| `400` | `CANNOT_CHANGE_SELF` / `CANNOT_LOCK_SELF` / `LAST_ADMIN` | Vi phạm quy tắc an toàn khi sửa/khoá tài khoản quản trị |
