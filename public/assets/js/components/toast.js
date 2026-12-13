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

export function showToast(message, type = 'success', { actionLabel = '', onAction = null, duration = 3500 } = {}) {
  if (typeof document === 'undefined') return;
  const toast = document.createElement('div');
  toast.className = 'toast' + (type === 'error' ? ' toast-error' : '');
  const iconEl = document.createElement('span');
  iconEl.className = 'material-symbols-outlined';
  iconEl.setAttribute('aria-hidden', 'true');
  iconEl.textContent = type === 'error' ? 'error' : 'check_circle';
  const text = document.createElement('span');
  text.textContent = message;
  toast.append(iconEl, text);
  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm btn-secondary';
    btn.style.marginLeft = '0.5rem';
    btn.textContent = actionLabel;
    btn.addEventListener('click', () => {
      toast.remove();
      onAction();
    });
    toast.append(btn);
  }
  getRegion().appendChild(toast);
  const ttl = actionLabel ? Math.max(duration, 6000) : duration;
  setTimeout(() => toast.remove(), ttl);
}
