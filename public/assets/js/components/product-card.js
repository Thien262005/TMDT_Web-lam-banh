// product-card.js – trả về HTML thẻ sản phẩm
import { escapeHtml, starsHtml } from '../utils/dom.js';
import { formatVND } from '../utils/format.js';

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

export function productCardHtml(product, { priority = false } = {}) {
  const url = '/san-pham/' + encodeURIComponent(product.slug);
  const discount = product.originalPrice ? Math.round((1 - product.price / product.originalPrice) * 100) : 0;
  // Chỉ hiển thị tối đa 1 nhãn ưu tiên cao nhất để thẻ gọn, đỡ rối mắt
  let tag = '';
  if (discount > 0) tag = `<span class="badge badge-berry">-${discount}%</span>`;
  else if (product.isNew) tag = '<span class="badge badge-green">Mới</span>';
  else if (product.isBestseller) tag = '<span class="badge badge-amber">Bán chạy</span>';

  return `
    <div class="product-card-wrap">
      <article class="product-card">
        <div class="product-card-media">
          <img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" width="400" height="500" loading="${priority ? 'eager' : 'lazy'}" decoding="async">
          ${tag ? `<div class="product-card-tags">${tag}</div>` : ''}
        </div>
        <div class="product-card-body">
          <span class="product-card-cat">${escapeHtml(getCategoryName(product.categorySlug))}</span>
          <h3 class="product-card-title"><a href="${url}">${escapeHtml(product.name)}</a></h3>
          <div class="product-card-meta">${starsHtml(product.rating)}<span>${product.rating} (${product.reviewCount})</span></div>
          <div class="product-card-foot">
            <span class="price">${product.sizes.length > 1 ? 'Từ ' : ''}${formatVND(product.price)}</span>
            ${product.originalPrice ? `<span class="price-old">${formatVND(product.originalPrice)}</span>` : ''}
          </div>
        </div>
      </article>
    </div>`;
}

// Khung chờ khi đang tải
export function productSkeletonHtml(count = 4) {
  return Array.from({ length: count }).map(() => '<div class="skeleton" style="aspect-ratio:4/6" aria-hidden="true"></div>').join('');
}
