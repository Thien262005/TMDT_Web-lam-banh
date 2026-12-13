// banners.js – quản lý banner trang chủ trong admin
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { adminListBanners, adminSaveBanner, adminToggleBanner, adminDeleteBanner } from '../../services/settings.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { uploadAdminImage, renderPreviewImage } from '../../utils/image.js';
import { bindTableActions, openDialogWithFocus } from '../../utils/table-actions.js';
import { validateRequired, validateForm, attachLiveValidation, clearFormErrors } from '../../utils/validate.js';

const admin = initAdminLayout('Banner trang chủ');
if (admin) {
  let banners = [];

  async function loadTable() {
    banners = await adminListBanners();
    qs('#banners-table').innerHTML = `
      <table class="responsive-table">
        <thead><tr><th>Hình ảnh</th><th>Tiêu đề</th><th>Liên kết</th><th>Thứ tự</th><th>Hiển thị</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${banners.map((b) => `
            <tr>
              <td data-primary>
                <div class="row" style="flex-wrap:nowrap">
                  <img src="${escapeHtml(b.image)}" alt="" width="128" height="72" style="width:6.5rem;aspect-ratio:16/9;object-fit:cover;border-radius:0.5rem;flex-shrink:0">
                  <div style="min-width:0"><strong>${escapeHtml(b.title)}</strong><div class="muted line-clamp-2" style="font-size:.8125rem">${escapeHtml(b.subtitle)}</div></div>
                </div>
              </td>
              <td data-label="Mô tả"><span class="line-clamp-2">${escapeHtml(b.subtitle)}</span></td>
              <td data-label="Liên kết"><code>${escapeHtml(b.link)}</code></td>
              <td data-label="Thứ tự">${b.order}</td>
              <td data-label="Hiển thị"><button type="button" class="badge ${b.isActive ? 'badge-green' : 'badge-gray'}" data-action="toggle" data-id="${escapeHtml(b.id)}">${b.isActive ? 'Đang hiện' : 'Đang ẩn'}</button></td>
              <td class="col-actions" data-label="Thao tác">
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-action="edit" data-id="${escapeHtml(b.id)}" aria-label="Sửa ${escapeHtml(b.title)}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-action="delete" data-id="${escapeHtml(b.id)}" aria-label="Xoá ${escapeHtml(b.title)}">${icon('delete', 'icon-sm')}</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  const dialog = qs('#banner-dialog');
  const form = qs('#banner-form');
  const previewBox = qs('#bn-preview-box');
  const rules = { title: (v) => validateRequired(v, 'tiêu đề', 100) };
  attachLiveValidation(form, rules);

  function openModal(b = null, triggerEl = null) {
    form.reset();
    clearFormErrors(form);
    qs('#banner-dialog-title').textContent = b ? 'Sửa banner' : 'Thêm banner';
    form.elements.id.value = b ? b.id : '';
    form.elements.title.value = b ? b.title : '';
    form.elements.subtitle.value = b ? b.subtitle : '';
    form.elements.link.value = b ? b.link : '/banh-kem';
    form.elements.order.value = b ? b.order : banners.length + 1;
    form.elements.isActive.checked = b ? b.isActive : true;
    const imgSrc = (b && b.image) || '/assets/images/banner-uu-dai.jpg';
    qs('#bn-img-val').value = imgSrc;
    renderPreviewImage(previewBox, imgSrc, b ? b.title : 'Xem trước banner');
    openDialogWithFocus(dialog, triggerEl, form.elements.title);
  }

  qs('#add-banner-btn').addEventListener('click', (e) => openModal(null, e.currentTarget));
  qs('#bn-cancel').addEventListener('click', () => dialog.close());

  let isUploadingImage = false;
  qs('#bn-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const prevSrc = qs('#bn-img-val').value;
    const submitBtn = form.querySelector('button[type="submit"]');
    const localPreviewUrl = typeof URL !== 'undefined' && URL.createObjectURL ? URL.createObjectURL(file) : '';
    isUploadingImage = true;
    e.target.disabled = true;
    if (submitBtn) submitBtn.disabled = true;
    if (localPreviewUrl) renderPreviewImage(previewBox, localPreviewUrl, 'Đang tải ảnh lên...');
    try {
      const imageUrl = await uploadAdminImage(file, {
        maxWidth: 1000,
        maxMockBytes: 1024 * 1024,
        maxUploadBytes: 2 * 1024 * 1024,
        onProgress: (msg) => { previewBox.setAttribute('title', msg); },
      });
      qs('#bn-img-val').value = imageUrl;
      renderPreviewImage(previewBox, imageUrl, 'Banner vừa tải');
      showToast('Đã tải ảnh banner thành công.');
    } catch (error) {
      e.target.value = '';
      qs('#bn-img-val').value = prevSrc;
      renderPreviewImage(previewBox, prevSrc, 'Xem trước banner');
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
    if (!validateForm(form, rules)) return;
    try {
      await adminSaveBanner({
        id: form.elements.id.value || undefined,
        title: form.elements.title.value.trim(),
        subtitle: form.elements.subtitle.value.trim(),
        link: form.elements.link.value.trim() || '/banh-kem',
        order: Number(form.elements.order.value) || 1,
        image: qs('#bn-img-val').value,
        isActive: form.elements.isActive.checked,
      });
      dialog.close();
      showToast('Đã lưu banner.');
      loadTable();
    } catch (error) {
      showToast(error.message || 'Không lưu được banner.', 'error');
    }
  });

  bindTableActions(qs('#banners-table'), {
    async toggle(id) {
      await adminToggleBanner(id);
      showToast('Đã cập nhật trạng thái banner.');
      loadTable();
    },
    edit(id, btn) {
      const b = banners.find((x) => String(x.id) === String(id));
      if (b) openModal(b, btn);
    },
    async delete(id) {
      const b = banners.find((x) => String(x.id) === String(id));
      if (!b) return;
      const ok = await confirmDialog({ title: `Xoá banner "${b.title}"?`, message: 'Thao tác không thể hoàn tác.', confirmText: 'Xoá', danger: true });
      if (ok) {
        await adminDeleteBanner(b.id);
        showToast('Đã xoá banner.');
        loadTable();
      }
    },
  });

  loadTable();
}
