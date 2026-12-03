// products.js – danh mục & sản phẩm. Mỗi hàm có nhánh mock và nhánh gọi API thật.
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait } from '../mocks/db.js';
import { removeAccents } from '../utils/format.js';

const SORTERS = {
  popular: (a, b) => b.sold - a.sold,
  newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
  'price-asc': (a, b) => a.price - b.price,
  'price-desc': (a, b) => b.price - a.price,
  rating: (a, b) => b.rating - a.rating,
};

export async function listCategories() {
  if (!USE_MOCK) return http.get('/categories');
  await wait(100);
  return db.getTable('categories').filter((c) => c.isActive);
}

// params: q, category, occasion, flavor, minPrice, maxPrice, sort, page, pageSize, featured
export async function listProducts(params = {}) {
  if (!USE_MOCK) return http.get('/products', params);
  await wait(200);
  const { q, category, occasion, flavor, minPrice, maxPrice, featured } = params;
  const sort = params.sort || 'popular';
  const page = Number(params.page) || 1;
  const pageSize = Number(params.pageSize) || 12;

  let items = db.getTable('products').filter((p) => p.isActive);
  if (category) items = items.filter((p) => p.categorySlug === category);
  if (occasion) items = items.filter((p) => p.occasions.includes(occasion));
  if (flavor) items = items.filter((p) => p.flavor === flavor);
  if (minPrice) items = items.filter((p) => p.price >= Number(minPrice));
  if (maxPrice) items = items.filter((p) => p.price <= Number(maxPrice));
  if (featured === 'bestseller') items = items.filter((p) => p.isBestseller);
  if (featured === 'new') items = items.filter((p) => p.isNew);
  if (q) {
    const keyword = removeAccents(q);
    items = items.filter((p) => removeAccents(p.name + ' ' + p.shortDescription).includes(keyword));
  }
  items.sort(SORTERS[sort] || SORTERS.popular);

  const total = items.length;
  const start = (page - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function getProduct(slug) {
  if (!USE_MOCK) return http.get('/products/' + encodeURIComponent(slug));
  await wait(150);
  const product = db.getTable('products').find((p) => p.slug === slug && p.isActive);
  if (!product) throw new ApiError(404, 'Không tìm thấy sản phẩm.', 'PRODUCT_NOT_FOUND');
  return product;
}

// Các lựa chọn bộ lọc (dịp, vị)
export async function getFilterOptions() {
  if (!USE_MOCK) return http.get('/filters');
  const { occasions, flavors } = await import('../mocks/catalog.js');
  return { occasions, flavors };
}
