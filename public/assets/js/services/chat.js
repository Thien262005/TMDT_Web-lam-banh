// chat.js – trợ lý AI và lịch sử phiên chat cho khách hàng & quản trị viên (gọi API backend)
import { http } from './http.js';
import { escapeHtml } from '../utils/dom.js';

export async function askCustomerAssistant(message, history = [], sessionId = null) {
  const payload = { message, history };
  if (sessionId) payload.sessionId = sessionId;
  return http.post('/chat/customer', payload);
}

export async function listCustomerChatSessions(limit = 20) {
  return http.get('/chat/customer/sessions', { limit });
}

export async function getCustomerChatSession(sessionId) {
  return http.get('/chat/customer/sessions/' + encodeURIComponent(sessionId));
}

export async function deleteCustomerChatSession(sessionId) {
  return http.delete('/chat/customer/sessions/' + encodeURIComponent(sessionId));
}

export async function askAdminAssistant(question, history = [], sessionId = null) {
  const payload = { question, history };
  if (sessionId) payload.sessionId = sessionId;
  return http.post('/chat/admin', payload);
}

export async function listAdminChatSessions(limit = 20) {
  return http.get('/chat/admin/sessions', { limit });
}

export async function getAdminChatSession(sessionId) {
  return http.get('/chat/admin/sessions/' + encodeURIComponent(sessionId));
}

export async function deleteAdminChatSession(sessionId) {
  return http.delete('/chat/admin/sessions/' + encodeURIComponent(sessionId));
}

// Chuyển đổi an toàn văn bản AI (thoát HTML trước, sau đó định dạng **in đậm** và xuống dòng)
export function formatChatText(raw) {
  const safe = escapeHtml(String(raw || ''));
  return safe
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\r?\n/g, '<br>');
}
