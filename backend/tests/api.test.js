// Test tích hợp: chạy trên MySQL THẬT đã nạp seed (database/01..03). Cần MySQL đang chạy.
//   npm test
// Test tự dọn dữ liệu mình tạo ra. Ảnh upload ghi vào thư mục tạm, không đụng public/uploads.
import './_testEnv.js';
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const tmpPublic = fs.mkdtempSync(path.join(os.tmpdir(), 'tbm-public-'));
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret-1234';
process.env.RATE_LIMIT_DISABLED = 'true';
process.env.PUBLIC_DIR = tmpPublic;
process.env.NODE_ENV = 'test';

const { createApp } = await import('../src/app.js');
const { pool, query } = await import('../src/config/db.js');

const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PNG_DATA_URL = `data:image/png;base64,${PNG_B64}`;
const stamp = Date.now();

let server; let base; let auditMarker = 0;
const created = { users: [], productIds: [], categoryIds: [], roles: [] };

async function call(method, url, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(base + url, { method, headers, body: payload });
  let data = null;
  if (res.status !== 204) { try { data = await res.json(); } catch (e) { data = null; } }
  return { status: res.status, data };
}
const login = async (email, password) => (await call('POST', '/api/auth/login', { body: { email, password } }));
const tokenOf = async (email, password) => (await login(email, password)).data.token;

// Kiểm tra DB đang ở trạng thái seed sạch (01..03). Nếu không, báo MỘT lỗi rõ ràng thay vì hàng loạt test lệch số liệu.
async function assertCleanSeed() {
  const one = async (sql) => Number((await query(sql))[0].n);
  const state = {
    'danh mục đang bật': await one('SELECT COUNT(*) n FROM categories WHERE is_active = 1'),
    'sản phẩm đang bán': await one('SELECT COUNT(*) n FROM products WHERE is_active = 1'),
    'tổng sản phẩm': await one('SELECT COUNT(*) n FROM products'),
    'địa chỉ của khach@bakery.vn': await one("SELECT COUNT(*) n FROM addresses a JOIN users u ON u.id = a.user_id WHERE u.email = 'khach@bakery.vn'"),
    'tài khoản': await one('SELECT COUNT(*) n FROM users'),
  };
  const expected = { 'danh mục đang bật': 6, 'sản phẩm đang bán': 14, 'tổng sản phẩm': 14, 'địa chỉ của khach@bakery.vn': 2, 'tài khoản': 9 };
  const diff = Object.keys(expected).filter((k) => state[k] !== expected[k]).map((k) => `${k}: có ${state[k]}, seed là ${expected[k]}`);
  if (diff.length) {
    throw new Error(`CSDL không phải seed sạch (${diff.join('; ')}). Chạy 00_reset_dev.sql rồi 01_schema.sql -> 02_seed.sql -> 03_views.sql (KHÔNG nạp 04_demo_history.sql) trước khi npm test.`);
  }
}

before(async () => {
  await assertCleanSeed();
  auditMarker = (await query('SELECT COALESCE(MAX(id), 0) m FROM audit_logs'))[0].m;
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  for (const id of created.productIds) {
    await query('DELETE FROM inventory_movements WHERE variant_id IN (SELECT id FROM product_variants WHERE product_id = ?)', [id]);
    await query('DELETE FROM products WHERE id = ?', [id]);
  }
  for (const id of created.categoryIds) await query('DELETE FROM categories WHERE id = ?', [id]);
  for (const id of created.users) {
    await query('DELETE FROM audit_logs WHERE user_id = ?', [id]);
    await query('DELETE FROM users WHERE id = ?', [id]);
  }
  for (const code of created.roles) await query('DELETE FROM roles WHERE code = ?', [code]); // sau khi xoá user (FK RESTRICT)
  await query('DELETE FROM audit_logs WHERE id > ?', [auditMarker]); // nhật ký phát sinh trong lúc test
  await query("UPDATE products p SET rating_avg = COALESCE((SELECT ROUND(AVG(rating),2) FROM reviews r WHERE r.product_id=p.id AND r.is_visible=1),0), review_count = (SELECT COUNT(*) FROM reviews r WHERE r.product_id=p.id AND r.is_visible=1)");
  if (server) await new Promise((r) => server.close(r)); // before() có thể đã dừng sớm (CSDL không sạch)
  await pool.end();
  fs.rmSync(tmpPublic, { recursive: true, force: true });
});

