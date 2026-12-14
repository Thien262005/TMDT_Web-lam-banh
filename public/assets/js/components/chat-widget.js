// chat-widget.js – khung chat AI nổi cho khách hàng (kèm nút icon Lịch sử chat đồng bộ MySQL / localStorage)
import {
  askCustomerAssistant,
  listCustomerChatSessions,
  getCustomerChatSession,
  deleteCustomerChatSession,
  formatChatText,
  getCustomerChatKeys,
  clearLegacyAndUserChatCache,
} from '../services/chat.js';
import { getCurrentUser } from '../services/auth.js';
import { escapeHtml, icon, qs } from '../utils/dom.js';
import { formatVND, formatDateTime } from '../utils/format.js';
import { readStorage, writeStorage } from '../utils/storage.js';

const QUICK_QUESTIONS = [
  'Gợi ý bánh sinh nhật dưới 500k',
  'Tư vấn bánh ít ngọt, vị trái cây',
  'Giao hàng mất bao lâu, phí ship?',
  'Muốn thiết kế bánh theo yêu cầu',
];

const WELCOME_MSG = {
  role: 'assistant',
  text: 'Xin chào! Mình là Trợ lý Bánh Mây. Bạn cần tìm bánh cho dịp gì hoặc ngân sách khoảng bao nhiêu để mình gợi ý nhé?',
  products: [],
  actions: [],
};

function isLoggedIn() {
  return Boolean(getCurrentUser());
}

function saveGuestSession(guestSessionsKey, sid, messages) {
  if (!sid || !Array.isArray(messages) || messages.length <= 1) return;
  const userMsg = messages.find((m) => m.role === 'user');
  const title = String(userMsg?.text || 'Cuộc trò chuyện').trim().slice(0, 68);
  const now = new Date().toISOString();
  const list = readStorage(guestSessionsKey, []);
  const next = list.filter((s) => s.id !== sid);
  next.unshift({
    id: sid,
    title,
    messageCount: messages.filter((m) => m !== WELCOME_MSG).length,
    updatedAt: now,
    messages: messages.slice(-24),
  });
  writeStorage(guestSessionsKey, next.slice(0, 15));
}

