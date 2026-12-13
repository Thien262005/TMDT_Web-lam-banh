// env.js – đọc và kiểm tra biến môi trường một lần duy nhất khi khởi động.
// Thiếu/sai cấu hình quan trọng (đặc biệt JWT_SECRET) -> báo lỗi rõ ràng và dừng ngay,
// còn hơn chạy với khoá bí mật yếu.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

// Khi chạy kiểm thử tự động (NODE_ENV=test), không tự đọc backend/.env thật để tránh rò rỉ khoá AI/DB thật.
if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ quiet: true });
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function toInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}
function toBool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

const nodeEnv = process.env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';

const jwtSecret = process.env.JWT_SECRET || '';
if (!jwtSecret || jwtSecret.length < 32) {
  console.error('\n[CẤU HÌNH] Thiếu JWT_SECRET hoặc quá ngắn (cần >= 32 ký tự).');
  console.error('Tạo khoá bằng lệnh:  node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"');
  console.error('Rồi dán vào file .env:  JWT_SECRET=<chuỗi vừa tạo>\n');
  process.exit(1);
}

const publicDir = path.resolve(rootDir, process.env.PUBLIC_DIR || '../public');
const uploadDir = process.env.UPLOAD_DIR
  ? path.resolve(rootDir, process.env.UPLOAD_DIR)
  : path.join(publicDir, 'uploads');

export const env = {
  nodeEnv,
  isProduction,
  port: toInt(process.env.PORT, 4000),
  siteUrl: (process.env.SITE_URL || `http://localhost:${toInt(process.env.PORT, 4000)}`).trim().replace(/\/+$/, ''),
  trustProxy: toBool(process.env.TRUST_PROXY, isProduction),

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: toInt(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'tiem_banh_may',
    ssl: toBool(process.env.DB_SSL, false),
  },

  aiDb: {
    user: (process.env.AI_DB_USER || '').trim(),
    password: process.env.AI_DB_PASSWORD || '',
  },

  ai: {
    provider: (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase(),
    apiKey: (process.env.AI_API_KEY || process.env.GEMINI_API_KEY || '').trim(),
    model: (process.env.AI_MODEL || 'gemini-3.5-flash').trim(),
    timeoutMs: Math.min(60000, Math.max(3000, toInt(process.env.AI_TIMEOUT_MS, 25000))),
    baseUrl: (process.env.AI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').trim().replace(/\/+$/, ''),
  },

  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  bcryptRounds: Math.min(14, Math.max(8, toInt(process.env.BCRYPT_ROUNDS, 10))),

  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000,http://localhost:4000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  publicDir,
  uploadDir,
  uploadMaxBytes: Math.max(1, toInt(process.env.UPLOAD_MAX_MB, 2)) * 1024 * 1024,

  // Chỉ cho phép trả mã OTP trong response khi KHÔNG phải production
  exposeResetCode: !isProduction && toBool(process.env.EXPOSE_RESET_CODE, true),
  rateLimitDisabled: toBool(process.env.RATE_LIMIT_DISABLED, false),

  payment: {
    // Mặc định false; production luôn tắt kể cả khi env đặt true
    sandbox: !isProduction && toBool(process.env.PAYMENT_SANDBOX, false),
    sepayWebhookSecret: (process.env.SEPAY_WEBHOOK_SECRET || '').trim(),
    vietqrExpireMinutes: Math.max(1, toInt(process.env.PAYMENT_VIETQR_EXPIRE_MINUTES, 15)),
    bankExpireMinutes: Math.max(5, toInt(process.env.PAYMENT_BANK_EXPIRE_MINUTES, 1440)),
    expireSweepSeconds: Math.max(0, toInt(process.env.EXPIRE_SWEEP_SECONDS, 60)),
  },
};

// Đọc động theo process.env để hỗ trợ cấu hình lại trong test tự động, đồng thời vẫn ép tắt ở production
export function isPaymentSandboxEnabled() {
  if ((process.env.NODE_ENV || 'development') === 'production') return false;
  return toBool(process.env.PAYMENT_SANDBOX, false);
}

export function getSepayWebhookSecret() {
  return (process.env.SEPAY_WEBHOOK_SECRET || '').trim();
}

export function getSiteUrl() {
  const raw = (process.env.SITE_URL || env.siteUrl || `http://localhost:${env.port}`).trim();
  return raw.replace(/\/+$/, '');
}