describe('Xác thực', () => {
  it('đăng nhập đúng với tài khoản seed (admin, khách) và trả user đúng contract', async () => {
    const a = await login('admin@bakery.vn', 'Admin@123');
    assert.equal(a.status, 200);
    assert.equal(a.data.user.role, 'admin');
    assert.equal(a.data.user.isStaff, true);
    assert.equal(a.data.user.permissions.length, 12);
    assert.equal(a.data.user.password_hash, undefined);
    assert.equal(a.data.user.id, 'u1');
    const c = await login('khach@bakery.vn', 'Khach@123');
    assert.equal(c.status, 200);
    assert.equal(c.data.user.isStaff, false);
    assert.deepEqual(c.data.user.permissions, []);
    assert.equal(c.data.user.addresses.length, 2);
    assert.equal(c.data.user.addresses[0].isDefault, true);
    assert.ok(c.data.token.split('.').length === 3);
  });

  it('sai mật khẩu -> 401, email không tồn tại -> 401, tài khoản khoá -> 403', async () => {
    assert.equal((await login('admin@bakery.vn', 'sai')).data.code, 'INVALID_CREDENTIALS');
    assert.equal((await login('khongco@x.vn', 'Abcd1234')).status, 401);
    const locked = await login('diem.vo@example.com', 'Khach@123');
    assert.equal(locked.status, 403);
    assert.equal(locked.data.code, 'ACCOUNT_LOCKED');
  });

  it('đăng nhập nhân sự ghi audit_logs; khách thì không', async () => {
    const before = (await query("SELECT COUNT(*) n FROM audit_logs WHERE action LIKE 'auth.login%'"))[0].n;
    await login('nhanvien@bakery.vn', 'sai-mk');
    await login('khach@bakery.vn', 'sai-mk');
    const rows = await query("SELECT action, result, detail FROM audit_logs WHERE action LIKE 'auth.login%' ORDER BY id DESC LIMIT 1");
    assert.equal((await query("SELECT COUNT(*) n FROM audit_logs WHERE action LIKE 'auth.login%'"))[0].n, before + 1);
    assert.equal(rows[0].action, 'auth.login_failed');
    await query("DELETE FROM audit_logs WHERE action='auth.login_failed' AND id = (SELECT id FROM (SELECT MAX(id) id FROM audit_logs) t)");
  });

  it('GET /auth/me cần token hợp lệ', async () => {
    assert.equal((await call('GET', '/api/auth/me')).status, 401);
    assert.equal((await call('GET', '/api/auth/me', { token: 'abc.def.ghi' })).status, 401);
    const token = await tokenOf('khach@bakery.vn', 'Khach@123');
    const me = await call('GET', '/api/auth/me', { token });
    assert.equal(me.data.email, 'khach@bakery.vn');
    assert.equal((await call('POST', '/api/auth/logout', { token })).status, 204);
  });

  it('đăng ký: tạo khách, chặn trùng email, mật khẩu yếu, không tự đặt role', async () => {
    const email = `test${stamp}@example.com`;
    const ok = await call('POST', '/api/auth/register', { body: { fullName: 'Nguyễn Test', email, phone: '0912 345 679', password: 'Abcd1234', role: 'admin' } });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.user.role, 'customer');
    assert.equal(ok.data.user.phone, '0912345679');
    created.users.push(Number(ok.data.user.id.slice(1)));
    const hash = (await query('SELECT password_hash h FROM users WHERE email=?', [email]))[0].h;
    assert.ok(hash.startsWith('$2') && !hash.includes('Abcd1234'));
    assert.equal((await call('POST', '/api/auth/register', { body: { fullName: 'A B', email: email.toUpperCase(), phone: '0912345679', password: 'Abcd1234' } })).data.code, 'EMAIL_EXISTS');
    assert.equal((await call('POST', '/api/auth/register', { body: { fullName: 'A B', email: `x${stamp}@e.com`, phone: '0912345679', password: 'abcdefgh' } })).data.code, 'WEAK_PASSWORD');
    assert.equal((await call('POST', '/api/auth/register', { body: { fullName: 'A B', email: 'sai-email', phone: '0912345679', password: 'Abcd1234' } })).status, 400);
    assert.equal((await call('POST', '/api/auth/register', { body: { fullName: 'A B', email: `y${stamp}@e.com`, phone: '12345', password: 'Abcd1234' } })).data.code, 'VALIDATION_ERROR');
  });

  it('đổi mật khẩu, hồ sơ, địa chỉ', async () => {
    const email = `pw${stamp}@example.com`;
    const reg = await call('POST', '/api/auth/register', { body: { fullName: 'Lê Mật Khẩu', email, phone: '0987654321', password: 'Abcd1234' } });
    created.users.push(Number(reg.data.user.id.slice(1)));
    const token = reg.data.token;
    assert.equal((await call('POST', '/api/auth/change-password', { token, body: { currentPassword: 'Abcd1234', newPassword: 'short' } })).data.code, 'WEAK_PASSWORD');
    assert.equal((await call('POST', '/api/auth/change-password', { token, body: { currentPassword: 'Abcd1234', newPassword: 'Abcd1234' } })).data.code, 'SAME_PASSWORD');
    assert.equal((await call('POST', '/api/auth/change-password', { token, body: { currentPassword: 'Sai12345', newPassword: 'Moi12345' } })).data.code, 'WRONG_PASSWORD');
    const ok = await call('POST', '/api/auth/change-password', { token, body: { currentPassword: 'Abcd1234', newPassword: 'Moi12345' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.user.mustChangePassword, false);
    assert.equal((await login(email, 'Abcd1234')).status, 401);
    assert.equal((await login(email, 'Moi12345')).status, 200);

    const prof = await call('PATCH', '/api/auth/me', { token, body: { fullName: 'Tên Mới', phone: '0911111111' } });
    assert.equal(prof.data.fullName, 'Tên Mới');
    assert.equal((await call('PATCH', '/api/auth/me', { token, body: { fullName: 'A', phone: '0911111111' } })).status, 400);

    const addr = (n, d) => ({ label: 'Nhà', fullName: 'Lê Mật Khẩu', phone: '0987654321', line: `${n} Lê Lợi`, ward: 'P1', district: 'Q1', city: 'TP. Hồ Chí Minh', isDefault: d });
    const put = await call('PUT', '/api/auth/addresses', { token, body: { addresses: [addr(1, false), addr(2, true), addr(3, true)] } });
    assert.equal(put.data.addresses.length, 3);
    assert.equal(put.data.addresses.filter((a) => a.isDefault).length, 1);
    assert.equal(put.data.addresses[0].line, '2 Lê Lợi');
    assert.equal((await call('PUT', '/api/auth/addresses', { token, body: { addresses: [{ ...addr(1, true), phone: 'x' }] } })).status, 400);
  });

  it('quên / đặt lại mật khẩu bằng OTP, mã chỉ dùng 1 lần, sai nhiều lần bị khoá mã', async () => {
    const email = `otp${stamp}@example.com`;
    const reg = await call('POST', '/api/auth/register', { body: { fullName: 'Võ Otp', email, phone: '0966666666', password: 'Abcd1234' } });
    created.users.push(Number(reg.data.user.id.slice(1)));
    assert.equal((await call('POST', '/api/auth/forgot-password', { body: { email: 'khongco@nowhere.vn' } })).data.code, 'USER_NOT_FOUND');
    const f = await call('POST', '/api/auth/forgot-password', { body: { email } });
    assert.equal(f.status, 200);
    assert.match(f.data.demoCode, /^\d{6}$/);
    const stored = (await query('SELECT token_hash FROM password_reset_tokens WHERE user_id=?', [Number(reg.data.user.id.slice(1))]))[0].token_hash;
    assert.ok(!stored.includes(f.data.demoCode) && stored.length === 64);
    const wrong = f.data.demoCode === '000000' ? '111111' : '000000';
    assert.equal((await call('POST', '/api/auth/reset-password', { body: { email, code: wrong, newPassword: 'Moi12345' } })).data.code, 'INVALID_OTP');
    assert.equal((await call('POST', '/api/auth/reset-password', { body: { email, code: f.data.demoCode, newPassword: 'yeu' } })).data.code, 'WEAK_PASSWORD');
    assert.equal((await call('POST', '/api/auth/reset-password', { body: { email, code: f.data.demoCode, newPassword: 'Moi12345' } })).status, 200);
    assert.equal((await login(email, 'Moi12345')).status, 200);
    assert.equal((await call('POST', '/api/auth/reset-password', { body: { email, code: f.data.demoCode, newPassword: 'Khac12345' } })).data.code, 'INVALID_OTP');

    const f2 = await call('POST', '/api/auth/forgot-password', { body: { email } });
    const bad = f2.data.demoCode === '123456' ? '654321' : '123456';
    for (let i = 0; i < 5; i += 1) await call('POST', '/api/auth/reset-password', { body: { email, code: bad, newPassword: 'Moi12345' } });
    const blocked = await call('POST', '/api/auth/reset-password', { body: { email, code: f2.data.demoCode, newPassword: 'Khac12345' } });
    assert.equal(blocked.status, 429);
  });

  it('reset-password chặn tài khoản đã bị khoá (403 ACCOUNT_LOCKED)', async () => {
    const email = `otplock${stamp}@example.com`;
    const reg = await call('POST', '/api/auth/register', { body: { fullName: 'Trần Khoá', email, phone: '0966666677', password: 'Abcd1234' } });
    const uid = Number(reg.data.user.id.slice(1));
    created.users.push(uid);
    const f = await call('POST', '/api/auth/forgot-password', { body: { email } });
    assert.equal(f.status, 200);
    await query("UPDATE users SET status = 'locked' WHERE id = ?", [uid]);
    const res = await call('POST', '/api/auth/reset-password', { body: { email, code: f.data.demoCode, newPassword: 'Moi12345' } });
    assert.equal(res.status, 403);
    assert.equal(res.data.code, 'ACCOUNT_LOCKED');
  });
});

describe('Phân quyền (RBAC)', () => {
  it('khách không vào được /admin; chưa đăng nhập -> 401', async () => {
    assert.equal((await call('GET', '/api/admin/products')).status, 401);
    const token = await tokenOf('khach@bakery.vn', 'Khach@123');
    const r = await call('GET', '/api/admin/products', { token });
    assert.equal(r.status, 403);
    assert.equal(r.data.code, 'FORBIDDEN');
  });

  it('thợ làm bánh (inventory.view) xem được danh sách nhưng không được ghi; staff không có products.manage', async () => {
    const baker = await tokenOf('tho@bakery.vn', 'Staff@123');
    assert.equal((await call('GET', '/api/admin/products', { token: baker })).status, 200);
    const w = await call('POST', '/api/admin/products', { token: baker, body: { name: 'x' } });
    assert.equal(w.status, 403);
    assert.deepEqual(w.data.details.required, ['products.manage']);
    assert.equal((await call('GET', '/api/admin/categories', { token: baker })).status, 403);
    const staff = await tokenOf('nhanvien@bakery.vn', 'Staff@123');
    assert.equal((await call('DELETE', '/api/admin/products/p1', { token: staff })).status, 403);
  });

  it('thu hồi quyền / khoá tài khoản có hiệu lực NGAY với token cũ', async () => {
    const email = `rbac${stamp}@bakery.vn`;
    const [r] = await pool.query("INSERT INTO users (full_name,email,phone,password_hash,role,status) VALUES ('Tạm Thời',?,'0900000001',?, 'manager','active')", [email, bcrypt.hashSync('Staff@123', 4)]);
    created.users.push(r.insertId);
    const token = await tokenOf(email, 'Staff@123');
    assert.equal((await call('GET', '/api/admin/categories', { token })).status, 200);
    await query("UPDATE users SET role='baker' WHERE id=?", [r.insertId]);
    assert.equal((await call('GET', '/api/admin/categories', { token })).status, 403);
    await query("UPDATE users SET status='locked' WHERE id=?", [r.insertId]);
    const locked = await call('GET', '/api/auth/me', { token });
    assert.equal(locked.data.code, 'ACCOUNT_LOCKED');
  });

  it('mustChangePassword chặn /admin/* (PASSWORD_CHANGE_REQUIRED) nhưng cho đổi mật khẩu', async () => {
    const email = `must${stamp}@bakery.vn`;
    const [r] = await pool.query("INSERT INTO users (full_name,email,phone,password_hash,role,status,must_change_password) VALUES ('Mới Vào',?,'0900000002',?, 'manager','active',1)", [email, bcrypt.hashSync('Tam@12345', 4)]);
    created.users.push(r.insertId);
    const lg = await login(email, 'Tam@12345');
    assert.equal(lg.data.user.mustChangePassword, true);
    const token = lg.data.token;
    assert.equal((await call('GET', '/api/admin/products', { token })).data.code, 'PASSWORD_CHANGE_REQUIRED');
    const ch = await call('POST', '/api/auth/change-password', { token, body: { currentPassword: 'Tam@12345', newPassword: 'Chinh@12345' } });
    assert.equal(ch.status, 200);
    assert.equal((await call('GET', '/api/admin/products', { token })).status, 200);
    const audit = await query("SELECT detail FROM audit_logs WHERE user_id=? AND action='staff.password_change'", [r.insertId]);
    assert.equal(audit.length, 1);
    assert.ok(!/pass|hash|token/i.test(JSON.stringify(audit[0].detail)));
  });
});

describe('Sản phẩm công khai: tìm kiếm / lọc / sắp xếp / phân trang', () => {
  it('danh mục, bộ lọc', async () => {
    const c = await call('GET', '/api/categories');
    assert.equal(c.data.length, 6);
    assert.equal(c.data[0].id, 'c1');
    const f = await call('GET', '/api/filters');
    assert.ok(f.data.occasions.length > 0 && f.data.flavors.length > 0);
  });

  it('phân trang mặc định 12/trang và đúng cấu trúc contract', async () => {
    const r = await call('GET', '/api/products');
    assert.equal(r.status, 200);
    assert.equal(r.data.total, 14);
    assert.equal(r.data.pageSize, 12);
    assert.equal(r.data.totalPages, 2);
    assert.equal(r.data.items.length, 12);
    const p = r.data.items[0];
    for (const k of ['id', 'slug', 'name', 'categorySlug', 'occasions', 'flavor', 'price', 'originalPrice', 'image', 'gallery', 'shortDescription', 'description', 'sizes', 'flavorOptions', 'trackStock', 'lowStockThreshold', 'rating', 'reviewCount', 'sold', 'isNew', 'isBestseller', 'isActive', 'createdAt']) {
      assert.ok(k in p, `thiếu trường ${k}`);
    }
    assert.ok(p.sizes.length > 0 && 'stock' in p.sizes[0] && 'priceDelta' in p.sizes[0]);
    assert.match(p.createdAt, /^\d{4}-\d{2}-\d{2}$/);
    const p2 = await call('GET', '/api/products?page=2');
    assert.equal(p2.data.items.length, 2);
    assert.equal((await call('GET', '/api/products?page=99')).data.items.length, 0);
    assert.equal((await call('GET', '/api/products?pageSize=5')).data.totalPages, 3);
    assert.equal((await call('GET', '/api/products?pageSize=-3&page=abc')).data.pageSize, 1);
  });

  it('tìm kiếm không dấu, không phân biệt hoa thường, nhiều từ khoá', async () => {
    const names = async (q) => (await call('GET', `/api/products?q=${encodeURIComponent(q)}`)).data.items.map((i) => i.name);
    assert.ok((await names('dau tay')).includes('Bánh kem dâu tây tươi'));
    assert.ok((await names('DÂU TÂY')).includes('Bánh kem dâu tây tươi'));
    assert.ok((await names('cheesecake chanh')).includes('Cheesecake chanh dây'));
    assert.equal((await names('zzzkhongco')).length, 0);
    // '%' và '_' là ký tự thường (đã escape): '%' chỉ khớp mô tả có chữ "55%" chứ không khớp tất cả
    assert.ok((await names('%')).length < 14);
    assert.equal((await names('_')).length, 0);
    assert.equal((await names("'; DROP TABLE products;--")).length, 0);
    assert.equal((await call('GET', '/api/products')).data.total, 14);
  });

  it('lọc theo danh mục, dịp, vị, khoảng giá, nổi bật', async () => {
    const t = async (qs) => (await call('GET', `/api/products?${qs}`)).data;
    const cat = await t('category=banh-cuoi');
    assert.ok(cat.total > 0 && cat.items.every((i) => i.categorySlug === 'banh-cuoi'));
    const occ = await t('occasion=sinh-nhat');
    assert.ok(occ.total > 0 && occ.items.every((i) => i.occasions.includes('sinh-nhat')));
    const fl = await t('flavor=socola');
    assert.ok(fl.total > 0 && fl.items.every((i) => i.flavor === 'socola'));
    const pr = await t('minPrice=100000&maxPrice=400000');
    assert.ok(pr.total > 0 && pr.items.every((i) => i.price >= 100000 && i.price <= 400000));
    assert.ok((await t('featured=bestseller')).items.every((i) => i.isBestseller));
    assert.ok((await t('featured=new')).items.every((i) => i.isNew));
    const combo = await t('category=banh-sinh-nhat&maxPrice=420000&q=dau');
    assert.ok(combo.items.every((i) => i.categorySlug === 'banh-sinh-nhat' && i.price <= 420000));
  });

  it('sắp xếp giá tăng/giảm, mới nhất, đánh giá', async () => {
    const prices = async (sort) => (await call('GET', `/api/products?sort=${sort}&pageSize=48&inStockOnly=0`)).data.items.filter((i) => !i.trackStock || i.sizes.some((s) => s.stock > 0)).map((i) => i.price);
    const asc = await prices('price-asc');
    assert.deepEqual(asc, [...asc].sort((a, b) => a - b));
    const desc = await prices('price-desc');
    assert.deepEqual(desc, [...desc].sort((a, b) => b - a));
    const nw = (await call('GET', '/api/products?sort=newest&pageSize=48')).data.items.filter((i) => !i.trackStock || i.sizes.some((s) => s.stock > 0));
    const dates = nw.map((i) => i.createdAt);
    assert.deepEqual(dates, [...dates].sort().reverse());
    assert.equal((await call('GET', '/api/products?sort=;DROP')).status, 200);
  });

  it('inStockOnly ẩn bánh hết hàng; bánh hết hàng luôn xếp cuối', async () => {
    const all = (await call('GET', '/api/products?pageSize=48')).data.items;
    const inStock = (await call('GET', '/api/products?pageSize=48&inStockOnly=1')).data.items;
    const isOut = (p) => p.trackStock && p.sizes.every((s) => s.stock <= 0);
    assert.ok(inStock.every((p) => !isOut(p)));
    const firstOut = all.findIndex(isOut);
    if (firstOut !== -1) assert.ok(all.slice(firstOut).every(isOut), 'bánh hết hàng phải ở cuối');
    assert.ok(inStock.length <= all.length);
  });

  it('tham số query dạng object/mảng không phá được câu SQL', async () => {
    assert.equal((await call('GET', '/api/products?category[$ne]=x')).status, 200);
    assert.equal((await call('GET', '/api/products?q[a]=1&flavor[]=x&flavor[]=y&minPrice[x]=1')).status, 200);
    assert.equal((await call('GET', '/api/products?category=a&category=b')).data.total, 0);
  });

  it('chi tiết theo slug, bánh liên quan, 404', async () => {
    const d = await call('GET', '/api/products/banh-kem-dau-tay-tuoi');
    assert.equal(d.status, 200);
    assert.equal(d.data.id, 'p1');
    assert.ok(d.data.flavorOptions.length >= 1 && d.data.gallery.length >= 1);
    const nf = await call('GET', '/api/products/khong-ton-tai');
    assert.equal(nf.status, 404);
    assert.equal(nf.data.code, 'PRODUCT_NOT_FOUND');
    const rel = await call('GET', '/api/products/banh-kem-dau-tay-tuoi/related?limit=4');
    assert.equal(rel.data.length, 4);
    assert.ok(rel.data.every((p) => p.id !== 'p1'));
    assert.equal(rel.data[0].categorySlug, 'banh-sinh-nhat');
    assert.equal((await call('GET', '/api/products/khong-co/related')).status, 404);
  });

  it('đánh giá: xem, gửi (khách vãng lai và đã đăng nhập), tính lại điểm, kiểm tra dữ liệu', async () => {
    const before = (await call('GET', '/api/products/tiramisu-cafe-y')).data;
    const list = await call('GET', `/api/products/${before.id}/reviews`);
    assert.equal(list.status, 200);
    assert.equal((await call('GET', '/api/products/p999999/reviews')).status, 404);
    assert.equal((await call('POST', `/api/products/${before.id}/reviews`, { body: { author: 'A', rating: 6, comment: 'x' } })).status, 400);
    assert.equal((await call('POST', `/api/products/${before.id}/reviews`, { body: { author: 'A', rating: 5, comment: '' } })).status, 400);
    const guest = await call('POST', `/api/products/${before.id}/reviews`, { body: { author: 'Khách Lạ', rating: 1, comment: '<b>Tệ</b>' } });
    assert.equal(guest.status, 201);
    assert.equal(guest.data.author, 'Khách Lạ');
    const token = await tokenOf('khach@bakery.vn', 'Khach@123');
    const mine = await call('POST', `/api/products/${before.id}/reviews`, { token, body: { rating: 5, comment: 'Ngon' } });
    assert.equal(mine.data.author, 'Nguyễn Thu Hà');
    assert.equal((await query('SELECT user_id FROM reviews WHERE id=?', [Number(mine.data.id.slice(1))]))[0].user_id, 2);
    const after = (await call('GET', '/api/products/tiramisu-cafe-y')).data;
    assert.equal(after.reviewCount, before.reviewCount + 2);
    const sums = (await query('SELECT ROUND(AVG(rating),2) a FROM reviews WHERE product_id=? AND is_visible=1', [Number(before.id.slice(1))]))[0].a;
    assert.equal(after.rating, Number(sums));
    await query('DELETE FROM reviews WHERE id IN (?, ?)', [Number(guest.data.id.slice(1)), Number(mine.data.id.slice(1))]);
  });
});

describe('Quản trị sản phẩm & danh mục', () => {
  let admin;
  before(async () => { admin = await tokenOf('admin@bakery.vn', 'Admin@123'); });

  it('CRUD danh mục + CATEGORY_IN_USE + trùng slug + ảnh upload', async () => {
    const list = await call('GET', '/api/admin/categories', { token: admin });
    assert.equal(list.data.length, 6);
    assert.ok(list.data.every((c) => typeof c.productCount === 'number'));
    const cr = await call('POST', '/api/admin/categories', { token: admin, body: { name: `Bánh Đặc Biệt ${stamp}`, description: 'mô tả', image: PNG_DATA_URL } });
    assert.equal(cr.status, 201);
    created.categoryIds.push(Number(cr.data.id.slice(1)));
    assert.match(cr.data.image, /^\/uploads\/[a-f0-9]{32}\.png$/);
    assert.ok(fs.existsSync(path.join(tmpPublic, cr.data.image)));
    assert.equal((await call('POST', '/api/admin/categories', { token: admin, body: { name: 'Khác', slug: cr.data.slug } })).data.code, 'DUPLICATE_SLUG');
    assert.equal((await call('POST', '/api/admin/categories', { token: admin, body: { name: '   ' } })).data.code, 'INVALID_NAME');
    const up = await call('PUT', `/api/admin/categories/${cr.data.id}`, { token: admin, body: { name: 'Tên mới', description: 'd2', image: '/assets/images/tiramisu.jpg', isActive: true } });
    assert.equal(up.data.name, 'Tên mới');
    assert.equal(up.data.slug, cr.data.slug);
    assert.ok(!fs.existsSync(path.join(tmpPublic, cr.data.image)), 'ảnh cũ không còn dùng phải bị dọn');
    const tg = await call('PATCH', `/api/admin/categories/${cr.data.id}/toggle`, { token: admin });
    assert.equal(tg.data.isActive, false);
    assert.equal((await call('GET', '/api/categories')).data.length, 6);
    assert.equal((await call('DELETE', '/api/admin/categories/c1', { token: admin })).data.code, 'CATEGORY_IN_USE');
    assert.equal((await call('DELETE', `/api/admin/categories/${cr.data.id}`, { token: admin })).status, 200);
    assert.equal((await call('DELETE', `/api/admin/categories/${cr.data.id}`, { token: admin })).status, 404);
    const aud = await query("SELECT detail FROM audit_logs WHERE action='category.delete' ORDER BY id DESC LIMIT 1");
    assert.ok(aud.length === 1);
    await query("DELETE FROM audit_logs WHERE action IN ('category.delete','product.delete') AND created_at > NOW() - INTERVAL 1 MINUTE");
  });

  it('tạo / sửa / ẩn / xoá bánh theo dõi tồn kho: size, sổ cái kho, ảnh, slug', async () => {
    const payload = {
      name: `Bánh Đào Thử ${stamp}`, slug: '', categorySlug: 'banh-sinh-nhat', flavor: 'dau-tay', flavorLabel: 'Dâu tây',
      price: 300000, originalPrice: 350000, shortDescription: 'Mô tả ngắn', description: '',
      image: PNG_DATA_URL, trackStock: true, lowStockThreshold: 3, sizeStocks: { s16: 7, s20: 2 },
      isBestseller: true, isNew: true, isActive: true,
    };
    const cr = await call('POST', '/api/admin/products', { token: admin, body: payload });
    assert.equal(cr.status, 201, JSON.stringify(cr.data));
    const p = cr.data;
    created.productIds.push(Number(p.id.slice(1)));
    assert.match(p.slug, /^banh-dao-thu-\d+$/);
    assert.deepEqual(p.sizes.map((s) => [s.id, s.stock, s.price]), [['s16', 7, 300000], ['s20', 2, 450000]]);
    assert.match(p.image, /^\/uploads\//);
    assert.deepEqual(p.occasions, ['sinh-nhat']);
    assert.equal(p.flavor, 'dau-tay');
    assert.equal(p.flavorOptions[0].label, 'Dâu tây');
    assert.equal(p.description, 'Mô tả ngắn');

    const ledger = await query(`SELECT m.change_qty, m.stock_after, m.reason FROM inventory_movements m JOIN product_variants v ON v.id=m.variant_id WHERE v.product_id=? ORDER BY m.id`, [Number(p.id.slice(1))]);
    assert.deepEqual(ledger.map((l) => [Number(l.change_qty), l.stock_after, l.reason]), [[7, 7, 'restock'], [2, 2, 'restock']]);

    assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...payload, image: undefined } })).data.code, 'DUPLICATE_SLUG');
    assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...payload, name: 'X', price: -5 } })).data.code, 'INVALID_PRICE');
    assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...payload, name: 'X', categorySlug: 'khong-co' } })).data.code, 'INVALID_CATEGORY');
    assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...payload, name: 'X', originalPrice: 100 } })).data.code, 'INVALID_ORIGINAL_PRICE');
    assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...payload, name: 'X', sizeStocks: { s16: -1 } } })).data.code, 'INVALID_STOCK');
    assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...payload, name: 'X', image: 'javascript:alert(1)' } })).data.code, 'INVALID_IMAGE');
    assert.equal((await call('POST', '/api/admin/products', { token: admin, body: { ...payload, name: 'X', image: 'data:image/png;base64,AAAA' } })).data.code, 'INVALID_IMAGE');
    const orphan = fs.readdirSync(path.join(tmpPublic, 'uploads')).length;
    assert.equal(orphan, 1, 'các request lỗi không được để lại file ảnh mồ côi');

    // tìm kiếm không dấu với chữ đ: "dao" phải tìm ra "Đào"
    const found = (await call('GET', `/api/products?q=${encodeURIComponent('banh dao thu')}`)).data.items.map((i) => i.id);
    assert.ok(found.includes(p.id), 'tìm "dao" phải ra "Đào"');
    assert.ok((await call('GET', `/api/products?q=${encodeURIComponent('ĐÀO')}`)).data.items.some((i) => i.id === p.id));

    // sửa: đổi giá (size tính lại), đổi tồn (ghi sổ), giữ slug khi không gửi
    const up = await call('PUT', `/api/admin/products/${p.id}`, { token: admin, body: { name: `Bánh Đào Mới ${stamp}`, price: 400000, originalPrice: 450000, sizeStocks: { s16: 10, s20: 2 }, categorySlug: 'banh-sinh-nhat' } });
    assert.equal(up.status, 200, JSON.stringify(up.data));
    assert.equal(up.data.slug, p.slug);
    assert.deepEqual(up.data.sizes.map((s) => [s.stock, s.price]), [[10, 400000], [2, 550000]]);
    assert.equal(up.data.originalPrice, 450000);
    // nâng giá lên cao hơn giá gốc đã lưu mà không sửa giá gốc -> bị từ chối (ràng buộc DB original >= price)
    assert.equal((await call('PUT', `/api/admin/products/${p.id}`, { token: admin, body: { price: 500000 } })).data.code, 'INVALID_ORIGINAL_PRICE');
    const led2 = await query(`SELECT m.change_qty, m.reason FROM inventory_movements m JOIN product_variants v ON v.id=m.variant_id WHERE v.product_id=? ORDER BY m.id`, [Number(p.id.slice(1))]);
    assert.equal(led2.length, 3);
    assert.deepEqual([Number(led2[2].change_qty), led2[2].reason], [3, 'adjustment']);
    const recon = await query(`SELECT v.stock, COALESCE(SUM(m.change_qty),0) s FROM product_variants v LEFT JOIN inventory_movements m ON m.variant_id=v.id WHERE v.product_id=? GROUP BY v.id, v.stock`, [Number(p.id.slice(1))]);
    assert.ok(recon.every((r) => Number(r.stock) === Number(r.s)), 'tồn phải khớp sổ cái');
    assert.equal((await call('PUT', '/api/admin/products/p999999', { token: admin, body: { name: 'x' } })).status, 404);

    // đổi ảnh: ảnh upload cũ bị dọn
    const oldImg = up.data.image;
    const up2 = await call('PUT', `/api/admin/products/${p.id}`, { token: admin, body: { image: '/assets/images/tiramisu.jpg' } });
    assert.equal(up2.data.image, '/assets/images/tiramisu.jpg');
    assert.ok(!fs.existsSync(path.join(tmpPublic, oldImg)));

    // thay cấu trúc size: size bị bỏ chỉ bị vô hiệu hoá
    const up3 = await call('PUT', `/api/admin/products/${p.id}`, { token: admin, body: { sizes: [{ id: 's16', label: '16 cm', priceDelta: 0, stock: 5 }, { id: 's24', label: '24 cm', priceDelta: 200000 }] } });
    assert.deepEqual(up3.data.sizes.map((s) => s.id), ['s16', 's24']);
    assert.equal(up3.data.sizes[0].stock, 5);
    assert.equal((await query('SELECT COUNT(*) n FROM product_variants WHERE product_id=?', [Number(p.id.slice(1))]))[0].n, 3);

    // ẩn / hiện
    const tg = await call('PATCH', `/api/admin/products/${p.id}/toggle`, { token: admin });
    assert.equal(tg.data.isActive, false);
    assert.equal((await call('GET', `/api/products/${p.slug}`)).status, 404);
    const adminList = await call('GET', `/api/admin/products?status=hidden&q=${encodeURIComponent('dao moi')}`, { token: admin });
    assert.equal(adminList.data.items.length, 1);
    assert.equal((await call('GET', '/api/admin/products?status=active&stockStatus=made_to_order', { token: admin })).data.items.every((i) => !i.trackStock), true);

    // đã có lịch sử kho -> xoá = ẩn
    const del = await call('DELETE', `/api/admin/products/${p.id}`, { token: admin });
    assert.equal(del.data.hiddenInstead, true);
    assert.equal((await call('GET', '/api/admin/products?pageSize=100', { token: admin })).data.items.some((i) => i.id === p.id), true);
    const aud = await query("SELECT detail, target_id FROM audit_logs WHERE action='product.delete' ORDER BY id DESC LIMIT 1");
    assert.equal(aud[0].target_id, p.id);
  });

  it('bánh làm theo đơn chưa từng bán thì xoá cứng; bánh đã có đơn thì chỉ ẩn', async () => {
    const cr = await call('POST', '/api/admin/products', { token: admin, body: { name: `MTO ${stamp}`, categorySlug: 'cupcake', flavor: '', price: 50000, shortDescription: 'x', image: '/assets/images/cupcake-vani-hoa-hong.jpg' } });
    assert.equal(cr.status, 201, JSON.stringify(cr.data));
    assert.equal(cr.data.trackStock, false);
    assert.equal(cr.data.flavor, '');
    const id = Number(cr.data.id.slice(1));
    const del = await call('DELETE', `/api/admin/products/${cr.data.id}`, { token: admin });
    assert.equal(del.data.hiddenInstead, false);
    assert.equal((await query('SELECT COUNT(*) n FROM products WHERE id=?', [id]))[0].n, 0);
    assert.equal((await query('SELECT COUNT(*) n FROM product_images WHERE product_id=?', [id]))[0].n, 0);
    const sold = await call('DELETE', '/api/admin/products/p1', { token: admin });
    assert.equal(sold.data.hiddenInstead, true);
    await call('PATCH', '/api/admin/products/p1/toggle', { token: admin }); // bật lại như cũ
    assert.equal((await query('SELECT is_active a FROM products WHERE id=1'))[0].a, 1);
    await query("DELETE FROM audit_logs WHERE action='product.delete' AND created_at > NOW() - INTERVAL 1 MINUTE");
  });

  it('upload multipart: nhận ảnh thật, từ chối file giả mạo / quá lớn / sai quyền', async () => {
    const png = Buffer.from(PNG_B64, 'base64');
    const good = new FormData(); good.append('file', new Blob([png], { type: 'image/png' }), 'a.png');
    const ok = await call('POST', '/api/admin/upload', { token: admin, form: good });
    assert.equal(ok.status, 201);
    assert.match(ok.data.url, /^\/uploads\/[a-f0-9]{32}\.png$/);
    assert.equal(ok.data.mime, 'image/png');

    const fake = new FormData(); fake.append('file', new Blob(['<script>alert(1)</script>'], { type: 'image/png' }), 'x.png');
    assert.equal((await call('POST', '/api/admin/upload', { token: admin, form: fake })).data.code, 'INVALID_IMAGE');
    const svg = new FormData(); svg.append('file', new Blob(['<svg onload=alert(1)/>'], { type: 'image/svg+xml' }), 'x.svg');
    assert.equal((await call('POST', '/api/admin/upload', { token: admin, form: svg })).status, 400);
    const big = new FormData(); big.append('file', new Blob([Buffer.concat([png, Buffer.alloc(3 * 1024 * 1024)])], { type: 'image/png' }), 'big.png');
    assert.equal((await call('POST', '/api/admin/upload', { token: admin, form: big })).status, 413);
    assert.equal((await call('POST', '/api/admin/upload', { token: admin, form: new FormData() })).status, 400);
    const cust = await tokenOf('khach@bakery.vn', 'Khach@123');
    const f3 = new FormData(); f3.append('file', new Blob([png], { type: 'image/png' }), 'a.png');
    assert.equal((await call('POST', '/api/admin/upload', { token: cust, form: f3 })).status, 403);
    const f4 = new FormData(); f4.append('file', new Blob([png], { type: 'image/png' }), 'a.png');
    assert.equal((await call('POST', '/api/admin/upload', { form: f4 })).status, 401);
  });

  it('JSON sai / quá lớn trả lỗi chuẩn; đường dẫn lạ trả 404 JSON', async () => {
    const bad = await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
    assert.equal((await bad.json()).code, 'INVALID_JSON');
    const huge = await call('POST', '/api/auth/login', { body: { email: 'a@b.co', password: 'x'.repeat(6 * 1024 * 1024) } });
    assert.equal(huge.status, 413);
    const nf = await call('GET', '/api/khong-co');
    assert.equal(nf.status, 404);
    assert.equal(nf.data.code, 'NOT_FOUND');
    assert.equal((await call('GET', '/api/health')).data.ok, true);
  });
});

