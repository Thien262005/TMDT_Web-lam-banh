// image.js – đọc/nén ảnh upload (mock Base64 hoặc multipart POST /api/admin/upload ở API thật) và hiển thị xem trước an toàn
import { USE_MOCK } from '../config.js';
import { http } from '../services/http.js';

const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

// Tự động nén/thu nhỏ ảnh bằng canvas; giới hạn file đầu vào 1 MB để vừa localStorage
export function readResizedImage(file, maxWidth = 700, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      reject(new Error('Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.'));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error(`Kích thước ảnh tối đa ${Math.round(maxBytes / 1024 / 1024)} MB.`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Tệp không phải ảnh hợp lệ.'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// Chuẩn hoá ảnh cho form quản trị (sản phẩm, danh mục, banner):
// - Chế độ mock: nén thành Data URL Base64 lưu localStorage.
// - Chế độ API thật: tải lên multipart/form-data tới POST /api/admin/upload và trả về đường dẫn '/uploads/...'.
export async function uploadAdminImage(file, {
  maxWidth = 700,
  maxMockBytes = 1024 * 1024,
  maxUploadBytes = 2 * 1024 * 1024,
  onProgress = null,
} = {}) {
  if (!file || !ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error('Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.');
  }
  const limit = USE_MOCK ? maxMockBytes : maxUploadBytes;
  if (file.size > limit) {
    throw new Error(`Kích thước ảnh tối đa ${Math.max(1, Math.round(limit / 1024 / 1024))} MB.`);
  }
  if (USE_MOCK) {
    if (typeof onProgress === 'function') onProgress('Đang nén ảnh...');
    return readResizedImage(file, maxWidth, maxMockBytes);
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
