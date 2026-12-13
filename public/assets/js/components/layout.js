// layout.js – header, footer, menu mobile dùng chung cho mọi trang khách
import { USE_MOCK, SHOP_NAME, HOTLINE, SHOP_EMAIL, SHOP_ADDRESS } from '../config.js';
import { icon, escapeHtml, qs } from '../utils/dom.js';
import { getCurrentUser, logout, bootstrapSession } from '../services/auth.js';
import { tokenStore } from '../services/http.js';
import { isStaffRole, getDefaultAdminPath } from '../services/roles.js';
import { getCartCount } from '../services/cart.js';
import { initCustomerChat } from './chat-widget.js';
import { initCarousels } from './carousel.js';
import { showToast } from './toast.js';
import { installImageFallback } from '../utils/image-fallback.js';

const NAV_LINKS = [
  { href: '/banh-kem/banh-sinh-nhat', label: 'Bánh sinh nhật' },
  { href: '/banh-kem/banh-cuoi', label: 'Bánh cưới' },
  { href: '/banh-kem/banh-lanh', label: 'Bánh lạnh' },
  { href: '/banh-kem/banh-theo-mua', label: 'Theo mùa' },
  { href: '/thiet-ke-banh', label: 'Thiết kế bánh', highlight: true },
];

function isCurrent(href) {
  return window.location.pathname.replace(/\/$/, '') === href;
}

function brandHtml() {
  return `<a href="/" class="brand" aria-label="${SHOP_NAME} – về trang chủ">
    <span class="brand-mark">${icon('cloud', 'filled')}</span>
    <span class="brand-name">${SHOP_NAME}</span>
  </a>`;
}

function searchFormHtml(id) {
  return `<form class="header-search" role="search" action="/banh-kem" method="get" data-search-form>
    <label for="${id}" class="sr-only">Tìm bánh</label>
    <input id="${id}" name="q" type="search" maxlength="60" placeholder="Tìm bánh, hương vị..." autocomplete="off">
    <button type="submit" aria-label="Tìm kiếm">${icon('search')}</button>
  </form>`;
}

function accountLink(user) {
  if (!user) return { href: '/dang-nhap', label: 'Đăng nhập', icon: 'person' };
  return {
    href: isStaffRole(user.role) ? getDefaultAdminPath(user) : '/tai-khoan',
    label: isStaffRole(user.role) ? 'Trang quản trị – ' + user.fullName : 'Tài khoản của ' + user.fullName,
    icon: 'account_circle',
  };
}

function headerHtml() {
  const user = getCurrentUser();
  const account = accountLink(user);
  const navHtml = NAV_LINKS.map((link) => {
    const current = isCurrent(link.href) ? ' aria-current="page"' : '';
    const cls = link.highlight ? ' class="nav-highlight"' : '';
    return `<a href="${link.href}"${cls}${current}>${link.highlight ? icon('brush', 'icon-sm') : ''}${link.label}</a>`;
  }).join('');
  const mobileNav = ['<a href="/"' + (isCurrent('') ? ' aria-current="page"' : '') + '>' + icon('home') + 'Trang chủ</a>']
    .concat(NAV_LINKS.map((link) => `<a href="${link.href}"${link.highlight ? ' class="nav-highlight"' : ''}${isCurrent(link.href) ? ' aria-current="page"' : ''}>${icon(link.highlight ? 'brush' : 'cake')}${link.label}</a>`))
    .concat(['<a href="/don-hang">' + icon('receipt_long') + 'Đơn hàng của tôi</a>'])
    .concat(user && isStaffRole(user.role) ? [`<a href="${escapeHtml(getDefaultAdminPath(user))}">` + icon('dashboard') + 'Trang quản trị</a>'] : [])
    .concat([user ? '<a href="#" data-logout>' + icon('logout') + 'Đăng xuất</a>' : '<a href="/dang-nhap">' + icon('login') + 'Đăng nhập / Đăng ký</a>'])
    .join('');

  return `
    <div class="topbar"><p>${icon('local_shipping', 'icon-sm')}Miễn phí giao hàng đơn từ 500.000 ₫ – Đặt trước tối thiểu 4 giờ</p></div>
    <div class="container header-inner">
      <button type="button" class="icon-btn menu-toggle" data-open-menu aria-label="Mở menu" aria-haspopup="dialog">${icon('menu')}</button>
      ${brandHtml()}
      <nav class="main-nav" aria-label="Menu chính">${navHtml}</nav>
      ${searchFormHtml('header-search')}
      <div class="header-actions">
        <button type="button" class="icon-btn search-toggle" data-toggle-search aria-expanded="false" aria-controls="header-search-bar" aria-label="Mở tìm kiếm">${icon('search')}</button>
        <a href="${account.href}" class="icon-btn" aria-label="${escapeHtml(account.label)}">${icon(account.icon, user ? 'filled' : '')}</a>
        <a href="/gio-hang" class="icon-btn" data-cart-link aria-label="Giỏ hàng">${icon('shopping_cart')}<span class="cart-count" data-cart-count hidden></span></a>
      </div>
    </div>
    <div class="header-search-bar" id="header-search-bar" hidden>
      <div class="container">${searchFormHtml('header-search-expand')}</div>
    </div>
    <dialog class="mobile-menu" aria-label="Menu" data-mobile-menu>
      <div class="mobile-menu-inner">
        <div class="mobile-menu-head">${brandHtml()}<button type="button" class="icon-btn" data-close-menu aria-label="Đóng menu">${icon('close')}</button></div>
        <form class="header-search" style="display:block;width:100%" role="search" action="/banh-kem" method="get">
          <label for="mobile-search" class="sr-only">Tìm bánh</label>
          <input id="mobile-search" name="q" type="search" maxlength="60" placeholder="Tìm bánh, hương vị...">
          <button type="submit" aria-label="Tìm kiếm">${icon('search')}</button>
        </form>
        <nav class="mobile-nav" aria-label="Menu di động">${mobileNav}</nav>
        <div class="mobile-contact"><strong>Cần tư vấn nhanh?</strong><br>
          <a href="tel:${HOTLINE.replace(/\s/g, '')}" class="row" style="gap:.5rem;min-height:2.75rem">${icon('call', 'icon-sm')}<strong>${HOTLINE}</strong></a></div>
      </div>
    </dialog>`;
}

