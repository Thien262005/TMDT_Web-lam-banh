// chat-widget.js – khung chat AI nổi cho khách hàng (hiển thị trên mọi trang khách)
import { askCustomerAssistant } from '../services/chat.js';
import { escapeHtml, icon, qs } from '../utils/dom.js';
import { formatVND } from '../utils/format.js';
import { readStorage, writeStorage } from '../utils/storage.js';

const HISTORY_KEY = 'tbm_customer_chat';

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

export function initCustomerChat() {
  if (qs('#customer-chat-root')) return;
  let history = readStorage(HISTORY_KEY, [WELCOME_MSG]);
  if (!Array.isArray(history) || history.length === 0) history = [WELCOME_MSG];

  const container = document.createElement('div');
  container.id = 'customer-chat-root';
  container.innerHTML = `
    <button type="button" class="chat-fab" id="chat-open-btn" aria-expanded="false" aria-controls="chat-panel" aria-label="Mở trợ lý tư vấn bánh">
      ${icon('smart_toy')}
      <span class="chat-fab-label">Trợ lý bánh</span>
    </button>

    <section class="chat-panel" id="chat-panel" role="dialog" aria-label="Trợ lý AI tư vấn bánh" hidden>
      <header class="chat-head">
        <div class="row" style="gap:.5rem">
          <span class="brand-mark" style="width:2rem;height:2rem">${icon('smart_toy', 'icon-sm')}</span>
          <div>
            <strong style="display:block;line-height:1.1">Trợ lý Bánh Mây</strong>
            <span style="font-size:.75rem;opacity:.85">Tư vấn chọn bánh &amp; giá</span>
          </div>
        </div>
        <div class="row" style="gap:.25rem">
          <button type="button" class="icon-btn" id="chat-clear-btn" aria-label="Xoá lịch sử chat" title="Cuộc trò chuyện mới">${icon('refresh', 'icon-sm')}</button>
          <button type="button" class="icon-btn" id="chat-close-btn" aria-label="Đóng khung chat">${icon('close', 'icon-sm')}</button>
        </div>
      </header>

      <div class="chat-messages" id="chat-messages" aria-live="polite"></div>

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

  function renderMessages(typing = false) {
    messagesEl.innerHTML = history.map((msg) => {
      const productsHtml = (msg.products || []).map((p) => `
        <a href="/san-pham/${escapeHtml(p.slug)}" class="chat-product-mini">
          <img src="${escapeHtml(p.image)}" alt="" width="48" height="60" loading="lazy">
          <div>
            <strong>${escapeHtml(p.name)}</strong>
            <span class="price">${formatVND(p.price)}</span>
          </div>
        </a>`).join('');

      const actionsHtml = (msg.actions || []).length
        ? `<div class="row" style="gap:.375rem;margin-top:.5rem">${msg.actions.map((a) => `<a href="${escapeHtml(a.href)}" class="coupon-chip" style="text-decoration:none">${escapeHtml(a.label)}</a>`).join('')}</div>`
        : '';

      return `
        <div class="chat-msg ${msg.role === 'user' ? 'is-user' : 'is-bot'}">
          <div class="chat-bubble">
            <p style="margin:0">${escapeHtml(msg.text)}</p>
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

  function togglePanel(open) {
    panel.hidden = !open;
    fab.setAttribute('aria-expanded', String(open));
    if (open) {
      renderMessages();
      inputEl.focus();
    } else {
      fab.focus();
    }
  }

  async function sendMessage(rawText) {
    const text = String(rawText || '').trim().slice(0, 200);
    if (!text) return;
    history.push({ role: 'user', text });
    writeStorage(HISTORY_KEY, history.slice(-24));
    inputEl.value = '';
    renderMessages(true);

    try {
      const res = await askCustomerAssistant(text, history.slice(-6));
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
    writeStorage(HISTORY_KEY, history);
    renderMessages(false);
  }

  fab.addEventListener('click', () => togglePanel(panel.hidden));
  qs('#chat-close-btn', container).addEventListener('click', () => togglePanel(false));
  qs('#chat-clear-btn', container).addEventListener('click', () => {
    history = [WELCOME_MSG];
    writeStorage(HISTORY_KEY, history);
    renderMessages(false);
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
    if (e.key === 'Escape') togglePanel(false);
  });
}

