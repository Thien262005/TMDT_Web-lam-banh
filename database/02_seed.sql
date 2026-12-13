-- ============================================================================
-- Tiệm Bánh Mây – Dữ liệu mẫu (Seed Data) khớp hoàn toàn với Frontend Mocks
-- Chạy sau 01_schema.sql: mysql -u root -p < database/02_seed.sql
-- Tài khoản mẫu:
--   Admin   : admin@bakery.vn / Admin@123
--   Nhân sự : quanly@bakery.vn, nhanvien@bakery.vn, tho@bakery.vn / Staff@123
--   Khách   : khach@bakery.vn / Khach@123 (và các tài khoản khách mẫu khác)
-- ============================================================================

USE tiem_banh_may;
SET NAMES utf8mb4;

-- 0. VAI TRÒ & QUYỀN HẠN RBAC (khớp mocks/roles.js)
INSERT INTO roles (code, name, description, badge, is_system, is_staff) VALUES
  ('customer', 'Khách hàng', 'Tài khoản mua sắm trên cửa hàng.', 'badge-gray', 1, 0),
  ('admin', 'Quản trị viên', 'Toàn quyền quản trị hệ thống, cài đặt cửa hàng và phân quyền nhân sự.', 'badge-berry', 1, 1),
  ('manager', 'Quản lý cửa hàng', 'Điều hành sản phẩm, kho hàng, đơn hàng, khách hàng và khuyến mãi hàng ngày.', 'badge-amber', 0, 1),
  ('staff', 'Nhân viên bán hàng', 'Xác nhận đơn hàng, hỗ trợ khách giao nhận và kiểm tra tình trạng còn hàng.', 'badge-green', 0, 1),
  ('baker', 'Thợ làm bánh / Kho', 'Theo dõi đơn cần làm bánh, cập nhật tiến độ bếp và nhập/điều chỉnh mẻ bánh tồn kho.', 'badge-gray', 0, 1);

INSERT INTO permissions (perm_key, group_code, group_label, label, description, sort_order) VALUES
  ('dashboard.view', 'overview', 'Tổng quan & Phân tích', 'Xem Tổng quan & Doanh thu', 'Xem KPI, biểu đồ doanh thu và cảnh báo tồn kho', 1),
  ('ai.use', 'overview', 'Tổng quan & Phân tích', 'Dùng Trợ lý AI phân tích', 'Hỏi đáp doanh thu, đơn hàng, tồn kho với AI Admin', 2),
  ('products.manage', 'catalog', 'Sản phẩm & Kho hàng', 'Quản lý Sản phẩm & Danh mục', 'Thêm, sửa, bật/tắt hiển thị và xoá bánh / danh mục', 3),
  ('inventory.view', 'catalog', 'Sản phẩm & Kho hàng', 'Xem Kho hàng & Lịch sử tồn', 'Xem tồn theo kích thước và nhật ký biến động', 4),
  ('inventory.adjust', 'catalog', 'Sản phẩm & Kho hàng', 'Nhập hàng & Điều chỉnh tồn', 'Nhập thêm, kiểm kê và ghi nhận hàng hỏng/huỷ', 5),
  ('orders.view', 'sales', 'Đơn hàng & Khách hàng', 'Xem Đơn hàng & In phiếu', 'Tra cứu đơn, xem chi tiết và in phiếu giao bánh', 6),
  ('orders.update', 'sales', 'Đơn hàng & Khách hàng', 'Cập nhật trạng thái đơn', 'Chuyển trạng thái làm bánh, giao hàng, hoàn thành, huỷ đơn', 7),
  ('customers.manage', 'sales', 'Đơn hàng & Khách hàng', 'Quản lý Khách hàng', 'Xem danh sách khách, lịch sử mua và khoá/mở tài khoản', 8),
  ('marketing.manage', 'system', 'Marketing & Hệ thống', 'Quản lý Mã giảm giá & Banner', 'Tạo/sửa/bật tắt mã khuyến mãi và banner trang chủ', 9),
  ('settings.manage', 'system', 'Marketing & Hệ thống', 'Cấu hình Cửa hàng & VietQR', 'Chỉnh thông tin tiệm, phí giao, ngân hàng, giới hạn bánh/ngày', 10),
  ('roles.manage', 'system', 'Marketing & Hệ thống', 'Quản lý Vai trò & Phân quyền', 'Tạo/sửa vai trò, chỉnh ma trận quyền và gán nhân sự', 11),
  ('audit.view', 'system', 'Marketing & Hệ thống', 'Xem Nhật ký hoạt động', 'Theo dõi lịch sử thao tác nhạy cảm và đăng nhập nội bộ', 12);

INSERT INTO permission_dependencies (perm_key, requires_perm_key) VALUES
  ('orders.update', 'orders.view'),
  ('inventory.adjust', 'inventory.view'),
  ('customers.manage', 'orders.view'),
  ('ai.use', 'dashboard.view');

INSERT INTO role_permissions (role_code, perm_key) VALUES
  ('admin', 'dashboard.view'),
  ('admin', 'ai.use'),
  ('admin', 'products.manage'),
  ('admin', 'inventory.view'),
  ('admin', 'inventory.adjust'),
  ('admin', 'orders.view'),
  ('admin', 'orders.update'),
  ('admin', 'customers.manage'),
  ('admin', 'marketing.manage'),
  ('admin', 'settings.manage'),
  ('admin', 'roles.manage'),
  ('admin', 'audit.view'),
  ('manager', 'dashboard.view'),
  ('manager', 'ai.use'),
  ('manager', 'products.manage'),
  ('manager', 'inventory.view'),
  ('manager', 'inventory.adjust'),
  ('manager', 'orders.view'),
  ('manager', 'orders.update'),
  ('manager', 'customers.manage'),
  ('manager', 'marketing.manage'),
  ('staff', 'dashboard.view'),
  ('staff', 'orders.view'),
  ('staff', 'orders.update'),
  ('staff', 'inventory.view'),
  ('baker', 'orders.view'),
  ('baker', 'orders.update'),
  ('baker', 'inventory.view'),
  ('baker', 'inventory.adjust');

-- 1. TÀI KHOẢN NGƯỜI DÙNG (9 tài khoản khớp mocks/users.js: 4 nội bộ + 5 khách hàng)
INSERT INTO users (id, full_name, email, phone, password_hash, role, status, must_change_password, avatar_url, created_at) VALUES
  (1, 'Quản trị Tiệm Bánh Mây', 'admin@bakery.vn', '0901234567', '$2b$10$dFqCRWaaHPmFfthtso81cuNwBjBLo1THt2oaR6/Pau36Jf8zrzfkG', 'admin', 'active', 0, NULL, '2025-08-01 08:00:00'),
  (2, 'Nguyễn Thu Hà', 'khach@bakery.vn', '0912345678', '$2b$10$D9gwk4YLdpMGgmGKoqXgMupKSaGz/541BC2fa7yxuP0NJujQGalcm', 'customer', 'active', 0, NULL, '2025-11-12 08:00:00'),
  (3, 'Trần Minh Khoa', 'khoa.tran@example.com', '0933456789', '$2b$10$D9gwk4YLdpMGgmGKoqXgMupKSaGz/541BC2fa7yxuP0NJujQGalcm', 'customer', 'active', 0, NULL, '2026-01-20 08:00:00'),
  (4, 'Lê Phương Anh', 'phuonganh.le@example.com', '0944567890', '$2b$10$D9gwk4YLdpMGgmGKoqXgMupKSaGz/541BC2fa7yxuP0NJujQGalcm', 'customer', 'active', 0, NULL, '2026-04-08 08:00:00'),
  (5, 'Phạm Quốc Bảo', 'bao.pham@example.com', '0955678901', '$2b$10$D9gwk4YLdpMGgmGKoqXgMupKSaGz/541BC2fa7yxuP0NJujQGalcm', 'customer', 'active', 0, NULL, '2026-08-15 08:00:00'),
  (6, 'Võ Ngọc Diễm', 'diem.vo@example.com', '0966789012', '$2b$10$D9gwk4YLdpMGgmGKoqXgMupKSaGz/541BC2fa7yxuP0NJujQGalcm', 'customer', 'locked', 0, NULL, '2026-10-02 08:00:00'),
  (7, 'Trần Quốc Huy', 'quanly@bakery.vn', '0902345678', '$2b$10$OmfP388mv7c5r615DggqFevIF.c5uyv01aFvaAWgTVVF2I/ekf4HW', 'manager', 'active', 0, NULL, '2025-09-15 08:00:00'),
  (8, 'Phạm Minh Thư', 'nhanvien@bakery.vn', '0903456789', '$2b$10$OmfP388mv7c5r615DggqFevIF.c5uyv01aFvaAWgTVVF2I/ekf4HW', 'staff', 'active', 0, NULL, '2025-10-10 08:00:00'),
  (9, 'Nguyễn Hoàng Long', 'tho@bakery.vn', '0904567890', '$2b$10$OmfP388mv7c5r615DggqFevIF.c5uyv01aFvaAWgTVVF2I/ekf4HW', 'baker', 'active', 0, NULL, '2025-11-01 08:00:00');

-- 2. SỔ ĐỊA CHỈ GIAO HÀNG (6 địa chỉ khớp mocks/users.js)
INSERT INTO addresses (id, user_id, label, recipient_name, recipient_phone, address_line, ward, district, city, is_default) VALUES
  (1, 2, 'Nhà riêng', 'Nguyễn Thu Hà', '0912345678', '12 Lê Lợi', 'Phường Bến Nghé', 'Quận 1', 'TP. Hồ Chí Minh', 1),
  (2, 2, 'Công ty', 'Nguyễn Thu Hà', '0912345678', '88 Điện Biên Phủ', 'Phường Đa Kao', 'Quận 1', 'TP. Hồ Chí Minh', 0),
  (3, 3, 'Nhà riêng', 'Trần Minh Khoa', '0933456789', '45 Nguyễn Huệ', 'Phường Bến Nghé', 'Quận 1', 'TP. Hồ Chí Minh', 1),
  (4, 4, 'Nhà riêng', 'Lê Phương Anh', '0944567890', '9 Trần Hưng Đạo', 'Phường 2', 'Quận 5', 'TP. Hồ Chí Minh', 1),
  (5, 5, 'Nhà riêng', 'Phạm Quốc Bảo', '0955678901', '71 Phan Xích Long', 'Phường 2', 'Phú Nhuận', 'TP. Hồ Chí Minh', 1),
  (6, 6, 'Nhà riêng', 'Võ Ngọc Diễm', '0966789012', '30 Cách Mạng Tháng Tám', 'Phường 10', 'Quận 3', 'TP. Hồ Chí Minh', 1);

