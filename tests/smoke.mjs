// tests/smoke.mjs – kiểm thử tự động các hàm trong services/ (chạy: node tests/smoke.mjs)
// Chỉ dùng module có sẵn của Node, tự giả lập localStorage và CustomEvent.
import assert from 'node:assert/strict';

// Giả lập môi trường trình duyệt tối thiểu
const storageData = {};
globalThis.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(storageData, k) ? storageData[k] : null),
  setItem: (k, v) => { storageData[k] = String(v); },
  removeItem: (k) => { delete storageData[k]; },
  clear: () => { Object.keys(storageData).forEach((k) => delete storageData[k]); },
};
globalThis.window = { dispatchEvent() {} };
globalThis.CustomEvent = class CustomEvent { constructor(type) { this.type = type; } };

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('PASS:', name);
  } catch (err) {
    failed++;
    console.error('FAIL:', name, '->', err.message);
  }
}

async function expectError(fn, expectedCode) {
  let caught = null;
  try {
    await fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, `Mong đợi lỗi ${expectedCode} nhưng không có lỗi`);
  assert.equal(caught.code, expectedCode, `Mã lỗi thực tế ${caught.code} != ${expectedCode}`);
}

const productsSvc = await import('../public/assets/js/services/products.js');
const cartSvc = await import('../public/assets/js/services/cart.js');
const couponsSvc = await import('../public/assets/js/services/coupons.js');
const ordersSvc = await import('../public/assets/js/services/orders.js');
const customersSvc = await import('../public/assets/js/services/customers.js');
const authSvc = await import('../public/assets/js/services/auth.js');
const settingsSvc = await import('../public/assets/js/services/settings.js');

// 1. CRUD sản phẩm + tìm kiếm + lọc + phân trang
let tempProductId = '';
await test('CRUD sản phẩm: thêm, sửa, bật/tắt, tìm, lọc, phân trang', async () => {
  const created = await productsSvc.adminSaveProduct({
    name: 'Bánh Matcha Kem Phô Mai',
    categorySlug: 'banh-lanh',
    flavor: 'vani',
    price: 395000,
    shortDescription: 'Cốt trà xanh Nhật béo nhẹ.',
  });
  tempProductId = created.id;
  assert.equal(created.slug, 'banh-matcha-kem-pho-mai');

  const edited = await productsSvc.adminSaveProduct({
    id: created.id,
    name: 'Bánh Matcha Đã Sửa',
    slug: created.slug,
    categorySlug: 'banh-lanh',
    flavor: 'vani',
    price: 410000,
    shortDescription: 'Mô tả mới.',
  });
  assert.equal(edited.name, 'Bánh Matcha Đã Sửa');
  assert.equal(edited.price, 410000);

  const search = await productsSvc.adminListProducts({ q: 'matcha', category: 'banh-lanh', page: 1, pageSize: 5 });
  assert.equal(search.total, 1);

  const toggled = await productsSvc.adminToggleProduct(created.id);
  assert.equal(toggled.isActive, false);
  const hidden = await productsSvc.adminListProducts({ status: 'hidden' });
  assert.ok(hidden.items.some((p) => p.id === created.id));
  await productsSvc.adminToggleProduct(created.id); // bật lại

  const page2 = await productsSvc.adminListProducts({ page: 2, pageSize: 8 });
  assert.ok(page2.items.length > 0 && page2.totalPages >= 2);
});

// 2. Ràng buộc sản phẩm
await test('Ràng buộc sản phẩm: tên rỗng, giá âm, slug trùng, danh mục sai', async () => {
  await expectError(() => productsSvc.adminSaveProduct({ name: '   ', categorySlug: 'banh-lanh', price: 100000 }), 'INVALID_NAME');
  await expectError(() => productsSvc.adminSaveProduct({ name: 'Bánh giá âm', categorySlug: 'banh-lanh', price: -5000 }), 'INVALID_PRICE');
  await expectError(() => productsSvc.adminSaveProduct({ name: 'Trùng slug', slug: 'banh-kem-dau-tay-tuoi', categorySlug: 'banh-sinh-nhat', price: 200000 }), 'DUPLICATE_SLUG');
  await expectError(() => productsSvc.adminSaveProduct({ name: 'Sai danh mục', categorySlug: 'khong-ton-tai', price: 200000 }), 'INVALID_CATEGORY');
});

// 3. Xoá sản phẩm chưa có trong đơn vs đã có trong đơn
await test('Xoá sản phẩm: xoá hẳn khi chưa có đơn, ẩn khi đã có đơn', async () => {
  const resUnused = await productsSvc.adminDeleteProduct(tempProductId);
  assert.equal(resUnused.hiddenInstead, false);

  const resUsed = await productsSvc.adminDeleteProduct('p1');
  assert.equal(resUsed.hiddenInstead, true);
  // Bật lại p1 để các test sau dùng
  await productsSvc.adminToggleProduct('p1');
});

