// Mật khẩu mock: admin -> Admin@123 ; nhân sự -> Staff@123 ; khách -> Khach@123
export const users = [
  { id: 'u1', role: 'admin', fullName: 'Quản trị Tiệm Bánh Mây', email: 'admin@bakery.vn', phone: '0901234567', password: 'Admin@123', isLocked: false, mustChangePassword: false, createdAt: '2025-08-01', addresses: [] },
  { id: 'u7', role: 'manager', fullName: 'Trần Quốc Huy', email: 'quanly@bakery.vn', phone: '0902345678', password: 'Staff@123', isLocked: false, mustChangePassword: false, createdAt: '2025-09-15', addresses: [] },
  { id: 'u8', role: 'staff', fullName: 'Phạm Minh Thư', email: 'nhanvien@bakery.vn', phone: '0903456789', password: 'Staff@123', isLocked: false, mustChangePassword: false, createdAt: '2025-10-10', addresses: [] },
  { id: 'u9', role: 'baker', fullName: 'Nguyễn Hoàng Long', email: 'tho@bakery.vn', phone: '0904567890', password: 'Staff@123', isLocked: false, mustChangePassword: false, createdAt: '2025-11-01', addresses: [] },
  {
    id: 'u2', role: 'customer', fullName: 'Nguyễn Thu Hà', email: 'khach@bakery.vn', phone: '0912345678', password: 'Khach@123', isLocked: false, createdAt: '2025-11-12',
    addresses: [
      { id: 'a1', label: 'Nhà riêng', fullName: 'Nguyễn Thu Hà', phone: '0912345678', line: '12 Lê Lợi', ward: 'Phường Bến Nghé', district: 'Quận 1', city: 'TP. Hồ Chí Minh', isDefault: true },
      { id: 'a2', label: 'Công ty', fullName: 'Nguyễn Thu Hà', phone: '0912345678', line: '88 Điện Biên Phủ', ward: 'Phường Đa Kao', district: 'Quận 1', city: 'TP. Hồ Chí Minh', isDefault: false },
    ],
  },
  { id: 'u3', role: 'customer', fullName: 'Trần Minh Khoa', email: 'khoa.tran@example.com', phone: '0933456789', password: 'Khach@123', isLocked: false, createdAt: '2026-01-20', addresses: [{ id: 'a3', label: 'Nhà riêng', fullName: 'Trần Minh Khoa', phone: '0933456789', line: '45 Nguyễn Huệ', ward: 'Phường Bến Nghé', district: 'Quận 1', city: 'TP. Hồ Chí Minh', isDefault: true }] },
  { id: 'u4', role: 'customer', fullName: 'Lê Phương Anh', email: 'phuonganh.le@example.com', phone: '0944567890', password: 'Khach@123', isLocked: false, createdAt: '2026-04-08', addresses: [{ id: 'a4', label: 'Nhà riêng', fullName: 'Lê Phương Anh', phone: '0944567890', line: '9 Trần Hưng Đạo', ward: 'Phường 2', district: 'Quận 5', city: 'TP. Hồ Chí Minh', isDefault: true }] },
  { id: 'u5', role: 'customer', fullName: 'Phạm Quốc Bảo', email: 'bao.pham@example.com', phone: '0955678901', password: 'Khach@123', isLocked: false, createdAt: '2026-08-15', addresses: [{ id: 'a5', label: 'Nhà riêng', fullName: 'Phạm Quốc Bảo', phone: '0955678901', line: '71 Phan Xích Long', ward: 'Phường 2', district: 'Phú Nhuận', city: 'TP. Hồ Chí Minh', isDefault: true }] },
  { id: 'u6', role: 'customer', fullName: 'Võ Ngọc Diễm', email: 'diem.vo@example.com', phone: '0966789012', password: 'Khach@123', isLocked: true, createdAt: '2026-10-02', addresses: [{ id: 'a6', label: 'Nhà riêng', fullName: 'Võ Ngọc Diễm', phone: '0966789012', line: '30 Cách Mạng Tháng Tám', ward: 'Phường 10', district: 'Quận 3', city: 'TP. Hồ Chí Minh', isDefault: true }] },
]


