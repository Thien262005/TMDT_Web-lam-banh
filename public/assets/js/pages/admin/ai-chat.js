// ai-chat.js – trợ lý AI phân tích kinh doanh cho admin (kèm bảng số liệu, biểu đồ Canvas và lịch sử chat MySQL)
import { initAdminLayout } from '../../components/admin-layout.js';
import { drawBarChart } from '../../components/charts.js';
import { showToast } from '../../components/toast.js';
import {
  askAdminAssistant,
  listAdminChatSessions,
  getAdminChatSession,
  deleteAdminChatSession,
  formatChatText,
  getAdminChatKeys,
  clearLegacyAndUserChatCache,
} from '../../services/chat.js';
import { hasPermission } from '../../services/roles.js';
import { escapeHtml, icon, qs } from '../../utils/dom.js';
import { formatDateTime } from '../../utils/format.js';
import { readStorage, writeStorage } from '../../utils/storage.js';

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
  clearLegacyAndUserChatCache(null);
  let adminKeys = getAdminChatKeys(admin);
  let history = readStorage(adminKeys.historyKey, [WELCOME]);
  if (!Array.isArray(history) || history.length === 0) history = [WELCOME];
  let activeSessionId = readStorage(adminKeys.sessionIdKey, null);
  let drawerOpen = false;

  const logEl = qs('#admin-chat-log');
  const inputEl = qs('#admin-chat-input');
  const historyBtn = qs('#admin-chat-history-btn');
  const historyDrawer = qs('#admin-chat-history');
  const historyListEl = qs('#admin-chat-history-list');

  const allowedSuggestions = SUGGESTIONS.filter((s) => hasPermission(admin, s.perm));
  qs('#admin-chat-chips').innerHTML = allowedSuggestions.map((s) =>
    `<button type="button" data-ask="${escapeHtml(s.text)}">${escapeHtml(s.text)}</button>`,
  ).join('');

  function persistLocal() {
    writeStorage(adminKeys.historyKey, history.slice(-20));
    writeStorage(adminKeys.sessionIdKey, activeSessionId);
  }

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
            <p style="margin:0">${formatChatText(msg.reply)}</p>
            ${chartHtml}
            ${tableHtml}
            ${noticeHtml}
          </div>
        </div>`;
    }).join('');

    if (typing) {
      logEl.insertAdjacentHTML('beforeend', '<div class="admin-chat-msg is-bot"><div class="admin-chat-bubble muted">Đang phân tích dữ liệu...</div></div>');
    }

    history.forEach((msg, idx) => {
      if (msg.chart) {
        const canvas = qs('#chat-chart-' + idx);
        if (canvas) drawBarChart(canvas, msg.chart.labels, msg.chart.values);
      }
    });

    logEl.scrollTop = logEl.scrollHeight;
  }

  async function renderHistoryList() {
    historyListEl.innerHTML = '<div class="admin-chat-history-empty">Đang tải lịch sử...</div>';
    try {
      const res = await listAdminChatSessions(25);
      const sessions = Array.isArray(res?.items) ? res.items : [];
      if (sessions.length === 0) {
        historyListEl.innerHTML = `
          <div class="admin-chat-history-empty">
            ${icon('forum')}
            <p style="margin:.25rem 0 0">Chưa có lịch sử trò chuyện nào.</p>
          </div>`;
        return;
      }
      historyListEl.innerHTML = sessions.map((s) => {
        const isCurrent = activeSessionId && s.id === activeSessionId;
        return `
          <div class="admin-chat-history-item${isCurrent ? ' is-active' : ''}">
            <button type="button" class="admin-chat-history-pick" data-open-sid="${escapeHtml(s.id)}">
              <strong class="admin-chat-history-title">${escapeHtml(s.title)}</strong>
              <span class="admin-chat-history-meta">${escapeHtml(formatDateTime(s.updatedAt))} · ${Number(s.messageCount) || 0} tin</span>
            </button>
            <button type="button" class="icon-btn admin-chat-history-del" data-del-sid="${escapeHtml(s.id)}" aria-label="Xoá cuộc trò chuyện" title="Xoá">${icon('delete_outline', 'icon-sm')}</button>
          </div>`;
      }).join('');
    } catch (error) {
      historyListEl.innerHTML = `<div class="admin-chat-history-empty">${escapeHtml(error.message || 'Không tải được lịch sử.')}</div>`;
    }
  }

  function setDrawer(open) {
    drawerOpen = Boolean(open);
    historyDrawer.hidden = !drawerOpen;
    historyBtn.setAttribute('aria-expanded', String(drawerOpen));
    if (drawerOpen) renderHistoryList();
  }

  async function openSession(sid) {
    try {
      const detail = await getAdminChatSession(sid);
      history = Array.isArray(detail?.messages) && detail.messages.length > 0 ? detail.messages : [WELCOME];
      activeSessionId = detail.sessionId || sid;
      persistLocal();
      setDrawer(false);
      render(false);
    } catch (error) {
      showToast(error.message || 'Không mở được cuộc trò chuyện này.', 'error');
    }
  }

  async function removeSession(sid) {
    try {
      await deleteAdminChatSession(sid);
      if (activeSessionId === sid) {
        history = [WELCOME];
        activeSessionId = null;
        persistLocal();
        render(false);
      }
      showToast('Đã xoá cuộc trò chuyện.');
      renderHistoryList();
    } catch (error) {
      showToast(error.message || 'Không xoá được cuộc trò chuyện.', 'error');
    }
  }

  async function ask(rawText) {
    const text = String(rawText || '').trim().slice(0, 200);
    if (!text) return;
    if (drawerOpen) setDrawer(false);
    history.push({ role: 'user', text });
    persistLocal();
    inputEl.value = '';
    render(true);

    try {
      let res;
      try {
        res = await askAdminAssistant(text, history.slice(-4), activeSessionId);
      } catch (err) {
        if (err && err.code === 'CHAT_SESSION_NOT_FOUND' && activeSessionId) {
          activeSessionId = null;
          res = await askAdminAssistant(text, history.slice(-4), null);
        } else {
          throw err;
        }
      }
      if (res && res.sessionId) activeSessionId = res.sessionId;
      history.push(Object.assign({ role: 'assistant' }, res));
    } catch (error) {
      const msg = (error && error.message) || 'Không thể phân tích lúc này, vui lòng thử lại.';
      history.push({ role: 'assistant', reply: msg });
    }
    history = history.slice(-20);
    persistLocal();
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
    activeSessionId = null;
    persistLocal();
    setDrawer(false);
    render(false);
    inputEl.focus();
  });
  historyBtn.addEventListener('click', () => setDrawer(!drawerOpen));
  qs('#admin-chat-history-close').addEventListener('click', () => setDrawer(false));

  historyListEl.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-sid]');
    if (delBtn) {
      removeSession(delBtn.dataset.delSid);
      return;
    }
    const openBtn = e.target.closest('[data-open-sid]');
    if (openBtn) {
      openSession(openBtn.dataset.openSid);
    }
  });

  qs('#admin-theme-btn').addEventListener('click', () => setTimeout(() => render(false), 20));
  window.addEventListener('auth:changed', (e) => {
    const nextUser = e?.detail?.user || null;
    adminKeys = getAdminChatKeys(nextUser);
    const loaded = readStorage(adminKeys.historyKey, [WELCOME]);
    history = Array.isArray(loaded) && loaded.length > 0 ? loaded : [WELCOME];
    activeSessionId = readStorage(adminKeys.sessionIdKey, null);
    setDrawer(false);
    render(false);
  });
  render(false);
}
