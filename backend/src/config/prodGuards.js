// prodGuards.js – kiểm tra an toàn bắt buộc khi chạy NODE_ENV=production.
// Chặn khởi động sớm nếu cấu hình nguy hiểm hoặc tài khoản nhân sự/admin vẫn dùng mật khẩu mẫu trong seed.
import bcrypt from 'bcryptjs';

const SEED_DEMO_PASSWORDS = ['Admin@123', 'Staff@123', 'Khach@123'];
const WEAK_SECRET_RE = /(change[_-]?me|example|default|secret|password|123456|tiem[_-]?banh|test[_-]?only)/i;

function isTruthyEnv(val) {
  if (val === undefined || val === null || val === '') return false;
  return ['1', 'true', 'yes', 'on'].includes(String(val).trim().toLowerCase());
}

export function isWeakJwtSecret(secret) {
  const s = String(secret || '').trim();
  if (s.length < 32) return true;
  if (WEAK_SECRET_RE.test(s)) return true;
  if (new Set(s).size < 8) return true;
  return false;
}

export function checkProductionEnv(rawEnv = process.env) {
  const errors = [];
  if ((rawEnv.NODE_ENV || 'development') !== 'production') {
    return { ok: true, errors };
  }

  if (isWeakJwtSecret(rawEnv.JWT_SECRET)) {
    errors.push('JWT_SECRET quá yếu hoặc chứa chuỗi mẫu (cần >= 32 ký tự ngẫu nhiên mạnh).');
  }
  if (isTruthyEnv(rawEnv.PAYMENT_SANDBOX)) {
    errors.push('PAYMENT_SANDBOX=true không được phép bật ở môi trường production.');
  }
  if (isTruthyEnv(rawEnv.EXPOSE_RESET_CODE)) {
    errors.push('EXPOSE_RESET_CODE=true không được phép bật ở môi trường production.');
  }

  return { ok: errors.length === 0, errors };
}

export async function checkSeedPasswordsInDb(dbPool) {
  const [rows] = await dbPool.query(
    `SELECT email, role, password_hash
     FROM users
     WHERE role <> 'customer' AND status = 'active'`,
  );
  const weakAccounts = [];
  for (const row of rows) {
    for (const demoPw of SEED_DEMO_PASSWORDS) {
      if (row.password_hash && await bcrypt.compare(demoPw, row.password_hash)) {
        weakAccounts.push(`${row.email} (${row.role})`);
        break;
      }
    }
  }
  return weakAccounts;
}

export async function assertProductionSafe(dbPool, rawEnv = process.env) {
  if ((rawEnv.NODE_ENV || 'development') !== 'production') return;

  const envCheck = checkProductionEnv(rawEnv);
  const errors = [...envCheck.errors];

  const weakAccounts = await checkSeedPasswordsInDb(dbPool);
  if (weakAccounts.length > 0) {
    errors.push(`Các tài khoản quản trị/nhân sự sau vẫn đang dùng mật khẩu mẫu của seed, cần đổi ngay: ${weakAccounts.join(', ')}.`);
  }

  if (errors.length > 0) {
    const err = new Error('Từ chối khởi động ở chế độ production do cấu hình chưa an toàn:\n - ' + errors.join('\n - '));
    err.code = 'UNSAFE_PRODUCTION_CONFIG';
    err.errors = errors;
    throw err;
  }
}