-- 3. DANH MỤC BÁNH (6 danh mục khớp mocks/catalog.js)
INSERT INTO categories (id, slug, name, description, image_url, sort_order, is_active) VALUES
  (1, 'banh-sinh-nhat', 'Bánh sinh nhật', 'Bánh kem tươi cho mọi lứa tuổi, trang trí theo sở thích.', '/assets/images/banh-kem-dau-tay.jpg', 1, 1),
  (2, 'banh-cuoi', 'Bánh cưới', 'Bánh nhiều tầng, thiết kế riêng cho ngày trọng đại.', '/assets/images/banh-cuoi-ba-tang.jpg', 2, 1),
  (3, 'banh-lanh', 'Bánh lạnh', 'Tiramisu, cheesecake, mousse mát lạnh, ít ngọt.', '/assets/images/tiramisu.jpg', 3, 1),
  (4, 'banh-mi-ngot', 'Bánh mì ngọt', 'Croissant, brioche nướng mới mỗi sáng.', '/assets/images/croissant-bo.jpg', 4, 1),
  (5, 'cupcake', 'Cupcake', 'Bánh nhỏ xinh, hợp tiệc và quà tặng.', '/assets/images/cupcake-vani-hoa-hong.jpg', 5, 1),
  (6, 'banh-theo-mua', 'Bánh theo mùa', 'Phiên bản giới hạn cho Giáng sinh, Tết và các dịp lễ.', '/assets/images/banh-giang-sinh-log.jpg', 6, 1);

-- 4. DỊP TẶNG BÁNH & HƯƠNG VỊ CHÍNH (bộ lọc /banh-kem)
INSERT INTO occasions (id, slug, name) VALUES
  (1, 'sinh-nhat', 'Sinh nhật'),
  (2, 'cuoi-hoi', 'Cưới hỏi'),
  (3, 'ky-niem', 'Kỷ niệm'),
  (4, 'qua-tang', 'Quà tặng'),
  (5, 'le-tet', 'Lễ Tết'),
  (6, 'tiec-tra', 'Tiệc trà');

INSERT INTO flavors (id, slug, name) VALUES
  (1, 'vani', 'Vani'),
  (2, 'socola', 'Socola'),
  (3, 'dau-tay', 'Dâu tây'),
  (4, 'xoai', 'Xoài'),
  (5, 'chanh-day', 'Chanh dây'),
  (6, 'cafe', 'Cà phê'),
  (7, 'bo-sua', 'Bơ sữa'),
  (8, 'hoa-qua', 'Hoa quả');

-- 5. SẢN PHẨM BÁNH (14 sản phẩm khớp mocks/catalog.js; rating/review_count/sold_count đồng bộ cuối file)
INSERT INTO products (id, category_id, flavor_id, slug, name, short_description, description, base_price, original_price, is_bestseller, is_new, is_active, rating_avg, review_count, sold_count, track_stock, low_stock_threshold, seo_title, seo_description, created_at) VALUES
  (1, 1, 3, 'banh-kem-dau-tay-tuoi', 'Bánh kem dâu tây tươi', 'Cốt bông lan mềm, kem tươi béo nhẹ và dâu tây Đà Lạt phủ kín mặt bánh.', 'Bánh được làm từ bông lan trứng gà, kem tươi ít ngọt và dâu tây Đà Lạt chọn lọc mỗi sáng. Phần nhân là mứt dâu tự nấu, chua nhẹ cân bằng vị béo. Bánh dùng ngon nhất trong 24 giờ, bảo quản ngăn mát 2–6°C.', 420000, 480000, 1, 0, 1, 0.00, 0, 0, 0, 5, 'Bánh kem dâu tây tươi | Tiệm Bánh Mây', 'Cốt bông lan mềm, kem tươi béo nhẹ và dâu tây Đà Lạt phủ kín mặt bánh.', '2026-02-10 08:00:00'),
  (2, 1, 2, 'banh-kem-socola-ganache', 'Bánh kem socola ganache', 'Socola đen Bỉ 55%, ganache bóng mịn và vàng lá ăn được.', 'Ba lớp cốt socola ẩm xen kem ganache từ socola đen 55%, phủ mặt gương bóng và điểm vàng lá ăn được. Vị đậm, hậu đắng nhẹ, hợp người thích ít ngọt.', 460000, NULL, 1, 0, 1, 0.00, 0, 0, 0, 5, 'Bánh kem socola ganache | Tiệm Bánh Mây', 'Socola đen Bỉ 55%, ganache bóng mịn và vàng lá ăn được.', '2026-01-18 08:00:00'),
  (3, 1, 8, 'banh-sinh-nhat-hoa-qua-nhiet-doi', 'Bánh hoa quả nhiệt đới', 'Kiwi, xoài, việt quất tươi trên nền kem sữa thanh mát.', 'Bánh nhẹ, thanh, phù hợp mùa nóng. Hoa quả được thay đổi theo mùa để luôn tươi và đúng vị.', 390000, NULL, 0, 1, 1, 0.00, 0, 0, 0, 5, 'Bánh hoa quả nhiệt đới | Tiệm Bánh Mây', 'Kiwi, xoài, việt quất tươi trên nền kem sữa thanh mát.', '2026-11-02 08:00:00'),
  (4, 2, 1, 'banh-cuoi-ba-tang-hoa-tuoi', 'Bánh cưới ba tầng hoa tươi', 'Ba tầng trắng tinh khôi, trang trí hoa tươi theo tông váy cô dâu.', 'Mỗi tầng một hương vị (vani, chanh dây, socola) để khách mời đều có lựa chọn. Hoa tươi được cắm theo tông màu bạn chọn. Cần đặt trước tối thiểu 5 ngày.', 3200000, NULL, 0, 0, 1, 0.00, 0, 0, 0, 5, 'Bánh cưới ba tầng hoa tươi | Tiệm Bánh Mây', 'Ba tầng trắng tinh khôi, trang trí hoa tươi theo tông váy cô dâu.', '2025-12-05 08:00:00'),
  (5, 2, 1, 'banh-cuoi-vang-trang-hai-tang', 'Bánh cưới trắng vàng hai tầng', 'Hai tầng tối giản, điểm ngọc trai đường và viền vàng.', 'Thiết kế tối giản sang trọng cho lễ cưới nhỏ hoặc kỷ niệm ngày cưới. Phủ kem bơ mịn, trang trí ngọc trai đường và viền vàng ăn được.', 2100000, 2400000, 0, 0, 1, 0.00, 0, 0, 0, 5, 'Bánh cưới trắng vàng hai tầng | Tiệm Bánh Mây', 'Hai tầng tối giản, điểm ngọc trai đường và viền vàng.', '2026-03-01 08:00:00'),
  (6, 3, 6, 'tiramisu-cafe-y', 'Tiramisu cà phê Ý', 'Mascarpone mịn, ladyfinger thấm espresso, phủ bột cacao.', 'Công thức Ý truyền thống, không dùng rượu. Mỗi phần 140g, có thể đặt nguyên khay 20 cm.', 95000, NULL, 1, 0, 1, 0.00, 0, 0, 1, 5, 'Tiramisu cà phê Ý | Tiệm Bánh Mây', 'Mascarpone mịn, ladyfinger thấm espresso, phủ bột cacao.', '2025-10-12 08:00:00'),
  (7, 3, 5, 'cheesecake-chanh-day', 'Cheesecake chanh dây', 'Phô mai mịn, đế bánh quy bơ và lớp sốt chanh dây chua thanh.', 'Cheesecake không nướng, kết cấu mịn tan. Sốt chanh dây nấu từ trái tươi, không chất tạo màu.', 380000, NULL, 1, 0, 1, 0.00, 0, 0, 1, 5, 'Cheesecake chanh dây | Tiệm Bánh Mây', 'Phô mai mịn, đế bánh quy bơ và lớp sốt chanh dây chua thanh.', '2025-11-20 08:00:00'),
  (8, 3, 4, 'mousse-xoai-guong', 'Mousse xoài mặt gương', 'Xoài cát Hòa Lộc xay nhuyễn, phủ gương vàng óng.', 'Mousse xoài nhẹ như mây trên đế cookie giòn. Dùng lạnh để có vị ngon nhất.', 410000, NULL, 0, 1, 1, 0.00, 0, 0, 1, 5, 'Mousse xoài mặt gương | Tiệm Bánh Mây', 'Xoài cát Hòa Lộc xay nhuyễn, phủ gương vàng óng.', '2026-10-25 08:00:00'),
  (9, 4, 7, 'croissant-bo-phap', 'Croissant bơ Pháp', 'Ba mươi hai lớp bơ, vỏ giòn rụm, ruột mềm thơm.', 'Dùng bơ lạt nhập khẩu, ủ bột 24 giờ. Nướng mới từ 6 giờ sáng mỗi ngày.', 38000, NULL, 1, 0, 1, 0.00, 0, 0, 1, 5, 'Croissant bơ Pháp | Tiệm Bánh Mây', 'Ba mươi hai lớp bơ, vỏ giòn rụm, ruột mềm thơm.', '2025-09-01 08:00:00'),
  (10, 4, 7, 'brioche-sua-tuoi', 'Brioche sữa tươi', 'Ổ bánh mì mềm xốp, thơm sữa, hợp ăn sáng với mứt.', 'Bột nhào với sữa tươi và bơ, nướng ổ nhỏ 250g. Giữ mềm 2 ngày trong túi kín.', 65000, NULL, 0, 0, 1, 0.00, 0, 0, 1, 5, 'Brioche sữa tươi | Tiệm Bánh Mây', 'Ổ bánh mì mềm xốp, thơm sữa, hợp ăn sáng với mứt.', '2025-10-30 08:00:00'),
  (11, 5, 1, 'cupcake-vani-hoa-hong', 'Cupcake vani hoa hồng', 'Bánh nhỏ xinh với hoa kem bơ bắt tay từng cánh.', 'Cốt vani mềm, kem bơ Thụy Sĩ ít ngọt, bắt hoa hồng thủ công. Đặt hộp 6 hoặc 12 cái làm quà.', 45000, NULL, 1, 0, 1, 0.00, 0, 0, 1, 5, 'Cupcake vani hoa hồng | Tiệm Bánh Mây', 'Bánh nhỏ xinh với hoa kem bơ bắt tay từng cánh.', '2026-01-05 08:00:00'),
  (12, 5, 2, 'cupcake-socola-hat-phi', 'Cupcake socola hạt phỉ', 'Cốt socola ẩm, kem hạt phỉ và hạt rang giòn.', 'Nhân ganache chảy bên trong, phủ kem socola hạt phỉ, rắc hạt rang.', 48000, NULL, 0, 1, 1, 0.00, 0, 0, 1, 5, 'Cupcake socola hạt phỉ | Tiệm Bánh Mây', 'Cốt socola ẩm, kem hạt phỉ và hạt rang giòn.', '2026-11-15 08:00:00'),
  (13, 6, 2, 'banh-giang-sinh-log-socola', 'Bánh khúc cây Giáng sinh', 'Bûche de Noël socola, điểm quả mọng và lá hương thảo.', 'Phiên bản giới hạn mùa Giáng sinh: bánh cuộn socola, kem hạt dẻ và quả mọng. Nhận đặt đến hết 24/12.', 520000, NULL, 0, 1, 1, 0.00, 0, 0, 0, 5, 'Bánh khúc cây Giáng sinh | Tiệm Bánh Mây', 'Bûche de Noël socola, điểm quả mọng và lá hương thảo.', '2026-11-20 08:00:00'),
  (14, 6, 7, 'banh-tet-hoa-mai', 'Bánh kem Tết hoa mai', 'Bánh kem vị bơ sữa, trang trí hoa mai vàng và phong bao đỏ.', 'Bánh dành cho dịp Tết Nguyên đán, vị bơ sữa béo nhẹ, hoa mai làm từ kem bơ và đường. Nhận đặt từ giữa tháng Chạp.', 450000, NULL, 0, 0, 1, 0.00, 0, 0, 0, 5, 'Bánh kem Tết hoa mai | Tiệm Bánh Mây', 'Bánh kem vị bơ sữa, trang trí hoa mai vàng và phong bao đỏ.', '2026-01-02 08:00:00');

