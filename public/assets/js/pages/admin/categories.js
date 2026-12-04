// categories.js – CRUD danh mục bánh trong admin
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { adminListCategories, adminSaveCategory, adminToggleCategory, adminDeleteCategory } from '../../services/products.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { slugify } from '../../utils/format.js';
import { readResizedImage } from '../../utils/image.js';
import { validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

const admin = initAdminLayout('Danh mục');
if (admin) {
  let categories = [];

  async function loadTable() {
    categories = await adminListCategories();
    qs('#categories-table').innerHTML = `
      <table>
        <thead><tr><th>Danh mục</th><th>Mô tả</th><th>Số bánh</th><th>Hiển thị</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${categories.map((c) => `
            <tr>
              <td>
                <div class="row" style="flex-wrap:nowrap">
                  <img src="${escapeHtml(c.image)}" alt="" width="44" height="55" style="width:2.75rem;aspect-ratio:4/5;object-fit:cover;border-radius:0.5rem;flex-shrink:0">
                  <div><strong>${escapeHtml(c.name)}</strong><div class="muted" style="font-size:.75rem">/${escapeHtml(c.slug)}</div></div>
                </div>
              </td>
              <td style="max-width:22rem">${escapeHtml(c.description)}</td>
              <td><strong>${c.productCount}</strong></td>
              <td><button type="button" class="badge ${c.isActive ? 'badge-green' : 'badge-gray'}" data-toggle="${escapeHtml(c.id)}">${c.isActive ? 'Đang hiện' : 'Đang ẩn'}</button></td>
              <td>
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-edit="${escapeHtml(c.id)}" aria-label="Sửa ${escapeHtml(c.name)}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-delete="${escapeHtml(c.id)}" aria-label="Xoá ${escapeHtml(c.name)}">${icon('delete', 'icon-sm')}</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  const dialog = qs('#cat-dialog');
  const form = qs('#cat-form');
  const formAlert = qs('#cat-form-alert');
  const rules = {
    name: (v) => validateRequired(v, 'tên danh mục', 60),
    description: (v) => validateRequired(v, 'mô tả', 200),
  };
  attachLiveValidation(form, rules);

  function openModal(cat = null) {
    form.reset();
    formAlert.hidden = true;
    qs('#cat-dialog-title').textContent = cat ? `Sửa: ${cat.name}` : 'Thêm danh mục mới';
    form.elements.id.value = cat ? cat.id : '';
    form.elements.name.value = cat ? cat.name : '';
    form.elements.slug.value = cat ? cat.slug : '';
    form.elements.description.value = cat ? cat.description : '';
    form.elements.isActive.checked = cat ? cat.isActive : true;
    const imgSrc = (cat && cat.image) || '/assets/images/banh-kem-dau-tay.jpg';
    qs('#cf-image-val').value = imgSrc;
    qs('#cf-preview').src = imgSrc;
    dialog.showModal();
  }

  qs('#add-cat-btn').addEventListener('click', () => openModal(null));
  qs('#cf-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  qs('#cf-name').addEventListener('input', () => {
    if (!form.elements.id.value) form.elements.slug.value = slugify(form.elements.name.value);
  });

  qs('#cf-image-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await readResizedImage(file, 600);
      qs('#cf-image-val').value = dataUrl;
      qs('#cf-preview').src = dataUrl;
    } catch (error) {
      showToast(error.message, 'error');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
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

  qs('#categories-table').addEventListener('click', async (e) => {
    const tBtn = e.target.closest('[data-toggle]');
    if (tBtn) {
      await adminToggleCategory(tBtn.dataset.toggle);
      showToast('Đã đổi trạng thái danh mục.');
      loadTable();
      return;
    }
    const eBtn = e.target.closest('[data-edit]');
    if (eBtn) {
      openModal(categories.find((c) => c.id === eBtn.dataset.edit));
      return;
    }
    const dBtn = e.target.closest('[data-delete]');
    if (dBtn) {
      const cat = categories.find((c) => c.id === dBtn.dataset.delete);
      if (!cat) return;
      const ok = await confirmDialog({ title: `Xoá danh mục "${cat.name}"?`, message: 'Chỉ xoá được danh mục chưa có bánh nào.', confirmText: 'Xoá', danger: true });
      if (!ok) return;
      try {
        await adminDeleteCategory(cat.id);
        showToast('Đã xoá danh mục.');
        loadTable();
      } catch (error) {
        showToast(error.message, 'error');
      }
    }
  });

  loadTable();
}

