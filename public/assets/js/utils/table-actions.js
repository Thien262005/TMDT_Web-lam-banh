// table-actions.js – gắn event delegation dùng chung cho các nút hành động trong bảng admin
// Mỗi nút dùng thuộc tính data-action="edit|delete|toggle|lock" và data-id="..."
import { showToast } from '../components/toast.js';

export function bindTableActions(container, handlers) {
  if (!container || container.dataset.actionsBound) return;
  container.dataset.actionsBound = '1';
  container.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-action]');
    if (!btn || !container.contains(btn)) return;
    const action = btn.dataset.action;
    const handler = handlers[action];
    if (typeof handler === 'function') {
      Promise.resolve(handler(btn.dataset.id, btn, event)).catch((error) => {
        showToast((error && error.message) || 'Thao tác thất bại, vui lòng thử lại.', 'error');
      });
    }
  });
}

// Quản lý focus cho <dialog> native: mở thì focus ô đầu tiên, đóng thì trả focus về nút vừa bấm
export function openDialogWithFocus(dialog, triggerEl, firstField) {
  dialog._returnFocusTo = triggerEl || document.activeElement;
  if (!dialog.dataset.focusBound) {
    dialog.dataset.focusBound = '1';
    dialog.addEventListener('close', () => {
      const target = dialog._returnFocusTo;
      dialog._returnFocusTo = null;
      if (target && typeof target.focus === 'function' && document.body.contains(target)) {
        target.focus();
      }
    });
    dialog.addEventListener('click', (e) => {
      if (e.target === dialog) dialog.close();
    });
  }
  dialog.showModal();
  if (firstField && typeof firstField.focus === 'function') {
    requestAnimationFrame(() => firstField.focus());
  }
}

