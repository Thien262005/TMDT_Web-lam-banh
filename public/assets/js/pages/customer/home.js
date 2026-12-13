// home.js – trang chủ: nạp danh mục, bánh bán chạy, bánh mới, ưu đãi, đánh giá; form bản tin
import { initLayout } from '../../components/layout.js';
import { initCarousel } from '../../components/carousel.js';
import { productCardHtml, productSkeletonHtml } from '../../components/product-card.js';
import { showToast } from '../../components/toast.js';
import { listCategories, listProducts } from '../../services/products.js';
import { addToCart, getCartItems } from '../../services/cart.js';
import { getSizeStockInfo } from '../../services/inventory.js';
import { listPublicCoupons } from '../../services/coupons.js';
import {
  listTestimonials,
  subscribeNewsletter,
  listBanners,
  selectActiveBanners,
  DEFAULT_BANNER_IMAGE,
} from '../../services/settings.js';
import { escapeHtml, icon, qs, starsHtml } from '../../utils/dom.js';
import { validateEmail, validateForm, attachLiveValidation } from '../../utils/validate.js';

initLayout();

// Hiển thị lỗi tải dữ liệu trong một khu vực, kèm nút thử lại
function showError(container, retry) {
  container.innerHTML = `<div class="state-box" style="grid-column:1/-1">${icon('error')}<p>Không tải được dữ liệu.</p><button type="button" class="btn btn-secondary">Thử lại</button></div>`;
  qs('button', container).addEventListener('click', retry);
}

async function loadCategories() {
  const box = qs('#home-categories');
  try {
    const categories = await listCategories();
    box.innerHTML = categories.map((c) => `
      <a class="bento-item" href="/banh-kem/${escapeHtml(c.slug)}">
        <img src="${escapeHtml(c.image)}" alt="" width="400" height="500" loading="lazy">
        <span class="bento-label"><strong>${escapeHtml(c.name)}</strong><span>${escapeHtml(c.description)}</span></span>
      </a>`).join('');
  } catch (error) {
    showError(box, loadCategories);
  }
}

let bestsellerItems = [];

async function loadBestsellers() {
  const box = qs('#home-bestsellers');
  box.innerHTML = productSkeletonHtml(4);
  try {
    const result = await listProducts({ featured: 'bestseller', pageSize: 4, sort: 'popular' });
    bestsellerItems = result.items;
    // Thẻ đầu: nổi bật dọc; thẻ thứ 4: nổi bật ngang 55/45; hai thẻ giữa giữ gọn
    box.innerHTML = bestsellerItems.map((p, idx) => {
      const featured = idx === 0 ? 'tall' : idx === 3 ? 'wide' : null;
      return productCardHtml(p, { featured });
    }).join('');
  } catch (error) {
    showError(box, loadBestsellers);
  }
}

// Thêm nhanh 1 bánh size/vị mặc định vào giỏ từ thẻ nổi bật (không kích hoạt link bao thẻ)
qs('#home-bestsellers').addEventListener('click', (event) => {
  const btn = event.target.closest('[data-quick-add]');
  if (!btn) return;
  event.preventDefault();
  event.stopPropagation();
  const product = bestsellerItems.find((p) => String(p.id) === String(btn.dataset.quickAdd));
  if (!product) return;
  const availSize = product.trackStock
    ? (product.sizes || []).find((s) => (Number(s.stock) || 0) > 0) || (product.sizes && product.sizes[0])
    : (product.sizes && product.sizes[0]);
  const size = availSize || { id: 'default', label: 'Tiêu chuẩn', priceDelta: 0 };
  const stockInfo = getSizeStockInfo(product, size);
  if (stockInfo.trackStock) {
    if (stockInfo.stock <= 0) {
      showToast(`"${product.name}" hiện đã hết hàng.`, 'error');
      return;
    }
    const inCartQty = getCartItems()
      .filter((i) => i.productId === product.id && (i.sizeId === size.id || i.sizeLabel === size.label))
      .reduce((s, i) => s + i.quantity, 0);
    if (inCartQty + 1 > stockInfo.stock) {
      showToast(`"${product.name}" (${size.label}) chỉ còn ${stockInfo.stock} sản phẩm trong kho.`, 'error');
      return;
    }
  }
  const flavor = (product.flavorOptions && product.flavorOptions[0]) || { id: 'default', label: 'Truyền thống' };
  const unitPrice = product.price + (size.priceDelta || 0);
  addToCart({
    key: [product.id, size.id, flavor.id, ''].join('__'),
    type: 'product',
    productId: product.id,
    slug: product.slug,
    name: product.name,
    image: product.image,
    sizeId: size.id,
    sizeLabel: size.label,
    flavorLabel: flavor.label,
    note: '',
    unitPrice,
    trackStock: Boolean(product.trackStock),
    quantity: 1,
  });
  showToast(`Đã thêm "${product.name}" vào giỏ hàng`);
});

