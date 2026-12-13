// products.js – danh mục, sản phẩm & đánh giá (API thật)
import { http, ApiError } from './http.js';

export async function listCategories() {
  return http.get('/categories');
}

// params: q, category, occasion, flavor, minPrice, maxPrice, sort, page, pageSize, featured, inStockOnly
export async function listProducts(params = {}) {
  return http.get('/products', params);
}

export async function getProduct(slug) {
  return http.get('/products/' + encodeURIComponent(slug));
}

// Các lựa chọn bộ lọc (dịp, vị)
export async function getFilterOptions() {
  return http.get('/filters');
}

// Bánh liên quan cùng danh mục
export async function listRelatedProducts(product, limit = 4) {
  return http.get('/products/' + encodeURIComponent(product.slug) + '/related', { limit });
}

export async function listProductReviews(productId) {
  return http.get('/products/' + encodeURIComponent(productId) + '/reviews');
}

export async function createProductReview(productId, payload) {
  return http.post('/products/' + encodeURIComponent(productId) + '/reviews', payload);
}

/* ---------- Quản trị (Admin CRUD) ---------- */
export async function adminListProducts({ q = '', category = '', status = 'all', stockStatus = 'all', page = 1, pageSize = 8 } = {}) {
  return http.get('/admin/products', { q, category, status, stockStatus, page, pageSize });
}

export async function adminSaveProduct(data) {
  const cleanName = String(data.name || '').trim();
  const basePrice = Number(data.price);
  if (!cleanName) throw new ApiError(400, 'Vui lòng nhập tên bánh.', 'INVALID_NAME');
  if (!Number.isFinite(basePrice) || basePrice <= 0) throw new ApiError(400, 'Giá bán phải là số dương.', 'INVALID_PRICE');
  return data.id ? http.put('/admin/products/' + data.id, data) : http.post('/admin/products', data);
}

export async function adminToggleProduct(id) {
  return http.patch('/admin/products/' + id + '/toggle');
}

export async function adminDeleteProduct(id) {
  return http.delete('/admin/products/' + id);
}

export async function adminListCategories() {
  return http.get('/admin/categories');
}

export async function adminSaveCategory(data) {
  const cleanName = String(data.name || '').trim();
  if (!cleanName) throw new ApiError(400, 'Vui lòng nhập tên danh mục.', 'INVALID_NAME');
  return data.id ? http.put('/admin/categories/' + data.id, data) : http.post('/admin/categories', data);
}

export async function adminToggleCategory(id) {
  return http.patch('/admin/categories/' + id + '/toggle');
}

export async function adminDeleteCategory(id) {
  return http.delete('/admin/categories/' + id);
}