-- 6. LIÊN KẾT SẢN PHẨM - DỊP TẶNG
INSERT INTO product_occasions (product_id, occasion_id) VALUES
  (1, 1),
  (1, 3),
  (2, 1),
  (2, 4),
  (3, 1),
  (3, 6),
  (4, 2),
  (5, 2),
  (5, 3),
  (6, 4),
  (6, 6),
  (7, 1),
  (7, 6),
  (8, 1),
  (8, 4),
  (9, 4),
  (10, 4),
  (10, 6),
  (11, 1),
  (11, 6),
  (11, 4),
  (12, 6),
  (12, 4),
  (13, 5),
  (13, 4),
  (14, 5),
  (14, 4);

-- 7. THƯ VIỆN ẢNH SẢN PHẨM (42 ảnh: 1 ảnh chính + 2 ảnh phụ mỗi bánh)
INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order) VALUES
  (1, '/assets/images/banh-kem-dau-tay.jpg', 'Bánh kem dâu tây tươi', 1, 1),
  (1, '/assets/images/banh-kem-dau-tay-2.jpg', 'Bánh kem dâu tây tươi – góc chụp 2', 0, 2),
  (1, '/assets/images/banh-kem-dau-tay-3.jpg', 'Bánh kem dâu tây tươi – góc chụp 3', 0, 3),
  (2, '/assets/images/banh-kem-socola.jpg', 'Bánh kem socola ganache', 1, 1),
  (2, '/assets/images/banh-kem-socola-2.jpg', 'Bánh kem socola ganache – góc chụp 2', 0, 2),
  (2, '/assets/images/banh-kem-socola-3.jpg', 'Bánh kem socola ganache – góc chụp 3', 0, 3),
  (3, '/assets/images/banh-sinh-nhat-hoa-qua.jpg', 'Bánh hoa quả nhiệt đới', 1, 1),
  (3, '/assets/images/banh-sinh-nhat-hoa-qua-2.jpg', 'Bánh hoa quả nhiệt đới – góc chụp 2', 0, 2),
  (3, '/assets/images/banh-sinh-nhat-hoa-qua-3.jpg', 'Bánh hoa quả nhiệt đới – góc chụp 3', 0, 3),
  (4, '/assets/images/banh-cuoi-ba-tang.jpg', 'Bánh cưới ba tầng hoa tươi', 1, 1),
  (4, '/assets/images/banh-cuoi-ba-tang-2.jpg', 'Bánh cưới ba tầng hoa tươi – góc chụp 2', 0, 2),
  (4, '/assets/images/banh-cuoi-ba-tang-3.jpg', 'Bánh cưới ba tầng hoa tươi – góc chụp 3', 0, 3),
  (5, '/assets/images/banh-cuoi-vang-trang.jpg', 'Bánh cưới trắng vàng hai tầng', 1, 1),
  (5, '/assets/images/banh-cuoi-vang-trang-2.jpg', 'Bánh cưới trắng vàng hai tầng – góc chụp 2', 0, 2),
  (5, '/assets/images/banh-cuoi-vang-trang-3.jpg', 'Bánh cưới trắng vàng hai tầng – góc chụp 3', 0, 3),
  (6, '/assets/images/tiramisu.jpg', 'Tiramisu cà phê Ý', 1, 1),
  (6, '/assets/images/tiramisu-2.jpg', 'Tiramisu cà phê Ý – góc chụp 2', 0, 2),
  (6, '/assets/images/tiramisu-3.jpg', 'Tiramisu cà phê Ý – góc chụp 3', 0, 3),
  (7, '/assets/images/cheesecake-chanh-day.jpg', 'Cheesecake chanh dây', 1, 1),
  (7, '/assets/images/cheesecake-chanh-day-2.jpg', 'Cheesecake chanh dây – góc chụp 2', 0, 2),
  (7, '/assets/images/cheesecake-chanh-day-3.jpg', 'Cheesecake chanh dây – góc chụp 3', 0, 3),
  (8, '/assets/images/mousse-xoai.jpg', 'Mousse xoài mặt gương', 1, 1),
  (8, '/assets/images/mousse-xoai-2.jpg', 'Mousse xoài mặt gương – góc chụp 2', 0, 2),
  (8, '/assets/images/mousse-xoai-3.jpg', 'Mousse xoài mặt gương – góc chụp 3', 0, 3),
  (9, '/assets/images/croissant-bo.jpg', 'Croissant bơ Pháp', 1, 1),
  (9, '/assets/images/croissant-bo-2.jpg', 'Croissant bơ Pháp – góc chụp 2', 0, 2),
  (9, '/assets/images/croissant-bo-3.jpg', 'Croissant bơ Pháp – góc chụp 3', 0, 3),
  (10, '/assets/images/brioche-sua-tuoi.jpg', 'Brioche sữa tươi', 1, 1),
  (10, '/assets/images/brioche-sua-tuoi-2.jpg', 'Brioche sữa tươi – góc chụp 2', 0, 2),
  (10, '/assets/images/brioche-sua-tuoi-3.jpg', 'Brioche sữa tươi – góc chụp 3', 0, 3),
  (11, '/assets/images/cupcake-vani-hoa-hong.jpg', 'Cupcake vani hoa hồng', 1, 1),
  (11, '/assets/images/cupcake-vani-hoa-hong-2.jpg', 'Cupcake vani hoa hồng – góc chụp 2', 0, 2),
  (11, '/assets/images/cupcake-vani-hoa-hong-3.jpg', 'Cupcake vani hoa hồng – góc chụp 3', 0, 3),
  (12, '/assets/images/cupcake-socola-hat-phi.jpg', 'Cupcake socola hạt phỉ', 1, 1),
  (12, '/assets/images/cupcake-socola-hat-phi-2.jpg', 'Cupcake socola hạt phỉ – góc chụp 2', 0, 2),
  (12, '/assets/images/cupcake-socola-hat-phi-3.jpg', 'Cupcake socola hạt phỉ – góc chụp 3', 0, 3),
  (13, '/assets/images/banh-giang-sinh-log.jpg', 'Bánh khúc cây Giáng sinh', 1, 1),
  (13, '/assets/images/banh-giang-sinh-log-2.jpg', 'Bánh khúc cây Giáng sinh – góc chụp 2', 0, 2),
  (13, '/assets/images/banh-giang-sinh-log-3.jpg', 'Bánh khúc cây Giáng sinh – góc chụp 3', 0, 3),
  (14, '/assets/images/banh-tet-hoa-mai.jpg', 'Bánh kem Tết hoa mai', 1, 1),
  (14, '/assets/images/banh-tet-hoa-mai-2.jpg', 'Bánh kem Tết hoa mai – góc chụp 2', 0, 2),
  (14, '/assets/images/banh-tet-hoa-mai-3.jpg', 'Bánh kem Tết hoa mai – góc chụp 3', 0, 3);

-- 8. BIẾN THỂ KÍCH THƯỚC / QUY CÁCH HỘP
INSERT INTO product_variants (id, product_id, variant_code, size_label, servings, price_delta, price, stock, sort_order, is_active) VALUES
  (1, 1, 's16', '16 cm (4–6 người)', '4–6 người', 0, 420000, 0, 1, 1),
  (2, 1, 's20', '20 cm (8–10 người)', '8–10 người', 231000, 651000, 0, 2, 1),
  (3, 1, 's24', '24 cm (12–15 người)', '12–15 người', 462000, 882000, 0, 3, 1),
  (4, 2, 's16', '16 cm (4–6 người)', '4–6 người', 0, 460000, 0, 1, 1),
  (5, 2, 's20', '20 cm (8–10 người)', '8–10 người', 253000, 713000, 0, 2, 1),
  (6, 2, 's24', '24 cm (12–15 người)', '12–15 người', 506000, 966000, 0, 3, 1),
  (7, 3, 's16', '16 cm (4–6 người)', '4–6 người', 0, 390000, 0, 1, 1),
  (8, 3, 's20', '20 cm (8–10 người)', '8–10 người', 215000, 605000, 0, 2, 1),
  (9, 3, 's24', '24 cm (12–15 người)', '12–15 người', 429000, 819000, 0, 3, 1),
  (10, 4, 's3', '3 tầng (50 khách)', '50 khách', 0, 3200000, 0, 1, 1),
  (11, 4, 's4', '4 tầng (80 khách)', '80 khách', 1800000, 5000000, 0, 2, 1),
  (12, 5, 's2', '2 tầng (25 khách)', '25 khách', 0, 2100000, 0, 1, 1),
  (13, 5, 's3', '3 tầng (50 khách)', '50 khách', 1100000, 3200000, 0, 2, 1),
  (14, 6, 'slice', 'Phần 140g', NULL, 0, 95000, 14, 1, 1),
  (15, 6, 'tray', 'Khay 20 cm (8 phần)', '8 phần', 640000, 735000, 3, 2, 1),
  (16, 7, 's16', '16 cm', NULL, 0, 380000, 3, 1, 1),
  (17, 7, 's20', '20 cm', NULL, 190000, 570000, 2, 2, 1),
  (18, 8, 's16', '16 cm (4–6 người)', '4–6 người', 0, 410000, 0, 1, 1),
  (19, 8, 's20', '20 cm (8–10 người)', '8–10 người', 226000, 636000, 0, 2, 1),
  (20, 8, 's24', '24 cm (12–15 người)', '12–15 người', 451000, 861000, 0, 3, 1),
  (21, 9, 'one', '1 cái', NULL, 0, 38000, 24, 1, 1),
  (22, 9, 'box4', 'Hộp 4 cái', NULL, 108000, 146000, 8, 2, 1),
  (23, 10, 'loaf', 'Ổ 250g', NULL, 0, 65000, 3, 1, 1),
  (24, 11, 'one', '1 cái', NULL, 0, 45000, 18, 1, 1),
  (25, 11, 'box6', 'Hộp 6 cái', NULL, 215000, 260000, 7, 2, 1),
  (26, 11, 'box12', 'Hộp 12 cái', NULL, 420000, 465000, 4, 3, 1),
  (27, 12, 'one', '1 cái', NULL, 0, 48000, 15, 1, 1),
  (28, 12, 'box6', 'Hộp 6 cái', NULL, 230000, 278000, 6, 2, 1),
  (29, 13, 'm', 'Cỡ vừa (6 người)', '6 người', 0, 520000, 0, 1, 1),
  (30, 13, 'l', 'Cỡ lớn (10 người)', '10 người', 280000, 800000, 0, 2, 1),
  (31, 14, 's16', '16 cm (4–6 người)', '4–6 người', 0, 450000, 0, 1, 1),
  (32, 14, 's20', '20 cm (8–10 người)', '8–10 người', 248000, 698000, 0, 2, 1),
  (33, 14, 's24', '24 cm (12–15 người)', '12–15 người', 495000, 945000, 0, 3, 1);

