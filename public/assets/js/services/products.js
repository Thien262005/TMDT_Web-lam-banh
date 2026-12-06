// products.js – danh mục & sản phẩm. Mỗi hàm có nhánh mock và nhánh gọi API thật.
import { USE_MOCK } from '../config.js';
import { http, ApiError } from './http.js';
import { db, wait, newId } from '../mocks/db.js';
import { removeAccents, slugify } from '../utils/format.js';
import { getProductStockSummary, STOCK_STATUS } from './inventory.js';
import { getCurrentUser } from './auth.js';
import { recordAuditLog } from './audit.js';
import { requirePermission, requireAnyPermission } from './roles.js';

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

// params: q, category, occasion, flavor, minPrice, maxPrice, sort, page, pageSize, featured, inStockOnly
export async function listProducts(params = {}) {
  if (!USE_MOCK) return http.get('/products', params);
  await wait(200);
  const { q, category, occasion, flavor, minPrice, maxPrice, featured, inStockOnly } = params;
  const sort = params.sort || 'popular';
  const page = Number(params.page) || 1;
  const pageSize = Number(params.pageSize) || 12;
  const pubSettings = db.getObject('settings');
  const hideOut = pubSettings.showOutOfStock === false || inStockOnly === true || inStockOnly === '1' || inStockOnly === 'true';

  let items = db.getTable('products').filter((p) => p.isActive);
  if (hideOut) items = items.filter((p) => getProductStockSummary(p).status !== STOCK_STATUS.OUT);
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
  const baseSort = SORTERS[sort] || SORTERS.popular;
  // Sản phẩm hết hàng vẫn hiển thị (khi không lọc ẩn) nhưng luôn xếp cuối danh sách
  items.sort((a, b) => {
    const aOut = getProductStockSummary(a).status === STOCK_STATUS.OUT ? 1 : 0;
    const bOut = getProductStockSummary(b).status === STOCK_STATUS.OUT ? 1 : 0;
    if (aOut !== bOut) return aOut - bOut;
    return baseSort(a, b);
  });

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

// Bánh liên quan cùng danh mục (hoặc bổ sung bánh bán chạy nếu danh mục ít)
export async function listRelatedProducts(product, limit = 4) {
  if (!USE_MOCK) return http.get('/products/' + encodeURIComponent(product.slug) + '/related', { limit });
  await wait(100);
  const all = db.getTable('products').filter((p) => p.isActive && p.id !== product.id);
  const sameCat = all.filter((p) => p.categorySlug === product.categorySlug);
  const others = all.filter((p) => p.categorySlug !== product.categorySlug).sort((a, b) => b.sold - a.sold);
  return sameCat.concat(others).slice(0, limit);
}

export async function listProductReviews(productId) {
  if (!USE_MOCK) return http.get('/products/' + encodeURIComponent(productId) + '/reviews');
  await wait(80);
  return db.getTable('reviews').filter((r) => r.productId === productId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createProductReview(productId, payload) {
  if (!USE_MOCK) return http.post('/products/' + encodeURIComponent(productId) + '/reviews', payload);
  await wait(250);
  const list = db.getTable('reviews');
  const review = {
    id: newId('rev_'),
    productId,
    author: String(payload.author || '').trim(),
    rating: Number(payload.rating) || 5,
    comment: String(payload.comment || '').trim(),
    createdAt: new Date().toISOString().slice(0, 10),
  };
  list.unshift(review);
  db.saveTable('reviews', list);

  // Cập nhật điểm trung bình của sản phẩm trong mock db
  const products = db.getTable('products');
  const idx = products.findIndex((p) => p.id === productId);
  if (idx !== -1) {
    const prod = products[idx];
    const nextCount = (prod.reviewCount || 0) + 1;
    const nextAvg = ((prod.rating || 5) * (prod.reviewCount || 0) + review.rating) / nextCount;
    prod.reviewCount = nextCount;
    prod.rating = Math.round(nextAvg * 10) / 10;
    db.saveTable('products', products);
  }
  return review;
}

/* ---------- Quản trị (Admin CRUD) ---------- */
export async function adminListProducts({ q = '', category = '', status = 'all', stockStatus = 'all', page = 1, pageSize = 8 } = {}) {
  if (!USE_MOCK) return http.get('/admin/products', { q, category, status, stockStatus, page, pageSize });
  requireAnyPermission(['products.manage', 'inventory.view']);
  await wait(120);
  let items = db.getTable('products');
  if (category) items = items.filter((p) => p.categorySlug === category);
  if (status === 'active') items = items.filter((p) => p.isActive);
  if (status === 'hidden') items = items.filter((p) => !p.isActive);
  if (stockStatus && stockStatus !== 'all') {
    items = items.filter((p) => getProductStockSummary(p).status === stockStatus);
  }
  if (q) {
    const kw = removeAccents(q);
    items = items.filter((p) => removeAccents(p.name + ' ' + p.slug).includes(kw));
  }
  const total = items.length;
  const start = (page - 1) * pageSize;
  return { items: items.slice(start, start + pageSize), total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}

export async function adminSaveProduct(data) {
  if (USE_MOCK) requirePermission('products.manage');
  const cleanName = String(data.name || '').trim();
  const basePrice = Number(data.price);
  if (!cleanName) throw new ApiError(400, 'Vui lòng nhập tên bánh.', 'INVALID_NAME');
  if (!Number.isFinite(basePrice) || basePrice <= 0) throw new ApiError(400, 'Giá bán phải là số dương.', 'INVALID_PRICE');

  if (!USE_MOCK) {
    return data.id ? http.put('/admin/products/' + data.id, data) : http.post('/admin/products', data);
  }
  await wait(150);
  const categories = db.getTable('categories');
  if (!categories.some((c) => c.slug === data.categorySlug)) {
    throw new ApiError(400, 'Danh mục đã chọn không tồn tại.', 'INVALID_CATEGORY');
  }
  const list = db.getTable('products');
  const cleanSlug = slugify(data.slug || cleanName);
  if (!cleanSlug) throw new ApiError(400, 'Slug không hợp lệ.', 'INVALID_SLUG');
  if (list.some((p) => p.slug === cleanSlug && p.id !== data.id)) {
    throw new ApiError(409, 'Đường dẫn (slug) này đã tồn tại.', 'DUPLICATE_SLUG');
  }
  const originalPrice = data.originalPrice ? Number(data.originalPrice) : null;
  const trackStock = Boolean(data.trackStock);
  const lowStockThreshold = data.lowStockThreshold === undefined || data.lowStockThreshold === ''
    ? 5
    : Number(data.lowStockThreshold);
  if (trackStock && (!Number.isInteger(lowStockThreshold) || lowStockThreshold < 0)) {
    throw new ApiError(400, 'Ngưỡng cảnh báo sắp hết phải là số nguyên không âm.', 'INVALID_THRESHOLD');
  }

  // Validate tồn từng size nếu có truyền sizeStocks (map { sizeId: stock })
  const sizeStocks = data.sizeStocks || null;
  if (trackStock && sizeStocks) {
    for (const [sid, val] of Object.entries(sizeStocks)) {
      const n = Number(val);
      if (!Number.isInteger(n) || n < 0) {
        throw new ApiError(400, `Số lượng tồn của kích thước "${sid}" phải là số nguyên không âm.`, 'INVALID_STOCK');
      }
    }
  }

  if (data.id) {
    const idx = list.findIndex((p) => p.id === data.id);
    if (idx === -1) throw new ApiError(404, 'Không tìm thấy sản phẩm.', 'PRODUCT_NOT_FOUND');
    const prev = list[idx];
    const nextSizes = (prev.sizes || []).map((sz) => {
      const nextStock = trackStock && sizeStocks && sizeStocks[sz.id] !== undefined
        ? Number(sizeStocks[sz.id])
        : (Number(sz.stock) || 0);
      return Object.assign({}, sz, { stock: nextStock });
    });

    // Ghi nhật ký kiểm kê nếu admin đổi trực tiếp số tồn trên form sản phẩm
    if (trackStock && sizeStocks) {
      const logs = db.getTable('inventoryLogs');
      const now = new Date().toISOString();
      const actor = getCurrentUser()?.fullName || 'Quản trị Tiệm Bánh Mây';
      let logged = false;
      nextSizes.forEach((sz, sIdx) => {
        const prevStock = prev.trackStock ? (Number(prev.sizes?.[sIdx]?.stock) || 0) : 0;
        const delta = sz.stock - prevStock;
        if (delta !== 0) {
          logs.unshift({
            id: newId('inv_'),
            createdAt: now,
            productId: prev.id,
            productName: cleanName,
            sizeId: sz.id,
            sizeLabel: sz.label,
            delta,
            stockAfter: sz.stock,
            reason: prev.trackStock ? 'audit' : 'import',
            note: prev.trackStock ? 'Cập nhật tồn từ form sửa sản phẩm' : 'Khởi tạo tồn khi bật theo dõi kho',
            orderId: null,
            actor,
          });
          logged = true;
        }
      });
      if (logged) db.saveTable('inventoryLogs', logs);
    }

    const cleanData = Object.assign({}, data);
    delete cleanData.sizeStocks;
    list[idx] = Object.assign({}, prev, cleanData, {
      name: cleanName,
      slug: cleanSlug,
      price: basePrice,
      originalPrice,
      trackStock,
      lowStockThreshold: trackStock ? lowStockThreshold : (prev.lowStockThreshold || 5),
      sizes: nextSizes,
      gallery: data.image ? [data.image, ...(prev.gallery || []).slice(1)] : prev.gallery,
    });
    db.saveTable('products', list);
    return list[idx];
  }
  const defaultSizes = [
    { id: 's16', label: '16 cm (4–6 người)', priceDelta: 0, stock: trackStock && sizeStocks?.s16 !== undefined ? Number(sizeStocks.s16) : 0 },
    { id: 's20', label: '20 cm (8–10 người)', priceDelta: Math.round((basePrice * 0.5) / 1000) * 1000, stock: trackStock && sizeStocks?.s20 !== undefined ? Number(sizeStocks.s20) : 0 },
  ];
  const created = {
    id: newId('p_'),
    slug: cleanSlug,
    name: cleanName,
    categorySlug: data.categorySlug,
    occasions: data.occasions || ['sinh-nhat'],
    flavor: data.flavor || 'vani',
    price: basePrice,
    originalPrice,
    image: data.image || '/assets/images/banh-kem-dau-tay.jpg',
    gallery: [data.image || '/assets/images/banh-kem-dau-tay.jpg'],
    shortDescription: String(data.shortDescription || '').trim(),
    description: String(data.description || data.shortDescription || '').trim(),
    sizes: defaultSizes,
    flavorOptions: [{ id: data.flavor || 'vani', label: data.flavorLabel || 'Vani' }],
    trackStock,
    lowStockThreshold: trackStock ? lowStockThreshold : 5,
    rating: 5,
    reviewCount: 0,
    sold: 0,
    isNew: !!data.isNew,
    isBestseller: !!data.isBestseller,
    isActive: data.isActive !== false,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  list.unshift(created);
  db.saveTable('products', list);
  if (trackStock) {
    const logs = db.getTable('inventoryLogs');
    const now = new Date().toISOString();
    const actor = getCurrentUser()?.fullName || 'Quản trị Tiệm Bánh Mây';
    let logged = false;
    defaultSizes.forEach((sz) => {
      if (sz.stock > 0) {
        logs.unshift({
          id: newId('inv_'),
          createdAt: now,
          productId: created.id,
          productName: created.name,
          sizeId: sz.id,
          sizeLabel: sz.label,
          delta: sz.stock,
          stockAfter: sz.stock,
          reason: 'import',
          note: 'Nhập tồn ban đầu khi tạo sản phẩm',
          orderId: null,
          actor,
        });
        logged = true;
      }
    });
    if (logged) db.saveTable('inventoryLogs', logs);
  }
  return created;
}

export async function adminToggleProduct(id) {
  if (!USE_MOCK) return http.patch('/admin/products/' + id + '/toggle');
  requirePermission('products.manage');
  await wait(120);
  const list = db.getTable('products');
  const idx = list.findIndex((p) => p.id === id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy sản phẩm.', 'PRODUCT_NOT_FOUND');
  list[idx].isActive = !list[idx].isActive;
  db.saveTable('products', list);
  return list[idx];
}

export async function adminDeleteProduct(id) {
  if (!USE_MOCK) return http.delete('/admin/products/' + id);
  requirePermission('products.manage');
  await wait(120);
  const list = db.getTable('products');
  const idx = list.findIndex((p) => p.id === id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy sản phẩm.', 'PRODUCT_NOT_FOUND');

  const targetName = list[idx].name;
  // Nếu bánh đã từng xuất hiện trong đơn hàng thì chỉ ẩn/ngừng bán để không hỏng lịch sử đơn
  const inOrders = db.getTable('orders').some((o) => (o.items || []).some((it) => it.productId === id));
  if (inOrders) {
    list[idx].isActive = false;
    db.saveTable('products', list);
    recordAuditLog({
      action: 'product.delete',
      targetType: 'product',
      targetId: id,
      targetLabel: targetName,
      detail: { mode: 'soft_hide_in_orders' },
    });
    return { ok: true, hiddenInstead: true, message: 'Bánh đã có trong đơn hàng nên đã chuyển sang trạng thái ẩn (ngừng bán).' };
  }
  db.saveTable('products', list.filter((p) => p.id !== id));
  recordAuditLog({
    action: 'product.delete',
    targetType: 'product',
    targetId: id,
    targetLabel: targetName,
    detail: { mode: 'hard_delete' },
  });
  return { ok: true, hiddenInstead: false, message: 'Đã xoá sản phẩm.' };
}

export async function adminListCategories() {
  if (!USE_MOCK) return http.get('/admin/categories');
  requirePermission('products.manage');
  await wait(100);
  const cats = db.getTable('categories');
  const prods = db.getTable('products');
  return cats.map((c) => Object.assign({}, c, { productCount: prods.filter((p) => p.categorySlug === c.slug).length }));
}

export async function adminSaveCategory(data) {
  if (USE_MOCK) requirePermission('products.manage');
  const cleanName = String(data.name || '').trim();
  if (!cleanName) throw new ApiError(400, 'Vui lòng nhập tên danh mục.', 'INVALID_NAME');
  if (!USE_MOCK) {
    return data.id ? http.put('/admin/categories/' + data.id, data) : http.post('/admin/categories', data);
  }
  await wait(150);
  const list = db.getTable('categories');
  const cleanSlug = slugify(data.slug || cleanName);
  if (!cleanSlug) throw new ApiError(400, 'Slug danh mục không hợp lệ.', 'INVALID_SLUG');
  if (list.some((c) => c.slug === cleanSlug && c.id !== data.id)) {
    throw new ApiError(409, 'Slug danh mục đã tồn tại.', 'DUPLICATE_SLUG');
  }
  if (data.id) {
    const idx = list.findIndex((c) => c.id === data.id);
    if (idx === -1) throw new ApiError(404, 'Không tìm thấy danh mục.', 'CATEGORY_NOT_FOUND');
    const oldSlug = list[idx].slug;
    list[idx] = Object.assign({}, list[idx], data, { name: cleanName, slug: cleanSlug });
    db.saveTable('categories', list);
    if (oldSlug !== cleanSlug) {
      const prods = db.getTable('products').map((p) => (p.categorySlug === oldSlug ? Object.assign({}, p, { categorySlug: cleanSlug }) : p));
      db.saveTable('products', prods);
    }
    return list[idx];
  }
  const created = {
    id: newId('c_'),
    slug: cleanSlug,
    name: cleanName,
    description: String(data.description || '').trim(),
    image: data.image || '/assets/images/banh-kem-dau-tay.jpg',
    isActive: data.isActive !== false,
  };
  list.push(created);
  db.saveTable('categories', list);
  return created;
}

export async function adminToggleCategory(id) {
  if (!USE_MOCK) return http.patch('/admin/categories/' + id + '/toggle');
  requirePermission('products.manage');
  await wait(100);
  const list = db.getTable('categories');
  const idx = list.findIndex((c) => c.id === id);
  if (idx === -1) throw new ApiError(404, 'Không tìm thấy danh mục.', 'CATEGORY_NOT_FOUND');
  list[idx].isActive = !list[idx].isActive;
  db.saveTable('categories', list);
  return list[idx];
}

export async function adminDeleteCategory(id) {
  if (!USE_MOCK) return http.delete('/admin/categories/' + id);
  requirePermission('products.manage');
  await wait(150);
  const cats = db.getTable('categories');
  const target = cats.find((c) => c.id === id);
  if (!target) throw new ApiError(404, 'Không tìm thấy danh mục.', 'CATEGORY_NOT_FOUND');
  const used = db.getTable('products').some((p) => p.categorySlug === target.slug);
  if (used) throw new ApiError(400, 'Không thể xoá danh mục đang có sản phẩm.', 'CATEGORY_IN_USE');
  db.saveTable('categories', cats.filter((c) => c.id !== id));
  recordAuditLog({
    action: 'category.delete',
    targetType: 'category',
    targetId: target.id,
    targetLabel: target.name,
    detail: { slug: target.slug },
  });
  return { ok: true };
}