// 4. CRUD danh mục & chặn xoá khi còn sản phẩm
await test('CRUD danh mục và chặn xoá danh mục đang có sản phẩm', async () => {
  await expectError(() => productsSvc.adminDeleteCategory('c1'), 'CATEGORY_IN_USE');
  const cat = await productsSvc.adminSaveCategory({ name: 'Bánh Chay', description: 'Bánh không trứng sữa.' });
  assert.equal(cat.slug, 'banh-chay');
  const edited = await productsSvc.adminSaveCategory({ id: cat.id, name: 'Bánh Thuần Chay', slug: 'banh-thuan-chay', description: 'Cập nhật.' });
  assert.equal(edited.slug, 'banh-thuan-chay');
  await productsSvc.adminDeleteCategory(cat.id);
});

// 5. Giỏ hàng + đồng bộ khi admin sửa giá + áp mã giảm giá
await test('Giỏ hàng, đồng bộ giá sau khi admin sửa và áp mã giảm giá', async () => {
  cartSvc.clearCart();
  cartSvc.addToCart({ key: 'p2__s16', productId: 'p2', slug: 'banh-kem-socola-ganache', name: 'Cũ', sizeLabel: '16 cm (4–6 người)', unitPrice: 100000, quantity: 2 });
  const synced = cartSvc.getCartItems();
  assert.equal(synced[0].unitPrice, 460000); // tự đồng bộ giá từ db
  const cp = await couponsSvc.validateCoupon('CHAOBAN10', 920000);
  const totals = cartSvc.calculateCartTotals(synced, cp);
  assert.equal(totals.discount, 60000);
  await expectError(() => couponsSvc.validateCoupon('HETHAN', 500000), 'COUPON_EXPIRED');
});

// 6. Đơn hàng: tạo đơn, lọc, cập nhật trạng thái
await test('Đơn hàng: tạo đơn, lọc trạng thái và cập nhật timeline', async () => {
  const order = await ordersSvc.createOrder({
    items: [{ productId: 'p2', name: 'Bánh socola', unitPrice: 460000, quantity: 1 }],
    subtotal: 460000, discount: 0, shippingFee: 30000, total: 490000,
    paymentMethod: 'vietqr', paymentStatus: 'paid',
    customer: { fullName: 'Khách Smoke', phone: '0911223344', email: 'smoke@bakery.vn' },
    shippingAddress: '10 Lê Lợi, Q1', deliveryDate: '2026-12-10', deliverySlot: '10:00 – 12:00',
  });
  const upd = await ordersSvc.adminUpdateOrder(order.id, { status: 'making', paymentStatus: 'paid', note: 'Đang làm' });
  assert.equal(upd.status, 'making');
  assert.ok(upd.timeline.some((t) => t.status === 'making'));
  const filtered = await ordersSvc.adminListOrders({ status: 'making' });
  assert.ok(filtered.items.some((o) => o.id === order.id));
});

// 7. Khách hàng: khoá/mở và chặn đăng nhập khi bị khoá
await test('Khách hàng: khoá/mở tài khoản và kiểm tra chặn đăng nhập', async () => {
  const locked = await customersSvc.adminToggleCustomerLock('u2');
  assert.equal(locked.isLocked, true);
  await expectError(() => authSvc.login('khach@bakery.vn', 'Khach@123'), 'ACCOUNT_LOCKED');
  const unlocked = await customersSvc.adminToggleCustomerLock('u2');
  assert.equal(unlocked.isLocked, false);
  const user = await authSvc.login('khach@bakery.vn', 'Khach@123');
  assert.equal(user.role, 'customer');
});

// 8. Mã giảm giá & Cài đặt cửa hàng
await test('CRUD mã giảm giá và lưu cài đặt', async () => {
  const cp = await couponsSvc.adminSaveCoupon({
    code: 'SMOKE15', description: 'Giảm 15%', type: 'percent', value: 15,
    minOrder: 100000, startsAt: '2026-01-01', expiresAt: '2027-12-31',
  });
  await expectError(() => couponsSvc.adminSaveCoupon({
    code: 'SMOKE15', description: 'Trùng', type: 'fixed', value: 10000,
    minOrder: 0, startsAt: '2026-01-01', expiresAt: '2027-12-31',
  }), 'DUPLICATE_COUPON');
  await couponsSvc.adminDeleteCoupon(cp.id);

  const cur = await settingsSvc.adminGetSettings();
  cur.shipping.baseFee = 35000;
  await settingsSvc.adminSaveSettings(cur);
  assert.equal((await settingsSvc.getPublicSettings()).shipping.baseFee, 35000);
});

// 9. Giả lập F5 (nạp lại module với cùng localStorage)
await test('Dữ liệu lưu bền trong localStorage sau khi nạp lại (F5)', async () => {
  const reloadedSettings = await import('../public/assets/js/services/settings.js?reload=1');
  const pub = await reloadedSettings.getPublicSettings();
  assert.equal(pub.shipping.baseFee, 35000);
});

console.log(`\nKết quả: ${passed} PASS, ${failed} FAIL`);
if (failed > 0) process.exit(1);

