// product.js – trang chi tiết sản phẩm: gallery, chọn size/vị, thêm vào giỏ, đánh giá, bánh liên quan, JSON-LD
import { initLayout } from '../../components/layout.js';
import { initCarousels } from '../../components/carousel.js';
import { productCardHtml, getCategoryName } from '../../components/product-card.js';
import { showToast } from '../../components/toast.js';
import { getProduct, listRelatedProducts, listProductReviews, createProductReview } from '../../services/products.js';
import { addToCart, getCartItems } from '../../services/cart.js';
import { getProductStockSummary, getSizeStockInfo, STOCK_STATUS } from '../../services/inventory.js';
import { getCurrentUser } from '../../services/auth.js';
import { escapeHtml, icon, qs, qsa, getPathSegment, starsHtml, setPageMeta } from '../../utils/dom.js';
import { formatVND, formatDate } from '../../utils/format.js';
import { validateName, validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

initLayout();

const slug = getPathSegment(1);
const root = qs('#product-root');
let product = null;
let selectedSize = null;
let selectedFlavor = null;
let quantity = 1;

function updateJsonLd(p) {
  let script = qs('#product-jsonld');
  if (!script) {
    script = document.createElement('script');
    script.id = 'product-jsonld';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  const url = window.location.origin + '/san-pham/' + p.slug;
  const catName = getCategoryName(p.categorySlug) || 'Bánh kem';
  script.textContent = JSON.stringify([
    {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: p.name,
      image: [window.location.origin + p.image],
      description: p.shortDescription,
      sku: p.id,
      brand: { '@type': 'Brand', name: 'Tiệm Bánh Mây' },
      offers: {
        '@type': 'Offer',
        url,
        priceCurrency: 'VND',
        price: p.price,
        availability: getProductStockSummary(p).status === STOCK_STATUS.OUT
          ? 'https://schema.org/OutOfStock'
          : 'https://schema.org/InStock',
      },
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: p.rating,
        reviewCount: p.reviewCount,
      },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: window.location.origin + '/' },
        { '@type': 'ListItem', position: 2, name: 'Bánh kem', item: window.location.origin + '/banh-kem' },
        { '@type': 'ListItem', position: 3, name: catName, item: window.location.origin + '/banh-kem/' + p.categorySlug },
        { '@type': 'ListItem', position: 4, name: p.name, item: url },
      ],
    },
  ]);
}

function getMaxAllowedQty() {
  const info = getSizeStockInfo(product, selectedSize);
  if (!info.trackStock) return 20;
  return Math.max(0, info.stock);
}

function updatePriceDisplay() {
  const unitPrice = product.price + (selectedSize ? selectedSize.priceDelta : 0);
  const oldPrice = product.originalPrice ? product.originalPrice + (selectedSize ? selectedSize.priceDelta : 0) : null;
  qs('#detail-price').textContent = formatVND(unitPrice);
  const oldEl = qs('#detail-old-price');
  if (oldEl) {
    oldEl.hidden = !oldPrice;
    oldEl.textContent = oldPrice ? formatVND(oldPrice) : '';
  }
  updateStockDisplay();
}

