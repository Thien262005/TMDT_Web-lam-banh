// ai-chat.js – trợ lý AI phân tích kinh doanh cho admin (kèm bảng số liệu và biểu đồ Canvas nhỏ)
import { initAdminLayout } from '../../components/admin-layout.js';
import { drawBarChart } from '../../components/charts.js';
import { askAdminAssistant } from '../../services/chat.js';
import { hasPermission } from '../../services/roles.js';
import { escapeHtml, qs } from '../../utils/dom.js';
import { readStorage, writeStorage } from '../../utils/storage.js';

const STORAGE_KEY = 'tbm_admin_chat';
const SUGGESTIONS = [
  { text: 'Sản phẩm nào sắp hết hàng?', perm: 'inventory.view' },
  { text: 'Tồn kho croissant còn bao nhiêu?', perm: 'inventory.view' },
  { text: 'Doanh thu tuần này?', perm: 'dashboard.view' },
  { text: 'Bánh nào bán chạy nhất?', perm: 'dashboard.view' },
  { text: 'Đơn hàng đang chờ xác nhận?', perm: 'orders.view' },
  { text: 'Top khách hàng chi tiêu cao', perm: 'customers.manage' },
  { text: 'Hiệu quả mã giảm giá', perm: 'marketing.manage' },
];

const WELCOME = {
  role: 'assistant',
  reply: 'Chào quản trị viên! Mình đã kết nối với dữ liệu cửa hàng. Bạn muốn kiểm tra doanh thu, sản phẩm bán chạy hay đơn hàng đang chờ?',
};

const admin = initAdminLayout('Trợ lý AI');
if (admin) {
  let history = readStorage(STORAGE_KEY, [WELCOME]);
  if (!Array.isArray(history) || history.length === 0) history = [WELCOME];

  const logEl = qs('#admin-chat-log');
  const inputEl = qs('#admin-chat-input');

  const allowedSuggestions = SUGGESTIONS.filter((s) => hasPermission(admin, s.perm));
  qs('#admin-chat-chips').innerHTML = allowedSuggestions.map((s) =>
    `<button type="button" data-ask="${escapeHtml(s.text)}">${escapeHtml(s.text)}</button>`,
  ).join('');

  function render(typing = false) {
    logEl.innerHTML = history.map((msg, idx) => {
      if (msg.role === 'user') {
        return `<div class="admin-chat-msg is-user"><div class="admin-chat-bubble"><p style="margin:0">${escapeHtml(msg.text)}</p></div></div>`;
      }
      const tableHtml = msg.table
        ? `<div class="table-wrap" style="margin-top:.75rem">
            <table>
              <thead><tr>${msg.table.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>
              <tbody>${msg.table.rows.map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
            </table>
          </div>`
        : '';
      const chartHtml = msg.chart
        ? `<div class="mini-chart-box"><strong style="font-size:.875rem;display:block;margin-bottom:.5rem">${escapeHtml(msg.chart.title)}</strong><canvas id="chat-chart-${idx}"></canvas></div>`
        : '';

      const noticeHtml = msg.aiNotice
        ? `<p class="muted" style="margin:.5rem 0 0;font-size:.75rem">${escapeHtml(msg.aiNotice)}</p>`
        : '';

      return `
        <div class="admin-chat-msg is-bot">
          <div class="admin-chat-bubble">
            <p style="margin:0">${escapeHtml(msg.reply)}</p>
            ${chartHtml}
            ${tableHtml}
            ${noticeHtml}
          </div>
        </div>`;
    }).join('');

    if (typing) {
      logEl.insertAdjacentHTML('beforeend', '<div class="admin-chat-msg is-bot"><div class="admin-chat-bubble muted">Đang phân tích dữ liệu...</div></div>');
    }

    // Vẽ biểu đồ cho các câu trả lời có dữ liệu biểu đồ
    history.forEach((msg, idx) => {
      if (msg.chart) {
        const canvas = qs('#chat-chart-' + idx);
        if (canvas) drawBarChart(canvas, msg.chart.labels, msg.chart.values);
      }
    });

    logEl.scrollTop = logEl.scrollHeight;
  }

  async function ask(rawText) {
    const text = String(rawText || '').trim().slice(0, 200);
    if (!text) return;
    history.push({ role: 'user', text });
    writeStorage(STORAGE_KEY, history.slice(-16));
    inputEl.value = '';
    render(true);

    try {
      const res = await askAdminAssistant(text, history.slice(-4));
      history.push(Object.assign({ role: 'assistant' }, res));
    } catch (error) {
      const msg = (error && error.message) || 'Không thể phân tích lúc này, vui lòng thử lại.';
      history.push({ role: 'assistant', reply: msg });
    }
    history = history.slice(-16);
    writeStorage(STORAGE_KEY, history);
    render(false);
  }

  qs('#admin-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    ask(inputEl.value);
  });
  qs('#admin-chat-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ask]');
    if (btn) ask(btn.dataset.ask);
  });
  qs('#admin-chat-reset').addEventListener('click', () => {
    history = [WELCOME];
    writeStorage(STORAGE_KEY, history);
    render(false);
  });

  qs('#admin-theme-btn').addEventListener('click', () => setTimeout(() => render(false), 20));
  render(false);
}