-- 9. TUỲ CHỌN HƯƠNG VỊ RIÊNG THEO TỪNG SẢN PHẨM
INSERT INTO product_flavors (product_id, flavor_code, flavor_label, sort_order) VALUES
  (1, 'dâu-tây', 'Dâu tây', 1),
  (1, 'dâu-và-kem-phô-mai', 'Dâu và kem phô mai', 2),
  (2, 'socola-đen', 'Socola đen', 1),
  (2, 'socola-sữa', 'Socola sữa', 2),
  (3, 'hoa-quả-mix', 'Hoa quả mix', 1),
  (3, 'xoài', 'Xoài', 2),
  (4, 'vani-và-dâu', 'Vani và dâu', 1),
  (4, 'vani-và-chanh-dây', 'Vani và chanh dây', 2),
  (4, 'mix-3-vị', 'Mix 3 vị', 3),
  (5, 'vani', 'Vani', 1),
  (5, 'bơ-sữa', 'Bơ sữa', 2),
  (6, 'cà-phê', 'Cà phê', 1),
  (6, 'matcha', 'Matcha', 2),
  (7, 'chanh-dây', 'Chanh dây', 1),
  (8, 'xoài', 'Xoài', 1),
  (9, 'bơ-nguyên-bản', 'Bơ nguyên bản', 1),
  (9, 'socola', 'Socola', 2),
  (9, 'hạnh-nhân', 'Hạnh nhân', 3),
  (10, 'sữa-tươi', 'Sữa tươi', 1),
  (10, 'nho-khô', 'Nho khô', 2),
  (11, 'vani-hồng', 'Vani hồng', 1),
  (11, 'vani-trắng', 'Vani trắng', 2),
  (12, 'socola-hạt-phỉ', 'Socola hạt phỉ', 1),
  (13, 'socola-hạt-dẻ', 'Socola hạt dẻ', 1),
  (14, 'bơ-sữa', 'Bơ sữa', 1),
  (14, 'vani', 'Vani', 2);

-- 10. TUỲ CHỌN XƯỞNG THIẾT KẾ BÁNH THEO YÊU CẦU (38 tuỳ chọn khớp customCake.js)
INSERT INTO custom_cake_options (option_type, option_code, label, price_delta, meta_json, sort_order, is_active) VALUES
  ('size', '16cm-1', '16 cm – 1 tầng (4–6 người)', 380000, '{"tiers":1,"minLeadHours":4,"widthPct":58}', 1, 1),
  ('size', '20cm-1', '20 cm – 1 tầng (8–10 người)', 520000, '{"tiers":1,"minLeadHours":4,"widthPct":72}', 2, 1),
  ('size', '24cm-1', '24 cm – 1 tầng (12–15 người)', 690000, '{"tiers":1,"minLeadHours":6,"widthPct":86}', 3, 1),
  ('size', '2t-20-14', '2 tầng (20 + 14 cm, 18–22 người)', 1180000, '{"tiers":2,"minLeadHours":24,"widthPct":82}', 4, 1),
  ('size', '3t-24-18-12', '3 tầng (24 + 18 + 12 cm, 35–45 người)', 2350000, '{"tiers":3,"minLeadHours":48,"widthPct":92}', 5, 1),
  ('sponge', 'vani', 'Vani cổ điển', 0, '{"color":"#F6DF9F"}', 1, 1),
  ('sponge', 'socola', 'Socola Bỉ', 30000, '{"color":"#5A3422"}', 2, 1),
  ('sponge', 'matcha', 'Matcha Nhật', 40000, '{"color":"#789A5B"}', 3, 1),
  ('sponge', 'red-velvet', 'Red Velvet', 45000, '{"color":"#9D2933"}', 4, 1),
  ('sponge', 'cafe', 'Cà phê Espresso', 35000, '{"color":"#7B543E"}', 5, 1),
  ('cream', 'whipping', 'Kem tươi Whipping (ít ngọt)', 0, '{"style":"soft"}', 1, 1),
  ('cream', 'buttercream', 'Kem bơ Thụy Sĩ', 50000, '{"style":"smooth"}', 2, 1),
  ('cream', 'cream-cheese', 'Kem phô mai', 70000, '{"style":"rich"}', 3, 1),
  ('cream', 'ganache', 'Ganache Socola đen', 80000, '{"style":"drip"}', 4, 1),
  ('color', 'kem-sua', 'Kem trắng sữa', 0, '{"hex":"#FFF7E8","textDark":true}', 1, 1),
  ('color', 'hong-phan', 'Hồng dâu nhạt', 0, '{"hex":"#F4C6C8","textDark":true}', 2, 1),
  ('color', 'vang-bo', 'Vàng bơ ấm', 0, '{"hex":"#F9DFA0","textDark":true}', 3, 1),
  ('color', 'xanh-bo', 'Xanh lá bơ', 0, '{"hex":"#CDE0C4","textDark":true}', 4, 1),
  ('color', 'xanh-may', 'Xanh da trời nhạt', 0, '{"hex":"#CCE0EE","textDark":true}', 5, 1),
  ('color', 'tim-nhat', 'Oải hương nhạt', 0, '{"hex":"#DDD3E8","textDark":true}', 6, 1),
  ('color', 'cacao', 'Nâu cacao', 0, '{"hex":"#6B4A36","textDark":false}', 7, 1),
  ('filling', 'none', 'Không nhân thêm', 0, NULL, 1, 1),
  ('filling', 'mut-dau', 'Mứt dâu Đà Lạt', 45000, NULL, 2, 1),
  ('filling', 'chanh-day', 'Sốt chanh dây tươi', 40000, NULL, 3, 1),
  ('filling', 'socola-hat-phi', 'Socola hạt phỉ giòn', 60000, NULL, 4, 1),
  ('filling', 'xoai-tuoi', 'Xoài cát hạt lựu', 50000, NULL, 5, 1),
  ('filling', 'kem-pho-mai', 'Kem phô mai chảy', 55000, NULL, 6, 1),
  ('topping', 'dau-tay', 'Dâu tây tươi', 60000, NULL, 1, 1),
  ('topping', 'viet-quat', 'Việt quất & mâm xôi', 75000, NULL, 2, 1),
  ('topping', 'macaron', 'Macaron (4 chiếc)', 80000, NULL, 3, 1),
  ('topping', 'hoa-tuoi', 'Hoa tươi trang trí', 90000, NULL, 4, 1),
  ('topping', 'vang-la', 'Vàng lá ăn được', 70000, NULL, 5, 1),
  ('topping', 'bang-socola', 'Bảng tên socola', 25000, NULL, 6, 1),
  ('time_slot', '08-10', '08:00 – 10:00', 0, '{"startHour":8}', 1, 1),
  ('time_slot', '10-12', '10:00 – 12:00', 0, '{"startHour":10}', 2, 1),
  ('time_slot', '14-16', '14:00 – 16:00', 0, '{"startHour":14}', 3, 1),
  ('time_slot', '16-18', '16:00 – 18:00', 0, '{"startHour":16}', 4, 1),
  ('time_slot', '18-20', '18:00 – 20:00', 0, '{"startHour":18}', 5, 1);

