// db.js – pool kết nối MySQL (mysql2/promise) và hàm tiện ích transaction.
import mysql from 'mysql2/promise';
import { env } from './env.js';

export const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  charset: 'utf8mb4',
  waitForConnections: true,
  connectionLimit: 10,
  // DATETIME/DATE trả về chuỗi 'YYYY-MM-DD HH:MM:SS' thay vì đối tượng Date
  // -> không bị lệch múi giờ khi serialize JSON.
  dateStrings: true,
  // DECIMAL (rating_avg) trả về số thay vì chuỗi
  decimalNumbers: true,
  multipleStatements: false,
});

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
