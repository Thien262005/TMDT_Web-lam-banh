// catalog.js – trang danh mục: tìm kiếm, lọc, sắp xếp, phân trang.
// Trạng thái bộ lọc nằm trên URL (vd /banh-kem/banh-sinh-nhat?occasion=sinh-nhat&sort=price-asc&page=2)
// nên có thể chia sẻ link và nút Back của trình duyệt hoạt động đúng.
import { initLayout } from '../../components/layout.js';
import { productCardHtml, productSkeletonHtml } from '../../components/product-card.js';
import { renderPagination } from '../../components/pagination.js';
import { listCategories, listProducts, getFilterOptions } from '../../services/products.js';
import { escapeHtml, icon, qs, qsa, getPathSegment, setPageMeta } from '../../utils/dom.js';

initLayout();

const PAGE_SIZE = 9;
const PRICE_RANGES = [
  { id: '', label: 'Tất cả mức giá' },
  { id: '0-200000', label: 'Dưới 200.000 ₫' },
  { id: '200000-400000', label: '200.000 – 400.000 ₫' },
  { id: '400000-800000', label: '400.000 – 800.000 ₫' },
  { id: '800000-', label: 'Trên 800.000 ₫' },
];

let categories = [];
let options = { occasions: [], flavors: [] };
let state = readStateFromUrl();

// ---------- Đọc / ghi trạng thái trên URL ----------
function readStateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return {
    category: getPathSegment(1) || '',
    q: (params.get('q') || '').slice(0, 60),
    occasion: params.get('occasion') || '',
    flavor: params.get('flavor') || '',
    price: params.get('price') || '',
    inStockOnly: params.get('inStock') === '1',
    sort: params.get('sort') || 'popular',
    page: Math.max(1, Number(params.get('page')) || 1),
  };
}

function buildUrl(s) {
  const params = new URLSearchParams();
  if (s.q) params.set('q', s.q);
  if (s.occasion) params.set('occasion', s.occasion);
  if (s.flavor) params.set('flavor', s.flavor);
  if (s.price) params.set('price', s.price);
  if (s.inStockOnly) params.set('inStock', '1');
  if (s.sort && s.sort !== 'popular') params.set('sort', s.sort);
  if (s.page > 1) params.set('page', s.page);
  const query = params.toString();
  return (s.category ? '/banh-kem/' + encodeURIComponent(s.category) : '/banh-kem') + (query ? '?' + query : '');
}

// Đổi bộ lọc: về trang 1, cập nhật URL (không tải lại trang) rồi nạp dữ liệu
function updateState(changes, { keepPage = false } = {}) {
  state = Object.assign({}, state, changes);
  if (!keepPage && !('page' in changes)) state.page = 1;
  history.pushState(null, '', buildUrl(state));
  syncControls();
  loadProducts();
}

window.addEventListener('popstate', () => {
  state = readStateFromUrl();
  syncControls();
  loadProducts();
});

// ---------- Bộ lọc ----------
function radioGroup(name, items, selected) {
  return items.map((item) => `
    <label class="choice"><input type="radio" name="${name}" value="${escapeHtml(item.id)}" ${item.id === selected ? 'checked' : ''}>
    <span class="choice-label">${escapeHtml(item.label)}</span></label>`).join('');
}

function renderFilters() {
  const withAll = (label, list) => [{ id: '', label }].concat(list);
  qs('#filter-category').insertAdjacentHTML('beforeend', radioGroup('category', withAll('Tất cả bánh', categories.map((c) => ({ id: c.slug, label: c.name }))), state.category));
  qs('#filter-price').insertAdjacentHTML('beforeend', radioGroup('price', PRICE_RANGES, state.price));
  qs('#filter-occasion').insertAdjacentHTML('beforeend', radioGroup('occasion', withAll('Mọi dịp', options.occasions.map((o) => ({ id: o.slug, label: o.name }))), state.occasion));
  qs('#filter-flavor').insertAdjacentHTML('beforeend', radioGroup('flavor', withAll('Mọi vị', options.flavors.map((f) => ({ id: f.slug, label: f.name }))), state.flavor));
}

// Đồng bộ các ô nhập với state (khi bấm Back hoặc xoá lọc)
function syncControls() {
  ['category', 'price', 'occasion', 'flavor'].forEach((name) => {
    const radio = qsa(`#filter-form input[name="${name}"]`).find((el) => el.value === state[name]);
    if (radio) radio.checked = true;
  });
  const inStockBox = qs('#filter-in-stock');
  if (inStockBox) inStockBox.checked = !!state.inStockOnly;
  qs('#catalog-q').value = state.q;
  qs('#catalog-sort').value = state.sort;
  renderChips();
  renderHeading();
}

function activeFilters() {
  const list = [];
  const find = (arr, key, val) => (arr.find((x) => x[key] === val) || {}).name;
  if (state.category) list.push({ key: 'category', label: find(categories, 'slug', state.category) });
  if (state.occasion) list.push({ key: 'occasion', label: 'Dịp: ' + find(options.occasions, 'slug', state.occasion) });
  if (state.flavor) list.push({ key: 'flavor', label: 'Vị: ' + find(options.flavors, 'slug', state.flavor) });
  if (state.price) list.push({ key: 'price', label: (PRICE_RANGES.find((p) => p.id === state.price) || {}).label });
  if (state.inStockOnly) list.push({ key: 'inStockOnly', label: 'Chỉ hiện còn hàng' });
  if (state.q) list.push({ key: 'q', label: 'Từ khoá: ' + state.q });
  return list.filter((f) => f.label);
}

