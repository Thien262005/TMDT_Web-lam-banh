// env.js – đọc và kiểm tra biến môi trường một lần duy nhất khi khởi động.
// Thiếu/sai cấu hình quan trọng (đặc biệt JWT_SECRET) -> báo lỗi rõ ràng và dừng ngay,
// còn hơn chạy với khoá bí mật yếu.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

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

export const env = {
  nodeEnv,
  isProduction,
  port: toInt(process.env.PORT, 4000),
  trustProxy: toBool(process.env.TRUST_PROXY, false),

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: toInt(process.env.DB_PORT, 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'tiem_banh_may',
  },

  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  bcryptRounds: Math.min(14, Math.max(8, toInt(process.env.BCRYPT_ROUNDS, 10))),

  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:3000,http://localhost:4000')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  publicDir: path.resolve(rootDir, process.env.PUBLIC_DIR || '../public'),
  uploadMaxBytes: Math.max(1, toInt(process.env.UPLOAD_MAX_MB, 2)) * 1024 * 1024,

  // Chỉ cho phép trả mã OTP trong response khi KHÔNG phải production
  exposeResetCode: !isProduction && toBool(process.env.EXPOSE_RESET_CODE, true),
  rateLimitDisabled: toBool(process.env.RATE_LIMIT_DISABLED, false),
};
