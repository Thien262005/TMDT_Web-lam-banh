// products.js – quản lý bánh (CRUD, tìm kiếm, lọc, phân trang, upload ảnh, bật/tắt hiển thị)
import { initAdminLayout } from '../../components/admin-layout.js';
import { renderPagination } from '../../components/pagination.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import {
  adminListProducts,
  adminSaveProduct,
  adminToggleProduct,
  adminDeleteProduct,
  adminListCategories,
  getFilterOptions,
} from '../../services/products.js';
import { getProductStockSummary, getStockBadgeMeta } from '../../services/inventory.js';
import { escapeHtml, icon, qs, qsa } from '../../utils/dom.js';
import { formatVND, slugify } from '../../utils/format.js';
import { uploadAdminImage, renderPreviewImage } from '../../utils/image.js';
import { bindTableActions, openDialogWithFocus } from '../../utils/table-actions.js';
import { validateRequired, validateNumberRange, validateForm, attachLiveValidation, clearFormErrors } from '../../utils/validate.js';

const admin = initAdminLayout('Sản phẩm');
if (admin) {
  let categories = [];
  let flavors = [];
  const state = { q: '', category: '', status: 'all', stockStatus: 'all', page: 1, pageSize: 8 };
  let currentItems = [];

  async function loadMeta() {
    const [cats, opts] = await Promise.all([adminListCategories(), getFilterOptions()]);
    categories = cats;
    flavors = opts.flavors;
    const catOpts = cats.map((c) => `<option value="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</option>`).join('');
    qs('#prod-cat').insertAdjacentHTML('beforeend', catOpts);
    qs('#pf-cat').innerHTML = catOpts;
    qs('#pf-flavor').innerHTML = flavors.map((f) => `<option value="${escapeHtml(f.slug)}">${escapeHtml(f.name)}</option>`).join('');
  }

  async function loadTable() {
    qs('#products-table').innerHTML = '<div class="skeleton" style="height:10rem;margin:1rem"></div>';
    let res;
    try {
      res = await adminListProducts(state);
    } catch (error) {
      qs('#products-table').innerHTML = `<div class="state-box" style="border:0">${icon('error')}<p>Không tải được danh sách bánh.</p><button type="button" class="btn btn-secondary" id="prod-retry">Thử lại</button></div>`;
      qs('#prod-retry').addEventListener('click', loadTable);
      return;
    }
    if (state.page > res.totalPages) {
      state.page = res.totalPages;
      return loadTable();
    }
    currentItems = res.items;
    const catMap = Object.fromEntries(categories.map((c) => [c.slug, c.name]));

    if (res.items.length === 0) {
      qs('#products-table').innerHTML = `<div class="state-box" style="border:0">${icon('cake')}<p class="muted">Không có sản phẩm nào phù hợp.</p></div>`;
      qs('#products-pagination').innerHTML = '';
      return;
    }

    qs('#products-table').innerHTML = `
      <table class="responsive-table">
        <thead><tr><th>Sản phẩm</th><th>Danh mục</th><th>Giá bán</th><th>Tồn kho</th><th>Đã bán</th><th>Hiển thị</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${res.items.map((p) => {
            const stockSum = getProductStockSummary(p);
            const badge = getStockBadgeMeta(stockSum.status, stockSum.totalStock);
            return `
            <tr>
              <td class="col-name" data-primary>
                <div class="row" style="flex-wrap:nowrap">
                  <img src="${escapeHtml(p.image)}" alt="" width="44" height="55" style="width:2.75rem;aspect-ratio:4/5;object-fit:cover;border-radius:0.5rem;flex-shrink:0">
                  <div style="min-width:0">
                    <strong>${escapeHtml(p.name)}</strong>
                    <div class="muted" style="font-size:.75rem">/${escapeHtml(p.slug)}</div>
                  </div>
                </div>
              </td>
              <td data-label="Danh mục">${escapeHtml(catMap[p.categorySlug] || p.categorySlug)}</td>
              <td data-label="Giá bán">
                <div>
                  <strong>${formatVND(p.price)}</strong>
                  ${p.originalPrice ? `<div class="muted" style="font-size:.75rem;text-decoration:line-through">${formatVND(p.originalPrice)}</div>` : ''}
                </div>
              </td>
              <td data-label="Tồn kho">
                <span class="badge ${badge.cls}">${escapeHtml(badge.label)}</span>
              </td>
              <td data-label="Đã bán">${p.sold}</td>
              <td data-label="Hiển thị">
                <button type="button" class="badge ${p.isActive ? 'badge-green' : 'badge-gray'}" data-action="toggle" data-id="${escapeHtml(p.id)}" aria-label="Đổi trạng thái hiển thị ${escapeHtml(p.name)}">
                  ${p.isActive ? 'Đang hiện' : 'Đang ẩn'}
                </button>
              </td>
              <td class="col-actions" data-label="Thao tác">
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-action="edit" data-id="${escapeHtml(p.id)}" aria-label="Sửa ${escapeHtml(p.name)}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-action="delete" data-id="${escapeHtml(p.id)}" aria-label="Xoá ${escapeHtml(p.name)}">${icon('delete', 'icon-sm')}</button>
                </div>
              </td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`;

    renderPagination(qs('#products-pagination'), {
      page: res.page,
      totalPages: res.totalPages,
      onChange: (page) => { state.page = page; loadTable(); },
    });
  }

  // Hộp thoại thêm / sửa
  const dialog = qs('#product-dialog');
  const form = qs('#product-form');
  const formAlert = qs('#product-form-alert');
  const previewBox = qs('#pf-preview-box');
  const rules = {
    name: (v) => validateRequired(v, 'tên bánh', 100),
    price: (v) => validateNumberRange(v, 'giá bán', 1000, 100000000),
    shortDescription: (v) => validateRequired(v, 'mô tả ngắn', 180),
  };
  attachLiveValidation(form, rules);

  const trackCheck = qs('#pf-track-stock');
  const stockFieldsBox = qs('#pf-stock-fields');
  const sizeStocksBox = qs('#pf-size-stocks');
  const thresholdInput = qs('#pf-threshold');
  const thresholdErr = qs('#pf-threshold-error');

  function syncStockVisibility() {
    stockFieldsBox.hidden = !trackCheck.checked;
  }

  function renderSizeStockInputs(sizes) {
    const list = Array.isArray(sizes) && sizes.length > 0
      ? sizes
      : [
          { id: 's16', label: '16 cm (4–6 người)', stock: 10 },
          { id: 's20', label: '20 cm (8–10 người)', stock: 6 },
        ];
    sizeStocksBox.innerHTML = list.map((sz) => `
      <div class="field">
        <label for="pf-stock-${escapeHtml(sz.id)}">${escapeHtml(sz.label)}</label>
        <input class="input" id="pf-stock-${escapeHtml(sz.id)}" type="number" min="0" step="1" data-size-stock="${escapeHtml(sz.id)}" value="${Math.max(0, Number(sz.stock) || 0)}">
        <p class="field-error" id="pf-stock-${escapeHtml(sz.id)}-err" role="alert"></p>
      </div>`).join('');
  }

  function validateStockFields() {
    if (!trackCheck.checked) return { ok: true, threshold: 5, sizeStocks: null };
    let ok = true;
    const rawTh = thresholdInput.value.trim();
    const thVal = Number(rawTh);
    if (rawTh === '' || !Number.isInteger(thVal) || thVal < 0) {
      thresholdErr.textContent = 'Nhập số nguyên >= 0.';
      thresholdInput.setAttribute('aria-invalid', 'true');
      ok = false;
    } else {
      thresholdErr.textContent = '';
      thresholdInput.removeAttribute('aria-invalid');
    }

    const sizeStocks = {};
    qsa('[data-size-stock]', sizeStocksBox).forEach((inp) => {
      const sid = inp.dataset.sizeStock;
      const errEl = qs(`#pf-stock-${CSS.escape(sid)}-err`, sizeStocksBox);
      const raw = inp.value.trim();
      const n = Number(raw);
      if (raw === '' || !Number.isInteger(n) || n < 0) {
        if (errEl) errEl.textContent = 'Số lượng phải là số nguyên >= 0.';
        inp.setAttribute('aria-invalid', 'true');
        ok = false;
      } else {
        if (errEl) errEl.textContent = '';
        inp.removeAttribute('aria-invalid');
        sizeStocks[sid] = n;
      }
    });
    return { ok, threshold: thVal, sizeStocks };
  }

  trackCheck.addEventListener('change', syncStockVisibility);

  function openModal(product = null, triggerEl = null) {
    form.reset();
    clearFormErrors(form);
    formAlert.hidden = true;
    thresholdErr.textContent = '';
    thresholdInput.removeAttribute('aria-invalid');
    qs('#product-dialog-title').textContent = product ? `Sửa: ${product.name}` : 'Thêm bánh mới';
    form.elements.id.value = product ? product.id : '';
    form.elements.name.value = product ? product.name : '';
    form.elements.slug.value = product ? product.slug : '';
    form.elements.categorySlug.value = product ? product.categorySlug : (categories[0]?.slug || 'banh-sinh-nhat');
    form.elements.flavor.value = product ? product.flavor : (flavors[0]?.slug || 'vani');
    form.elements.price.value = product ? product.price : '';
    form.elements.originalPrice.value = product && product.originalPrice ? product.originalPrice : '';
    form.elements.shortDescription.value = product ? product.shortDescription : '';
    form.elements.description.value = product ? product.description : '';
    form.elements.isBestseller.checked = !!(product && product.isBestseller);
    form.elements.isNew.checked = !!(product && product.isNew);
    form.elements.isActive.checked = product ? product.isActive : true;
    trackCheck.checked = !!(product && product.trackStock);
    thresholdInput.value = product && Number.isFinite(Number(product.lowStockThreshold)) ? product.lowStockThreshold : 5;
    renderSizeStockInputs(product ? product.sizes : null);
    syncStockVisibility();
    const imgSrc = (product && product.image) || '/assets/images/banh-kem-dau-tay.jpg';
    qs('#pf-image-val').value = imgSrc;
    renderPreviewImage(previewBox, imgSrc, product ? product.name : 'Ảnh bánh');
    openDialogWithFocus(dialog, triggerEl, form.elements.name);
  }

  qs('#add-product-btn').addEventListener('click', (e) => openModal(null, e.currentTarget));
  qs('#pf-cancel').addEventListener('click', () => dialog.close());

  qs('#pf-name').addEventListener('input', () => {
    if (!form.elements.id.value) form.elements.slug.value = slugify(form.elements.name.value);
  });

  let isUploadingImage = false;
  qs('#pf-image-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const prevSrc = qs('#pf-image-val').value;
    const submitBtn = form.querySelector('button[type="submit"]');
    const localPreviewUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : '';
    isUploadingImage = true;
    e.target.disabled = true;
    if (submitBtn) submitBtn.disabled = true;
    if (localPreviewUrl) renderPreviewImage(previewBox, localPreviewUrl, 'Đang tải ảnh lên...');
    try {
      const imageUrl = await uploadAdminImage(file, {
        maxWidth: 700,
        maxMockBytes: 1024 * 1024,
        maxUploadBytes: 2 * 1024 * 1024,
        onProgress: (msg) => { previewBox.setAttribute('title', msg); },
      });
      qs('#pf-image-val').value = imageUrl;
      renderPreviewImage(previewBox, imageUrl, 'Ảnh bánh vừa tải');
      showToast('Đã tải ảnh sản phẩm thành công.');
    } catch (error) {
      e.target.value = '';
      qs('#pf-image-val').value = prevSrc;
      renderPreviewImage(previewBox, prevSrc, 'Ảnh bánh');
      showToast(error.message, 'error');
    } finally {
      if (localPreviewUrl && URL.revokeObjectURL) URL.revokeObjectURL(localPreviewUrl);
      isUploadingImage = false;
      e.target.disabled = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (isUploadingImage) {
      showToast('Ảnh đang được tải lên, vui lòng đợi trong giây lát.', 'info');
      return;
    }
    formAlert.hidden = true;
    const baseValid = validateForm(form, rules);
    const stockRes = validateStockFields();
    if (!baseValid || !stockRes.ok) return;
    const flavorObj = flavors.find((f) => f.slug === form.elements.flavor.value);
    const payload = {
      id: form.elements.id.value || undefined,
      name: form.elements.name.value.trim(),
      slug: form.elements.slug.value.trim(),
      categorySlug: form.elements.categorySlug.value,
      flavor: form.elements.flavor.value,
      flavorLabel: flavorObj ? flavorObj.name : 'Vani',
      price: Number(form.elements.price.value),
      originalPrice: form.elements.originalPrice.value ? Number(form.elements.originalPrice.value) : null,
      shortDescription: form.elements.shortDescription.value.trim(),
      description: form.elements.description.value.trim() || form.elements.shortDescription.value.trim(),
      image: qs('#pf-image-val').value,
      trackStock: trackCheck.checked,
      lowStockThreshold: stockRes.threshold,
      sizeStocks: stockRes.sizeStocks,
      isBestseller: form.elements.isBestseller.checked,
      isNew: form.elements.isNew.checked,
      isActive: form.elements.isActive.checked,
    };
    try {
      await adminSaveProduct(payload);
      dialog.close();
      showToast('Đã lưu sản phẩm.');
      loadTable();
    } catch (error) {
      formAlert.textContent = error.message;
      formAlert.hidden = false;
    }
  });

  // Event delegation dùng chung cho mọi nút hành động trong bảng
  bindTableActions(qs('#products-table'), {
    async toggle(id) {
      await adminToggleProduct(id);
      showToast('Đã cập nhật hiển thị sản phẩm.');
      loadTable();
    },
    edit(id, btn) {
      const item = currentItems.find((p) => String(p.id) === String(id));
      if (item) openModal(item, btn);
    },
    async delete(id) {
      const item = currentItems.find((p) => String(p.id) === String(id));
      if (!item) return;
      const ok = await confirmDialog({
        title: `Xoá "${item.name}"?`,
        message: 'Nếu bánh đã có trong đơn hàng, hệ thống sẽ chuyển sang trạng thái ẩn (ngừng bán) để giữ lịch sử đơn.',
        confirmText: 'Xác nhận xoá',
        danger: true,
      });
      if (!ok) return;
      const res = await adminDeleteProduct(item.id);
      showToast(res.message || 'Đã xoá sản phẩm.');
      loadTable();
    },
  });

  qs('#prod-q').addEventListener('input', (e) => { state.q = e.target.value; state.page = 1; loadTable(); });
  qs('#prod-cat').addEventListener('change', (e) => { state.category = e.target.value; state.page = 1; loadTable(); });
  qs('#prod-status').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; loadTable(); });
  qs('#prod-stock').addEventListener('change', (e) => { state.stockStatus = e.target.value; state.page = 1; loadTable(); });

  loadMeta().then(loadTable);
}
