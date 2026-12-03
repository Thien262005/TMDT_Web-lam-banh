// toast.js – thông báo nhỏ góc màn hình
let region = null;

function getRegion() {
  if (!region) {
    region = document.createElement('div');
    region.className = 'toast-region';
    region.setAttribute('aria-live', 'polite'); // trình đọc màn hình tự đọc thông báo
    document.body.appendChild(region);
  }
  return region;
}

export function showToast(message, type = 'success') {
  const toast = document.createElement('div');
  toast.className = 'toast' + (type === 'error' ? ' toast-error' : '');
  const iconEl = document.createElement('span');
  iconEl.className = 'material-symbols-outlined';
  iconEl.setAttribute('aria-hidden', 'true');
  iconEl.textContent = type === 'error' ? 'error' : 'check_circle';
  const text = document.createElement('span');
  text.textContent = message;
  toast.append(iconEl, text);
  getRegion().appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}
