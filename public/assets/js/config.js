// config.js – cấu hình chung của frontend
// Chuyển chế độ bằng query ?mock=1 (mock localStorage) hoặc ?mock=0 (API thật tại /api),
// lưu lựa chọn vào localStorage khoá `tbm_mode`. Hỗ trợ chạy cả trong Node (tests/smoke.mjs).
const DEFAULT_USE_MOCK = false;
const MODE_STORAGE_KEY = 'tbm_mode';

function resolveUseMock() {
  // 1. Môi trường Node (smoke test / unit test)
  if (typeof process !== 'undefined' && process.env && process.env.TBM_MOCK !== undefined) {
    return process.env.TBM_MOCK === '1' || process.env.TBM_MOCK === 'true';
  }
  if (typeof globalThis !== 'undefined' && typeof globalThis.__TBM_USE_MOCK__ === 'boolean') {
    return globalThis.__TBM_USE_MOCK__;
  }

  // 2. Tham số URL ?mock=1 hoặc ?mock=0 -> lưu lại vào localStorage
  try {
    if (typeof window !== 'undefined' && window.location && typeof window.location.search === 'string') {
      const params = new URLSearchParams(window.location.search);
      const q = params.get('mock');
      if (q === '1' || q === 'true') {
        if (typeof localStorage !== 'undefined') localStorage.setItem(MODE_STORAGE_KEY, 'mock');
        return true;
      }
      if (q === '0' || q === 'false') {
        if (typeof localStorage !== 'undefined') localStorage.setItem(MODE_STORAGE_KEY, 'api');
        return false;
      }
    }
  } catch (e) { /* bỏ qua nếu môi trường không có URLSearchParams */ }

  // 3. Đọc lựa chọn đã lưu trong localStorage
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(MODE_STORAGE_KEY);
      if (saved === 'mock') return true;
      if (saved === 'api') return false;
    }
  } catch (e) { /* bỏ qua */ }

  return DEFAULT_USE_MOCK;
}

export const USE_MOCK = resolveUseMock();
export const API_URL = '/api';

export const SHOP_NAME = 'Tiệm Bánh Mây';
export const SHOP_URL = typeof window !== 'undefined' && window.location && window.location.origin
  ? window.location.origin
  : 'http://localhost:4000';
export const HOTLINE = '1900 6868';
export const SHOP_EMAIL = 'xinchao@tiembanhmay.vn';
export const SHOP_ADDRESS = '25 Nguyễn Thị Minh Khai, Quận 1, TP. Hồ Chí Minh';
