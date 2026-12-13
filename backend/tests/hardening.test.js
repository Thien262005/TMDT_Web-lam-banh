// hardening.test.js – kiểm thử hồi quy cho các bản vá backend M10..M13, M15, M17
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createApp } from '../src/app.js';
import { pool, closeAllPools } from '../src/config/db.js';
import { deleteUploadFile } from '../src/utils/images.js';

let server;
let baseUrl;
let adminToken;

// 1x1 PNG hợp lệ (Base64)
const TINY_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=';

async function req(method, path, { body, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(baseUrl + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, data };
}

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  const login = await req('POST', '/api/auth/login', {
    body: { email: 'admin@bakery.vn', password: 'Admin@123' },
  });
  assert.equal(login.status, 200);
  adminToken = login.data.token;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  await closeAllPools();
});

describe('M10 – Banner validation, safe image storage, audit_logs', () => {
  it('từ chối banner thiếu tiêu đề, tiêu đề quá dài, link javascript: và đường dẫn ảnh xấu', async () => {
    const r1 = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: '   ', subtitle: 'test', link: '/banh-kem' },
    });
    assert.equal(r1.status, 400);

    const r2 = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: 'A'.repeat(160), link: '/banh-kem' },
    });
    assert.equal(r2.status, 400);

    const r3 = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: 'Banner XSS', link: 'javascript:alert(1)' },
    });
    assert.equal(r3.status, 400);

    const r4 = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: { title: 'Banner ảnh xấu', link: '/banh-kem', image: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
    });
    assert.equal(r4.status, 400);
  });

  it('lưu ảnh data URL an toàn qua resolveImageInput và ghi audit_logs cho create/update/delete', async () => {
    const created = await req('POST', '/api/admin/banners', {
      token: adminToken,
      body: {
        title: 'Banner kiểm thử M10',
        subtitle: 'Ưu đãi cuối tuần',
        link: '/banh-kem',
        order: 9,
        image: TINY_PNG_DATA_URL,
        isActive: true,
      },
    });
    assert.equal(created.status, 201);
    assert.match(created.data.image, /^\/uploads\/[a-f0-9]{32}\.png$/);
    const savedImgUrl = created.data.image;

    try {
      const updated = await req('PUT', `/api/admin/banners/${created.data.id}`, {
        token: adminToken,
        body: {
          title: 'Banner kiểm thử M10 đã sửa',
          subtitle: 'Cập nhật mới',
          link: '/thiet-ke-banh',
          order: 10,
          image: savedImgUrl,
          isActive: false,
        },
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.data.title, 'Banner kiểm thử M10 đã sửa');

      const deleted = await req('DELETE', `/api/admin/banners/${created.data.id}`, {
        token: adminToken,
      });
      assert.equal(deleted.status, 204);

      const [logs] = await pool.query(
        `SELECT action, target_id FROM audit_logs
         WHERE target_type = 'banner' AND target_id = ?
         ORDER BY id ASC`,
        [created.data.id],
      );
      const actions = logs.map((l) => l.action);
      assert.ok(actions.includes('banner.create'), 'Thiếu audit banner.create');
      assert.ok(actions.includes('banner.update'), 'Thiếu audit banner.update');
      assert.ok(actions.includes('banner.delete'), 'Thiếu audit banner.delete');
    } finally {
      await deleteUploadFile(savedImgUrl);
    }
  });
});

describe('M11 – Coupon validation, audit_logs, consistent usedCount', () => {
  it('trả 400 (không 500) khi thiếu code, sai loại, percent > 100, fixed <= 0 hoặc startsAt > expiresAt', async () => {
    const rMissing = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { description: 'Thiếu code', type: 'percent', value: 10 },
    });
    assert.equal(rMissing.status, 400);

    const rBadCode = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'a!', description: 'Code ngắn/ký tự xấu', type: 'percent', value: 10, startsAt: '2026-01-01', expiresAt: '2026-12-31' },
    });
    assert.equal(rBadCode.status, 400);

    const rBadPercent = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'PCT999', description: 'Quá 100%', type: 'percent', value: 150, startsAt: '2026-01-01', expiresAt: '2026-12-31' },
    });
    assert.equal(rBadPercent.status, 400);

    const rBadFixed = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'FIX0', description: 'Giảm 0đ', type: 'fixed', value: 0, startsAt: '2026-01-01', expiresAt: '2026-12-31' },
    });
    assert.equal(rBadFixed.status, 400);

    const rBadDate = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'DATEBAD', description: 'Ngày ngược', type: 'percent', value: 10, startsAt: '2026-12-31', expiresAt: '2026-01-01' },
    });
    assert.equal(rBadDate.status, 400);

    const rBadMin = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: { code: 'MINNEG', description: 'Âm minOrder', type: 'fixed', value: 10000, minOrder: -5000, startsAt: '2026-01-01', expiresAt: '2026-12-31' },
    });
    assert.equal(rBadMin.status, 400);
  });

  it('tạo/sửa/xoá mã giảm giá hợp lệ, chặn trùng 409, trả usedCount và ghi audit_logs', async () => {
    const created = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: {
        code: 'm11test20',
        description: 'Giảm 20% thử nghiệm M11',
        type: 'percent',
        value: 20,
        maxDiscount: 50000,
        minOrder: 100000,
        usageLimit: 50,
        startsAt: '2026-01-01',
        expiresAt: '2027-12-31',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.code, 'M11TEST20');
    assert.equal(created.data.usedCount, 0);

    // Trùng code -> 409
    const dup = await req('POST', '/api/admin/coupons', {
      token: adminToken,
      body: {
        code: 'M11TEST20',
        description: 'Trùng',
        type: 'percent',
        value: 10,
        startsAt: '2026-01-01',
        expiresAt: '2027-12-31',
      },
    });
    assert.equal(dup.status, 409);

    const updated = await req('PUT', `/api/admin/coupons/${created.data.id}`, {
      token: adminToken,
      body: { value: 25, maxDiscount: 60000 },
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.value, 25);
    assert.equal(updated.data.usedCount, 0);

    const deleted = await req('DELETE', `/api/admin/coupons/${created.data.id}`, {
      token: adminToken,
    });
    assert.equal(deleted.status, 204);

    const [logs] = await pool.query(
      `SELECT action FROM audit_logs WHERE target_type = 'coupon' AND target_id = ?`,
      [created.data.id],
    );
    const actions = logs.map((l) => l.action);
    assert.ok(actions.includes('coupon.create'));
    assert.ok(actions.includes('coupon.update'));
    assert.ok(actions.includes('coupon.delete'));
  });
});
