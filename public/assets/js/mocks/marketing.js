export const coupons = [
  { id: 'cp1', code: 'CHAOBAN10', description: 'Giảm 10% cho đơn đầu tiên (tối đa 60.000đ)', type: 'percent', value: 10, maxDiscount: 60000, minOrder: 200000, startsAt: '2026-01-01', expiresAt: '2027-12-31', usageLimit: 500, used: 112, isActive: true },
  { id: 'cp2', code: 'MAY20K', description: 'Giảm 20.000đ cho đơn từ 300.000đ', type: 'fixed', value: 20000, maxDiscount: null, minOrder: 300000, startsAt: '2026-06-01', expiresAt: '2027-06-30', usageLimit: 1000, used: 340, isActive: true },
  { id: 'cp3', code: 'FREESHIP', description: 'Miễn phí giao hàng cho đơn từ 500.000đ', type: 'shipping', value: 30000, maxDiscount: null, minOrder: 500000, startsAt: '2026-01-01', expiresAt: '2027-12-31', usageLimit: null, used: 87, isActive: true },
  { id: 'cp4', code: 'GIANGSINH25', description: 'Giảm 25% bánh theo mùa Giáng sinh', type: 'percent', value: 25, maxDiscount: 150000, minOrder: 400000, startsAt: '2026-12-01', expiresAt: '2026-12-25', usageLimit: 200, used: 14, isActive: true },
  { id: 'cp5', code: 'HETHAN', description: 'Mã đã hết hạn (dùng để kiểm thử)', type: 'percent', value: 15, maxDiscount: 50000, minOrder: 0, startsAt: '2025-01-01', expiresAt: '2025-12-31', usageLimit: 100, used: 100, isActive: false },
]

export const banners = [
  { id: 'b1', title: 'Bánh kem tươi, làm mới mỗi sáng', subtitle: 'Giao trong 2 giờ nội thành', image: '/assets/images/hero.jpg', link: '/banh-kem', isActive: true, order: 1 },
  { id: 'b2', title: 'Thiết kế chiếc bánh của riêng bạn', subtitle: 'Chọn tầng, vị, kem, màu và dòng chữ', image: '/assets/images/custom-cake.jpg', link: '/thiet-ke-banh', isActive: true, order: 2 },
  { id: 'b3', title: 'Giáng sinh ngọt ngào, giảm đến 25%', subtitle: 'Mã GIANGSINH25 đến hết 25/12', image: '/assets/images/banner-uu-dai.jpg', link: '/banh-kem/banh-theo-mua', isActive: true, order: 3 },
]

export const testimonials = [
  { id: 't1', name: 'Nguyễn Thu Hà', text: 'Bánh dâu tươi ngon, kem không ngọt gắt. Giao đúng giờ, cả nhà hài lòng.', rating: 5, product: 'Bánh kem dâu tây tươi' },
  { id: 't2', name: 'Trần Minh Khoa', text: 'Đặt bánh theo yêu cầu có ghi tên con, tiệm làm đúng ý và rất đẹp.', rating: 5, product: 'Bánh thiết kế riêng' },
  { id: 't3', name: 'Lê Phương Anh', text: 'Bánh cưới ba tầng đẹp hơn mong đợi, khách mời khen ngon.', rating: 5, product: 'Bánh cưới ba tầng' },
]

export const settings = {
  shopName: 'Tiệm Bánh Mây',
  phone: '1900 6868',
  email: 'xinchao@tiembanhmay.vn',
  address: '25 Nguyễn Thị Minh Khai, Quận 1, TP. Hồ Chí Minh',
  openingHours: [
    { day: 'Thứ Hai – Thứ Sáu', hours: '07:00 – 21:00' },
    { day: 'Thứ Bảy – Chủ Nhật', hours: '07:30 – 22:00' },
  ],
  shipping: { baseFee: 30000, freeFrom: 500000, minLeadHours: 4 },
  bank: { bankId: 'VCB', accountNo: '0123456789', accountName: 'TIEM BANH MAY' },
  maxCustomCakesPerDay: 10,
  showOutOfStock: true,
  seo: { title: 'Tiệm Bánh Mây – Bánh kem tươi làm theo yêu cầu', description: 'Bánh kem sinh nhật, bánh cưới, cupcake và bánh theo yêu cầu, giao nhanh trong ngày.' },
}