-- 11. ĐÁNH GIÁ SẢN PHẨM (29 đánh giá gồm 6 mẫu FE + đánh giá phủ đủ 14 bánh + 1 mẫu ẩn)
INSERT INTO reviews (product_id, user_id, author_name, rating, comment, is_visible, created_at) VALUES
  (1, 2, 'Nguyễn Thu Hà', 5, 'Bánh dâu tươi thơm lắm, kem nhẹ không bị ngấy. Nhà mình 6 người ăn vừa đẹp.', 1, '2026-11-18 08:00:00'),
  (1, 3, 'Trần Minh Khoa', 5, 'Giao đúng khung giờ đặt, bánh còn lạnh và giữ nguyên form.', 1, '2026-11-24 08:00:00'),
  (2, 4, 'Lê Phương Anh', 5, 'Vị socola đậm, không ngọt gắt, vàng lá trang trí rất sang.', 1, '2026-11-12 08:00:00'),
  (4, 5, 'Phạm Quốc Bảo', 5, 'Tiệm tư vấn tận tình, hoa tươi cắm hợp tông tiệc cưới.', 1, '2026-10-15 08:00:00'),
  (6, NULL, 'Hoàng Lan Chi', 5, 'Mascarpone béo mịn, thơm mùi cà phê rang xay.', 1, '2026-11-28 08:00:00'),
  (9, NULL, 'Đặng Tuấn Kiệt', 5, 'Vỏ bánh ngàn lớp giòn rụm, sáng nào cũng đặt hộp 4 cái.', 1, '2026-11-30 08:00:00'),
  (1, 4, 'Lê Phương Anh', 4, 'Kem mịn, dâu tươi. Giá hơi nhỉnh nhưng xứng đáng chất lượng.', 1, '2026-11-29 08:00:00'),
  (2, 2, 'Nguyễn Thu Hà', 5, 'Socola Bỉ thơm nức, cả nhà ai cũng khen ngon.', 1, '2026-11-20 08:00:00'),
  (3, 4, 'Lê Phương Anh', 5, 'Hoa quả tươi ngọt tự nhiên, bánh nhẹ dễ ăn.', 1, '2026-11-14 08:00:00'),
  (3, 5, 'Phạm Quốc Bảo', 4, 'Vị xoài và kiwi mát miệng, rất hợp tiệc trà buổi chiều.', 1, '2026-11-22 08:00:00'),
  (4, 4, 'Lê Phương Anh', 5, 'Bánh cưới ba tầng đẹp hơn mong đợi, khách mời khen ngon.', 1, '2026-10-20 08:00:00'),
  (5, 5, 'Phạm Quốc Bảo', 5, 'Phong cách tối giản sang trọng, giao đến nhà hàng đúng giờ.', 1, '2026-11-05 08:00:00'),
  (5, 2, 'Nguyễn Thu Hà', 5, 'Viền vàng và ngọc trai đường tinh tế, kem bơ rất mịn.', 1, '2026-11-18 08:00:00'),
  (6, 3, 'Trần Minh Khoa', 5, 'Thơm vị espresso rõ rệt, không bị ngọt gắt.', 1, '2026-10-19 08:00:00'),
  (6, 2, 'Nguyễn Thu Hà', 4, 'Phần 140g ăn rất vừa, bột cacao phủ đều.', 1, '2026-11-08 08:00:00'),
  (7, 3, 'Trần Minh Khoa', 5, 'Sốt chanh dây chua thanh cân bằng hoàn hảo với lớp phô mai.', 1, '2026-11-01 08:00:00'),
  (7, 5, 'Phạm Quốc Bảo', 4, 'Đế bánh quy bơ giòn thơm, ăn lạnh rất cuốn.', 1, '2026-11-17 08:00:00'),
  (8, 2, 'Nguyễn Thu Hà', 5, 'Lớp gương vàng bóng đẹp mắt, vị xoài cát Hoà Lộc rất rõ.', 1, '2026-11-21 08:00:00'),
  (8, 4, 'Lê Phương Anh', 4, 'Mousse mềm tan, nên để lạnh sâu trước khi cắt.', 1, '2026-11-26 08:00:00'),
  (9, 3, 'Trần Minh Khoa', 5, 'Nướng nóng hổi thơm mùi bơ Pháp, lớp vỏ giòn tan.', 1, '2026-11-11 08:00:00'),
  (10, 3, 'Trần Minh Khoa', 5, 'Bánh mì mềm xốp, thơm sữa tươi, bé nhà mình rất thích.', 1, '2026-11-15 08:00:00'),
  (10, 2, 'Nguyễn Thu Hà', 4, 'Ổ 250g ăn sáng hai người vừa đủ, hôm sau vẫn mềm.', 1, '2026-11-23 08:00:00'),
  (11, 5, 'Phạm Quốc Bảo', 5, 'Hoa kem bơ bắt tỉ mỉ như thật, hộp 12 cái làm quà rất lịch sự.', 1, '2026-10-30 08:00:00'),
  (11, 2, 'Nguyễn Thu Hà', 5, 'Cốt vani ẩm mềm, kem không bị ngấy dầu.', 1, '2026-11-19 08:00:00'),
  (12, 4, 'Lê Phương Anh', 5, 'Nhân ganache chảy béo thơm, hạt phỉ rang giòn rụm.', 1, '2026-11-13 08:00:00'),
  (12, 3, 'Trần Minh Khoa', 4, 'Hộp 6 cái rất hợp cho tiệc trà văn phòng.', 1, '2026-11-25 08:00:00'),
  (13, 4, 'Lê Phương Anh', 5, 'Trang trí khúc cây Giáng sinh đẹp xuất sắc, vị hạt dẻ thơm béo.', 1, '2026-12-01 08:00:00'),
  (14, 5, 'Phạm Quốc Bảo', 5, 'Hoa mai vàng tinh xảo, rất hợp biếu gia đình dịp Tết.', 1, '2026-01-26 08:00:00'),
  (1, NULL, 'Tài khoản spam kiểm thử', 1, 'Bình luận quảng cáo đã được quản trị viên ẩn.', 0, '2026-11-01 08:00:00');

-- 12. MÃ GIẢM GIÁ (5 mã khớp mocks/marketing.js; used_count sẽ được đồng bộ từ orders ở cuối file)
INSERT INTO coupons (id, code, description, type, value, max_discount, min_order, usage_limit, used_count, starts_at, expires_at, is_active) VALUES
  (1, 'CHAOBAN10', 'Giảm 10% cho đơn đầu tiên (tối đa 60.000đ)', 'percent', 10, 60000, 200000, 500, 0, '2026-01-01', '2027-12-31', 1),
  (2, 'MAY20K', 'Giảm 20.000đ cho đơn từ 300.000đ', 'fixed', 20000, NULL, 300000, 1000, 0, '2026-06-01', '2027-06-30', 1),
  (3, 'FREESHIP', 'Miễn phí giao hàng cho đơn từ 500.000đ', 'shipping', 30000, NULL, 500000, NULL, 0, '2026-01-01', '2027-12-31', 1),
  (4, 'GIANGSINH25', 'Giảm 25% bánh theo mùa Giáng sinh', 'percent', 25, 150000, 400000, 200, 0, '2026-12-01', '2026-12-25', 1),
  (5, 'HETHAN', 'Mã đã hết hạn (dùng để kiểm thử)', 'percent', 15, 50000, 0, 100, 0, '2025-01-01', '2025-12-31', 0);

-- 13. GIỎ HÀNG MẪU (cho khách khach@bakery.vn gồm 1 bánh thường và 1 bánh thiết kế riêng)
INSERT INTO cart_items (user_id, item_type, product_id, variant_id, flavor_label, cake_note, custom_options_json, unit_price, quantity) VALUES
  (2, 'product', 6, 14, 'Cà phê', NULL, NULL, 95000, 2),
  (2, 'custom', NULL, NULL, 'Vani cổ điển', 'Happy Birthday Mây', '{"sizeId":"16cm-1","sizeLabel":"16 cm – 1 tầng (4–6 người)","spongeId":"vani","spongeLabel":"Vani cổ điển","creamId":"whipping","creamLabel":"Kem tươi Whipping (ít ngọt)","colorId":"hong-phan","colorLabel":"Hồng dâu nhạt","fillingId":"mut-dau","fillingLabel":"Mứt dâu Đà Lạt","toppings":["Dâu tây tươi","Bảng tên socola"],"message":"Happy Birthday Mây","deliveryDate":"2026-12-08","deliverySlot":"14:00 – 16:00"}', 510000, 1);

-- 14. ĐƠN HÀNG (15 đơn khớp mocks/orders.js + 1 đơn bánh thiết kế riêng DH260016)
INSERT INTO orders (id, order_code, user_id, coupon_id, coupon_code, customer_name, customer_phone, customer_email, shipping_address, delivery_date, delivery_slot, note, subtotal, shipping_fee, discount_amount, total_amount, payment_method, payment_status, status, created_at) VALUES
  (1, 'DH260001', 2, NULL, NULL, 'Nguyễn Thu Hà', '0912345678', 'khach@bakery.vn', '12 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-09-06', '14:00 – 16:00', '', 651000, 30000, 0, 681000, 'vietqr', 'paid', 'completed', '2026-09-05 09:10:00'),
  (2, 'DH260002', 3, 1, 'CHAOBAN10', 'Trần Minh Khoa', '0933456789', 'khoa.tran@example.com', '45 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-09-19', '08:00 – 10:00', '', 672000, 30000, 40000, 662000, 'cod', 'paid', 'completed', '2026-09-18 15:40:00'),
  (3, 'DH260003', 4, NULL, NULL, 'Lê Phương Anh', '0944567890', 'phuonganh.le@example.com', '9 Trần Hưng Đạo, Phường 2, Quận 5, TP. Hồ Chí Minh', '2026-10-08', '10:00 – 12:00', '', 3200000, 30000, 0, 3230000, 'bank', 'paid', 'completed', '2026-10-02 11:05:00'),
  (4, 'DH260004', 2, NULL, NULL, 'Nguyễn Thu Hà', '0912345678', 'khach@bakery.vn', '12 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-10-15', '16:00 – 18:00', '', 713000, 30000, 0, 743000, 'vietqr', 'paid', 'completed', '2026-10-14 19:20:00'),
  (5, 'DH260005', 5, NULL, NULL, 'Phạm Quốc Bảo', '0955678901', 'bao.pham@example.com', '71 Phan Xích Long, Phường 2, Phú Nhuận, TP. Hồ Chí Minh', '2026-10-28', '10:00 – 12:00', '', 465000, 30000, 0, 495000, 'cod', 'paid', 'completed', '2026-10-27 08:30:00'),
  (6, 'DH260006', 3, NULL, NULL, 'Trần Minh Khoa', '0933456789', 'khoa.tran@example.com', '45 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-11-04', '14:00 – 16:00', '', 380000, 30000, 0, 410000, 'bank', 'unpaid', 'cancelled', '2026-11-03 13:15:00'),
  (7, 'DH260007', 4, 2, 'MAY20K', 'Lê Phương Anh', '0944567890', 'phuonganh.le@example.com', '9 Trần Hưng Đạo, Phường 2, Quận 5, TP. Hồ Chí Minh', '2026-11-12', '16:00 – 18:00', '', 893000, 30000, 20000, 903000, 'vietqr', 'paid', 'completed', '2026-11-10 10:00:00'),
  (8, 'DH260008', 2, NULL, NULL, 'Nguyễn Thu Hà', '0912345678', 'khach@bakery.vn', '12 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-11-20', '10:00 – 12:00', '', 410000, 30000, 0, 440000, 'cod', 'paid', 'completed', '2026-11-19 17:45:00'),
  (9, 'DH260009', 5, NULL, NULL, 'Phạm Quốc Bảo', '0955678901', 'bao.pham@example.com', '71 Phan Xích Long, Phường 2, Phú Nhuận, TP. Hồ Chí Minh', '2026-12-03', '14:00 – 16:00', '', 2100000, 30000, 0, 2130000, 'bank', 'paid', 'shipping', '2026-11-30 09:50:00'),
  (10, 'DH260010', 3, 1, 'CHAOBAN10', 'Trần Minh Khoa', '0933456789', 'khoa.tran@example.com', '45 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-12-03', '10:00 – 12:00', '', 550000, 30000, 55000, 525000, 'vietqr', 'paid', 'making', '2026-12-01 14:25:00'),
  (11, 'DH260011', 4, NULL, NULL, 'Lê Phương Anh', '0944567890', 'phuonganh.le@example.com', '9 Trần Hưng Đạo, Phường 2, Quận 5, TP. Hồ Chí Minh', '2026-12-04', '16:00 – 18:00', '', 800000, 30000, 0, 830000, 'cod', 'unpaid', 'making', '2026-12-01 20:05:00'),
  (12, 'DH260012', 2, NULL, NULL, 'Nguyễn Thu Hà', '0912345678', 'khach@bakery.vn', '12 Lê Lợi, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-12-06', '14:00 – 16:00', 'Viết chữ "Chúc mừng sinh nhật Mẹ" bằng kem trắng.', 730000, 30000, 0, 760000, 'vietqr', 'paid', 'pending', '2026-12-02 08:40:00'),
  (13, 'DH260013', 5, NULL, NULL, 'Phạm Quốc Bảo', '0955678901', 'bao.pham@example.com', '71 Phan Xích Long, Phường 2, Phú Nhuận, TP. Hồ Chí Minh', '2026-12-07', '10:00 – 12:00', '', 698000, 30000, 0, 728000, 'bank', 'unpaid', 'pending', '2026-12-02 16:10:00'),
  (14, 'DH260014', 3, 2, 'MAY20K', 'Trần Minh Khoa', '0933456789', 'khoa.tran@example.com', '45 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-12-05', '08:00 – 10:00', '', 570000, 30000, 20000, 580000, 'cod', 'unpaid', 'pending', '2026-12-03 07:55:00'),
  (15, 'DH260015', 4, NULL, NULL, 'Lê Phương Anh', '0944567890', 'phuonganh.le@example.com', '9 Trần Hưng Đạo, Phường 2, Quận 5, TP. Hồ Chí Minh', '2026-12-10', '10:00 – 12:00', '', 5000000, 30000, 0, 5030000, 'bank', 'unpaid', 'pending', '2026-12-03 10:30:00'),
  (16, 'DH260016', 3, 3, 'FREESHIP', 'Trần Minh Khoa', '0933456789', 'khoa.tran@example.com', '45 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh', '2026-11-24', '14:00 – 16:00', 'Giao trước 15h giúp mình để kịp tiệc bé.', 730000, 30000, 30000, 730000, 'vietqr', 'paid', 'completed', '2026-11-22 10:15:00');

