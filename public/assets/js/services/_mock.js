// _mock.js – tải lớp mock DB động CHỈ khi USE_MOCK = true.
// Khi chạy API thật (!USE_MOCK), không một module mocks/* nào được import hay đọc/ghi localStorage.
import { USE_MOCK } from '../config.js';

let mockModule = null;
if (USE_MOCK) {
  mockModule = await import('../mocks/db.js');
}

export const db = mockModule ? mockModule.db : null;

export function wait(ms = 0) {
  if (mockModule) return mockModule.wait(ms);
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function newId(prefix = 'id_') {
  if (mockModule) return mockModule.newId(prefix);
  return `${prefix}${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}
