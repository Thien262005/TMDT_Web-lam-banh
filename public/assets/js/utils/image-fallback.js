// image-fallback.js – nếu file ảnh không tồn tại / lỗi tải thì thay bằng khung placeholder trung tính.
// Khi bạn ghi đè ảnh thật vào public/assets/images (giữ nguyên tên file) thì ảnh thật tự hiển thị.
let installed = false;

function makePlaceholder(img) {
  const box = document.createElement('span');
  box.className = (img.className ? img.className + ' ' : '') + 'img-placeholder';
  box.style.cssText = img.style.cssText;
  // Giữ đúng tỉ lệ khung mà CSS đang áp cho ảnh (tránh nhảy layout)
  const ratio = window.getComputedStyle(img).aspectRatio;
  if (ratio && ratio !== 'auto' && !box.style.aspectRatio) {
    box.style.aspectRatio = ratio.replace('auto ', '');
  } else {
    const w = Number(img.getAttribute('width'));
    const h = Number(img.getAttribute('height'));
    if (w && h && !box.style.aspectRatio) box.style.aspectRatio = `${w} / ${h}`;
  }
  const alt = img.getAttribute('alt') || '';
  if (alt) {
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', alt);
  } else {
    box.setAttribute('aria-hidden', 'true');
  }
  const icon = document.createElement('span');
  icon.className = 'material-symbols-outlined';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = 'cake';
  box.appendChild(icon);
  return box;
}

function replaceWithPlaceholder(img) {
  if (!img.parentNode || img.dataset.noFallback !== undefined || img.dataset.failed) return;
  img.dataset.failed = '1';
  img.replaceWith(makePlaceholder(img));
}

export function installImageFallback() {
  if (installed) return;
  installed = true;
  // Sự kiện error không nổi bọt, nhưng lắng nghe ở pha capture trên document thì bắt được mọi ảnh (kể cả ảnh tạo bằng JS)
  document.addEventListener('error', (event) => {
    if (event.target instanceof HTMLImageElement) replaceWithPlaceholder(event.target);
  }, true);
  // Ảnh trong HTML tĩnh có thể đã lỗi trước khi script chạy
  document.querySelectorAll('img').forEach((img) => {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) replaceWithPlaceholder(img);
  });
}
