// categories.js – CRUD danh mục bánh trong admin
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { adminListCategories, adminSaveCategory, adminToggleCategory, adminDeleteCategory } from '../../services/products.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { slugify } from '../../utils/format.js';
import { uploadAdminImage, renderPreviewImage } from '../../utils/image.js';
import { bindTableActions, openDialogWithFocus } from '../../utils/table-actions.js';
import { validateRequired, validateForm, attachLiveValidation, clearFormErrors } from '../../utils/validate.js';

const admin = initAdminLayout('Danh mục');
if (admin) {
  let categories = [];

  async function loadTable() {
    qs('#categories-table').innerHTML = '<div class="skeleton" style="height:8rem;margin:1rem"></div>';
    try {
      categories = await adminListCategories();
    } catch (error) {
      qs('#categories-table').innerHTML = `<div class="state-box" style="border:0">${icon('error')}<p>Không tải được danh mục.</p><button type="button" class="btn btn-secondary" id="cat-retry">Thử lại</button></div>`;
      qs('#cat-retry').addEventListener('click', loadTable);
      return;
    }

    qs('#categories-table').innerHTML = `
      <table class="responsive-table">
        <thead><tr><th>Danh mục</th><th>Mô tả</th><th>Số bánh</th><th>Hiển thị</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${categories.map((c) => `
            <tr>
              <td class="col-name" data-primary>
                <div class="row" style="flex-wrap:nowrap">
                  <img src="${escapeHtml(c.image)}" alt="" width="44" height="55" style="width:2.75rem;aspect-ratio:4/5;object-fit:cover;border-radius:0.5rem;flex-shrink:0">
                  <div style="min-width:0"><strong>${escapeHtml(c.name)}</strong><div class="muted" style="font-size:.75rem">/${escapeHtml(c.slug)}</div></div>
                </div>
              </td>
              <td data-label="Mô tả"><span class="line-clamp-2">${escapeHtml(c.description)}</span></td>
              <td data-label="Số bánh"><strong>${c.productCount}</strong></td>
              <td data-label="Hiển thị">
                <button type="button" class="badge ${c.isActive ? 'badge-green' : 'badge-gray'}" data-action="toggle" data-id="${escapeHtml(c.id)}">${c.isActive ? 'Đang hiện' : 'Đang ẩn'}</button>
              </td>
              <td class="col-actions" data-label="Thao tác">
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-action="edit" data-id="${escapeHtml(c.id)}" aria-label="Sửa ${escapeHtml(c.name)}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-action="delete" data-id="${escapeHtml(c.id)}" aria-label="Xoá ${escapeHtml(c.name)}">${icon('delete', 'icon-sm')}</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  const dialog = qs('#cat-dialog');
  const form = qs('#cat-form');
  const formAlert = qs('#cat-form-alert');
  const previewBox = qs('#cf-preview-box');
  const rules = {
    name: (v) => validateRequired(v, 'tên danh mục', 60),
    description: (v) => validateRequired(v, 'mô tả', 200),
  };
  attachLiveValidation(form, rules);

  function openModal(cat = null, triggerEl = null) {
    form.reset();
    clearFormErrors(form);
    formAlert.hidden = true;
    qs('#cat-dialog-title').textContent = cat ? `Sửa: ${cat.name}` : 'Thêm danh mục mới';
    form.elements.id.value = cat ? cat.id : '';
    form.elements.name.value = cat ? cat.name : '';
    form.elements.slug.value = cat ? cat.slug : '';
    form.elements.description.value = cat ? cat.description : '';
    form.elements.isActive.checked = cat ? cat.isActive : true;
    const imgSrc = (cat && cat.image) || '/assets/images/banh-kem-dau-tay.jpg';
    qs('#cf-image-val').value = imgSrc;
    renderPreviewImage(previewBox, imgSrc, cat ? cat.name : 'Ảnh danh mục');
    openDialogWithFocus(dialog, triggerEl, form.elements.name);
  }

  qs('#add-cat-btn').addEventListener('click', (e) => openModal(null, e.currentTarget));
  qs('#cf-cancel').addEventListener('click', () => dialog.close());

  qs('#cf-name').addEventListener('input', () => {
    if (!form.elements.id.value) form.elements.slug.value = slugify(form.elements.name.value);
  });

  let isUploadingImage = false;
  qs('#cf-image-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const prevSrc = qs('#cf-image-val').value;
    const submitBtn = form.querySelector('button[type="submit"]');
    const localPreviewUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : '';
    isUploadingImage = true;
    e.target.disabled = true;
    if (submitBtn) submitBtn.disabled = true;
    if (localPreviewUrl) renderPreviewImage(previewBox, localPreviewUrl, 'Đang tải ảnh lên...');
    try {
      const imageUrl = await uploadAdminImage(file, {
        maxWidth: 600,
        maxMockBytes: 1024 * 1024,
        maxUploadBytes: 2 * 1024 * 1024,
        onProgress: (msg) => { previewBox.setAttribute('title', msg); },
      });
      qs('#cf-image-val').value = imageUrl;
      renderPreviewImage(previewBox, imageUrl, 'Ảnh danh mục vừa tải');
      showToast('Đã tải ảnh danh mục thành công.');
    } catch (error) {
      e.target.value = '';
      qs('#cf-image-val').value = prevSrc;
      renderPreviewImage(previewBox, prevSrc, 'Ảnh danh mục');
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
    if (!validateForm(form, rules)) return;
    try {
      await adminSaveCategory({
        id: form.elements.id.value || undefined,
        name: form.elements.name.value.trim(),
        slug: form.elements.slug.value.trim(),
        description: form.elements.description.value.trim(),
        image: qs('#cf-image-val').value,
        isActive: form.elements.isActive.checked,
      });
      dialog.close();
      showToast('Đã lưu danh mục.');
      loadTable();
    } catch (error) {
      formAlert.textContent = error.message;
      formAlert.hidden = false;
    }
  });

  bindTableActions(qs('#categories-table'), {
    async toggle(id) {
      await adminToggleCategory(id);
      showToast('Đã đổi trạng thái danh mục.');
      loadTable();
    },
    edit(id, btn) {
      const cat = categories.find((c) => String(c.id) === String(id));
      if (cat) openModal(cat, btn);
    },
    async delete(id) {
      const cat = categories.find((c) => String(c.id) === String(id));
      if (!cat) return;
      const ok = await confirmDialog({
        title: `Xoá danh mục "${cat.name}"?`,
        message: 'Chỉ xoá được danh mục chưa có bánh nào.',
        confirmText: 'Xoá',
        danger: true,
      });
      if (!ok) return;
      try {
        await adminDeleteCategory(cat.id);
        showToast('Đã xoá danh mục.');
        loadTable();
      } catch (error) {
        showToast(error.message, 'error');
      }
    },
  });

  loadTable();
}
