// _testEnv.js – cô lập hoàn toàn môi trường kiểm thử backend khỏi backend/.env và mạng ngoài.
// Phải được import đầu tiên trước khi nạp src/config/env.js hoặc src/app.js.
import { URL } from 'node:url';

process.env.NODE_ENV = 'test';

// Không bao giờ dùng khoá AI hay bí mật thật trong test
process.env.AI_API_KEY = '';
process.env.GEMINI_API_KEY = '';
process.env.AI_PROVIDER = 'gemini';
process.env.AI_MODEL = 'gemini-3.5-flash';
process.env.AI_TIMEOUT_MS = '5000';

// Tài khoản DB chỉ đọc cho AI Admin (khớp database/03_views.sql)
process.env.AI_DB_USER = process.env.TEST_AI_DB_USER || process.env.AI_DB_USER || 'ai_readonly';
process.env.AI_DB_PASSWORD = process.env.TEST_AI_DB_PASSWORD || process.env.AI_DB_PASSWORD || 'CHANGE_ME_STRONG_PASSWORD_2026!';

// Tham số kết nối DB test (ưu tiên TEST_DB_*, tuyệt đối không đọc backend/.env)
process.env.DB_HOST = process.env.TEST_DB_HOST || process.env.DB_HOST || '127.0.0.1';
process.env.DB_PORT = process.env.TEST_DB_PORT || process.env.DB_PORT || '3306';
process.env.DB_USER = process.env.TEST_DB_USER || process.env.DB_USER || 'root';
process.env.DB_PASSWORD = process.env.TEST_DB_PASSWORD ?? process.env.DB_PASSWORD ?? '';
process.env.DB_NAME = process.env.TEST_DB_NAME || process.env.DB_NAME || 'tiem_banh_may_test';
process.env.DB_SSL = 'false';

// Bí mật & cờ test xác định trước
process.env.JWT_SECRET = 'isolated_test_jwt_secret_key_must_be_at_least_32_characters_2026';
process.env.PAYMENT_SANDBOX = process.env.TEST_PAYMENT_SANDBOX || 'false';
process.env.SEPAY_WEBHOOK_SECRET = '';
process.env.EXPOSE_RESET_CODE = 'true';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.EXPIRE_SWEEP_SECONDS = '0';

// Chặn mọi gọi mạng ra ngoài (đặc biệt Gemini API) trong lúc chạy test;
// cho phép từng test giả lập Gemini bằng setMockGeminiHandler(fn).
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
let mockGeminiHandler = null;

export function setMockGeminiHandler(handler) {
  mockGeminiHandler = typeof handler === 'function' ? handler : null;
}

if (!globalThis.__TBM_FETCH_GUARD_INSTALLED__) {
  const realFetch = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async function guardedTestFetch(input, init) {
    const rawUrl = typeof input === 'string' ? input : (input instanceof URL ? input.href : String(input?.url || ''));
    let parsed = null;
    try { parsed = new URL(rawUrl); } catch { parsed = null; }

    if (parsed && LOCAL_HOSTS.has(parsed.hostname)) {
      return realFetch(input, init);
    }

    if (parsed && parsed.hostname.includes('generativelanguage.googleapis.com') && mockGeminiHandler) {
      return mockGeminiHandler(rawUrl, init);
    }

    throw new Error(`TEST_NETWORK_BLOCKED: Chặn gọi mạng ngoài trong test (${rawUrl})`);
  };
  globalThis.__TBM_FETCH_GUARD_INSTALLED__ = true;
}

