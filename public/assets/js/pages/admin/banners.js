// banners.js – quản lý banner trang chủ trong admin
import { initAdminLayout } from '../../components/admin-layout.js';
import { confirmDialog } from '../../components/dialog.js';
import { showToast } from '../../components/toast.js';
import { adminListBanners, adminSaveBanner, adminToggleBanner, adminDeleteBanner } from '../../services/settings.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { readResizedImage } from '../../utils/image.js';
import { validateRequired, validateForm, attachLiveValidation } from '../../utils/validate.js';

const admin = initAdminLayout('Banner trang chủ');
if (admin) {
  let banners = [];

  async function loadTable() {
    banners = await adminListBanners();
    qs('#banners-table').innerHTML = `
      <table>
        <thead><tr><th>Hình ảnh</th><th>Tiêu đề</th><th>Liên kết</th><th>Thứ tự</th><th>Hiển thị</th><th>Thao tác</th></tr></thead>
        <tbody>
          ${banners.map((b) => `
            <tr>
              <td><img src="${escapeHtml(b.image)}" alt="" width="128" height="72" style="width:8rem;aspect-ratio:16/9;object-fit:cover;border-radius:0.5rem"></td>
              <td><strong>${escapeHtml(b.title)}</strong><div class="muted" style="font-size:.8125rem">${escapeHtml(b.subtitle)}</div></td>
              <td><code>${escapeHtml(b.link)}</code></td>
              <td>${b.order}</td>
              <td><button type="button" class="badge ${b.isActive ? 'badge-green' : 'badge-gray'}" data-toggle="${escapeHtml(b.id)}">${b.isActive ? 'Đang hiện' : 'Đang ẩn'}</button></td>
              <td>
                <div class="row" style="gap:.25rem;flex-wrap:nowrap">
                  <button type="button" class="icon-btn" data-edit="${escapeHtml(b.id)}" aria-label="Sửa ${escapeHtml(b.title)}">${icon('edit', 'icon-sm')}</button>
                  <button type="button" class="icon-btn" data-delete="${escapeHtml(b.id)}" aria-label="Xoá ${escapeHtml(b.title)}">${icon('delete', 'icon-sm')}</button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  const dialog = qs('#banner-dialog');
  const form = qs('#banner-form');
  const rules = { title: (v) => validateRequired(v, 'tiêu đề', 100) };
  attachLiveValidation(form, rules);

  function openModal(b = null) {
    form.reset();
    qs('#banner-dialog-title').textContent = b ? 'Sửa banner' : 'Thêm banner';
    form.elements.id.value = b ? b.id : '';
    form.elements.title.value = b ? b.title : '';
    form.elements.subtitle.value = b ? b.subtitle : '';
    form.elements.link.value = b ? b.link : '/banh-kem';
    form.elements.order.value = b ? b.order : banners.length + 1;
    form.elements.isActive.checked = b ? b.isActive : true;
    const imgSrc = (b && b.image) || '/assets/images/banner-uu-dai.jpg';
    qs('#bn-img-val').value = imgSrc;
    qs('#bn-preview').src = imgSrc;
    dialog.showModal();
  }

  qs('#add-banner-btn').addEventListener('click', () => openModal(null));
  qs('#bn-cancel').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });

  qs('#bn-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const dataUrl = await readResizedImage(file, 1000);
      qs('#bn-img-val').value = dataUrl;
      qs('#bn-preview').src = dataUrl;
    } catch (error) {
      showToast(error.message, 'error');
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!validateForm(form, rules)) return;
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
  });

  qs('#banners-table').addEventListener('click', async (e) => {
    const tBtn = e.target.closest('[data-toggle]');
    if (tBtn) {
      await adminToggleBanner(tBtn.dataset.toggle);
      showToast('Đã cập nhật trạng thái banner.');
      loadTable();
      return;
    }
    const eBtn = e.target.closest('[data-edit]');
    if (eBtn) {
      openModal(banners.find((b) => b.id === eBtn.dataset.edit));
      return;
    }
    const dBtn = e.target.closest('[data-delete]');
    if (dBtn) {
      const b = banners.find((x) => x.id === dBtn.dataset.delete);
      if (!b) return;
      const ok = await confirmDialog({ title: `Xoá banner "${b.title}"?`, message: 'Thao tác không thể hoàn tác.', confirmText: 'Xoá', danger: true });
      if (ok) {
        await adminDeleteBanner(b.id);
        showToast('Đã xoá banner.');
        loadTable();
      }
    }
  });

  loadTable();
}