function updateStockDisplay() {
  const info = getSizeStockInfo(product, selectedSize);
  const gallery = qs('.gallery-main');
  const statusEl = qs('#detail-stock-status');
  const tagEl = qs('#detail-stock-tag');
  const addBtn = qs('#add-to-cart-btn');
  const buyBtn = qs('#buy-now-btn');
  const incBtn = qs('#qty-inc');
  const decBtn = qs('#qty-dec');
  const qtyVal = qs('#qty-val');
  const maxHint = qs('#detail-qty-hint');

  const isOut = info.trackStock && info.stock <= 0;
  const isLow = info.trackStock && info.stock > 0 && info.stock <= info.threshold;

  if (gallery) gallery.classList.toggle('is-out-of-stock', isOut);

  if (statusEl) {
    if (isOut) {
      statusEl.innerHTML = '<span class="badge badge-red">Hết hàng</span><span class="muted" style="font-size:.875rem">Kích thước này hiện tạm hết. Vui lòng chọn kích thước khác hoặc quay lại sau.</span>';
    } else if (isLow) {
      statusEl.innerHTML = `<span class="badge badge-amber">Chỉ còn ${info.stock}</span><span class="muted" style="font-size:.875rem">Sắp hết hàng cho kích thước này.</span>`;
    } else if (info.trackStock) {
      statusEl.innerHTML = `<span class="badge badge-green">Còn hàng (${info.stock})</span>`;
    } else {
      statusEl.innerHTML = '<span class="badge badge-gray">Làm mới theo đơn</span>';
    }
  }

  if (tagEl) {
    const discount = product.originalPrice ? Math.round((1 - product.price / product.originalPrice) * 100) : 0;
    if (isOut) tagEl.innerHTML = '<span class="badge badge-red">Hết hàng</span>';
    else if (isLow) tagEl.innerHTML = `<span class="badge badge-amber">Chỉ còn ${info.stock}</span>`;
    else if (discount > 0) tagEl.innerHTML = `<span class="badge badge-berry">Giảm ${discount}%</span>`;
    else if (product.isNew) tagEl.innerHTML = '<span class="badge badge-green">Bánh mới</span>';
    else tagEl.innerHTML = '';
  }

  const maxQty = getMaxAllowedQty();
  if (isOut) {
    quantity = 0;
    if (qtyVal) qtyVal.textContent = '0';
  } else {
    quantity = Math.max(1, Math.min(quantity || 1, maxQty));
    if (qtyVal) qtyVal.textContent = String(quantity);
  }

  if (decBtn) decBtn.disabled = isOut || quantity <= 1;
  if (incBtn) incBtn.disabled = isOut || quantity >= maxQty;
  if (addBtn) {
    addBtn.disabled = isOut;
    addBtn.innerHTML = isOut
      ? `${icon('production_quantity_limits')}Hết hàng`
      : `${icon('add_shopping_cart')}Thêm vào giỏ hàng`;
  }
  if (buyBtn) buyBtn.disabled = isOut;
  if (maxHint) {
    maxHint.textContent = info.trackStock && !isOut ? `Tối đa ${maxQty} sản phẩm hiện có` : '';
  }
}

function renderBreadcrumb(p) {
  const catName = getCategoryName(p.categorySlug) || 'Bánh kem';
  qs('#product-breadcrumb').innerHTML = `
    <li><a href="/">Trang chủ</a></li>
    <li><a href="/banh-kem">Bánh kem</a></li>
    <li><a href="/banh-kem/${escapeHtml(p.categorySlug)}">${escapeHtml(catName)}</a></li>
    <li><span aria-current="page">${escapeHtml(p.name)}</span></li>`;
}

