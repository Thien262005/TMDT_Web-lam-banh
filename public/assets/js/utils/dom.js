// dom.js – hàm hỗ trợ thao tác DOM và chống XSS
export function qs(selector, root = document) {
  return root.querySelector(selector);
}

export function qsa(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

// Escape ký tự đặc biệt: BẮT BUỘC dùng với mọi dữ liệu người dùng nhập trước khi chèn vào HTML
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Tạo thẻ icon Google Material Symbols
export function icon(name, extraClass = '') {
  return `<span class="material-symbols-outlined ${extraClass}" aria-hidden="true">${name}</span>`;
}

// Hiển thị sao đánh giá (chỉ để trang trí, kèm văn bản cho trình đọc màn hình)
export function starsHtml(rating) {
  const full = Math.round(rating);
  let html = '';
  for (let i = 1; i <= 5; i++) {
    html += icon('star', i <= full ? '' : 'off');
  }
  return `<span class="stars" role="img" aria-label="${rating} trên 5 sao">${html}</span>`;
}

// Đọc tham số trên URL: getQueryParam('q')
export function getQueryParam(name) {
  return new URLSearchParams(window.location.search).get(name);
}

// Phần cuối của đường dẫn: /san-pham/banh-kem-dau => "banh-kem-dau"
export function getPathSegment(index) {
  const parts = window.location.pathname.split('/').filter(Boolean);
  return parts[index] ? decodeURIComponent(parts[index]) : null;
}

// Cập nhật <title> và meta description cho trang (dùng ở trang động)
export function setPageMeta({ title, description, image, url }) {
  if (title) {
    document.title = title;
    setMeta('property', 'og:title', title);
  }
  if (description) {
    setMeta('name', 'description', description);
    setMeta('property', 'og:description', description);
  }
  if (image) setMeta('property', 'og:image', image);
  if (url) {
    setMeta('property', 'og:url', url);
    let link = document.querySelector('link[rel="canonical"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'canonical';
      document.head.appendChild(link);
    }
    link.href = url;
  }
}

function setMeta(attr, key, content) {
  let tag = document.querySelector(`meta[${attr}="${key}"]`);
  if (!tag) {
    tag = document.createElement('meta');
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute('content', content);
}
