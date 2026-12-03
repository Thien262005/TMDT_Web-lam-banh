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
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatVND, slugify } from '../../utils/format.js';
import { readResizedImage } from '../../utils/image.js';
import { validateRequired, validateNumberRange, validateForm, attachLiveValidation } from '../../utils/validate.js';

const admin = initAdminLayout('Sản phẩm');
if (admin) {
  let categories = [];
  let flavors = [];
  const state = { q: '', category: '', status: 'all', page: 1, pageSize: 8 };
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
    currentItems = res.items;
    const catMap = Object.fromEntries(categories.map((c) => [c.slug, c.name]));

    if (res.items.length === 0) {
      qs('#products-table').innerHTML = `<div class="state-box" style="border:0">${icon('cake')}<p class="muted">Không có sản phẩm nào phù hợp.</p></div>`;
      qs('#products-pagination').innerHTML = '';
      return;
    }

    qs('#products-table').innerHTML = `
      <table>
        <thead><tr><th>Sản phẩm</th><th>Danh mục</th><th>Giá bán</th><th>Đã bán</th><th>Hiển thị</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${res.items.map((p) => `
            <tr>
              <td>
                <div class="row" style="flex-wrap:nowrap">
                  <img src="${escapeHtml(p.image)}" alt="" width="44" height="55" style="width:2.75rem;aspect-ratio:4/5;object-fit:cover;border-radius:0.5rem;flex-shrink:0">
                  <div>
                    <strong>${escapeHtml(p.name)}</strong>
                    <div class="muted" style="font-size:.75rem">/${escapeHtml(p.slug)}</div>
                  </div>
                </div>
              </td>
              <td>${escapeHtml(catMap[p.categorySlug] || p.categorySlug)}</td>
              <td>
                <strong>${formatVND(p.price)}</strong>
                ${p.originalPrice ? `<div class="muted" style="font-size:.75rem;text-decoration:line-through">${formatVND(p.originalPrice)}</div>` : ''}
              </td>
              <td>${p.sold}</td>
              <td>
                <button type="button" class="badge ${p.isActive ? 'badge-green' : 'badge-gray'}" data-toggle="${escapeHtml(p.id)}" aria-label="Đổi trạng thái hiển thị ${escapeHtml(p.name)}">
                  ${p.isActive ? 'Đang hiện' : 'Đang ẩn'}
                </button>
              </td>
              <td>
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-edit="${escapeHtml(p.id)}" aria-label="Sửa ${escapeHtml(p.name)}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-delete="${escapeHtml(p.id)}" aria-label="Xoá ${escapeHtml(p.name)}">${icon('delete', 'icon-sm')}</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;

    renderPagination(qs('#products-pagination'), {
      page: res.page,
      totalPages: res.totalPages,
      onChange: (page) => { state.page = page; loadTable(); },
    });
  }

  // Modal thêm / sửa
  const dialog = qs('#product-dialog');
  const form = qs('#product-form');
  const formAlert = qs('#product-form-alert');
  const rules = {
    name: (v) => validateRequired(v, 'tên bánh', 100),
    price: (v) => validateNumberRange(v, 'giá bán', 1000, 100000000),
    shortDescription: (v) => validateRequired(v, 'mô tả ngắn', 180),
  };
  attachLiveValidation(form, rules);

  function openModal(product = null) {
    form.reset();
    formAlert.hidden = true;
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
    const imgSrc = (product && product.image) || '/assets/images/banh-kem-dau-tay.jpg';
    qs('#pf-image-val').value = imgSrc;
    qs('#pf-preview').src = imgSrc;
    dialog.showModal();
  }

  qs('#add-product-btn').addEventListener('click', () => openModal(null));
  qs('#pf-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  qs('#pf-name').addEventListener('input', () => {
    if (!form.elements.id.value) form.elements.slug.value = slugify(form.elements.name.value);
  });

  qs('#pf-image-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await readResizedImage(file, 700);
      qs('#pf-image-val').value = dataUrl;
      qs('#pf-preview').src = dataUrl;
    } catch (error) {
      showToast(error.message, 'error');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formAlert.hidden = true;
    if (!validateForm(form, rules)) return;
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
      isBestseller: form.elements.isBestseller.checked,
      isNew: form.elements.isNew.checked,
      isActive: form.elements.isActive.checked,
    };
    try {
      await adminSaveProduct(payload);
      dialog.close();
      showToast(payload.id ? 'Đã cập nhật sản phẩm.' : 'Đã thêm bánh mới.');
      loadTable();
    } catch (error) {
      formAlert.textContent = error.message;
      formAlert.hidden = false;
    }
  });

  // Thao tác trên bảng
  qs('#products-table').addEventListener('click', async (e) => {
    const toggleBtn = e.target.closest('[data-toggle]');
    if (toggleBtn) {
      await adminToggleProduct(toggleBtn.dataset.toggle);
      showToast('Đã cập nhật hiển thị sản phẩm.');
      loadTable();
      return;
    }
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const item = currentItems.find((p) => p.id === editBtn.dataset.edit);
      if (item) openModal(item);
      return;
    }
    const delBtn = e.target.closest('[data-delete]');
    if (delBtn) {
      const item = currentItems.find((p) => p.id === delBtn.dataset.delete);
      if (!item) return;
      const ok = await confirmDialog({
        title: `Xoá "${item.name}"?`,
        message: 'Sản phẩm sẽ bị xoá vĩnh viễn khỏi danh sách.',
        confirmText: 'Xoá sản phẩm',
        danger: true,
      });
      if (ok) {
        await adminDeleteProduct(item.id);
        showToast('Đã xoá sản phẩm.');
        loadTable();
      }
    }
  });

  qs('#prod-q').addEventListener('input', (e) => { state.q = e.target.value; state.page = 1; loadTable(); });
  qs('#prod-cat').addEventListener('change', (e) => { state.category = e.target.value; state.page = 1; loadTable(); });
  qs('#prod-status').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; loadTable(); });

  loadMeta().then(loadTable);
}