/* ============================================================================
 * Vai trò & phân quyền, nhân sự nội bộ, nhật ký, tuỳ chọn bánh thiết kế
 * ========================================================================== */
const mustChangeOff = (id) => query('UPDATE users SET must_change_password = 0 WHERE id = ?', [id]);
const idNum = (publicId) => Number(String(publicId).slice(1));
const permsOfRole = async (code) => (await query('SELECT perm_key FROM role_permissions WHERE role_code = ? ORDER BY perm_key', [code])).map((r) => r.perm_key);
const auditSince = (action, extra = '') => query(`SELECT * FROM audit_logs WHERE action = ? AND id > ? ${extra} ORDER BY id`, [action, auditMarker]);

describe('Quản lý Vai trò (/api/admin/roles)', () => {
  let admin; let baker;
  const code = `tbm_t${stamp}`;
  before(async () => {
    admin = await tokenOf('admin@bakery.vn', 'Admin@123');
    baker = await tokenOf('tho@bakery.vn', 'Staff@123');
    created.roles.push(code);
  });

  it('chưa đăng nhập -> 401; thiếu quyền roles.manage -> 403', async () => {
    assert.equal((await call('GET', '/api/admin/roles')).status, 401);
    const r = await call('GET', '/api/admin/roles', { token: baker });
    assert.equal(r.status, 403);
    assert.deepEqual(r.data.details.required, ['roles.manage']);
    assert.equal((await call('POST', '/api/admin/roles', { token: baker, body: {} })).status, 403);
    assert.equal((await call('DELETE', '/api/admin/roles/manager', { token: baker })).status, 403);
  });

  it('GET /admin/roles: vai trò nội bộ kèm permissions[] và userCount (không có customer)', async () => {
    const r = await call('GET', '/api/admin/roles', { token: admin });
    assert.equal(r.status, 200);
    const byCode = Object.fromEntries(r.data.map((x) => [x.code, x]));
    assert.equal(byCode.customer, undefined);
    assert.equal(byCode.admin.permissions.length, 12);
    assert.equal(byCode.admin.isSystem, true);
    assert.ok(byCode.admin.userCount >= 1);
    assert.deepEqual(byCode.baker.permissions, ['inventory.adjust', 'inventory.view', 'orders.update', 'orders.view']);
    assert.ok(byCode.baker.userCount >= 1);
    assert.equal(r.data[0].code, 'admin'); // vai trò hệ thống đứng đầu
  });

  it('POST: EMPTY_PERMISSIONS, INVALID_CODE, INVALID_NAME, INVALID_PERMISSION, DUPLICATE_ROLE', async () => {
    const post = (body) => call('POST', '/api/admin/roles', { token: admin, body });
    let r = await post({ code, name: 'Vai trò thử', permissions: [] });
    assert.equal(r.data.code, 'EMPTY_PERMISSIONS');
    r = await post({ code: 'customer', name: 'Giả khách', permissions: ['dashboard.view'] });
    assert.equal(r.data.code, 'INVALID_CODE');
    r = await post({ code, name: '  ', permissions: ['dashboard.view'] });
    assert.equal(r.data.code, 'INVALID_NAME');
    r = await post({ code, name: 'Vai trò thử', permissions: ['khong.ton.tai'] });
    assert.equal(r.data.code, 'INVALID_PERMISSION');
    r = await post({ code: 'manager', name: 'Trùng', permissions: ['dashboard.view'] });
    assert.equal(r.status, 409);
    assert.equal(r.data.code, 'DUPLICATE_ROLE');
    assert.equal((await query('SELECT COUNT(*) n FROM roles WHERE code = ?', [code]))[0].n, 0);
  });

  it('POST thiếu quyền cha -> 400 INVALID_PERMISSION_DEPENDENCY, ROLLBACK (không để lại vai trò)', async () => {
    const r = await call('POST', '/api/admin/roles', { token: admin, body: { code, name: 'Thiếu cha', permissions: ['orders.update', 'ai.use'] } });
    assert.equal(r.status, 400);
    assert.equal(r.data.code, 'INVALID_PERMISSION_DEPENDENCY');
    const v = Object.fromEntries(r.data.details.violations.map((x) => [x.permKey, x]));
    assert.deepEqual(v['orders.update'].missing, ['orders.view']);
    assert.deepEqual(v['ai.use'].missing, ['dashboard.view']);
    assert.ok(v['orders.update'].permLabel && v['orders.update'].missingLabels.length === 1);
    assert.equal((await query('SELECT COUNT(*) n FROM roles WHERE code = ?', [code]))[0].n, 0);
    assert.equal((await permsOfRole(code)).length, 0);
  });

  it('POST thành công -> 201, ghi audit role.create', async () => {
    const r = await call('POST', '/api/admin/roles', {
      token: admin, body: { code, name: 'Thử nghiệm', description: 'Vai trò test', badge: 'badge-amber', permissions: ['dashboard.view', 'orders.view', 'orders.view'] },
    });
    assert.equal(r.status, 201);
    assert.deepEqual(r.data, {
      code, name: 'Thử nghiệm', description: 'Vai trò test', badge: 'badge-amber', isSystem: false,
      permissions: ['dashboard.view', 'orders.view'], userCount: 0,
    });
    const logs = await auditSince('role.create', `AND target_id = '${code}'`);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].user_id, 1);
  });

  it('PUT: sửa tên + quyền; vi phạm phụ thuộc thì ROLLBACK giữ nguyên quyền cũ; SYSTEM_ROLE; 404', async () => {
    const put = (c, body) => call('PUT', `/api/admin/roles/${c}`, { token: admin, body });
    let r = await put(code, { name: 'Thử nghiệm 2', description: '', permissions: ['dashboard.view', 'orders.view', 'orders.update'] });
    assert.equal(r.status, 200);
    assert.equal(r.data.name, 'Thử nghiệm 2');
    assert.equal(r.data.badge, 'badge-amber'); // không gửi badge -> giữ nguyên
    assert.deepEqual(r.data.permissions, ['dashboard.view', 'orders.update', 'orders.view']);

    r = await put(code, { name: 'Đổi tên sai', permissions: ['dashboard.view', 'customers.manage'] }); // thiếu orders.view
    assert.equal(r.data.code, 'INVALID_PERMISSION_DEPENDENCY');
    assert.equal(r.data.details.violations[0].permKey, 'customers.manage');
    assert.deepEqual(await permsOfRole(code), ['dashboard.view', 'orders.update', 'orders.view']);
    assert.equal((await query('SELECT name FROM roles WHERE code = ?', [code]))[0].name, 'Thử nghiệm 2');

    assert.equal((await put(code, { name: 'X', permissions: [] })).data.code, 'EMPTY_PERMISSIONS');
    assert.equal((await put('admin', { name: 'Hack', permissions: ['dashboard.view'] })).data.code, 'SYSTEM_ROLE');
    assert.equal((await put('customer', { name: 'Hack', permissions: ['dashboard.view'] })).data.code, 'SYSTEM_ROLE');
    assert.equal((await permsOfRole('admin')).length, 12);
    r = await put('khong_co', { name: 'X', permissions: ['dashboard.view'] });
    assert.equal(r.status, 404);
    assert.equal(r.data.code, 'ROLE_NOT_FOUND');
    assert.equal((await auditSince('role.update', `AND target_id = '${code}'`)).length, 1);
  });

  it('PATCH permissions: bật con tự bật cha; tắt cha tự gỡ con; không để rỗng; chặn admin', async () => {
    const patch = (c, permKey) => call('PATCH', `/api/admin/roles/${c}/permissions`, { token: admin, body: { permKey } });
    // đặt lại về chỉ dashboard.view
    await call('PUT', `/api/admin/roles/${code}`, { token: admin, body: { name: 'Thử nghiệm 2', permissions: ['dashboard.view'] } });

    let r = await patch(code, 'orders.update'); // bật con -> tự thêm cha orders.view
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.addedParents, ['orders.view']);
    assert.deepEqual(r.data.removedChildren, []);
    assert.deepEqual(r.data.role.permissions, ['dashboard.view', 'orders.update', 'orders.view']);

    r = await patch(code, 'orders.view'); // tắt cha -> tự gỡ con orders.update
    assert.deepEqual(r.data.removedChildren, ['orders.update']);
    assert.deepEqual(r.data.role.permissions, ['dashboard.view']);

    r = await patch(code, 'dashboard.view'); // tắt quyền cuối
    assert.equal(r.data.code, 'EMPTY_PERMISSIONS');
    assert.deepEqual(await permsOfRole(code), ['dashboard.view']);

    assert.equal((await patch(code, 'khong.co')).data.code, 'INVALID_PERMISSION');
    assert.equal((await patch('admin', 'orders.view')).data.code, 'SYSTEM_ROLE');
    assert.equal((await patch('khong_co', 'orders.view')).status, 404);
    assert.equal((await permsOfRole('admin')).length, 12);

    const logs = await auditSince('role.permission_toggle', `AND target_id = '${code}'`);
    assert.equal(logs.length, 2);
    const detail0 = typeof logs[0].detail === 'string' ? JSON.parse(logs[0].detail) : logs[0].detail;
    assert.deepEqual(detail0.addedParents, ['orders.view']);
  });

  it('DELETE: chặn vai trò hệ thống, chặn ROLE_IN_USE, xoá được vai trò tuỳ chỉnh', async () => {
    assert.equal((await call('DELETE', '/api/admin/roles/admin', { token: admin })).data.code, 'SYSTEM_ROLE');
    assert.equal((await call('DELETE', '/api/admin/roles/customer', { token: admin })).data.code, 'SYSTEM_ROLE');
    assert.equal((await call('DELETE', '/api/admin/roles/baker', { token: admin })).data.code, 'ROLE_IN_USE'); // seed: có thợ làm bánh
    assert.equal((await call('DELETE', '/api/admin/roles/khong_co', { token: admin })).status, 404);

    const email = `inuse.${stamp}@example.com`;
    const s = await call('POST', '/api/admin/staff', { token: admin, body: { fullName: 'Dùng vai trò', email, phone: '0911000111', password: 'Abcd1234', role: code } });
    assert.equal(s.status, 201);
    created.users.push(idNum(s.data.id));
    assert.equal((await call('DELETE', `/api/admin/roles/${code}`, { token: admin })).data.code, 'ROLE_IN_USE');
    assert.equal((await call('GET', '/api/admin/roles', { token: admin })).data.find((x) => x.code === code).userCount, 1);

    await query('DELETE FROM users WHERE id = ?', [idNum(s.data.id)]);
    const del = await call('DELETE', `/api/admin/roles/${code}`, { token: admin });
    assert.equal(del.status, 200);
    assert.equal(del.data.ok, true);
    assert.equal((await query('SELECT COUNT(*) n FROM roles WHERE code = ?', [code]))[0].n, 0);
    assert.equal((await permsOfRole(code)).length, 0); // role_permissions xoá theo CASCADE
    assert.equal((await auditSince('role.delete', `AND target_id = '${code}'`)).length, 1);
  });
});