function footerHtml() {
  const shop = [
    ['/banh-kem/banh-sinh-nhat', 'Bánh sinh nhật'], ['/banh-kem/banh-cuoi', 'Bánh cưới'], ['/banh-kem/banh-lanh', 'Bánh lạnh'],
    ['/banh-kem/cupcake', 'Cupcake'], ['/thiet-ke-banh', 'Thiết kế bánh theo yêu cầu'],
  ];
  const help = [['/don-hang', 'Tra cứu đơn hàng'], ['/tai-khoan', 'Tài khoản của tôi'], ['/gio-hang', 'Giỏ hàng'], ['/dang-nhap', 'Đăng nhập']];
  const list = (items) => items.map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('');
  return `
    <div class="container footer-grid">
      <div>
        ${brandHtml()}
        <p style="margin-top:1rem;max-width:20rem;font-size:.875rem">Bánh kem tươi làm mỗi ngày bằng bơ, trứng và trái cây thật. Chiếc bánh nào cũng có thể làm theo ý bạn.</p>
      </div>
      <nav aria-label="Danh mục bánh"><h2>Cửa hàng</h2><ul>${list(shop)}</ul></nav>
      <nav aria-label="Hỗ trợ khách hàng"><h2>Hỗ trợ</h2><ul>${list(help)}</ul></nav>
      <div>
        <h2>Liên hệ</h2>
        <ul class="footer-contact">
          <li>${icon('location_on', 'icon-sm')}<span>${SHOP_ADDRESS}</span></li>
          <li>${icon('call', 'icon-sm')}<a href="tel:${HOTLINE.replace(/\s/g, '')}">${HOTLINE}</a></li>
          <li>${icon('mail', 'icon-sm')}<a href="mailto:${SHOP_EMAIL}">${SHOP_EMAIL}</a></li>
          <li>${icon('schedule', 'icon-sm')}<span>07:00 – 21:00 mỗi ngày</span></li>
        </ul>
      </div>
    </div>
    <div class="footer-bottom"><div class="container">
      <p>© ${new Date().getFullYear()} ${SHOP_NAME}. Đồ án môn Thương mại điện tử.</p>
      <p>${icon('lock', 'icon-sm')}Thanh toán mô phỏng, không phát sinh giao dịch thật.</p>
    </div></div>`;
}

function updateCartCount() {
  const badge = qs('[data-cart-count]');
  const link = qs('[data-cart-link]');
  if (!badge) return;
  const count = getCartCount();
  badge.hidden = count === 0;
  badge.textContent = count > 99 ? '99+' : String(count);
  link.setAttribute('aria-label', `Giỏ hàng, ${count} sản phẩm`);
}

// Gọi 1 lần ở đầu mỗi trang khách
export function initLayout() {
  installImageFallback();
  const headerEl = qs('#site-header');
  const footerEl = qs('#site-footer');
  if (headerEl) headerEl.innerHTML = headerHtml();
  if (footerEl) footerEl.innerHTML = footerHtml();

  // Bật/tắt thanh tìm kiếm gọn khi chiều rộng < 1280px
  const searchBtn = qs('[data-toggle-search]');
  const searchBar = qs('#header-search-bar');
  if (searchBtn && searchBar) {
    searchBtn.addEventListener('click', () => {
      const opening = searchBar.hidden;
      searchBar.hidden = !opening;
      searchBtn.setAttribute('aria-expanded', String(opening));
      if (opening) qs('input', searchBar)?.focus();
    });
    searchBar.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        searchBar.hidden = true;
        searchBtn.setAttribute('aria-expanded', 'false');
        searchBtn.focus();
      }
    });
  }

  // Menu mobile (dialog native)
  const dialog = qs('[data-mobile-menu]');
  if (dialog) {
    qs('[data-open-menu]').addEventListener('click', () => dialog.showModal());
    qs('[data-close-menu]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); }); // bấm nền để đóng
  }

  // Đăng xuất
  const logoutLink = qs('[data-logout]');
  if (logoutLink) {
    logoutLink.addEventListener('click', async (event) => {
      event.preventDefault();
      await logout();
      window.location.href = '/';
    });
  }

  updateCartCount();
  window.addEventListener('cart:changed', updateCartCount);
  window.addEventListener('storage', updateCartCount); // đồng bộ giữa các tab
  initCarousels();
  initCustomerChat();

  const flashError = sessionStorage.getItem('tbm_flash_error');
  if (flashError) {
    sessionStorage.removeItem('tbm_flash_error');
    showToast(flashError, 'error');
  }

  // Khi chạy API thật và có token: làm mới phiên từ GET /api/auth/me để đồng bộ quyền / trạng thái khoá
  if (!USE_MOCK && tokenStore.get()) {
    const prevSnapshot = JSON.stringify(getCurrentUser());
    bootstrapSession().then((fresh) => {
      const nextSnapshot = JSON.stringify(fresh);
      if (nextSnapshot !== prevSnapshot && headerEl) {
        headerEl.innerHTML = headerHtml();
        updateCartCount();
        window.dispatchEvent(new CustomEvent('session:refreshed', { detail: fresh }));
      }
    });
  }
}