-- 15. CHI TIẾT DÒNG ĐƠN HÀNG (order_items)
INSERT INTO order_items (order_id, item_type, product_id, variant_id, product_name, product_slug, product_image, size_label, flavor_label, cake_note, custom_options_json, is_made_to_order, unit_price, quantity, line_total) VALUES
  (1, 'product', 1, 2, 'Bánh kem dâu tây tươi', 'banh-kem-dau-tay-tuoi', '/assets/images/banh-kem-dau-tay.jpg', '20 cm (8–10 người)', 'Dâu tây', NULL, NULL, 1, 651000, 1, 651000),
  (2, 'product', 6, 14, 'Tiramisu cà phê Ý', 'tiramisu-cafe-y', '/assets/images/tiramisu.jpg', 'Phần 140g', 'Cà phê', NULL, NULL, 0, 95000, 4, 380000),
  (2, 'product', 9, 22, 'Croissant bơ Pháp', 'croissant-bo-phap', '/assets/images/croissant-bo.jpg', 'Hộp 4 cái', 'Bơ nguyên bản', NULL, NULL, 0, 146000, 2, 292000),
  (3, 'product', 4, 10, 'Bánh cưới ba tầng hoa tươi', 'banh-cuoi-ba-tang-hoa-tuoi', '/assets/images/banh-cuoi-ba-tang.jpg', '3 tầng (50 khách)', 'Vani và dâu', NULL, NULL, 1, 3200000, 1, 3200000),
  (4, 'product', 2, 5, 'Bánh kem socola ganache', 'banh-kem-socola-ganache', '/assets/images/banh-kem-socola.jpg', '20 cm (8–10 người)', 'Socola đen', NULL, NULL, 1, 713000, 1, 713000),
  (5, 'product', 11, 26, 'Cupcake vani hoa hồng', 'cupcake-vani-hoa-hong', '/assets/images/cupcake-vani-hoa-hong.jpg', 'Hộp 12 cái', 'Vani hồng', NULL, NULL, 0, 465000, 1, 465000),
  (6, 'product', 7, 16, 'Cheesecake chanh dây', 'cheesecake-chanh-day', '/assets/images/cheesecake-chanh-day.jpg', '16 cm', 'Chanh dây', NULL, NULL, 0, 380000, 1, 380000),
  (7, 'product', 3, 8, 'Bánh hoa quả nhiệt đới', 'banh-sinh-nhat-hoa-qua-nhiet-doi', '/assets/images/banh-sinh-nhat-hoa-qua.jpg', '20 cm (8–10 người)', 'Hoa quả mix', NULL, NULL, 1, 605000, 1, 605000),
  (7, 'product', 12, 27, 'Cupcake socola hạt phỉ', 'cupcake-socola-hat-phi', '/assets/images/cupcake-socola-hat-phi.jpg', '1 cái', 'Socola hạt phỉ', NULL, NULL, 0, 48000, 6, 288000),
  (8, 'product', 8, 18, 'Mousse xoài mặt gương', 'mousse-xoai-guong', '/assets/images/mousse-xoai.jpg', '16 cm (4–6 người)', 'Xoài', NULL, NULL, 0, 410000, 1, 410000),
  (9, 'product', 5, 12, 'Bánh cưới trắng vàng hai tầng', 'banh-cuoi-vang-trang-hai-tang', '/assets/images/banh-cuoi-vang-trang.jpg', '2 tầng (25 khách)', 'Vani', NULL, NULL, 1, 2100000, 1, 2100000),
  (10, 'product', 1, 1, 'Bánh kem dâu tây tươi', 'banh-kem-dau-tay-tuoi', '/assets/images/banh-kem-dau-tay.jpg', '16 cm (4–6 người)', 'Dâu tây', NULL, NULL, 1, 420000, 1, 420000),
  (10, 'product', 10, 23, 'Brioche sữa tươi', 'brioche-sua-tuoi', '/assets/images/brioche-sua-tuoi.jpg', 'Ổ 250g', 'Sữa tươi', NULL, NULL, 0, 65000, 2, 130000),
  (11, 'product', 13, 30, 'Bánh khúc cây Giáng sinh', 'banh-giang-sinh-log-socola', '/assets/images/banh-giang-sinh-log.jpg', 'Cỡ lớn (10 người)', 'Socola hạt dẻ', NULL, NULL, 1, 800000, 1, 800000),
  (12, 'product', 2, 4, 'Bánh kem socola ganache', 'banh-kem-socola-ganache', '/assets/images/banh-kem-socola.jpg', '16 cm (4–6 người)', 'Socola đen', NULL, NULL, 1, 460000, 1, 460000),
  (12, 'product', 11, 24, 'Cupcake vani hoa hồng', 'cupcake-vani-hoa-hong', '/assets/images/cupcake-vani-hoa-hong.jpg', '1 cái', 'Vani hồng', NULL, NULL, 0, 45000, 6, 270000),
  (13, 'product', 14, 32, 'Bánh kem Tết hoa mai', 'banh-tet-hoa-mai', '/assets/images/banh-tet-hoa-mai.jpg', '20 cm (8–10 người)', 'Bơ sữa', NULL, NULL, 1, 698000, 1, 698000),
  (14, 'product', 6, 14, 'Tiramisu cà phê Ý', 'tiramisu-cafe-y', '/assets/images/tiramisu.jpg', 'Phần 140g', 'Cà phê', NULL, NULL, 0, 95000, 2, 190000),
  (14, 'product', 7, 16, 'Cheesecake chanh dây', 'cheesecake-chanh-day', '/assets/images/cheesecake-chanh-day.jpg', '16 cm', 'Chanh dây', NULL, NULL, 0, 380000, 1, 380000),
  (15, 'product', 4, 11, 'Bánh cưới ba tầng hoa tươi', 'banh-cuoi-ba-tang-hoa-tuoi', '/assets/images/banh-cuoi-ba-tang.jpg', '4 tầng (80 khách)', 'Vani và dâu', NULL, NULL, 1, 5000000, 1, 5000000),
  (16, 'custom', NULL, NULL, 'Bánh thiết kế riêng 20 cm – 1 tầng', NULL, '/assets/images/custom-cake.jpg', '20 cm – 1 tầng (8–10 người)', 'Socola Bỉ – Kem bơ Thụy Sĩ', 'Chúc mừng sinh nhật bé Bi', '{"sizeId":"20cm-1","sizeLabel":"20 cm – 1 tầng (8–10 người)","tiers":1,"spongeId":"socola","spongeLabel":"Socola Bỉ","creamId":"buttercream","creamLabel":"Kem bơ Thụy Sĩ","colorId":"xanh-may","colorLabel":"Xanh da trời nhạt","fillingId":"mut-dau","fillingLabel":"Mứt dâu Đà Lạt","toppings":["Dâu tây tươi","Bảng tên socola"],"message":"Chúc mừng sinh nhật bé Bi","referenceImageUrl":null}', 1, 730000, 1, 730000);

-- 16. LỊCH SỬ TRẠNG THÁI ĐƠN HÀNG (order_status_history)
INSERT INTO order_status_history (order_id, status, changed_by_user_id, note, created_at) VALUES
  (1, 'pending', 2, NULL, '2026-09-05 09:10:00'),
  (1, 'making', 1, NULL, '2026-09-05 17:10:00'),
  (1, 'shipping', 1, NULL, '2026-09-06 01:10:00'),
  (1, 'completed', 1, NULL, '2026-09-06 09:10:00'),
  (2, 'pending', 3, NULL, '2026-09-18 15:40:00'),
  (2, 'making', 1, NULL, '2026-09-18 23:40:00'),
  (2, 'shipping', 1, NULL, '2026-09-19 07:40:00'),
  (2, 'completed', 1, NULL, '2026-09-19 15:40:00'),
  (3, 'pending', 4, NULL, '2026-10-02 11:05:00'),
  (3, 'making', 1, NULL, '2026-10-02 19:05:00'),
  (3, 'shipping', 1, NULL, '2026-10-03 03:05:00'),
  (3, 'completed', 1, NULL, '2026-10-03 11:05:00'),
  (4, 'pending', 2, NULL, '2026-10-14 19:20:00'),
  (4, 'making', 1, NULL, '2026-10-15 03:20:00'),
  (4, 'shipping', 1, NULL, '2026-10-15 11:20:00'),
  (4, 'completed', 1, NULL, '2026-10-15 19:20:00'),
  (5, 'pending', 5, NULL, '2026-10-27 08:30:00'),
  (5, 'making', 1, NULL, '2026-10-27 16:30:00'),
  (5, 'shipping', 1, NULL, '2026-10-28 00:30:00'),
  (5, 'completed', 1, NULL, '2026-10-28 08:30:00'),
  (6, 'pending', 3, NULL, '2026-11-03 13:15:00'),
  (6, 'cancelled', 3, 'Khách yêu cầu huỷ', '2026-11-03 16:15:00'),
  (7, 'pending', 4, NULL, '2026-11-10 10:00:00'),
  (7, 'making', 1, NULL, '2026-11-10 18:00:00'),
  (7, 'shipping', 1, NULL, '2026-11-11 02:00:00'),
  (7, 'completed', 1, NULL, '2026-11-11 10:00:00'),
  (8, 'pending', 2, NULL, '2026-11-19 17:45:00'),
  (8, 'making', 1, NULL, '2026-11-20 01:45:00'),
  (8, 'shipping', 1, NULL, '2026-11-20 09:45:00'),
  (8, 'completed', 1, NULL, '2026-11-20 17:45:00'),
  (9, 'pending', 5, NULL, '2026-11-30 09:50:00'),
  (9, 'making', 1, NULL, '2026-11-30 17:50:00'),
  (9, 'shipping', 1, NULL, '2026-12-01 01:50:00'),
  (10, 'pending', 3, NULL, '2026-12-01 14:25:00'),
  (10, 'making', 1, NULL, '2026-12-01 22:25:00'),
  (11, 'pending', 4, NULL, '2026-12-01 20:05:00'),
  (11, 'making', 1, NULL, '2026-12-02 04:05:00'),
  (12, 'pending', 2, NULL, '2026-12-02 08:40:00'),
  (13, 'pending', 5, NULL, '2026-12-02 16:10:00'),
  (14, 'pending', 3, NULL, '2026-12-03 07:55:00'),
  (15, 'pending', 4, NULL, '2026-12-03 10:30:00'),
  (16, 'pending', 3, NULL, '2026-11-22 10:15:00'),
  (16, 'making', 1, 'Bếp đã xác nhận mẫu bánh thiết kế', '2026-11-23 08:00:00'),
  (16, 'shipping', 1, 'Shipper đang giao bằng hộp giữ lạnh', '2026-11-24 13:30:00'),
  (16, 'completed', 1, 'Khách đã nhận bánh thành công', '2026-11-24 14:25:00');

