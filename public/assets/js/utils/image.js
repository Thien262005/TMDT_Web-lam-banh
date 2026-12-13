// image.js – tải ảnh lên máy chủ qua multipart POST /api/admin/upload và hiển thị xem trước an toàn
import { http } from '../services/http.js';

const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

// Tải ảnh lên POST /api/admin/upload và trả về đường dẫn '/uploads/...'
export async function uploadAdminImage(file, {
  maxUploadBytes = 2 * 1024 * 1024,
  onProgress = null,
} = {}) {
  if (!file || !ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.');
  }
  if (file.size > maxUploadBytes) {
    throw new Error(`Kích thước ảnh tối đa ${Math.max(1, Math.round(maxUploadBytes / 1024 / 1024))} MB.`);
  }
  if (typeof onProgress === 'function') onProgress('Đang tải ảnh lên máy chủ...');
  const formData = new FormData();
  formData.append('file', file);
  const res = await http.upload('/admin/upload', formData);
  if (!res || !res.url) {
    throw new Error('Máy chủ không trả về đường dẫn ảnh hợp lệ.');
  }
  return res.url;
}

// Vẽ ảnh xem trước trong hộp thoại admin: nếu file chưa tồn tại thì hiện placeholder icon bánh, không gây lỗi null
export function renderPreviewImage(container, src, alt = 'Xem trước ảnh') {
  if (!container) return;
  container.innerHTML = '';
  const showPlaceholder = () => {
    container.innerHTML = '<span class="img-placeholder" style="width:100%;height:100%" aria-hidden="true"><span class="material-symbols-outlined">cake</span></span>';
  };
  if (!src) {
    showPlaceholder();
    return;
  }
  const img = document.createElement('img');
  img.dataset.noFallback = '1';
  img.alt = alt;
  img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block';
  img.onerror = showPlaceholder;
  img.src = src;
  container.appendChild(img);
}
