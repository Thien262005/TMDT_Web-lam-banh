// constants.js – hằng số nghiệp vụ thuần (dùng chung cả chế độ API thật lẫn mock, không phụ thuộc mocks/)

export const PERMISSION_GROUPS = [
  {
    id: 'overview',
    label: 'Tổng quan & Phân tích',
    permissions: [
      { key: 'dashboard.view', label: 'Xem Tổng quan & Doanh thu', desc: 'Xem KPI, biểu đồ doanh thu và cảnh báo tồn kho' },
      { key: 'ai.use', label: 'Dùng Trợ lý AI phân tích', desc: 'Hỏi đáp doanh thu, đơn hàng, tồn kho với AI Admin' },
    ],
  },
  {
    id: 'catalog',
    label: 'Sản phẩm & Kho hàng',
    permissions: [
      { key: 'products.manage', label: 'Quản lý Sản phẩm & Danh mục', desc: 'Thêm, sửa, bật/tắt hiển thị và xoá bánh / danh mục' },
      { key: 'inventory.view', label: 'Xem Kho hàng & Lịch sử tồn', desc: 'Xem tồn theo kích thước và nhật ký biến động' },
      { key: 'inventory.adjust', label: 'Nhập hàng & Điều chỉnh tồn', desc: 'Nhập thêm, kiểm kê và ghi nhận hàng hỏng/huỷ' },
    ],
  },
  {
    id: 'sales',
    label: 'Đơn hàng & Khách hàng',
    permissions: [
      { key: 'orders.view', label: 'Xem Đơn hàng & In phiếu', desc: 'Tra cứu đơn, xem chi tiết và in phiếu giao bánh' },
      { key: 'orders.update', label: 'Cập nhật trạng thái đơn', desc: 'Chuyển trạng thái làm bánh, giao hàng, hoàn thành, huỷ đơn' },
      { key: 'customers.manage', label: 'Quản lý Khách hàng', desc: 'Xem danh sách khách, lịch sử mua và khoá/mở tài khoản' },
    ],
  },
  {
    id: 'system',
    label: 'Marketing & Hệ thống',
    permissions: [
      { key: 'marketing.manage', label: 'Quản lý Mã giảm giá & Banner', desc: 'Tạo/sửa/bật tắt mã khuyến mãi và banner trang chủ' },
      { key: 'settings.manage', label: 'Cấu hình Cửa hàng & VietQR', desc: 'Chỉnh thông tin tiệm, phí giao, ngân hàng, giới hạn bánh/ngày' },
      { key: 'roles.manage', label: 'Quản lý Vai trò & Phân quyền', desc: 'Tạo/sửa vai trò, chỉnh ma trận quyền và gán nhân sự' },
      { key: 'audit.view', label: 'Xem Nhật ký hoạt động', desc: 'Theo dõi lịch sử thao tác nhạy cảm và đăng nhập nội bộ' },
    ],
  },
];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.permissions);
export const ALL_PERMISSION_KEYS = ALL_PERMISSIONS.map((p) => p.key);

// Ràng buộc phụ thuộc giữa các quyền: quyền con -> danh sách quyền cha bắt buộc phải có
export const PERMISSION_DEPENDENCIES = {
  'orders.update': ['orders.view'],
  'inventory.adjust': ['inventory.view'],
  'customers.manage': ['orders.view'],
  'ai.use': ['dashboard.view'],
};

export const PERMISSION_LABEL_MAP = Object.fromEntries(ALL_PERMISSIONS.map((p) => [p.key, p.label]));

export const INVENTORY_REASONS = {
  import: 'Nhập hàng',
  audit: 'Kiểm kê',
  damaged: 'Hỏng / Huỷ',
  sale: 'Bán hàng',
  cancel_return: 'Hoàn từ đơn huỷ',
};

export const AUDIT_ACTIONS = {
  'auth.login_success': { label: 'Đăng nhập quản trị', badge: 'badge-green' },
  'auth.login_failed': { label: 'Đăng nhập thất bại', badge: 'badge-red' },
  'role.create': { label: 'Tạo vai trò', badge: 'badge-berry' },
  'role.update': { label: 'Sửa vai trò', badge: 'badge-amber' },
  'role.delete': { label: 'Xoá vai trò', badge: 'badge-red' },
  'role.permission_toggle': { label: 'Đổi quyền ma trận', badge: 'badge-amber' },
  'staff.create': { label: 'Tạo nhân sự', badge: 'badge-berry' },
  'staff.role_change': { label: 'Đổi vai trò nhân sự', badge: 'badge-amber' },
  'staff.lock': { label: 'Khoá tài khoản', badge: 'badge-red' },
  'staff.unlock': { label: 'Mở khoá tài khoản', badge: 'badge-green' },
  'staff.password_reset': { label: 'Đặt lại mật khẩu tạm', badge: 'badge-amber' },
  'staff.password_change': { label: 'Đổi mật khẩu', badge: 'badge-green' },
  'order.create': { label: 'Tạo đơn hàng', badge: 'badge-green' },
  'order.status_change': { label: 'Đổi trạng thái đơn', badge: 'badge-gray' },
  'order.cancel': { label: 'Huỷ đơn hàng', badge: 'badge-red' },
  'payment.confirm': { label: 'Xác nhận thanh toán', badge: 'badge-green' },
  'order.payment_confirm': { label: 'Xác nhận thanh toán', badge: 'badge-green' },
  'customer.lock': { label: 'Khoá khách hàng', badge: 'badge-red' },
  'customer.unlock': { label: 'Mở khoá khách hàng', badge: 'badge-green' },
  'inventory.adjust': { label: 'Điều chỉnh tồn kho', badge: 'badge-amber' },
  'product.delete': { label: 'Xoá / ẩn sản phẩm', badge: 'badge-red' },
  'category.delete': { label: 'Xoá danh mục', badge: 'badge-red' },
  'coupon.create': { label: 'Tạo mã giảm giá', badge: 'badge-berry' },
  'coupon.update': { label: 'Sửa mã giảm giá', badge: 'badge-amber' },
  'coupon.toggle': { label: 'Bật/tắt mã giảm giá', badge: 'badge-amber' },
  'coupon.delete': { label: 'Xoá mã giảm giá', badge: 'badge-red' },
  'banner.create': { label: 'Tạo banner', badge: 'badge-berry' },
  'banner.update': { label: 'Sửa banner', badge: 'badge-amber' },
  'banner.toggle': { label: 'Bật/tắt banner', badge: 'badge-amber' },
  'banner.delete': { label: 'Xoá banner', badge: 'badge-red' },
  'settings.update': { label: 'Cập nhật cài đặt', badge: 'badge-berry' },
};