-- 17. BẢN GHI THANH TOÁN (payments)
INSERT INTO payments (order_id, payment_method, amount, reference_code, bank_code, account_no, status, provider, provider_tx_id, expires_at, confirmed_at, created_at) VALUES
  (1, 'vietqr', 681000, 'TBM DH260001', 'VCB', '0123456789', 'paid', 'sepay', 'SP-SEED-260001', '2026-09-05 09:25:00', '2026-09-06 09:10:00', '2026-09-05 09:10:00'),
  (2, 'cod', 662000, 'TBM DH260002', NULL, NULL, 'paid', 'admin', NULL, NULL, '2026-09-19 15:40:00', '2026-09-18 15:40:00'),
  (3, 'bank', 3230000, 'TBM DH260003', 'VCB', '0123456789', 'paid', 'sepay', 'SP-SEED-260003', '2026-10-03 11:05:00', '2026-10-03 11:05:00', '2026-10-02 11:05:00'),
  (4, 'vietqr', 743000, 'TBM DH260004', 'VCB', '0123456789', 'paid', 'sepay', 'SP-SEED-260004', '2026-10-14 19:35:00', '2026-10-15 19:20:00', '2026-10-14 19:20:00'),
  (5, 'cod', 495000, 'TBM DH260005', NULL, NULL, 'paid', 'admin', NULL, NULL, '2026-10-28 08:30:00', '2026-10-27 08:30:00'),
  (6, 'bank', 410000, 'TBM DH260006', 'VCB', '0123456789', 'expired', NULL, NULL, '2026-11-04 13:15:00', NULL, '2026-11-03 13:15:00'),
  (7, 'vietqr', 903000, 'TBM DH260007', 'VCB', '0123456789', 'paid', 'sepay', 'SP-SEED-260007', '2026-11-10 10:15:00', '2026-11-11 10:00:00', '2026-11-10 10:00:00'),
  (8, 'cod', 440000, 'TBM DH260008', NULL, NULL, 'paid', 'admin', NULL, NULL, '2026-11-20 17:45:00', '2026-11-19 17:45:00'),
  (9, 'bank', 2130000, 'TBM DH260009', 'VCB', '0123456789', 'paid', 'admin', NULL, '2026-12-01 09:50:00', '2026-12-01 01:50:00', '2026-11-30 09:50:00'),
  (10, 'vietqr', 525000, 'TBM DH260010', 'VCB', '0123456789', 'paid', 'sepay', 'SP-SEED-260010', '2026-12-01 14:40:00', '2026-12-01 22:25:00', '2026-12-01 14:25:00'),
  (11, 'cod', 830000, 'TBM DH260011', NULL, NULL, 'pending', NULL, NULL, NULL, NULL, '2026-12-01 20:05:00'),
  (12, 'vietqr', 760000, 'TBM DH260012', 'VCB', '0123456789', 'paid', 'sepay', 'SP-SEED-260012', '2026-12-02 08:55:00', '2026-12-02 08:40:00', '2026-12-02 08:40:00'),
  (13, 'bank', 728000, 'TBM DH260013', 'VCB', '0123456789', 'pending', NULL, NULL, '2026-12-03 16:10:00', NULL, '2026-12-02 16:10:00'),
  (14, 'cod', 580000, 'TBM DH260014', NULL, NULL, 'pending', NULL, NULL, NULL, NULL, '2026-12-03 07:55:00'),
  (15, 'bank', 5030000, 'TBM DH260015', 'VCB', '0123456789', 'pending', NULL, NULL, '2026-12-04 10:30:00', NULL, '2026-12-03 10:30:00'),
  (16, 'vietqr', 730000, 'TBM DH260016', 'VCB', '0123456789', 'paid', 'sepay', 'SP-SEED-260016', '2026-11-22 10:30:00', '2026-11-24 14:25:00', '2026-11-22 10:15:00');

