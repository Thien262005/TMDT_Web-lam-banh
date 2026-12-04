// image.js – đọc/nén ảnh upload và hiển thị khung xem trước an toàn (không vỡ khi ảnh gốc thiếu)

// Tự động nén/thu nhỏ ảnh bằng canvas; giới hạn file đầu vào 1 MB để vừa localStorage
export function readResizedImage(file, maxWidth = 700, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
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
