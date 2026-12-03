// pagination.js – phân trang dùng chung
import { icon } from '../utils/dom.js';

// Vẽ các nút trang vào container. onChange(trangMoi) được gọi khi bấm.
export function renderPagination(container, { page, totalPages, onChange }) {
  if (totalPages <= 1) {
    container.innerHTML = '';
    return;
  }
  // Hiển thị: 1 ... (page-1) page (page+1) ... totalPages
  const pages = [];
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || Math.abs(i - page) <= 1) pages.push(i);
    else if (pages[pages.length - 1] !== '...') pages.push('...');
  }
  const buttons = pages.map((p) => {
    if (p === '...') return '<span aria-hidden="true" style="align-self:center">…</span>';
    const current = p === page ? ' aria-current="page"' : '';
    return `<button type="button" data-page="${p}"${current} aria-label="Trang ${p}">${p}</button>`;
  }).join('');
  container.innerHTML = `<nav class="pagination" aria-label="Phân trang">
    <button type="button" data-page="${page - 1}" aria-label="Trang trước" ${page === 1 ? 'disabled' : ''}>${icon('chevron_left')}</button>
    ${buttons}
    <button type="button" data-page="${page + 1}" aria-label="Trang sau" ${page === totalPages ? 'disabled' : ''}>${icon('chevron_right')}</button>
  </nav>`;
  container.onclick = (event) => {
    const button = event.target.closest('button[data-page]');
    if (button && !button.disabled) onChange(Number(button.dataset.page));
  };
}