-- 17b. NHẬT KÝ TỒN KHO (inventory_movements): mỗi đơn có dòng sale, đơn huỷ có thêm cancel_restore;
-- tồn hiện tại = tồn đầu kỳ + nhập - bán + hoàn (stock_after của dòng cuối = product_variants.stock)
INSERT INTO inventory_movements (variant_id, change_qty, stock_after, reason, order_id, note, created_by, created_at) VALUES
  (14, 20, 20, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (15, 3, 3, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (16, 4, 4, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (17, 2, 2, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (18, 3, 3, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (21, 4, 4, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (22, 4, 4, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (23, 5, 5, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (24, 24, 24, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (25, 7, 7, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (26, 5, 5, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (27, 22, 22, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (28, 6, 6, 'restock', NULL, 'Tồn đầu kỳ khi khởi tạo dữ liệu', 1, '2026-09-01 08:00:00'),
  (14, -4, 16, 'sale', 2, 'Trừ tồn khi đặt đơn DH260002', 3, '2026-09-18 15:40:00'),
  (22, -2, 2, 'sale', 2, 'Trừ tồn khi đặt đơn DH260002', 3, '2026-09-18 15:40:00'),
  (26, -1, 4, 'sale', 5, 'Trừ tồn khi đặt đơn DH260005', 5, '2026-10-27 08:30:00'),
  (16, -1, 3, 'sale', 6, 'Trừ tồn khi đặt đơn DH260006', 3, '2026-11-03 13:15:00'),
  (16, 1, 4, 'cancel_restore', 6, 'Hoàn tồn do huỷ đơn DH260006', 3, '2026-11-03 16:15:00'),
  (27, -6, 16, 'sale', 7, 'Trừ tồn khi đặt đơn DH260007', 4, '2026-11-10 10:00:00'),
  (18, -1, 2, 'sale', 8, 'Trừ tồn khi đặt đơn DH260008', 2, '2026-11-19 17:45:00'),
  (27, -1, 15, 'adjustment', NULL, 'Kiểm kê cuối ngày lệch 1 bánh', 1, '2026-11-30 19:00:00'),
  (23, -2, 3, 'sale', 10, 'Trừ tồn khi đặt đơn DH260010', 3, '2026-12-01 14:25:00'),
  (24, -6, 18, 'sale', 12, 'Trừ tồn khi đặt đơn DH260012', 2, '2026-12-02 08:40:00'),
  (18, -2, 0, 'damaged', NULL, 'Lớp gương bị rạn khi vận chuyển nội bộ', 1, '2026-12-02 15:30:00'),
  (21, 20, 24, 'restock', NULL, 'Mẻ nướng sáng 06:00', 1, '2026-12-03 06:15:00'),
  (22, 6, 8, 'restock', NULL, 'Đóng hộp mẻ sáng', 1, '2026-12-03 06:20:00'),
  (14, -2, 14, 'sale', 14, 'Trừ tồn khi đặt đơn DH260014', 3, '2026-12-03 07:55:00'),
  (16, -1, 3, 'sale', 14, 'Trừ tồn khi đặt đơn DH260014', 3, '2026-12-03 07:55:00');

-- 18. BANNER, LỜI KHEN TRANG CHỦ, CÀI ĐẶT CỬA HÀNG & BẢN TIN
INSERT INTO banners (id, title, subtitle, image_url, link_url, sort_order, is_active) VALUES
  (1, 'Bánh kem tươi, làm mới mỗi sáng', 'Giao trong 2 giờ nội thành', '/assets/images/hero.jpg', '/banh-kem', 1, 1),
  (2, 'Thiết kế chiếc bánh của riêng bạn', 'Chọn tầng, vị, kem, màu và dòng chữ', '/assets/images/custom-cake.jpg', '/thiet-ke-banh', 2, 1),
  (3, 'Giáng sinh ngọt ngào, giảm đến 25%', 'Mã GIANGSINH25 đến hết 25/12', '/assets/images/banner-uu-dai.jpg', '/banh-kem/banh-theo-mua', 3, 1);

INSERT INTO testimonials (id, customer_name, content, rating, product_label, sort_order, is_active) VALUES
  (1, 'Nguyễn Thu Hà', 'Bánh dâu tươi ngon, kem không ngọt gắt. Giao đúng giờ, cả nhà hài lòng.', 5, 'Bánh kem dâu tây tươi', 1, 1),
  (2, 'Trần Minh Khoa', 'Đặt bánh theo yêu cầu có ghi tên con, tiệm làm đúng ý và rất đẹp.', 5, 'Bánh thiết kế riêng', 2, 1),
  (3, 'Lê Phương Anh', 'Bánh cưới ba tầng đẹp hơn mong đợi, khách mời khen ngon.', 5, 'Bánh cưới ba tầng', 3, 1);

INSERT INTO settings (setting_key, setting_value, value_type, description) VALUES
  ('shop_name', 'Tiệm Bánh Mây', 'string', 'Tên cửa hàng hiển thị trên header và phiếu in'),
  ('shop_phone', '1900 6868', 'string', 'Hotline đặt bánh'),
  ('shop_email', 'xinchao@tiembanhmay.vn', 'string', 'Email hỗ trợ khách hàng'),
  ('shop_address', '25 Nguyễn Thị Minh Khai, Quận 1, TP. Hồ Chí Minh', 'string', 'Địa chỉ cửa hàng chính'),
  ('opening_hours', '[{"day":"Thứ Hai – Thứ Sáu","hours":"07:00 – 21:00"},{"day":"Thứ Bảy – Chủ Nhật","hours":"07:30 – 22:00"}]', 'json', 'Giờ mở cửa theo ngày trong tuần'),
  ('shipping_base_fee', '30000', 'number', 'Phí giao hàng nội thành mặc định (VND)'),
  ('shipping_free_from', '500000', 'number', 'Ngưỡng miễn phí giao hàng (VND)'),
  ('shipping_min_lead_hours', '4', 'number', 'Số giờ tối thiểu cần đặt trước'),
  ('bank_id', 'VCB', 'string', 'Mã ngân hàng nhận thanh toán VietQR'),
  ('bank_account_no', '0123456789', 'string', 'Số tài khoản nhận thanh toán'),
  ('bank_account_name', 'TIEM BANH MAY', 'string', 'Tên chủ tài khoản không dấu'),
  ('seo_title', 'Tiệm Bánh Mây – Bánh kem tươi làm theo yêu cầu', 'string', 'Tiêu đề SEO mặc định toàn trang'),
  ('seo_description', 'Bánh kem sinh nhật, bánh cưới, cupcake và bánh theo yêu cầu, giao nhanh trong ngày.', 'string', 'Mô tả SEO mặc định toàn trang'),
  ('max_custom_cakes_per_day', '10', 'number', 'Số bánh làm theo đơn nhận tối đa mỗi ngày giao (bánh thiết kế riêng + sản phẩm track_stock = 0)'),
  ('show_out_of_stock', '1', 'boolean', '1 = vẫn hiển thị sản phẩm hết hàng (xếp cuối); 0 = ẩn khỏi trang khách');

INSERT INTO newsletter_subscribers (email, is_active, subscribed_at) VALUES
  ('khach@bakery.vn', 1, '2026-09-01 09:00:00'),
  ('khoa.tran@example.com', 1, '2026-10-12 14:30:00'),
  ('phuonganh.le@example.com', 1, '2026-11-05 18:15:00'),
  ('banhngot.lover@example.com', 1, '2026-11-28 11:20:00');

-- 19. PHIÊN HỘI THOẠI TRỢ LÝ AI MẪU (khách hàng và quản trị)
INSERT INTO chat_sessions (id, user_id, scope, created_at, updated_at) VALUES
  (1, 2, 'customer', '2026-12-01 10:00:00', '2026-12-01 10:03:00'),
  (2, 1, 'admin', '2026-12-03 08:30:00', '2026-12-03 08:31:00');

INSERT INTO chat_messages (session_id, sender, content, metadata_json, created_at) VALUES
  (1, 'user', 'Mình muốn tìm bánh sinh nhật cho mẹ, vị thanh ít ngọt, tầm dưới 500k.', NULL, '2026-12-01 10:00:00'),
  (1, 'assistant', 'Tiệm gợi ý hai mẫu bánh sinh nhật kem tươi ít ngọt dưới 500.000đ rất được yêu thích: Bánh kem dâu tây tươi (420.000đ) và Bánh hoa quả nhiệt đới (390.000đ). Bạn có muốn ghi lời chúc lên bánh không?', '{"suggestedProducts":[{"id":1,"slug":"banh-kem-dau-tay-tuoi","name":"Bánh kem dâu tây tươi","price":420000},{"id":3,"slug":"banh-sinh-nhat-hoa-qua-nhiet-doi","name":"Bánh hoa quả nhiệt đới","price":390000}]}', '2026-12-01 10:00:04'),
  (1, 'user', 'Cho mình đặt bánh dâu tây, ghi chữ Chúc mừng sinh nhật Mẹ nhé.', NULL, '2026-12-01 10:02:30'),
  (1, 'assistant', 'Bạn có thể bấm vào thẻ Bánh kem dâu tây tươi, nhập lời chúc vào ô Ghi chữ trên bánh và chọn khung giờ giao phù hợp nhé!', NULL, '2026-12-01 10:03:00'),
  (2, 'user', 'Hiện có bao nhiêu đơn hàng đang chờ xác nhận và đang làm bánh?', NULL, '2026-12-03 08:30:00'),
  (2, 'assistant', 'Theo thống kê mới nhất, cửa hàng hiện có 4 đơn chờ xác nhận, 2 đơn đang làm bánh và 1 đơn đang giao.', '{"sourceView":"v_order_status_counts","metrics":{"pendingOrders":4,"makingOrders":2,"shippingOrders":1}}', '2026-12-03 08:31:00');

-- 19b. NHẬT KÝ HOẠT ĐỘNG QUẢN TRỊ (24 dòng mẫu khớp dữ liệu; không lưu mật khẩu/bí mật)
INSERT INTO audit_logs (user_id, action, target_type, target_id, detail, result, ip, created_at) VALUES
  (1, 'auth.login_success', 'user', 'u1', '{"channel":"web"}', 'success', '127.0.0.1', '2026-12-03 15:05:00'),
  (8, 'auth.login_success', 'user', 'u8', '{"channel":"web"}', 'success', '127.0.0.1', '2026-12-03 14:40:00'),
  (8, 'auth.login_failed', 'user', 'u8', '{"reason":"INVALID_CREDENTIALS"}', 'failed', '127.0.0.1', '2026-12-03 14:38:00'),
  (9, 'inventory.adjust', 'product_variant', 'p9:box4', '{"before":2,"after":8,"delta":6,"reason":"import"}', 'success', '127.0.0.1', '2026-12-03 13:20:00'),
  (9, 'inventory.adjust', 'product_variant', 'p9:one', '{"before":4,"after":24,"delta":20,"reason":"import"}', 'success', '127.0.0.1', '2026-12-03 13:15:00'),
  (1, 'settings.update', 'settings', 'store', '{"maxCustomCakesPerDay":{"before":8,"after":10},"showOutOfStock":true}', 'success', '127.0.0.1', '2026-12-03 00:10:00'),
  (7, 'inventory.adjust', 'product_variant', 'p8:s16', '{"before":2,"after":0,"delta":-2,"reason":"damaged"}', 'success', '127.0.0.1', '2026-12-02 22:30:00'),
  (8, 'order.status_change', 'order', 'DH260011', '{"before":"pending","after":"making"}', 'success', '127.0.0.1', '2026-12-02 17:15:00'),
  (8, 'order.status_change', 'order', 'DH260010', '{"before":"pending","after":"making"}', 'success', '127.0.0.1', '2026-12-02 05:25:00'),
  (7, 'auth.login_success', 'user', 'u7', '{"channel":"web"}', 'success', '127.0.0.1', '2026-12-01 16:00:00'),
  (7, 'inventory.adjust', 'product_variant', 'p12:one', '{"before":16,"after":15,"delta":-1,"reason":"audit"}', 'success', '127.0.0.1', '2026-12-01 02:00:00'),
  (8, 'order.status_change', 'order', 'DH260009', '{"before":"making","after":"shipping"}', 'success', '127.0.0.1', '2026-12-01 01:05:00'),
  (1, 'role.permission_toggle', 'role', 'baker', '{"permKey":"inventory.adjust","enabled":true}', 'success', '127.0.0.1', '2026-11-25 18:20:00'),
  (1, 'settings.update', 'settings', 'bank', '{"bankId":"VCB","freeFrom":500000}', 'success', '127.0.0.1', '2026-11-20 23:45:00'),
  (7, 'order.status_change', 'order', 'DH260008', '{"before":"shipping","after":"completed"}', 'success', '127.0.0.1', '2026-11-20 01:10:00'),
  (1, 'staff.password_reset', 'user', 'u9', '{"mustChangePassword":true}', 'success', '127.0.0.1', '2026-11-15 17:00:00'),
  (9, 'staff.password_change', 'user', 'u9', '{"firstLoginReset":true}', 'success', '127.0.0.1', '2026-11-15 17:12:00'),
  (8, 'order.status_change', 'order', 'DH260007', '{"before":"shipping","after":"completed"}', 'success', '127.0.0.1', '2026-11-11 01:30:00'),
  (7, 'order.cancel', 'order', 'DH260006', '{"before":"pending","after":"cancelled","reason":"Khách yêu cầu huỷ"}', 'success', '127.0.0.1', '2026-11-03 23:15:00'),
  (1, 'staff.create', 'user', 'u9', '{"role":"baker","email":"tho@bakery.vn"}', 'success', '127.0.0.1', '2026-11-01 15:30:00'),
  (1, 'staff.lock', 'user', 'u6', '{"before":"active","after":"locked"}', 'success', '127.0.0.1', '2026-10-15 16:10:00'),
  (1, 'staff.create', 'user', 'u8', '{"role":"staff","email":"nhanvien@bakery.vn"}', 'success', '127.0.0.1', '2026-10-10 15:15:00'),
  (1, 'staff.create', 'user', 'u7', '{"role":"manager","email":"quanly@bakery.vn"}', 'success', '127.0.0.1', '2026-09-15 15:20:00'),
  (1, 'role.create', 'role', 'baker', '{"permissions":["orders.view","orders.update","inventory.view","inventory.adjust"]}', 'success', '127.0.0.1', '2026-09-01 16:00:00');

-- 20. ĐỒNG BỘ SỐ LIỆU TỔNG HỢP (rating_avg, review_count, sold_count, used_count)
-- Đảm bảo điểm đánh giá khớp bảng reviews (chỉ tính đánh giá hiển thị)
UPDATE products p
LEFT JOIN (
  SELECT product_id, ROUND(AVG(rating), 2) AS avg_rating, COUNT(*) AS cnt
  FROM reviews
  WHERE is_visible = 1
  GROUP BY product_id
) r ON r.product_id = p.id
SET p.rating_avg = COALESCE(r.avg_rating, 0.00),
    p.review_count = COALESCE(r.cnt, 0);

-- Đảm bảo sold_count khớp tổng số lượng bán ra từ các đơn không bị huỷ
UPDATE products p
LEFT JOIN (
  SELECT oi.product_id, SUM(oi.quantity) AS total_sold
  FROM order_items oi
  INNER JOIN orders o ON o.id = oi.order_id
  WHERE oi.product_id IS NOT NULL AND o.status <> 'cancelled'
  GROUP BY oi.product_id
) s ON s.product_id = p.id
SET p.sold_count = COALESCE(s.total_sold, 0);

-- Đảm bảo coupons.used_count khớp số đơn không bị huỷ đã áp dụng mã
UPDATE coupons c
LEFT JOIN (
  SELECT coupon_id, COUNT(*) AS used_cnt
  FROM orders
  WHERE coupon_id IS NOT NULL AND status <> 'cancelled'
  GROUP BY coupon_id
) u ON u.coupon_id = c.id
SET c.used_count = COALESCE(u.used_cnt, 0);