describe('Quản lý Nhân sự nội bộ (/api/admin/staff)', () => {
  let admin; let ops; let opsId; let victimId; let victimEmail;
  const opsRole = `tbm_o${stamp}`;
  const victimPw = 'Victim@123';
  before(async () => {
    admin = await tokenOf('admin@bakery.vn', 'Admin@123');
    created.roles.push(opsRole);
    // vai trò chỉ có roles.manage -> dùng để kiểm thử "tác nhân không phải admin" (LAST_ADMIN)
    const role = await call('POST', '/api/admin/roles', { token: admin, body: { code: opsRole, name: 'Vận hành test', permissions: ['roles.manage'] } });
    assert.equal(role.status, 201);
    const email = `ops.${stamp}@example.com`;
    const o = await call('POST', '/api/admin/staff', { token: admin, body: { fullName: 'Người Vận Hành', email, phone: '0911222333', password: 'Ops@12345', role: opsRole } });
    assert.equal(o.status, 201);
    opsId = o.data.id;
    created.users.push(idNum(opsId));
    await mustChangeOff(idNum(opsId));
    ops = await tokenOf(email, 'Ops@12345');
  });

  it('chỉ roles.manage được vào; nhân sự mới bắt buộc đổi mật khẩu trước khi dùng', async () => {
    const baker = await tokenOf('tho@bakery.vn', 'Staff@123');
    assert.equal((await call('GET', '/api/admin/staff', { token: baker })).status, 403);
    assert.equal((await call('GET', '/api/admin/staff')).status, 401);
    const cust = await tokenOf('khach@bakery.vn', 'Khach@123');
    assert.equal((await call('GET', '/api/admin/staff', { token: cust })).status, 403);
  });

  it('POST: tạo nhân sự (201, hash bcrypt, mustChangePassword) và bắt lỗi đầu vào', async () => {
    victimEmail = `Victim.${stamp}@Example.com`;
    const post = (body) => call('POST', '/api/admin/staff', { token: admin, body });
    const base = { fullName: 'Nhân Sự Thử', email: victimEmail, phone: '0911 333 444', password: victimPw, role: 'staff' };

    assert.equal((await post({ ...base, password: 'abc' })).data.code, 'WEAK_PASSWORD');
    assert.equal((await post({ ...base, password: 'chuachuso' })).data.code, 'WEAK_PASSWORD');
    assert.equal((await post({ ...base, fullName: 'A' })).data.code, 'VALIDATION_ERROR');
    assert.equal((await post({ ...base, email: 'khong-hop-le' })).data.code, 'VALIDATION_ERROR');
    assert.equal((await post({ ...base, phone: '123' })).data.code, 'VALIDATION_ERROR');
    assert.equal((await post({ ...base, role: 'customer' })).data.code, 'INVALID_ROLE');
    assert.equal((await post({ ...base, role: undefined })).data.code, 'INVALID_ROLE');
    assert.equal((await post({ ...base, role: 'khong_co' })).data.code, 'ROLE_NOT_FOUND');
    const dup = await post({ ...base, email: 'admin@bakery.vn' });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'EMAIL_EXISTS');

    const r = await post(base);
    assert.equal(r.status, 201);
    victimId = r.data.id;
    created.users.push(idNum(victimId));
    assert.match(victimId, /^u\d+$/);
    assert.equal(r.data.email, victimEmail.toLowerCase());
    assert.equal(r.data.phone, '0911333444');
    assert.equal(r.data.role, 'staff');
    assert.equal(r.data.roleName, 'Nhân viên bán hàng');
    assert.equal(r.data.mustChangePassword, true);
    assert.equal(r.data.isLocked, false);
    assert.equal(r.data.permissionCount, 4);
    assert.equal(r.data.password, undefined);
    assert.equal(r.data.password_hash, undefined);

    const row = (await query('SELECT password_hash, must_change_password FROM users WHERE id = ?', [idNum(victimId)]))[0];
    assert.equal(row.must_change_password, 1);
    assert.ok(row.password_hash.startsWith('$2') && row.password_hash !== victimPw);
    assert.ok(await bcrypt.compare(victimPw, row.password_hash));

    const lg = await login(victimEmail, victimPw);
    assert.equal(lg.status, 200);
    assert.equal(lg.data.user.mustChangePassword, true);
    // chưa đổi mật khẩu -> bị chặn ở khu vực quản trị
    assert.equal((await call('GET', '/api/admin/roles', { token: lg.data.token })).data.code, 'PASSWORD_CHANGE_REQUIRED');

    const logs = await auditSince('staff.create', `AND target_id = '${victimId}'`);
    assert.equal(logs.length, 1);
    assert.ok(!JSON.stringify(logs[0].detail).includes(victimPw));
  });

  it('GET: lọc theo q (không dấu / email), role, status; không lộ khách hàng', async () => {
    const all = await call('GET', '/api/admin/staff', { token: admin });
    assert.equal(all.status, 200);
    assert.ok(all.data.every((u) => u.isStaff === true && u.role !== 'customer'));
    assert.ok(all.data.some((u) => u.id === 'u1' && u.role === 'admin' && u.permissionCount === 12));
    assert.ok(all.data.every((u) => u.password === undefined && u.password_hash === undefined));

    const byName = await call('GET', `/api/admin/staff?q=${encodeURIComponent('nhan su thu')}`, { token: admin });
    assert.deepEqual(byName.data.map((u) => u.id), [victimId]);
    const byEmail = await call('GET', `/api/admin/staff?q=${stamp}`, { token: admin });
    assert.ok(byEmail.data.some((u) => u.id === victimId));
    assert.equal((await call('GET', `/api/admin/staff?q=${encodeURIComponent('%')}`, { token: admin })).data.length, 0); // % không phải ký tự đại diện
    const byRole = await call('GET', '/api/admin/staff?role=baker', { token: admin });
    assert.ok(byRole.data.length >= 1 && byRole.data.every((u) => u.role === 'baker'));
    const locked = await call('GET', '/api/admin/staff?role=all&status=locked', { token: admin });
    assert.ok(locked.data.every((u) => u.isLocked === true) && !locked.data.some((u) => u.id === victimId));
    assert.ok((await call('GET', '/api/admin/staff?status=active', { token: admin })).data.length >= 4);
  });

  it('reset-password: mật khẩu tạm 12 ký tự hiện 1 lần, mustChangePassword, chặn tự reset / khách / không tồn tại', async () => {
    const r = await call('POST', `/api/admin/staff/${victimId}/reset-password`, { token: admin, body: {} });
    assert.equal(r.status, 200);
    const tmp = r.data.temporaryPassword;
    assert.equal(tmp.length, 12);
    assert.match(tmp, /[A-Za-z]/);
    assert.match(tmp, /\d/);
    assert.equal(r.data.user.id, victimId);
    assert.equal(r.data.user.mustChangePassword, true);
    assert.equal((await login(victimEmail, victimPw)).data.code, 'INVALID_CREDENTIALS'); // mật khẩu cũ mất hiệu lực
    assert.equal((await login(victimEmail, tmp)).status, 200);

    const again = await call('POST', `/api/admin/staff/${victimId}/reset-password`, { token: admin, body: {} });
    assert.notEqual(again.data.temporaryPassword, tmp); // mỗi lần một mật khẩu ngẫu nhiên khác

    const given = await call('POST', `/api/admin/staff/${victimId}/reset-password`, { token: admin, body: { password: 'Tam@12345x' } });
    assert.equal(given.data.temporaryPassword, 'Tam@12345x');
    assert.equal((await login(victimEmail, 'Tam@12345x')).status, 200);
    assert.equal((await call('POST', `/api/admin/staff/${victimId}/reset-password`, { token: admin, body: { password: '123' } })).data.code, 'WEAK_PASSWORD');

    assert.equal((await call('POST', '/api/admin/staff/u1/reset-password', { token: admin, body: {} })).data.code, 'CANNOT_RESET_SELF');
    assert.equal((await call('POST', '/api/admin/staff/u2/reset-password', { token: admin, body: {} })).status, 404); // u2 là khách hàng
    assert.equal((await call('POST', '/api/admin/staff/abc/reset-password', { token: admin, body: {} })).data.code, 'USER_NOT_FOUND');
    assert.equal((await call('POST', '/api/admin/staff/u999999/reset-password', { token: admin, body: {} })).status, 404);

    const logs = await auditSince('staff.password_reset', `AND target_id = '${victimId}'`);
    assert.equal(logs.length, 3);
    assert.ok(logs.every((l) => !JSON.stringify(l.detail).includes(tmp) && !JSON.stringify(l.detail).includes('Tam@12345x')));
  });

  it('PATCH role: đổi vai trò; chặn tự đổi, vai trò sai, user không tồn tại / là khách', async () => {
    const patch = (id, role, token = admin) => call('PATCH', `/api/admin/staff/${id}/role`, { token, body: { role } });
    let r = await patch(victimId, 'baker');
    assert.equal(r.status, 200);
    assert.equal(r.data.role, 'baker');
    assert.equal(r.data.roleName, 'Thợ làm bánh / Kho');
    assert.equal((await query('SELECT role FROM users WHERE id = ?', [idNum(victimId)]))[0].role, 'baker');
    const logs = await auditSince('staff.role_change', `AND target_id = '${victimId}'`);
    assert.equal(logs.length, 1);
    const detail0 = typeof logs[0].detail === 'string' ? JSON.parse(logs[0].detail) : logs[0].detail;
    assert.equal(detail0.before, 'staff');
    assert.equal(detail0.after, 'baker');

    r = await patch(victimId, 'baker'); // không đổi -> không ghi thêm audit
    assert.equal(r.status, 200);
    assert.equal((await auditSince('staff.role_change', `AND target_id = '${victimId}'`)).length, 1);

    assert.equal((await patch('u1', 'staff')).data.code, 'CANNOT_CHANGE_SELF');
    assert.equal((await patch(victimId, 'customer')).data.code, 'INVALID_ROLE');
    assert.equal((await patch(victimId, '')).data.code, 'INVALID_ROLE');
    r = await patch(victimId, 'khong_co');
    assert.equal(r.status, 404);
    assert.equal(r.data.code, 'ROLE_NOT_FOUND');
    assert.equal((await patch('u2', 'staff')).data.code, 'USER_NOT_FOUND'); // khách hàng không phải nhân sự
    assert.equal((await patch('u999999', 'staff')).status, 404);
    assert.equal((await query("SELECT role FROM users WHERE id = 1"))[0].role, 'admin');
  });

  it('không tự nâng quyền: người không phải admin chỉ được cấp quyền mà chính họ có', async () => {
    const denied = (r, perms) => { assert.equal(r.status, 403); assert.equal(r.data.details.reason, 'PERMISSION_NOT_HELD'); assert.deepEqual(r.data.details.permissions, perms); };
    const code2 = `tbm_p${stamp}`;
    created.roles.push(code2);

    denied(await call('POST', '/api/admin/roles', { token: ops, body: { code: code2, name: 'Lậu quyền', permissions: ['roles.manage', 'audit.view'] } }), ['audit.view']);
    assert.equal((await query('SELECT COUNT(*) n FROM roles WHERE code = ?', [code2]))[0].n, 0);
    denied(await call('PUT', `/api/admin/roles/${opsRole}`, { token: ops, body: { name: 'Vận hành test', permissions: ['roles.manage', 'settings.manage'] } }), ['settings.manage']);
    denied(await call('PATCH', `/api/admin/roles/${opsRole}/permissions`, { token: ops, body: { permKey: 'audit.view' } }), ['audit.view']);
    assert.deepEqual(await permsOfRole(opsRole), ['roles.manage']);

    // cấp đúng phạm vi quyền mình có thì được
    const ok = await call('POST', '/api/admin/roles', { token: ops, body: { code: code2, name: 'Con của ops', permissions: ['roles.manage'] } });
    assert.equal(ok.status, 201);
    assert.equal((await call('PUT', `/api/admin/roles/${code2}`, { token: ops, body: { name: 'Con của ops 2', permissions: ['roles.manage'] } })).status, 200);
    // admin vẫn cấp tuỳ ý
    const byAdmin = await call('PATCH', `/api/admin/roles/${code2}/permissions`, { token: admin, body: { permKey: 'audit.view' } });
    assert.equal(byAdmin.status, 200);
    // ops được gỡ quyền (không phải cấp thêm)
    assert.equal((await call('PATCH', `/api/admin/roles/${code2}/permissions`, { token: ops, body: { permKey: 'audit.view' } })).status, 200);
  });

  it('chỉ Quản trị viên được tạo / gán / tác động lên tài khoản admin (người chỉ có roles.manage bị 403)', async () => {
    const forbidden = (r) => { assert.equal(r.status, 403); assert.equal(r.data.code, 'FORBIDDEN'); assert.equal(r.data.details.reason, 'ADMIN_ONLY'); };
    const before = (await query('SELECT role, status, password_hash FROM users WHERE id = 1'))[0];

    forbidden(await call('POST', '/api/admin/staff', { token: ops, body: { fullName: 'Admin Lậu', email: `lau.${stamp}@example.com`, phone: '0911999888', password: 'Abcd1234', role: 'admin' } }));
    assert.equal((await query('SELECT COUNT(*) n FROM users WHERE email = ?', [`lau.${stamp}@example.com`]))[0].n, 0);
    forbidden(await call('PATCH', `/api/admin/staff/${victimId}/role`, { token: ops, body: { role: 'admin' } }));
    forbidden(await call('PATCH', '/api/admin/staff/u1/role', { token: ops, body: { role: 'staff' } }));
    forbidden(await call('PATCH', '/api/admin/staff/u1/toggle-lock', { token: ops }));
    forbidden(await call('POST', '/api/admin/staff/u1/reset-password', { token: ops, body: {} }));

    const after = (await query('SELECT role, status, password_hash FROM users WHERE id = 1'))[0];
    assert.deepEqual({ ...after }, { ...before }); // admin gốc không bị suy suyển
    assert.equal((await query('SELECT role FROM users WHERE id = ?', [idNum(victimId)]))[0].role, 'baker');

    // vẫn quản lý được nhân sự không phải admin
    const ok = await call('PATCH', `/api/admin/staff/${victimId}/role`, { token: ops, body: { role: 'staff' } });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.role, 'staff');
    // còn admin thì được tạo / gán admin bình thường
    assert.equal((await call('PATCH', `/api/admin/staff/${victimId}/role`, { token: admin, body: { role: 'admin' } })).status, 200);
    assert.equal((await call('PATCH', `/api/admin/staff/${victimId}/role`, { token: admin, body: { role: 'staff' } })).status, 200);
  });

  it('LAST_ADMIN: hai admin hạ nhau cùng lúc chỉ một yêu cầu thành công, luôn còn 1 admin hoạt động', async () => {
    await call('PATCH', `/api/admin/staff/${victimId}/role`, { token: admin, body: { role: 'admin' } });
    await mustChangeOff(idNum(victimId));
    const victimToken = await tokenOf(victimEmail, 'Tam@12345x');
    assert.equal((await query("SELECT COUNT(*) n FROM users WHERE role='admin' AND status='active'"))[0].n, 2);

    const [a, b] = await Promise.all([
      call('PATCH', `/api/admin/staff/${victimId}/role`, { token: admin, body: { role: 'staff' } }),
      call('PATCH', '/api/admin/staff/u1/role', { token: victimToken, body: { role: 'staff' } }),
    ]);
    assert.equal([a, b].filter((x) => x.status === 200).length, 1);
    const loser = [a, b].find((x) => x.status !== 200);
    assert.ok(['LAST_ADMIN', 'FORBIDDEN'].includes(loser.data.code), loser.data.code); // thua cuộc bị chặn ở khoá hoặc vì đã mất quyền admin
    assert.equal((await query("SELECT COUNT(*) n FROM users WHERE role='admin' AND status='active'"))[0].n, 1);
    await query("UPDATE users SET role = 'admin' WHERE id = 1"); // khôi phục dữ liệu seed
    await query("UPDATE users SET role = 'staff', must_change_password = 1 WHERE id = ?", [idNum(victimId)]);
  });

  it('PATCH toggle-lock: khoá/mở khoá, bị khoá không đăng nhập được; chặn tự khoá', async () => {
    const lock = await call('PATCH', `/api/admin/staff/${victimId}/toggle-lock`, { token: admin });
    assert.equal(lock.status, 200);
    assert.equal(lock.data.isLocked, true);
    assert.equal((await login(victimEmail, 'Tam@12345x')).data.code, 'ACCOUNT_LOCKED');
    assert.equal((await call('GET', '/api/admin/staff?status=locked', { token: admin })).data.some((u) => u.id === victimId), true);

    const unlock = await call('PATCH', `/api/admin/staff/${victimId}/toggle-lock`, { token: admin });
    assert.equal(unlock.data.isLocked, false);
    assert.equal((await login(victimEmail, 'Tam@12345x')).status, 200);

    assert.equal((await call('PATCH', '/api/admin/staff/u1/toggle-lock', { token: admin })).data.code, 'CANNOT_LOCK_SELF');
    assert.equal((await call('PATCH', '/api/admin/staff/u2/toggle-lock', { token: admin })).status, 404);
    assert.equal((await call('PATCH', '/api/admin/staff/u999999/toggle-lock', { token: admin })).status, 404);
    assert.equal((await auditSince('staff.lock', `AND target_id = '${victimId}'`)).length, 1);
    assert.equal((await auditSince('staff.unlock', `AND target_id = '${victimId}'`)).length, 1);
  });
});