export function initCustomerChat() {
  if (qs('#customer-chat-root')) return;
  clearLegacyAndUserChatCache(null);

  let keys = getCustomerChatKeys(getCurrentUser());
  let history = readStorage(keys.historyKey, [WELCOME_MSG]);
  if (!Array.isArray(history) || history.length === 0) history = [WELCOME_MSG];
  let activeSessionId = readStorage(keys.sessionIdKey, null);
  let historyDrawerOpen = false;

  const container = document.createElement('div');
  container.id = 'customer-chat-root';
  container.innerHTML = `
    <button type="button" class="chat-fab" id="chat-open-btn" aria-expanded="false" aria-controls="chat-panel" aria-label="Mở trợ lý tư vấn bánh">
      ${icon('smart_toy')}
      <span class="chat-fab-label">Trợ lý bánh</span>
    </button>

    <section class="chat-panel" id="chat-panel" role="dialog" aria-label="Trợ lý AI tư vấn bánh" hidden>
      <header class="chat-head">
        <div class="row" style="gap:.5rem;min-width:0">
          <span class="brand-mark" style="width:2rem;height:2rem;flex-shrink:0">${icon('smart_toy', 'icon-sm')}</span>
          <div style="min-width:0">
            <strong style="display:block;line-height:1.1">Trợ lý Bánh Mây</strong>
            <span style="font-size:.75rem;opacity:.85">Tư vấn chọn bánh &amp; giá</span>
          </div>
        </div>
        <div class="row" style="gap:.125rem;flex-shrink:0">
          <button type="button" class="icon-btn" id="chat-history-btn" aria-expanded="false" aria-controls="chat-history-drawer" aria-label="Lịch sử trò chuyện" title="Lịch sử trò chuyện">${icon('history', 'icon-sm')}</button>
          <button type="button" class="icon-btn" id="chat-clear-btn" aria-label="Cuộc trò chuyện mới" title="Cuộc trò chuyện mới">${icon('add_comment', 'icon-sm')}</button>
          <button type="button" class="icon-btn" id="chat-close-btn" aria-label="Đóng khung chat" title="Đóng">${icon('close', 'icon-sm')}</button>
        </div>
      </header>

      <div class="chat-body-wrap">
        <div class="chat-messages" id="chat-messages" aria-live="polite"></div>

        <aside class="chat-history-drawer" id="chat-history-drawer" aria-label="Danh sách lịch sử chat" hidden>
          <div class="chat-history-head">
            <strong>${icon('history', 'icon-sm')}Lịch sử trò chuyện</strong>
            <button type="button" class="btn btn-sm btn-berry" id="chat-history-new">${icon('add', 'icon-sm')}Mới</button>
          </div>
          <div class="chat-history-list" id="chat-history-list"></div>
        </aside>
      </div>

      <div class="chat-suggestions" id="chat-suggestions">
        ${QUICK_QUESTIONS.map((q) => `<button type="button" data-quick="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join('')}
      </div>

      <form class="chat-form" id="chat-form">
        <label for="chat-input" class="sr-only">Nhập câu hỏi</label>
        <input class="input" id="chat-input" name="message" type="text" maxlength="200" placeholder="Hỏi về bánh, giá, giao hàng..." autocomplete="off">
        <button type="submit" class="btn btn-berry btn-sm" aria-label="Gửi tin nhắn">${icon('send', 'icon-sm')}</button>
      </form>
    </section>`;

  document.body.appendChild(container);

  const fab = qs('#chat-open-btn', container);
  const panel = qs('#chat-panel', container);
  const messagesEl = qs('#chat-messages', container);
  const inputEl = qs('#chat-input', container);
  const historyBtn = qs('#chat-history-btn', container);
  const historyDrawer = qs('#chat-history-drawer', container);
  const historyListEl = qs('#chat-history-list', container);

  function syncScopeWithUser({ forceReload = false } = {}) {
    const nextKeys = getCustomerChatKeys(getCurrentUser());
    if (!forceReload && nextKeys.scope === keys.scope) return false;
    keys = nextKeys;
    const loaded = readStorage(keys.historyKey, [WELCOME_MSG]);
    history = Array.isArray(loaded) && loaded.length > 0 ? loaded : [WELCOME_MSG];
    activeSessionId = readStorage(keys.sessionIdKey, null);
    setHistoryDrawer(false);
    renderMessages(false);
    return true;
  }

  function persistLocal() {
    keys = getCustomerChatKeys(getCurrentUser());
    writeStorage(keys.historyKey, history.slice(-24));
    writeStorage(keys.sessionIdKey, activeSessionId);
    if (!isLoggedIn() && activeSessionId) {
      saveGuestSession(keys.guestSessionsKey, activeSessionId, history);
    }
  }

  function renderMessages(typing = false) {
    messagesEl.innerHTML = history.map((msg) => {
      const productsHtml = (msg.products || []).map((p) => `
        <a href="/san-pham/${escapeHtml(p.slug)}" class="chat-product-mini">
          <img src="${escapeHtml(p.image || '/assets/images/banh-kem-dau-tay.jpg')}" alt="" width="48" height="60" loading="lazy">
          <div>
            <strong>${escapeHtml(p.name)}</strong>
            <span class="price">${formatVND(p.price)}</span>
          </div>
        </a>`).join('');

      const actionsHtml = (msg.actions || []).length
        ? `<div class="row" style="gap:.375rem;margin-top:.5rem">${msg.actions.map((a) => `<a href="${escapeHtml(a.href)}" class="coupon-chip" style="text-decoration:none">${escapeHtml(a.label)}</a>`).join('')}</div>`
        : '';

      const bodyHtml = msg.role === 'user' ? escapeHtml(msg.text) : formatChatText(msg.text);
      return `
        <div class="chat-msg ${msg.role === 'user' ? 'is-user' : 'is-bot'}">
          <div class="chat-bubble">
            <p style="margin:0">${bodyHtml}</p>
            ${productsHtml ? `<div class="stack" style="gap:.375rem;margin-top:.5rem">${productsHtml}</div>` : ''}
            ${actionsHtml}
          </div>
        </div>`;
    }).join('');

    if (typing) {
      messagesEl.insertAdjacentHTML('beforeend', `
        <div class="chat-msg is-bot">
          <div class="chat-bubble typing-dots" aria-label="Trợ lý đang soạn câu trả lời"><span></span><span></span><span></span></div>
        </div>`);
    }
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function startNewConversation() {
    history = [WELCOME_MSG];
    activeSessionId = null;
    persistLocal();
    setHistoryDrawer(false);
    renderMessages(false);
    inputEl.focus();
  }

  async function renderHistoryList() {
    historyListEl.innerHTML = '<div class="chat-history-empty">Đang tải lịch sử...</div>';
    let sessions = [];
    if (isLoggedIn()) {
      try {
        const res = await listCustomerChatSessions(20);
        sessions = Array.isArray(res?.items) ? res.items : [];
      } catch {
        sessions = [];
      }
    } else {
      sessions = readStorage(keys.guestSessionsKey, []);
    }

    if (sessions.length === 0) {
      historyListEl.innerHTML = `
        <div class="chat-history-empty">
          ${icon('forum')}
          <p style="margin:.25rem 0 0">Chưa có lịch sử trò chuyện nào.</p>
          ${isLoggedIn() ? '' : '<p style="margin:.25rem 0 0;font-size:.75rem">Đăng nhập để đồng bộ lịch sử chat trên mọi thiết bị.</p>'}
        </div>`;
      return;
    }

    historyListEl.innerHTML = sessions.map((s) => {
      const isCurrent = activeSessionId && s.id === activeSessionId;
      return `
        <div class="chat-history-item${isCurrent ? ' is-active' : ''}">
          <button type="button" class="chat-history-pick" data-open-sid="${escapeHtml(s.id)}">
            <strong class="chat-history-title">${escapeHtml(s.title)}</strong>
            <span class="chat-history-meta">${escapeHtml(formatDateTime(s.updatedAt))} · ${Number(s.messageCount) || 0} tin</span>
          </button>
          <button type="button" class="icon-btn chat-history-del" data-del-sid="${escapeHtml(s.id)}" aria-label="Xoá cuộc trò chuyện" title="Xoá">${icon('delete_outline', 'icon-sm')}</button>
        </div>`;
    }).join('');
  }

  function setHistoryDrawer(open) {
    historyDrawerOpen = Boolean(open);
    historyDrawer.hidden = !historyDrawerOpen;
    historyBtn.setAttribute('aria-expanded', String(historyDrawerOpen));
    historyBtn.classList.toggle('is-active', historyDrawerOpen);
    if (historyDrawerOpen) {
      renderHistoryList();
    }
  }

  async function openSession(sid) {
    if (!sid) return;
    if (isLoggedIn()) {
      try {
        const detail = await getCustomerChatSession(sid);
        const loaded = Array.isArray(detail?.messages) && detail.messages.length > 0
          ? detail.messages
          : [WELCOME_MSG];
        history = loaded;
        activeSessionId = detail.sessionId || sid;
        persistLocal();
        setHistoryDrawer(false);
        renderMessages(false);
        return;
      } catch {
        return;
      }
    }
    const localList = readStorage(keys.guestSessionsKey, []);
    const found = localList.find((s) => s.id === sid);
    if (found && Array.isArray(found.messages) && found.messages.length > 0) {
      history = found.messages;
      activeSessionId = found.id;
      persistLocal();
      setHistoryDrawer(false);
      renderMessages(false);
    }
  }

  async function removeSession(sid) {
    if (!sid) return;
    if (isLoggedIn()) {
      try {
        await deleteCustomerChatSession(sid);
      } catch {
        return;
      }
    } else {
      const localList = readStorage(keys.guestSessionsKey, []).filter((s) => s.id !== sid);
      writeStorage(keys.guestSessionsKey, localList);
    }
    if (activeSessionId === sid) {
      history = [WELCOME_MSG];
      activeSessionId = null;
      persistLocal();
      renderMessages(false);
    }
    renderHistoryList();
  }

  function togglePanel(open) {
    panel.hidden = !open;
    fab.setAttribute('aria-expanded', String(open));
    fab.classList.remove('is-scroll-hidden');
    if (open) {
      syncScopeWithUser();
      renderMessages();
      inputEl.focus();
    } else {
      setHistoryDrawer(false);
      fab.focus();
    }
  }

  async function sendMessage(rawText) {
    const text = String(rawText || '').trim().slice(0, 200);
    if (!text) return;
    if (historyDrawerOpen) setHistoryDrawer(false);
    history.push({ role: 'user', text });
    persistLocal();
    inputEl.value = '';
    renderMessages(true);

    try {
      let res;
      try {
        res = await askCustomerAssistant(text, history.slice(-6), activeSessionId);
      } catch (err) {
        if (err && err.code === 'CHAT_SESSION_NOT_FOUND' && activeSessionId) {
          activeSessionId = null;
          res = await askCustomerAssistant(text, history.slice(-6), null);
        } else {
          throw err;
        }
      }
      if (res && res.sessionId) activeSessionId = res.sessionId;
      history.push({
        role: 'assistant',
        text: res.reply,
        products: res.products || [],
        actions: res.actions || [],
      });
    } catch (error) {
      const msg = (error && error.message) || 'Xin lỗi, trợ lý đang bận một chút. Bạn thử lại sau nhé.';
      history.push({ role: 'assistant', text: msg, products: [], actions: [] });
    }
    history = history.slice(-24);
    persistLocal();
    renderMessages(false);
  }

  fab.addEventListener('click', () => togglePanel(panel.hidden));
  qs('#chat-close-btn', container).addEventListener('click', () => togglePanel(false));
  qs('#chat-clear-btn', container).addEventListener('click', startNewConversation);
  qs('#chat-history-new', container).addEventListener('click', startNewConversation);
  historyBtn.addEventListener('click', () => setHistoryDrawer(!historyDrawerOpen));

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

  qs('#chat-form', container).addEventListener('submit', (e) => {
    e.preventDefault();
    sendMessage(inputEl.value);
  });
  qs('#chat-suggestions', container).addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick]');
    if (btn) sendMessage(btn.dataset.quick);
  });
  panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (historyDrawerOpen) setHistoryDrawer(false);
      else togglePanel(false);
    }
  });

  window.addEventListener('auth:changed', () => {
    syncScopeWithUser({ forceReload: true });
  });
  window.addEventListener('storage', (e) => {
    if (e.key === 'tbm_session') syncScopeWithUser({ forceReload: true });
  });

  // Trên mobile: ẩn nút nổi khi cuộn xuống để không che nội dung, hiện lại khi cuộn lên hoặc về đầu trang
  let lastScrollY = window.scrollY || 0;
  window.addEventListener('scroll', () => {
    const y = window.scrollY || 0;
    const isMobile = window.innerWidth < 768;
    if (!isMobile || !panel.hidden || y < 80) {
      fab.classList.remove('is-scroll-hidden');
      lastScrollY = y;
      return;
    }
    const delta = y - lastScrollY;
    if (delta > 12 && y > 140) {
      fab.classList.add('is-scroll-hidden');
    } else if (delta < -8) {
      fab.classList.remove('is-scroll-hidden');
    }
    lastScrollY = y;
  }, { passive: true });
}