function renderChips() {
  const filters = activeFilters();
  qs('#active-chips').innerHTML = filters.map((f) => `<li><button type="button" data-clear="${f.key}" aria-label="Bỏ lọc ${escapeHtml(f.label)}">${escapeHtml(f.label)}${icon('close', 'icon-sm')}</button></li>`).join('');
  const badge = qs('#filter-count');
  badge.hidden = filters.length === 0;
  badge.textContent = filters.length;
}

function renderHeading() {
  const category = categories.find((c) => c.slug === state.category);
  const title = category ? category.name : state.q ? `Kết quả cho “${state.q}”` : 'Tất cả bánh kem';
  qs('#catalog-title').textContent = title;
  qs('#catalog-desc').textContent = category ? category.description : 'Bánh làm mới mỗi ngày. Lọc theo giá, dịp hoặc hương vị để tìm chiếc bánh vừa ý.';
  const crumbs = ['<li><a href="/">Trang chủ</a></li>'];
  if (category) crumbs.push('<li><a href="/banh-kem">Bánh kem</a></li>', `<li><span aria-current="page">${escapeHtml(category.name)}</span></li>`);
  else crumbs.push('<li><span aria-current="page">Bánh kem</span></li>');
  qs('#catalog-breadcrumb').innerHTML = crumbs.join('');
  setPageMeta({
    title: (category ? category.name : 'Bánh kem') + ' | Tiệm Bánh Mây',
    description: category ? `${category.name} – ${category.description} Giao nhanh trong ngày.` : undefined,
    url: window.location.origin + (state.category ? '/banh-kem/' + state.category : '/banh-kem'),
  });
}

// ---------- Nạp sản phẩm ----------
async function loadProducts() {
  const grid = qs('#catalog-grid');
  grid.setAttribute('aria-busy', 'true');
  grid.innerHTML = productSkeletonHtml(6);
  qs('#catalog-count').textContent = 'Đang tải...';
  const [minPrice, maxPrice] = state.price ? state.price.split('-') : ['', ''];
  try {
    const result = await listProducts({
      q: state.q, category: state.category, occasion: state.occasion, flavor: state.flavor,
      minPrice, maxPrice, inStockOnly: state.inStockOnly, sort: state.sort, page: state.page, pageSize: PAGE_SIZE,
    });
    if (result.items.length === 0) {
      grid.innerHTML = `<div class="state-box" style="grid-column:1/-1">${icon('search_off')}<h3>Chưa tìm thấy bánh phù hợp</h3><p class="muted">Thử bỏ bớt bộ lọc hoặc đổi từ khoá khác.</p><button type="button" class="btn" id="empty-reset">Xóa bộ lọc</button></div>`;
      qs('#empty-reset').addEventListener('click', resetAll);
      qs('#catalog-count').textContent = 'Không có kết quả.';
      qs('#catalog-pagination').innerHTML = '';
    } else {
      grid.innerHTML = result.items.map((p) => productCardHtml(p)).join('');
      qs('#catalog-count').textContent = `Hiển thị ${result.items.length} trong ${result.total} bánh`;
      renderPagination(qs('#catalog-pagination'), {
        page: result.page, totalPages: result.totalPages,
        onChange: (page) => { updateState({ page }, { keepPage: true }); qs('#results-title').scrollIntoView({ behavior: 'smooth' }); },
      });
    }
  } catch (error) {
    grid.innerHTML = `<div class="state-box" style="grid-column:1/-1">${icon('error')}<p>Không tải được danh sách bánh.</p><button type="button" class="btn btn-secondary" id="retry">Thử lại</button></div>`;
    qs('#retry').addEventListener('click', loadProducts);
    qs('#catalog-count').textContent = '';
  } finally {
    grid.setAttribute('aria-busy', 'false');
  }
}

function resetAll() {
  updateState({ category: '', q: '', occasion: '', flavor: '', price: '', inStockOnly: false, sort: 'popular' });
}

// ---------- Sự kiện ----------
qs('#filter-form').addEventListener('change', (event) => {
  const input = event.target;
  if (input.name === 'inStockOnly') {
    updateState({ inStockOnly: input.checked });
  } else if (input.name) {
    updateState({ [input.name]: input.value });
  }
});
qs('#filter-reset').addEventListener('click', resetAll);
qs('#catalog-sort').addEventListener('change', (event) => updateState({ sort: event.target.value }));
qs('#catalog-bar').addEventListener('submit', (event) => {
  event.preventDefault();
  updateState({ q: qs('#catalog-q').value.trim().slice(0, 60) });
});
qs('#active-chips').addEventListener('click', (event) => {
  const button = event.target.closest('[data-clear]');
  if (button) {
    const key = button.dataset.clear;
    updateState({ [key]: key === 'inStockOnly' ? false : '' });
  }
});

// Trên màn hình rộng, bộ lọc luôn mở; trên mobile thì thu gọn
const panel = qs('#filters-panel');
const desktop = window.matchMedia('(min-width: 56rem)');
function syncPanel() { panel.open = desktop.matches; }
desktop.addEventListener('change', syncPanel);
syncPanel();

// ---------- Khởi động ----------
(async function start() {
  try {
    [categories, options] = await Promise.all([listCategories(), getFilterOptions()]);
  } catch (error) {
    // Không có danh mục vẫn hiển thị được sản phẩm
  }
  renderFilters();
  syncControls();
  if (state.category && !categories.find((c) => c.slug === state.category)) {
    qs('#catalog-grid').innerHTML = `<div class="state-box" style="grid-column:1/-1">${icon('help')}<h3>Không có danh mục này</h3><a class="btn" href="/banh-kem">Xem tất cả bánh</a></div>`;
    qs('#catalog-count').textContent = '';
    return;
  }
  loadProducts();
})();

