// dashboard.js – trang tổng quan admin (số liệu và biểu đồ đầy đủ làm ở bước 13)
import { initAdminLayout } from '../../components/admin-layout.js';
import { qs } from '../../utils/dom.js';

const admin = initAdminLayout('Tổng quan');
if (admin) {
  qs('#dashboard-root').innerHTML = '<div class="card"><p style="margin:0">Khung quản trị đã sẵn sàng. Các biểu đồ thống kê sẽ hiển thị ở bước tiếp theo.</p></div>';
}