function renderProduct(p) {
  const images = p.gallery && p.gallery.length ? p.gallery : [p.image];
  const discount = p.originalPrice ? Math.round((1 - p.price / p.originalPrice) * 100) : 0;
  // Ưu tiên chọn size đầu tiên còn hàng nếu bánh theo dõi tồn kho
  const firstAvail = p.trackStock
    ? (p.sizes || []).find((s) => (Number(s.stock) || 0) > 0) || p.sizes[0]
    : p.sizes[0];
  selectedSize = firstAvail || { id: 'default', label: 'Tiêu chuẩn', priceDelta: 0 };
  selectedFlavor = (p.flavorOptions && p.flavorOptions[0]) || { id: 'default', label: 'Truyền thống' };
  const threshold = Number.isFinite(Number(p.lowStockThreshold)) ? Number(p.lowStockThreshold) : 5;

  const sizesHtml = p.sizes.map((s) => {
    const sStock = Math.max(0, Number(s.stock) || 0);
    const outMark = p.trackStock && sStock <= 0;
    const lowMark = p.trackStock && sStock > 0 && sStock <= threshold;
    const stockHint = outMark ? ' – Hết hàng' : lowMark ? ` – còn ${sStock}` : '';
    return `
      <label class="choice${outMark ? ' is-unavailable' : ''}">
        <input type="radio" name="size" value="${escapeHtml(s.id)}" ${s.id === selectedSize.id ? 'checked' : ''}>
        <span class="choice-label">${escapeHtml(s.label)}${s.priceDelta ? ` (+${formatVND(s.priceDelta)})` : ''}${stockHint}</span>
      </label>`;
  }).join('');

  const flavorsHtml = (p.flavorOptions || [selectedFlavor]).map((f, idx) => `
    <label class="choice">
      <input type="radio" name="flavor" value="${escapeHtml(f.id)}" ${idx === 0 ? 'checked' : ''}>
      <span class="choice-label">${escapeHtml(f.label)}</span>
    </label>`).join('');

  const thumbsHtml = images.length > 1
    ? `<div class="gallery-thumbs">${images.map((src, i) => `
        <button type="button" class="gallery-thumb" data-img="${escapeHtml(src)}" aria-current="${i === 0 ? 'true' : 'false'}" aria-label="Xem ảnh ${i + 1}">
          <img src="${escapeHtml(src)}" alt="" width="160" height="200">
        </button>`).join('')}</div>`
    : '';

  root.innerHTML = `
    <div class="product-detail">
      <div>
        <div class="gallery-main">
          <img id="gallery-active" src="${escapeHtml(images[0])}" alt="${escapeHtml(p.name)}" width="800" height="1000" fetchpriority="high">
          <div class="product-card-tags" id="detail-stock-tag">
            ${discount > 0 ? `<span class="badge badge-berry">Giảm ${discount}%</span>` : (p.isNew ? '<span class="badge badge-green">Bánh mới</span>' : '')}
          </div>
        </div>
        ${thumbsHtml}
      </div>

      <div class="stack">
        <div>
          <span class="badge">${escapeHtml(getCategoryName(p.categorySlug))}</span>
          <h1 style="font-size:clamp(1.75rem,4vw,2.5rem);margin-top:.5rem">${escapeHtml(p.name)}</h1>
          <div class="row muted" style="font-size:.95rem">
            ${starsHtml(p.rating)}
            <strong id="detail-rating-text">${p.rating} (${p.reviewCount} đánh giá)</strong>
            <span>• Đã bán ${p.sold}</span>
          </div>
        </div>

        <p>${escapeHtml(p.shortDescription)}</p>

        <div class="product-price-box">
          <span class="price" id="detail-price">${formatVND(p.price)}</span>
          <span class="price-old" id="detail-old-price" ${p.originalPrice ? '' : 'hidden'}>${p.originalPrice ? formatVND(p.originalPrice) : ''}</span>
        </div>
        <div class="row" id="detail-stock-status" style="gap:.5rem"></div>

        <form id="add-cart-form">
          <fieldset class="choice-group">
            <legend>Kích thước</legend>
            ${sizesHtml}
          </fieldset>

          <fieldset class="choice-group">
            <legend>Hương vị</legend>
            ${flavorsHtml}
          </fieldset>

          <div class="field">
            <label for="cake-greeting">Lời chúc ghi trên bánh (tuỳ chọn, miễn phí)</label>
            <input class="input" id="cake-greeting" name="note" type="text" maxlength="40" placeholder="Ví dụ: Chúc mừng sinh nhật Mẹ">
          </div>

          <div class="row" style="align-items:center">
            <span class="label" style="font-weight:600;font-size:.875rem">Số lượng</span>
            <div class="qty">
              <button type="button" id="qty-dec" aria-label="Giảm số lượng">${icon('remove')}</button>
              <output id="qty-val" aria-live="polite">1</output>
              <button type="button" id="qty-inc" aria-label="Tăng số lượng">${icon('add')}</button>
            </div>
            <span class="muted" id="detail-qty-hint" style="font-size:.8125rem"></span>
          </div>

          <div class="product-actions">
            <button type="submit" id="add-to-cart-btn" class="btn btn-lg">${icon('add_shopping_cart')}Thêm vào giỏ hàng</button>
            <button type="button" id="buy-now-btn" class="btn btn-lg btn-berry">${icon('bolt')}Đặt mua ngay</button>
          </div>
        </form>

        <ul class="product-info-list">
          <li>${icon('schedule', 'icon-sm')}<span>Làm mới trong ngày. Đặt trước tối thiểu 4 giờ (bánh cưới trước 5 ngày).</span></li>
          <li>${icon('ac_unit', 'icon-sm')}<span>Bảo quản ngăn mát 2–6°C, ngon nhất trong vòng 24 giờ.</span></li>
          <li>${icon('local_shipping', 'icon-sm')}<span>Miễn phí giao hàng nội thành cho đơn từ 500.000 ₫.</span></li>
        </ul>
      </div>
    </div>

    <section class="section" aria-labelledby="desc-title" style="padding-bottom:2rem">
      <h2 id="desc-title">Mô tả chi tiết</h2>
      <div class="card">
        <p style="margin:0">${escapeHtml(p.description)}</p>
      </div>
    </section>

    <section class="section" aria-labelledby="reviews-title" style="padding-top:1rem">
      <h2 id="reviews-title">Đánh giá từ khách hàng</h2>
      <div class="reviews-layout">
        <div class="stack" id="reviews-list"><div class="skeleton" style="height:6rem"></div></div>
        <form class="card" id="review-form" novalidate>
          <h3 style="font-size:1.25rem">Viết đánh giá của bạn</h3>
          <div class="field">
            <label for="rev-author">Họ tên</label>
            <input class="input" id="rev-author" name="author" type="text" maxlength="60" placeholder="Tên của bạn">
            <p class="field-error" id="rev-author-error" role="alert"></p>
          </div>
          <div class="field">
            <label for="rev-rating">Số sao</label>
            <select class="select" id="rev-rating" name="rating">
              <option value="5">5 sao – Tuyệt vời</option>
              <option value="4">4 sao – Rất ngon</option>
              <option value="3">3 sao – Ổn</option>
              <option value="2">2 sao – Chưa ưng lắm</option>
              <option value="1">1 sao – Cần cải thiện</option>
            </select>
          </div>
          <div class="field">
            <label for="rev-comment">Nhận xét</label>
            <textarea class="textarea" id="rev-comment" name="comment" maxlength="400" placeholder="Chia sẻ cảm nhận về hương vị, độ ngọt, giao hàng..."></textarea>
            <p class="field-error" id="rev-comment-error" role="alert"></p>
          </div>
          <button type="submit" class="btn btn-secondary btn-block">Gửi đánh giá</button>
        </form>
      </div>
    </section>

    <section class="section" aria-labelledby="related-title" style="padding-top:1rem">
      <div class="section-head">
        <h2 id="related-title">Bánh liên quan</h2>
        <a href="/banh-kem/${escapeHtml(p.categorySlug)}" class="btn btn-ghost">Xem thêm${icon('arrow_forward')}</a>
      </div>
      <div class="product-rail" id="related-grid" data-carousel></div>
    </section>`;

  bindDetailEvents(p);
  updatePriceDisplay();
  loadReviews(p);
  loadRelated(p);
}

