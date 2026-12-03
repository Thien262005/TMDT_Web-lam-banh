// dialog.js – hộp thoại xác nhận dùng thẻ <dialog> có sẵn của trình duyệt
// Dùng: if (await confirmDialog({ title, message })) { ... }
export function confirmDialog({ title = 'Xác nhận', message = '', confirmText = 'Đồng ý', cancelText = 'Huỷ', danger = false }) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    dialog.setAttribute('aria-labelledby', 'confirm-title');
    dialog.innerHTML = `
      <div class="dialog-body">
        <h2 id="confirm-title" style="font-size:1.25rem"></h2>
        <p class="muted" data-role="message"></p>
        <div class="dialog-actions">
          <button type="button" class="btn btn-secondary" data-role="cancel"></button>
          <button type="button" class="btn ${danger ? 'btn-danger' : ''}" data-role="ok"></button>
        </div>
      </div>`;
    // Gán nội dung bằng textContent để tránh XSS
    dialog.querySelector('#confirm-title').textContent = title;
    dialog.querySelector('[data-role="message"]').textContent = message;
    dialog.querySelector('[data-role="cancel"]').textContent = cancelText;
    dialog.querySelector('[data-role="ok"]').textContent = confirmText;

    let result = false;
    dialog.querySelector('[data-role="ok"]').addEventListener('click', () => { result = true; dialog.close(); });
    dialog.querySelector('[data-role="cancel"]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { dialog.remove(); resolve(result); });
    document.body.appendChild(dialog);
    dialog.showModal();
  });
}
