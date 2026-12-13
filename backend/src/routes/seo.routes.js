// seo.routes.js – sinh động /robots.txt và /sitemap.xml theo SITE_URL từ CSDL thực tế.
// Đăng ký TRƯỚC express.static trong app.js để luôn ưu tiên dữ liệu thật khi chạy backend.
import { Router } from 'express';
import { getSiteUrl } from '../config/env.js';
import { query } from '../config/db.js';
import { asyncHandler } from '../utils/httpError.js';

const router = Router();

function xmlEscape(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toIsoDate(val) {
  if (!val) return null;
  const s = String(val).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null;
}

router.get('/robots.txt', (req, res) => {
  const siteUrl = getSiteUrl();
  const body = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /api',
    'Disallow: /tai-khoan',
    'Disallow: /gio-hang',
    'Disallow: /thanh-toan',
    'Disallow: /dat-hang-thanh-cong',
    'Disallow: /don-hang',
    'Disallow: /dang-nhap',
    'Disallow: /dang-ky',
    'Disallow: /quen-mat-khau',
    '',
    `Sitemap: ${siteUrl}/sitemap.xml`,
    '',
  ].join('\n');
  res.type('text/plain; charset=utf-8').set('Cache-Control', 'public, max-age=300').send(body);
});

router.get('/sitemap.xml', asyncHandler(async (req, res) => {
  const siteUrl = getSiteUrl();
  const [categories, products] = await Promise.all([
    query('SELECT slug, created_at FROM categories WHERE is_active = 1 ORDER BY sort_order ASC, id ASC'),
    query('SELECT slug, updated_at, created_at FROM products WHERE is_active = 1 ORDER BY id ASC'),
  ]);

  const urls = [
    { loc: `${siteUrl}/`, priority: '1.0' },
    { loc: `${siteUrl}/banh-kem`, priority: '0.9' },
    { loc: `${siteUrl}/thiet-ke-banh`, priority: '0.9' },
    ...categories.map((c) => ({
      loc: `${siteUrl}/banh-kem/${encodeURIComponent(c.slug)}`,
      lastmod: toIsoDate(c.created_at),
      priority: '0.8',
    })),
    ...products.map((p) => ({
      loc: `${siteUrl}/san-pham/${encodeURIComponent(p.slug)}`,
      lastmod: toIsoDate(p.updated_at || p.created_at),
      priority: '0.7',
    })),
  ];

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map((u) => {
      const lm = u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : '';
      return `  <url><loc>${xmlEscape(u.loc)}</loc>${lm}<priority>${u.priority}</priority></url>`;
    }),
    '</urlset>',
  ];

  res.type('application/xml; charset=utf-8').set('Cache-Control', 'public, max-age=300').send(lines.join('\n'));
}));

export default router;
