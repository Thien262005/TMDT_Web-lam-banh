// db.js – pool kết nối MySQL (mysql2/promise) và hàm tiện ích transaction.
import mysql from 'mysql2/promise';
import { env } from './env.js';
import { HttpError } from '../utils/httpError.js';

const poolConfig = {
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
   charset: 'utf8mb4',

  // Chỉ dùng cho môi trường phát triển local với MySQL Docker.
  allowPublicKeyRetrieval: !env.db.ssl,
  ...(env.db.ssl ? { ssl: { minVersion: 'TLSv1.2', rejectUnauthorized: true } } : {}),

  waitForConnections: true,
  connectionLimit: 10,
  // DATETIME/DATE trả về chuỗi 'YYYY-MM-DD HH:MM:SS' theo múi giờ Việt Nam (+07:00)
  // để đồng nhất giữa MySQL Docker (UTC) và trình duyệt/Node ở +07:00.
  timezone: '+07:00',
  dateStrings: true,
  // DECIMAL (rating_avg) trả về số thay vì chuỗi
  decimalNumbers: true,
  multipleStatements: false,
};

export const pool = mysql.createPool(poolConfig);
pool.on('connection', (conn) => {
  conn.query("SET time_zone = '+07:00'");
});

// Pool chỉ đọc cho Trợ lý AI Admin (dùng tài khoản ai_readonly trong 03_views.sql).
// KHÔNG âm thầm fallback về pool ghi ở production: thiếu AI_DB_USER ở production -> tắt Trợ lý AI Admin (503).
const hasDedicatedAiUser = Boolean(env.aiDb.user);
if (!hasDedicatedAiUser) {
  const level = env.isProduction ? 'LỖI BẢO MẬT' : 'CẢNH BÁO';
  console.warn(
    `\n[DB][${level}] Chưa cấu hình AI_DB_USER (tài khoản chỉ đọc ai_readonly).` +
    (env.isProduction
      ? ' Trợ lý AI Admin đã bị tắt (503 AI_READONLY_NOT_CONFIGURED) để không dùng tài khoản ghi!\n'
      : ' Đang tạm dùng kết nối chính trong môi trường dev — BẮT BUỘC đặt AI_DB_USER=ai_readonly trước khi chạy production.\n'),
  );
}

export const aiPool = hasDedicatedAiUser
  ? mysql.createPool({
      ...poolConfig,
      user: env.aiDb.user,
      password: env.aiDb.password,
      connectionLimit: 5,
    })
  : (env.isProduction ? null : pool);
if (hasDedicatedAiUser && aiPool) {
  aiPool.on('connection', (conn) => {
    conn.query("SET time_zone = '+07:00'");
  });
}

export function assertAiPoolReady({ isProd = env.isProduction, hasAiUser = hasDedicatedAiUser } = {}) {
  if (isProd && !hasAiUser) {
    throw new HttpError(
      503,
      'AI_READONLY_NOT_CONFIGURED',
      'Trợ lý AI Admin tạm tắt vì chưa cấu hình tài khoản cơ sở dữ liệu chỉ đọc (AI_DB_USER).',
    );
  }
}

export async function aiQuery(sql, params = []) {
  assertAiPoolReady();
  if (!aiPool) {
    throw new HttpError(
      503,
      'AI_READONLY_NOT_CONFIGURED',
      'Trợ lý AI Admin tạm tắt vì chưa cấu hình tài khoản cơ sở dữ liệu chỉ đọc (AI_DB_USER).',
    );
  }
  const [rows] = await aiPool.query(sql, params);
  return rows;
}

export async function aiQueryOne(sql, params = []) {
  const rows = await aiQuery(sql, params);
  return rows[0] || null;
}

export async function closeAllPools() {
  await pool.end();
  if (aiPool && aiPool !== pool) {
    await aiPool.end();
  }
}

// Dùng pool.query (không phải execute) để hỗ trợ `IN (?)` với mảng và LIMIT/OFFSET;
// các tham số `?` vẫn được escape an toàn chống SQL Injection.
export async function query(sql, params = [], conn = pool) {
  const [rows] = await conn.query(sql, params);
  return rows;
}

export async function queryOne(sql, params = [], conn = pool) {
  const rows = await query(sql, params, conn);
  return rows[0] || null;
}

// Chạy fn(conn) trong một transaction: lỗi -> ROLLBACK, thành công -> COMMIT.
export async function withTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (error) {
    try { await conn.rollback(); } catch (rollbackError) { /* bỏ qua lỗi rollback */ }
    throw error;
  } finally {
    conn.release();
  }
}
