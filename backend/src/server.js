// server.js – điểm khởi chạy:  npm start
import { env } from './config/env.js';
import { pool, closeAllPools } from './config/db.js';
import { assertProductionSafe } from './config/prodGuards.js';
import { createApp } from './app.js';

try {
  await pool.query('SELECT 1');
} catch (error) {
  console.error(`[DB] Không kết nối được MySQL (${env.db.host}:${env.db.port}, database "${env.db.database}"): ${error.message}`);
  console.error('Kiểm tra MySQL đang chạy, thông tin trong .env, và đã nạp database/01_schema.sql -> 02_seed.sql -> 03_views.sql.');
  process.exit(1);
}

try {
  await assertProductionSafe(pool);
} catch (error) {
  console.error(`\n[BẢO MẬT] ${error.message}\n`);
  await closeAllPools();
  process.exit(1);
}

const server = createApp().listen(env.port, () => {
  console.log(`Tiệm Bánh Mây chạy tại http://localhost:${env.port}  (API: /api, môi trường: ${env.nodeEnv})`);
});

const shutdown = () => server.close(() => closeAllPools().then(() => process.exit(0)));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