function addCurrentSelectionToCart() {
  const info = getSizeStockInfo(product, selectedSize);
  if (info.trackStock) {
    if (info.stock <= 0) {
      showToast('Kích thước này hiện đã hết hàng.', 'error');
      return false;
    }
    const existingQty = getCartItems()
      .filter((i) => i.productId === product.id && (i.sizeId === selectedSize.id || i.sizeLabel === selectedSize.label))
      .reduce((s, i) => s + i.quantity, 0);
    if (existingQty + quantity > info.stock) {
      const remain = Math.max(0, info.stock - existingQty);
      showToast(
        remain > 0
          ? `Bạn đã có ${existingQty} sản phẩm size này trong giỏ, chỉ có thể thêm tối đa ${remain} sản phẩm nữa.`
          : `Bạn đã thêm tối đa số lượng hiện có (${info.stock}) của kích thước này vào giỏ.`,
        'error',
      );
      return false;
    }
  }
  const note = (qs('#cake-greeting').value || '').trim().slice(0, 40);
  const unitPrice = product.price + (selectedSize ? selectedSize.priceDelta : 0);
  const key = [product.id, selectedSize.id, selectedFlavor.id, note].join('__');
  addToCart({
    key,
    type: 'product',
    productId: product.id,
    slug: product.slug,
    name: product.name,
    image: product.image,
    sizeId: selectedSize.id,
    sizeLabel: selectedSize.label,
    flavorLabel: selectedFlavor.label,
    note,
    unitPrice,
    trackStock: Boolean(product.trackStock),
    quantity,
  });
  return true;
}

