// roles.js – danh mục quyền hạn (RBAC) và các vai trò mặc định của Tiệm Bánh Mây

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

export const roles = [
  {
    code: 'admin',
    name: 'Quản trị viên',
    description: 'Toàn quyền quản trị hệ thống, cài đặt cửa hàng và phân quyền nhân sự.',
    badge: 'badge-berry',
    isSystem: true,
    permissions: [...ALL_PERMISSION_KEYS],
  },
  {
    code: 'manager',
    name: 'Quản lý cửa hàng',
    description: 'Điều hành sản phẩm, kho hàng, đơn hàng, khách hàng và khuyến mãi hàng ngày.',
    badge: 'badge-amber',
    isSystem: false,
    permissions: [
      'dashboard.view',
      'ai.use',
      'products.manage',
      'inventory.view',
      'inventory.adjust',
      'orders.view',
      'orders.update',
      'customers.manage',
      'marketing.manage',
    ],
  },
  {
    code: 'staff',
    name: 'Nhân viên bán hàng',
    description: 'Xác nhận đơn hàng, hỗ trợ khách giao nhận và kiểm tra tình trạng còn hàng.',
    badge: 'badge-green',
    isSystem: false,
    permissions: [
      'dashboard.view',
      'orders.view',
      'orders.update',
      'inventory.view',
    ],
  },
  {
    code: 'baker',
    name: 'Thợ làm bánh / Kho',
    description: 'Theo dõi đơn cần làm bánh, cập nhật tiến độ bếp và nhập/điều chỉnh mẻ bánh tồn kho.',
    badge: 'badge-gray',
    isSystem: false,
    permissions: [
      'orders.view',
      'orders.update',
      'inventory.view',
      'inventory.adjust',
    ],
  },
];
