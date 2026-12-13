// app.js – dựng ứng dụng Express: bảo mật, parser, API, và phục vụ giao diện (thư mục public/).
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import path from 'node:path';
import { env } from './config/env.js';
import routes from './routes/index.js';
import seoRoutes from './routes/seo.routes.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (env.trustProxy || env.isProduction) app.set('trust proxy', 1);

  // Helmet bật CSP an toàn: cho phép Google Fonts, ảnh nội bộ, data:/blob: và VietQR (img.vietqr.io).
  // crossOriginResourcePolicy: cho phép FE ở origin khác (vd :3000) hiển thị ảnh /uploads.
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://img.vietqr.io', 'https:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  }));
  app.use(cors({
    origin(origin, cb) {
      // Không có Origin (cùng origin, curl, Postman) hoặc nằm trong danh sách cho phép
      if (!origin || env.corsOrigins.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600,
  }));

  // 5 MB: đủ cho ảnh nén Base64 (tối đa UPLOAD_MAX_MB ~2 MB => ~2,7 MB chuỗi) trong JSON sản phẩm/danh mục.
  // Lưu lại rawBody chính xác từng byte để xác thực chữ ký HMAC-SHA256 cho webhook thanh toán (SePay).
  app.use(express.json({
    limit: '5mb',
    verify(req, _res, buf) {
      req.rawBody = buf.toString('utf8');
    },
  }));

  app.get('/health', (_req, res) => {
    res.json({ ok: true, env: env.nodeEnv, time: new Date().toISOString() });
  });

  app.use('/api', routes);
  app.use('/api', notFoundHandler);

  // ----- SEO động: /robots.txt và /sitemap.xml theo SITE_URL (đăng ký trước express.static) -----
  app.use(seoRoutes);

  // ----- Phục vụ thư mục upload riêng (UPLOAD_DIR) và giao diện tĩnh (public/) -----
  app.use('/uploads', express.static(env.uploadDir, { maxAge: '7d' }));
  app.use(express.static(env.publicDir, {
    extensions: ['html'],
    index: 'index.html',
    setHeaders(res, filePath) {
      if (filePath.endsWith('.html')) {
        res.setHeader('Cache-Control', 'no-cache');
      } else if (/\.(css|js|png|jpe?g|webp|ico|woff2?)$/i.test(filePath)) {
        res.setHeader('Cache-Control', env.isProduction ? 'public, max-age=86400' : 'public, max-age=300');
      }
    },
  }));
  const dynamicPages = /^\/(banh-kem|san-pham|don-hang|dat-hang-thanh-cong|admin\/don-hang|admin\/khach-hang)\/[^/]+\/?$/;
  app.get(dynamicPages, (req, res, next) => {
    const base = req.path.split('/').filter(Boolean).slice(0, req.path.startsWith('/admin') ? 2 : 1).join('/');
    res.sendFile(path.join(env.publicDir, base, 'index.html'), (err) => err && next());
  });
  app.use((req, res) => {
    res.status(404).sendFile(path.join(env.publicDir, '404.html'), (err) => {
      if (err) res.type('text').send('404 – Không tìm thấy trang.');
    });
  });

  app.use(errorHandler);
  return app;
}
