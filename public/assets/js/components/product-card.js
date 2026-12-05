// product-card.js – trả về HTML thẻ sản phẩm
import { escapeHtml, icon, starsHtml } from '../utils/dom.js';
import { formatVND } from '../utils/format.js';
import { getProductStockSummary, STOCK_STATUS } from '../services/inventory.js';

const CATEGORY_NAMES = {
  'banh-sinh-nhat': 'Bánh sinh nhật',
  'banh-cuoi': 'Bánh cưới',
  'banh-lanh': 'Bánh lạnh',
  'banh-mi-ngot': 'Bánh mì ngọt',
  cupcake: 'Cupcake',
  'banh-theo-mua': 'Bánh theo mùa',
};

export function getCategoryName(slug) {
  return CATEGORY_NAMES[slug] || '';
}

export function productCardHtml(product, { priority = false, featured = null } = {}) {
  const url = '/san-pham/' + encodeURIComponent(product.slug);
  const discount = product.originalPrice ? Math.round((1 - product.price / product.originalPrice) * 100) : 0;
  const stockSum = getProductStockSummary(product);
  const isOut = stockSum.status === STOCK_STATUS.OUT;
  const isLow = stockSum.status === STOCK_STATUS.LOW;

  // Chỉ hiển thị tối đa 1 nhãn ưu tiên cao nhất (tình trạng hết/sắp hết luôn ưu tiên đầu)
  let tag = '';
  if (isOut) tag = '<span class="badge badge-red">Hết hàng</span>';
  else if (isLow) tag = `<span class="badge badge-amber">Chỉ còn ${stockSum.totalStock}</span>`;
  else if (discount > 0) tag = `<span class="badge badge-berry">-${discount}%</span>`;
  else if (product.isNew) tag = '<span class="badge badge-green">Mới</span>';
  else if (product.isBestseller) tag = '<span class="badge badge-amber">Bán chạy</span>';

  const featuredClass = featured ? ` is-featured is-featured-${featured}` : '';
  const outClass = isOut ? ' is-out-of-stock' : '';
  const summaryText = (product.shortDescription || product.description || '').trim();
  const descHtml = featured && summaryText
    ? `<p class="product-card-desc">${escapeHtml(summaryText)}</p>`
    : '';
  const addBtnHtml = featured
    ? (isOut
        ? `<button type="button" class="btn btn-sm btn-secondary product-card-add" disabled aria-disabled="true">${icon('production_quantity_limits', 'icon-sm')}<span>Hết hàng</span></button>`
        : `<button type="button" class="btn btn-sm product-card-add" data-quick-add="${escapeHtml(product.id)}" aria-label="Thêm ${escapeHtml(product.name)} vào giỏ">${icon('add_shopping_cart', 'icon-sm')}<span>Thêm vào giỏ</span></button>`)
    : '';

  return `
    <div class="product-card-wrap">
      <article class="product-card${featuredClass}${outClass}">
        <div class="product-card-media">
          <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" width="400" height="500" loading="${priority ? 'eager' : 'lazy'}" decoding="async">
          ${tag ? `<div class="product-card-tags">${tag}</div>` : ''}
        </div>
        <div class="product-card-body">
          <div class="product-card-top">
            <span class="product-card-cat">${escapeHtml(getCategoryName(product.categorySlug))}</span>
            <h3 class="product-card-title"><a href="${url}">${escapeHtml(product.name)}</a></h3>
            <div class="product-card-meta">${starsHtml(product.rating)}<span>${product.rating} (${product.reviewCount})</span></div>
          </div>
          ${descHtml}
          <div class="product-card-foot${featured ? ' has-action' : ''}">
            <div class="product-card-prices">
              <span class="price">${product.sizes.length > 1 ? 'Từ ' : ''}${formatVND(product.price)}</span>
              ${product.originalPrice ? `<span class="price-old">${formatVND(product.originalPrice)}</span>` : ''}
            </div>
            ${addBtnHtml}
          </div>
        </div>
      </article>
    </div>`;
}

// Khung chờ khi đang tải
export function productSkeletonHtml(count = 4) {
  return Array.from({ length: count }).map(() => '<div class="skeleton" style="aspect-ratio:4/6" aria-hidden="true"></div>').join('');
}