describe('Nhật ký hoạt động (/api/admin/audit-logs)', () => {
  let admin;
  before(async () => { admin = await tokenOf('admin@bakery.vn', 'Admin@123'); });

  it('cần quyền audit.view', async () => {
    assert.equal((await call('GET', '/api/admin/audit-logs')).status, 401);
    const baker = await tokenOf('tho@bakery.vn', 'Staff@123');
    const r = await call('GET', '/api/admin/audit-logs', { token: baker });
    assert.equal(r.status, 403);
    assert.deepEqual(r.data.details.required, ['audit.view']);
  });

  it('phân trang, lọc theo actorId / action / ngày, kèm actors và targetLabel', async () => {
    const page1 = await call('GET', '/api/admin/audit-logs?pageSize=5&page=1', { token: admin });
    assert.equal(page1.status, 200);
    assert.equal(page1.data.items.length, 5);
    assert.equal(page1.data.pageSize, 5);
    assert.ok(page1.data.total > 5);
    assert.equal(page1.data.totalPages, Math.ceil(page1.data.total / 5));
    const times = page1.data.items.map((x) => x.createdAt);
    assert.deepEqual(times, [...times].sort().reverse()); // mới nhất trước
    const page2 = await call('GET', '/api/admin/audit-logs?pageSize=5&page=2', { token: admin });
    assert.notEqual(page2.data.items[0].id, page1.data.items[0].id);
    assert.ok(page1.data.actors.some((a) => a.id === 'u1' && a.name));
    const first = page1.data.items[0];
    for (const k of ['id', 'createdAt', 'userId', 'actorName', 'actorRole', 'action', 'targetType', 'targetId', 'targetLabel', 'detail', 'result', 'ip']) assert.ok(k in first, k);
    assert.match(first.id, /^aud_\d+$/);

    const byAction = await call('GET', '/api/admin/audit-logs?action=role.create&pageSize=100', { token: admin });
    assert.ok(byAction.data.items.length >= 1 && byAction.data.items.every((x) => x.action === 'role.create'));
    const mine = byAction.data.items.find((x) => x.targetType === 'role' && x.targetId.startsWith('tbm_') && x.userId === 'u1');
    assert.ok(mine && mine.targetLabel); // targetLabel lấy từ tên vai trò
    assert.equal(mine.actorName, 'Quản trị Tiệm Bánh Mây');

    const byActor = await call('GET', '/api/admin/audit-logs?actorId=u1&action=all&pageSize=100', { token: admin });
    assert.ok(byActor.data.items.length > 0 && byActor.data.items.every((x) => x.userId === 'u1'));
    assert.equal((await call('GET', '/api/admin/audit-logs?actorId=u999999', { token: admin })).data.total, 0);
    assert.equal((await call('GET', '/api/admin/audit-logs?actorId=abc', { token: admin })).data.total, 0);

    assert.equal((await call('GET', '/api/admin/audit-logs?dateTo=2000-01-01', { token: admin })).data.total, 0);
    const ranged = await call('GET', '/api/admin/audit-logs?dateFrom=2000-01-01&dateTo=2099-12-31', { token: admin });
    assert.equal(ranged.data.total, (await call('GET', '/api/admin/audit-logs', { token: admin })).data.total);
    assert.equal((await call('GET', '/api/admin/audit-logs?dateFrom=2026-13-45', { token: admin })).data.code, 'VALIDATION_ERROR');
    assert.equal((await call('GET', '/api/admin/audit-logs?dateTo=hom-nay', { token: admin })).status, 400);
    assert.equal((await call('GET', '/api/admin/audit-logs?pageSize=9999', { token: admin })).data.pageSize, 100);
  });

  it('không dòng nhật ký nào chứa mật khẩu / token / hash', async () => {
    const rows = await query('SELECT detail FROM audit_logs WHERE id > ?', [auditMarker]);
    assert.ok(rows.length > 0);
    for (const r of rows) assert.doesNotMatch(JSON.stringify(r.detail), /pass|token|hash|secret|\$2[aby]\$/i);
  });
});

