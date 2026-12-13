// admin-layout.js – layout quản trị dùng chung, guard phân quyền admin, sidebar thu gọn, dark/light mode
import { USE_MOCK, SHOP_NAME } from '../config.js';
import { getCurrentUser, logout, bootstrapSession } from '../services/auth.js';
import { tokenStore } from '../services/http.js';
import {
  ADMIN_NAV,
  ADMIN_NAV_GROUPS,
  isStaffRole,
  getRoleByCode,
  getVisibleAdminNav,
  hasAnyPermission,
  getDefaultAdminPath,
  getImpersonationOrigin,
  exitStaffPreview,
} from '../services/roles.js';
import { escapeHtml, icon, qs, qsa } from '../utils/dom.js';
import { installImageFallback } from '../utils/image-fallback.js';

const THEME_KEY = 'tbm_admin_theme';
const COLLAPSE_KEY = 'tbm_admin_sidebar_collapsed';

// Kiểm tra quyền trước khi hiển thị bất kỳ nội dung quản trị nào
export function requireAdmin() {
  const user = getCurrentUser();
  if (!user) {
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    window.location.replace('/dang-nhap?next=' + next);
    return null;
  }
  if (!isStaffRole(user.role)) {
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

function navLinksHtml(user) {
  const visible = getVisibleAdminNav(user);
  return ADMIN_NAV_GROUPS
    .map((group) => {
      const items = visible.filter((item) => item.group === group.id);
      if (items.length === 0) return '';
      const links = items
        .map((item) => {
          const current = isNavCurrent(item.href) ? ' aria-current="page"' : '';
          return `<a href="${item.href}" title="${escapeHtml(item.label)}"${current}>${icon(item.icon)}<span class="admin-nav-text">${escapeHtml(item.label)}</span></a>`;
        })
        .join('');
      return `<div class="admin-nav-group" data-group="${escapeHtml(group.id)}">
        <div class="admin-nav-group-label" aria-hidden="true">${escapeHtml(group.label)}</div>
        ${links}
      </div>`;
    })
    .filter(Boolean)
    .join('');
}

// Khởi tạo layout admin cho từng trang. Trả về user nếu có quyền, null nếu bị chặn.
export function initAdminLayout(pageTitle = 'Quản trị') {
  const user = requireAdmin();
  if (!user) return null;
  installImageFallback();

  // Nếu nhân sự bắt buộc đổi mật khẩu ở lần đầu đăng nhập, chỉ cho phép vào /admin/doi-mat-khau
  const currentPath = window.location.pathname.replace(/\/$/, '') || '/admin';
  if (user.mustChangePassword && currentPath !== '/admin/doi-mat-khau') {
    window.location.replace('/admin/doi-mat-khau');
    return null;
  }

  const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
  const collapsed = localStorage.getItem(COLLAPSE_KEY) === '1';
  const roleObj = USE_MOCK ? getRoleByCode(user.role) : null;
  const roleLabel = (roleObj && roleObj.name) || user.roleName || user.role;
  const roleBadge = (roleObj && roleObj.badge) || user.roleBadge || (user.role === 'admin' ? 'badge-berry' : 'badge-gray');
  const origin = USE_MOCK ? getImpersonationOrigin() : null;
  const isForcePasswordMode = Boolean(user.mustChangePassword && currentPath === '/admin/doi-mat-khau');

  const currentNav = ADMIN_NAV.find((item) => isNavCurrent(item.href));
  const allowed = isForcePasswordMode || !currentNav || hasAnyPermission(user, currentNav.perms);

  const shell = qs('#admin-shell');
  const mainContent = qs('#admin-page-content');
  const contentHtml = mainContent ? mainContent.innerHTML : '';
  const contentClass = mainContent && mainContent.className ? ' ' + mainContent.className.trim() : '';

  const previewBanner = origin
    ? `<div class="admin-preview-bar" role="status">
        <span>${icon('visibility', 'icon-sm')}Đang xem thử với tài khoản <strong>${escapeHtml(user.fullName)}</strong> (${escapeHtml(roleLabel)})</span>
        <button type="button" class="btn btn-sm btn-secondary" id="exit-preview-btn">${icon('undo', 'icon-sm')}Quay lại ${escapeHtml(origin.fullName)}</button>
      </div>`
    : '';

  shell.className = 'admin-shell' + (collapsed ? ' is-collapsed' : '');
  shell.innerHTML = `
    <aside class="admin-sidebar" aria-label="Menu quản trị">
      <div class="admin-sidebar-head">
        <span class="admin-brand-mark">${icon('cloud', 'filled')}</span>
        <span class="admin-brand-text">${escapeHtml(SHOP_NAME)}</span>
      </div>
      <nav class="admin-nav" aria-label="Điều hướng quản trị">${isForcePasswordMode ? '' : navLinksHtml(user)}</nav>
      <div class="admin-sidebar-foot">
        <a href="/" title="Xem cửa hàng">${icon('storefront')}<span class="admin-nav-text">Xem cửa hàng</span></a>
        <button type="button" data-admin-logout title="Đăng xuất">${icon('logout')}<span class="admin-nav-text">Đăng xuất</span></button>
      </div>
    </aside>

    <div class="admin-main">
      ${previewBanner}
      <header class="admin-topbar">
        <div class="row" style="gap:.5rem">
          <button type="button" class="icon-btn admin-mobile-toggle" id="admin-mobile-open" aria-label="Mở menu quản trị" aria-haspopup="dialog">${icon('menu')}</button>
          <button type="button" class="icon-btn admin-desktop-toggle" id="admin-collapse-btn" aria-label="Thu gọn hoặc mở rộng thanh bên">${icon(collapsed ? 'menu' : 'menu_open')}</button>
          <nav class="breadcrumb" aria-label="Đường dẫn">
            <ol>
              <li><a href="${escapeHtml(getDefaultAdminPath(user))}">Quản trị</a></li>
              <li><span aria-current="page">${escapeHtml(pageTitle)}</span></li>
            </ol>
          </nav>
        </div>
        <div class="row" style="gap:.5rem">
          <button type="button" class="icon-btn" id="admin-theme-btn" aria-label="Đổi giao diện sáng tối"></button>
          <span class="badge ${escapeHtml(roleBadge)} admin-role-badge">${escapeHtml(roleLabel)}</span>
          <span class="badge admin-user-badge">${escapeHtml(user.fullName)}</span>
        </div>
      </header>
      <main id="main" tabindex="-1" class="admin-content${escapeHtml(contentClass)}"></main>
    </div>

    <dialog class="admin-mobile-drawer" id="admin-mobile-dialog" aria-label="Menu quản trị">
      <div class="mobile-menu-inner admin-mobile-inner">
        <div class="mobile-menu-head">
          <strong>${escapeHtml(SHOP_NAME)} – Admin</strong>
          <button type="button" class="icon-btn" id="admin-mobile-close" aria-label="Đóng menu">${icon('close')}</button>
        </div>
        <nav class="admin-nav" aria-label="Điều hướng quản trị di động">${isForcePasswordMode ? '' : navLinksHtml(user)}</nav>
        <div class="admin-sidebar-foot">
          <a href="/" title="Xem cửa hàng">${icon('storefront')}<span>Xem cửa hàng</span></a>
          <button type="button" data-admin-logout title="Đăng xuất">${icon('logout')}<span>Đăng xuất</span></button>
        </div>
      </div>
    </dialog>`;

  const mainEl = qs('#main', shell);
  if (allowed) {
    mainEl.innerHTML = contentHtml;
  } else {
    const fallbackHref = getDefaultAdminPath(user);
    mainEl.innerHTML = `
      <div class="card state-box" style="margin-top:1rem" data-forbidden-page="403">
        ${icon('lock')}
        <span class="badge badge-red" style="margin-bottom:.25rem">Lỗi 403</span>
        <h1 style="font-size:1.5rem;margin:.25rem 0 0">Không có quyền truy cập</h1>
        <p class="muted" style="max-width:30rem;margin:.25rem 0 1rem">Vai trò <strong>${escapeHtml(roleLabel)}</strong> chưa được cấp quyền mở mục <strong>${escapeHtml(pageTitle)}</strong>. Liên hệ Quản trị viên để được cấp thêm quyền.</p>
        <div class="row" style="justify-content:center">
          <a class="btn btn-berry" href="${escapeHtml(fallbackHref)}">${icon('arrow_back', 'icon-sm')}Về trang được phép</a>
        </div>
      </div>`;
  }

  applyTheme(savedTheme);

  const exitBtn = qs('#exit-preview-btn');
  if (exitBtn) {
    exitBtn.addEventListener('click', () => {
      exitStaffPreview();
      window.location.href = '/admin/phan-quyen';
    });
  }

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

  // Khi chạy API thật và có token: gọi GET /api/auth/me để đồng bộ quyền, trạng thái khoá và mustChangePassword
  if (!USE_MOCK && tokenStore.get()) {
    const prevRole = user.role;
    const prevPerms = JSON.stringify(user.permissions || []);
    const prevForce = Boolean(user.mustChangePassword);
    bootstrapSession().then((fresh) => {
      if (!fresh) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.replace('/dang-nhap?next=' + next);
        return;
      }
      if (!isStaffRole(fresh.role)) {
        window.location.replace('/');
        return;
      }
      if (fresh.mustChangePassword && currentPath !== '/admin/doi-mat-khau') {
        window.location.replace('/admin/doi-mat-khau');
        return;
      }
      const nextPerms = JSON.stringify(fresh.permissions || []);
      if (fresh.role !== prevRole || nextPerms !== prevPerms || Boolean(fresh.mustChangePassword) !== prevForce) {
        window.location.reload();
      }
    });
  }

  return allowed ? user : null;
}