function bindDetailEvents(p) {
  // Đổi ảnh trong gallery (ảnh chính có thể đã bị thay bằng khung placeholder nếu file thiếu nên tạo lại thẻ <img>)
  qsa('.gallery-thumb').forEach((btn) => {
    btn.addEventListener('click', () => {
      const wrap = qs('.gallery-main');
      const old = qs('#gallery-active', wrap) || qs('.img-placeholder', wrap);
      const img = document.createElement('img');
      img.id = 'gallery-active';
      img.src = btn.dataset.img;
      img.alt = p.name;
      img.width = 800;
      img.height = 1000;
      if (old) old.replaceWith(img);
      qsa('.gallery-thumb').forEach((b) => b.setAttribute('aria-current', String(b === btn)));
    });
  });

  // Đổi size / vị
  qs('#add-cart-form').addEventListener('change', (event) => {
    if (event.target.name === 'size') {
      selectedSize = p.sizes.find((s) => s.id === event.target.value) || p.sizes[0];
      updatePriceDisplay();
    }
    if (event.target.name === 'flavor') {
      selectedFlavor = (p.flavorOptions || []).find((f) => f.id === event.target.value) || selectedFlavor;
    }
  });

  // Số lượng
  qs('#qty-dec').addEventListener('click', () => {
    const maxQty = getMaxAllowedQty();
    if (maxQty <= 0) return;
    quantity = Math.max(1, quantity - 1);
    updateStockDisplay();
  });
  qs('#qty-inc').addEventListener('click', () => {
    const maxQty = getMaxAllowedQty();
    if (maxQty <= 0) return;
    quantity = Math.min(maxQty, quantity + 1);
    updateStockDisplay();
  });

  // Thêm vào giỏ
  qs('#add-cart-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (addCurrentSelectionToCart()) {
      showToast(`Đã thêm ${quantity} "${p.name}" vào giỏ hàng`);
    }
  });

  // Mua ngay -> vào giỏ hàng
  qs('#buy-now-btn').addEventListener('click', () => {
    if (addCurrentSelectionToCart()) {
      window.location.href = '/gio-hang';
    }
  });

  // Gửi đánh giá
  const user = getCurrentUser();
  if (user) qs('#rev-author').value = user.fullName;
  const revForm = qs('#review-form');
  const revRules = {
    author: validateName,
    comment: (v) => validateRequired(v, 'nhận xét', 400),
  };
  attachLiveValidation(revForm, revRules);
  revForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!validateForm(revForm, revRules)) return;
    const btn = qs('button[type="submit"]', revForm);
    btn.disabled = true;
    try {
      await createProductReview(p.id, {
        author: revForm.elements.author.value.trim(),
        rating: revForm.elements.rating.value,
        comment: revForm.elements.comment.value.trim(),
      });
      revForm.elements.comment.value = '';
      product = await getProduct(slug);
      qs('#detail-rating-text').textContent = `${product.rating} (${product.reviewCount} đánh giá)`;
      showToast('Cảm ơn bạn đã gửi đánh giá!');
      await loadReviews(p);
    } catch (error) {
      showToast(error.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

async function loadReviews(p) {
  const listEl = qs('#reviews-list');
  try {
    const items = await listProductReviews(p.id);
    if (items.length === 0) {
      listEl.innerHTML = `<div class="state-box">${icon('rate_review')}<p class="muted">Chưa có đánh giá nào. Hãy là người đầu tiên chia sẻ cảm nhận!</p></div>`;
      return;
    }
    listEl.innerHTML = items.map((r) => `
      <article class="review-item">
        <div class="review-head">
          <strong>${escapeHtml(r.author)}</strong>
          <span class="muted" style="font-size:.875rem">${formatDate(r.createdAt)}</span>
        </div>
        ${starsHtml(r.rating)}
        <p style="margin:.5rem 0 0">${escapeHtml(r.comment)}</p>
      </article>`).join('');
  } catch (error) {
    listEl.innerHTML = '<p class="muted">Không tải được đánh giá.</p>';
  }
}

async function loadRelated(p) {
  const grid = qs('#related-grid');
  try {
    const items = await listRelatedProducts(p, 6);
    grid.innerHTML = items.map((item) => productCardHtml(item)).join('');
    initCarousels(grid.parentElement);
  } catch (error) {
    grid.innerHTML = '';
  }
}

(async function start() {
  if (!slug) {
    window.location.replace('/banh-kem');
    return;
  }
  try {
    product = await getProduct(slug);
    renderBreadcrumb(product);
    setPageMeta({
      title: `${product.name} | Tiệm Bánh Mây`,
      description: product.shortDescription,
      image: window.location.origin + product.image,
      url: window.location.origin + '/san-pham/' + product.slug,
    });
    updateJsonLd(product);
    renderProduct(product);
  } catch (error) {
    qs('#product-breadcrumb').innerHTML = '<li><a href="/">Trang chủ</a></li><li><a href="/banh-kem">Bánh kem</a></li><li><span aria-current="page">Không tìm thấy</span></li>';
    root.innerHTML = `<div class="state-box">${icon('search_off')}<h1>Không tìm thấy sản phẩm</h1><p class="muted">Sản phẩm này có thể đã ngừng bán hoặc đường dẫn chưa đúng.</p><a class="btn" href="/banh-kem">Xem tất cả bánh</a></div>`;
  }
})();
