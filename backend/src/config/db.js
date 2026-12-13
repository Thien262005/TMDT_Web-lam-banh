// db.js – pool kết nối MySQL (mysql2/promise) và hàm tiện ích transaction.
import mysql from 'mysql2/promise';
import { env } from './env.js';

const poolConfig = {
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
   charset: 'utf8mb4',

  // Chỉ dùng cho môi trường phát triển local với MySQL Docker.
  allowPublicKeyRetrieval: true,

  waitForConnections: true,
  connectionLimit: 10,
  // DATETIME/DATE trả về chuỗi 'YYYY-MM-DD HH:MM:SS' thay vì đối tượng Date
  // -> không bị lệch múi giờ khi serialize JSON.
  dateStrings: true,
  // DECIMAL (rating_avg) trả về số thay vì chuỗi
  decimalNumbers: true,
  multipleStatements: false,
};

export const pool = mysql.createPool(poolConfig);

// Pool chỉ đọc cho Trợ lý AI Admin (dùng tài khoản ai_readonly trong 03_views.sql nếu được cấu hình)
export const aiPool = env.aiDb.user
  ? mysql.createPool({
      ...poolConfig,
      user: env.aiDb.user,
      password: env.aiDb.password,
      connectionLimit: 5,
    })
  : pool;

export async function aiQuery(sql, params = []) {
  const [rows] = await aiPool.query(sql, params);
  return rows;
}

export async function aiQueryOne(sql, params = []) {
  const rows = await aiQuery(sql, params);
  return rows[0] || null;
}

export async function closeAllPools() {
  await pool.end();
  if (aiPool !== pool) {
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