async function loadProductRow(selector, params) {
  const box = qs(selector);
  box.innerHTML = productSkeletonHtml(4);
  try {
    const result = await listProducts(params);
    box.innerHTML = result.items.map((p) => productCardHtml(p)).join('');
  } catch (error) {
    showError(box, () => loadProductRow(selector, params));
  }
}

async function loadCoupons() {
  const box = qs('#home-coupons');
  try {
    const coupons = await listPublicCoupons();
    box.innerHTML = coupons.slice(0, 3).map((c) => `
      <li class="coupon">
        <div><span class="coupon-code">${escapeHtml(c.code)}</span><p>${escapeHtml(c.description)}</p></div>
        <button type="button" class="btn btn-secondary btn-sm" data-copy="${escapeHtml(c.code)}" aria-label="Sao chép mã ${escapeHtml(c.code)}">Sao chép</button>
      </li>`).join('');
  } catch (error) {
    box.innerHTML = '';
  }
}

// Sao chép mã giảm giá khi bấm nút
qs('#home-coupons').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-copy]');
  if (!button) return;
  try {
    await navigator.clipboard.writeText(button.dataset.copy);
    showToast('Đã sao chép mã ' + button.dataset.copy);
  } catch (error) {
    showToast('Không sao chép được, hãy chép thủ công.', 'error');
  }
});

async function loadTestimonials() {
  const box = qs('#home-testimonials');
  try {
    const items = await listTestimonials();
    box.innerHTML = items.map((t) => `
      <figure class="quote">
        ${starsHtml(t.rating)}
        <blockquote>“${escapeHtml(t.text)}”</blockquote>
        <figcaption><strong>${escapeHtml(t.name)}</strong> – ${escapeHtml(t.product)}</figcaption>
      </figure>`).join('');
  } catch (error) {
    box.innerHTML = '';
  }
}

// Form bản tin
const newsletterForm = qs('#newsletter-form');
const newsletterRules = { email: validateEmail };
attachLiveValidation(newsletterForm, newsletterRules);
newsletterForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!validateForm(newsletterForm, newsletterRules)) return;
  const button = qs('button[type="submit"]', newsletterForm);
  button.disabled = true;
  try {
    await subscribeNewsletter(newsletterForm.elements.email.value.trim());
    newsletterForm.innerHTML = `<p class="newsletter-ok" role="status">${icon('check_circle')}Cảm ơn bạn! Chúng tôi sẽ gửi ưu đãi tới email của bạn.</p>`;
  } catch (error) {
    button.disabled = false;
    showToast(error.message, 'error');
  }
});

function bannerSlideHtml(banner) {
  return `
    <article class="promo-slide">
      <img src="${escapeHtml(banner.image)}" alt="${escapeHtml(banner.title || 'Ưu đãi Tiệm Bánh Mây')}" width="1600" height="900" loading="lazy">
      <div class="promo-main-body">
        <h3>${escapeHtml(banner.title)}</h3>
        ${banner.subtitle ? `<p>${escapeHtml(banner.subtitle)}</p>` : ''}
        <a class="btn btn-berry" href="${escapeHtml(banner.link)}">Xem ưu đãi</a>
      </div>
    </article>`;
}

function attachBannerImageFallback(rootEl) {
  rootEl.querySelectorAll('img').forEach((img) => {
    img.addEventListener('error', () => {
      if (img.dataset.fallbackApplied) {
        img.style.display = 'none';
        return;
      }
      img.dataset.fallbackApplied = '1';
      img.src = DEFAULT_BANNER_IMAGE;
    });
  });
}

async function loadPromoBanner() {
  const box = qs('#home-banner');
  if (!box) return;
  try {
    const banners = selectActiveBanners(await listBanners());
    if (!banners.length) return;

    if (banners.length === 1) {
      box.classList.remove('is-carousel');
      const promo = banners[0];
      box.innerHTML = `
        <img src="${escapeHtml(promo.image)}" alt="${escapeHtml(promo.title || 'Ưu đãi Tiệm Bánh Mây')}" width="1600" height="900" loading="lazy">
        <div class="promo-main-body">
          <h3>${escapeHtml(promo.title)}</h3>
          ${promo.subtitle ? `<p>${escapeHtml(promo.subtitle)}</p>` : ''}
          <a class="btn btn-berry" href="${escapeHtml(promo.link)}">Xem ưu đãi</a>
        </div>`;
      attachBannerImageFallback(box);
      return;
    }

    box.classList.add('is-carousel');
    box.innerHTML = `<div class="promo-carousel-track" aria-label="Các ưu đãi đang chạy">${banners.map(bannerSlideHtml).join('')}</div>`;
    attachBannerImageFallback(box);
    const track = qs('.promo-carousel-track', box);
    if (track) initCarousel(track);
  } catch (error) {
    /* giữ nội dung mặc định trong HTML */
  }
}

loadCategories();
loadBestsellers();
loadProductRow('#home-new', { pageSize: 6, sort: 'newest' });
loadPromoBanner();
loadCoupons();
loadTestimonials();
