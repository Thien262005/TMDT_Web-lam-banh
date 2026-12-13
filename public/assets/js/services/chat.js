// chat.js – trợ lý AI cho khách hàng và quản trị viên (gọi API backend)
import { http } from './http.js';

export async function askCustomerAssistant(message, history = []) {
  return http.post('/chat/customer', { message, history });
}

export async function askAdminAssistant(question, history = []) {
  return http.post('/chat/admin', { question, history });
}
