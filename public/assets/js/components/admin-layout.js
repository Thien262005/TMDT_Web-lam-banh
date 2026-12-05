// admin-layout.js – layout quản trị dùng chung, guard phân quyền admin, sidebar thu gọn, dark/light mode
import { SHOP_NAME } from '../config.js';
import { getCurrentUser, logout } from '../services/auth.js';
import { escapeHtml, icon, qs, qsa } from '../utils/dom.js';
import { installImageFallback } from '../utils/image-fallback.js';

const THEME_KEY = 'tbm_admin_theme';
const COLLAPSE_KEY = 'tbm_admin_sidebar_collapsed';

const ADMIN_NAV = [
  { href: '/admin', label: 'Tổng quan', icon: 'dashboard' },
  { href: '/admin/san-pham', label: 'Sản phẩm', icon: 'cake' },
  { href: '/admin/kho-hang', label: 'Kho hàng', icon: 'inventory_2' },
  { href: '/admin/danh-muc', label: 'Danh mục', icon: 'category' },
  { href: '/admin/don-hang', label: 'Đơn hàng', icon: 'receipt_long' },
  { href: '/admin/khach-hang', label: 'Khách hàng', icon: 'group' },
  { href: '/admin/ma-giam-gia', label: 'Mã giảm giá', icon: 'local_offer' },
  { href: '/admin/banner', label: 'Banner trang chủ', icon: 'view_carousel' },
  { href: '/admin/cai-dat', label: 'Cài đặt', icon: 'settings' },
  { href: '/admin/tro-ly-ai', label: 'Trợ lý AI', icon: 'smart_toy' },
];

// Kiểm tra quyền trước khi hiển thị bất kỳ nội dung quản trị nào
export function requireAdmin() {
  const user = getCurrentUser();
  if (!user) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.replace('/dang-nhap?next=' + next);
    return null;
  }
  if (user.role !== 'admin') {
    sessionStorage.setItem('tbm_flash_error', 'Tài khoản khách hàng không có quyền vào khu vực quản trị.');
    window.location.replace('/');
    return null;
  }
  return user;
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem(THEME_KEY, theme);
  const btn = qs('#admin-theme-btn');
  if (btn) {
    const isDark = theme === 'dark';
    btn.innerHTML = icon(isDark ? 'light_mode' : 'dark_mode');
    btn.setAttribute('aria-label', isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối');
    btn.setAttribute('title', isDark ? 'Giao diện sáng' : 'Giao diện tối');
  }
}

function isNavCurrent(href) {
  const path = window.location.pathname.replace(/\/$/, '') || '/admin';
  if (href === '/admin') return path === '/admin';
  return path === href || path.startsWith(href + '/');
}

function navLinksHtml() {
  return ADMIN_NAV.map((item) => {
    const current = isNavCurrent(item.href) ? ' aria-current="page"' : '';
    return `<a href="${item.href}" title="${escapeHtml(item.label)}"${current}>${icon(item.icon)}<span class="admin-nav-text">${escapeHtml(item.label)}</span></a>`;
  }).join('');
}

// Khởi tạo layout admin cho từng trang. Trả về user nếu hợp lệ, null nếu bị chuyển hướng.
export function initAdminLayout(pageTitle = 'Quản trị') {
  const user = requireAdmin();
  if (!user) return null;
  installImageFallback();

  const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
  const collapsed = localStorage.getItem(COLLAPSE_KEY) === '1';

  const shell = qs('#admin-shell');
  const mainContent = qs('#admin-page-content');
  const contentHtml = mainContent ? mainContent.innerHTML : '';
  const contentClass = mainContent && mainContent.className ? ' ' + mainContent.className.trim() : '';

  shell.className = 'admin-shell' + (collapsed ? ' is-collapsed' : '');
  shell.innerHTML = `
    <aside class="admin-sidebar" aria-label="Menu quản trị">
      <div class="admin-sidebar-head">
        <span class="admin-brand-mark">${icon('cloud', 'filled')}</span>
        <span class="admin-brand-text">${escapeHtml(SHOP_NAME)}</span>
      </div>
      <nav class="admin-nav" aria-label="Điều hướng quản trị">${navLinksHtml()}</nav>
      <div class="admin-sidebar-foot">
        <a href="/" title="Xem cửa hàng">${icon('storefront')}<span class="admin-nav-text">Xem cửa hàng</span></a>
        <button type="button" data-admin-logout title="Đăng xuất">${icon('logout')}<span class="admin-nav-text">Đăng xuất</span></button>
      </div>
    </aside>

    <div class="admin-main">
      <header class="admin-topbar">
        <div class="row" style="gap:.5rem">
          <button type="button" class="icon-btn admin-mobile-toggle" id="admin-mobile-open" aria-label="Mở menu quản trị" aria-haspopup="dialog">${icon('menu')}</button>
          <button type="button" class="icon-btn admin-desktop-toggle" id="admin-collapse-btn" aria-label="Thu gọn hoặc mở rộng thanh bên">${icon(collapsed ? 'menu' : 'menu_open')}</button>
          <nav class="breadcrumb" aria-label="Đường dẫn">
            <ol>
              <li><a href="/admin">Quản trị</a></li>
              <li><span aria-current="page">${escapeHtml(pageTitle)}</span></li>
            </ol>
          </nav>
        </div>
        <div class="row" style="gap:.5rem">
          <button type="button" class="icon-btn" id="admin-theme-btn" aria-label="Đổi giao diện sáng tối"></button>
          <span class="badge admin-user-badge">${escapeHtml(user.fullName)}</span>
        </div>
      </header>
      <main id="main" tabindex="-1" class="admin-content${escapeHtml(contentClass)}"></main>
    </div>

    <dialog class="admin-mobile-drawer" id="admin-mobile-dialog" aria-label="Menu quản trị">
      <div class="mobile-menu-inner" style="padding:1rem">
        <div class="mobile-menu-head">
          <strong>${escapeHtml(SHOP_NAME)} – Admin</strong>
          <button type="button" class="icon-btn" id="admin-mobile-close" aria-label="Đóng menu">${icon('close')}</button>
        </div>
        <nav class="admin-nav" style="padding:0">${navLinksHtml()}</nav>
        <div class="admin-sidebar-foot" style="padding:.5rem 0 0">
          <a href="/">${icon('storefront')}<span>Xem cửa hàng</span></a>
          <button type="button" data-admin-logout>${icon('logout')}<span>Đăng xuất</span></button>
        </div>
      </div>
    </dialog>`;

  const mainEl = qs('#main', shell);
  mainEl.innerHTML = contentHtml;

  applyTheme(savedTheme);

  // Bật/tắt chế độ tối
  qs('#admin-theme-btn').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  // Thu gọn sidebar desktop
  qs('#admin-collapse-btn').addEventListener('click', () => {
    const isNextCollapsed = !shell.classList.contains('is-collapsed');
    shell.classList.toggle('is-collapsed', isNextCollapsed);
    localStorage.setItem(COLLAPSE_KEY, isNextCollapsed ? '1' : '0');
    qs('#admin-collapse-btn').innerHTML = icon(isNextCollapsed ? 'menu' : 'menu_open');
  });

  // Drawer mobile
  const drawer = qs('#admin-mobile-dialog');
  qs('#admin-mobile-open').addEventListener('click', () => drawer.showModal());
  qs('#admin-mobile-close').addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', (e) => { if (e.target === drawer) drawer.close(); });

  // Đăng xuất
  qsa('[data-admin-logout]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await logout();
      window.location.href = '/dang-nhap';
    });
  });

  return user;
}