describe('Tuỳ chọn bánh thiết kế (/api/custom-cake/options)', () => {
  it('công khai, đủ 7 nhóm từ database, hình dạng khớp FE', async () => {
    const r = await call('GET', '/api/custom-cake/options');
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.data).sort(), ['colors', 'creams', 'fillings', 'sizes', 'sponges', 'timeSlots', 'toppings']);
    assert.equal(r.data.sizes.length, 5);
    assert.deepEqual(r.data.sizes[0], { id: '16cm-1', label: '16 cm – 1 tầng (4–6 người)', price: 380000, tiers: 1, minLeadHours: 4, widthPct: 58 });
    assert.deepEqual(r.data.sponges[1], { id: 'socola', label: 'Socola Bỉ', price: 30000, color: '#5A3422' });
    assert.equal(r.data.creams[0].style, 'soft');
    assert.deepEqual(r.data.colors[0], { id: 'kem-sua', label: 'Kem trắng sữa', hex: '#FFF7E8', textDark: true });
    assert.equal(r.data.colors[0].price, undefined);
    assert.deepEqual(r.data.timeSlots[0], { id: '08-10', label: '08:00 – 10:00', startHour: 8 });
    assert.equal(r.data.timeSlots.length, 5);
    assert.equal(r.data.fillings[0].id, 'none');
    assert.ok(r.data.toppings.length >= 1 && r.data.toppings.every((t) => typeof t.price === 'number'));
  });

  it('tuỳ chọn tạm ẩn (is_active = 0) không được trả về', async () => {
    await query("UPDATE custom_cake_options SET is_active = 0 WHERE option_type = 'topping' AND option_code = 'dau-tay'");
    try {
      const r = await call('GET', '/api/custom-cake/options');
      assert.ok(!r.data.toppings.some((t) => t.id === 'dau-tay'));
    } finally {
      await query("UPDATE custom_cake_options SET is_active = 1 WHERE option_type = 'topping' AND option_code = 'dau-tay'");
    }
  });
});
