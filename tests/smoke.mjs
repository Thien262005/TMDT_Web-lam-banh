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
const sessionData = {};
globalThis.sessionStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(sessionData, k) ? sessionData[k] : null),
  setItem: (k, v) => { sessionData[k] = String(v); },
  removeItem: (k) => { delete sessionData[k]; },
  clear: () => { Object.keys(sessionData).forEach((k) => delete sessionData[k]); },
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
const invSvc = await import('../public/assets/js/services/inventory.js');
const chatSvc = await import('../public/assets/js/services/chat.js');
const rolesSvc = await import('../public/assets/js/services/roles.js');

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

// 9. Quản lý tồn kho: trừ tồn khi đặt đơn, chặn thiếu tồn (không trừ nửa chừng), hoàn tồn khi huỷ, điều chỉnh không âm, giới hạn ngày giao
await test('Tồn kho: đặt đơn đủ tồn trừ đúng và ghi nhật ký sale', async () => {
  const before = (await invSvc.listInventory()).items.find((r) => r.productId === 'p9' && r.sizeId === 'one');
  assert.ok(before && before.stock >= 5);
  const order = await ordersSvc.createOrder({
    items: [{ type: 'product', productId: 'p9', sizeId: 'one', sizeLabel: '1 cái', name: 'Croissant bơ Pháp', unitPrice: 38000, quantity: 3 }],
    subtotal: 114000, discount: 0, shippingFee: 30000, total: 144000,
    paymentMethod: 'cod', paymentStatus: 'unpaid',
    customer: { fullName: 'Khách Tồn Kho', phone: '0911223355', email: 'stock@bakery.vn' },
    shippingAddress: '10 Lê Lợi, Q1', deliveryDate: '2026-12-15', deliverySlot: '10:00 – 12:00',
  });
  const after = (await invSvc.listInventory()).items.find((r) => r.productId === 'p9' && r.sizeId === 'one');
  assert.equal(after.stock, before.stock - 3);
  const logs = await invSvc.listInventoryLogs({ productId: 'p9', reason: 'sale' });
  assert.ok(logs.items.some((l) => l.orderId === order.id && l.delta === -3 && l.stockAfter === after.stock));

  // Đổi trạng thái sang making không làm thay đổi tồn
  await ordersSvc.adminUpdateOrder(order.id, { status: 'making' });
  const afterMaking = (await invSvc.listInventory()).items.find((r) => r.productId === 'p9' && r.sizeId === 'one');
  assert.equal(afterMaking.stock, after.stock);

  // Huỷ đơn -> hoàn tồn đúng + ghi nhật ký cancel_return
  await ordersSvc.adminUpdateOrder(order.id, { status: 'cancelled', note: 'Khách đổi ý' });
  const afterCancel = (await invSvc.listInventory()).items.find((r) => r.productId === 'p9' && r.sizeId === 'one');
  assert.equal(afterCancel.stock, before.stock);
  const retLogs = await invSvc.listInventoryLogs({ productId: 'p9', reason: 'cancel_return' });
  assert.ok(retLogs.items.some((l) => l.orderId === order.id && l.delta === 3));
});

await test('Tồn kho: thiếu tồn bị chặn OUT_OF_STOCK và không trừ nửa chừng sản phẩm khác', async () => {
  const p9Before = (await invSvc.listInventory()).items.find((r) => r.productId === 'p9' && r.sizeId === 'one').stock;
  const p7Before = (await invSvc.listInventory()).items.find((r) => r.productId === 'p7' && r.sizeId === 's16').stock;
  let caught = null;
  try {
    await ordersSvc.createOrder({
      items: [
        { type: 'product', productId: 'p9', sizeId: 'one', sizeLabel: '1 cái', name: 'Croissant bơ Pháp', unitPrice: 38000, quantity: 2 },
        { type: 'product', productId: 'p7', sizeId: 's16', sizeLabel: '16 cm', name: 'Cheesecake chanh dây', unitPrice: 380000, quantity: p7Before + 5 },
      ],
      subtotal: 1000000, discount: 0, shippingFee: 0, total: 1000000,
      paymentMethod: 'cod', paymentStatus: 'unpaid',
      customer: { fullName: 'Khách Thiếu Tồn', phone: '0911223366', email: 'short@bakery.vn' },
      shippingAddress: '10 Lê Lợi, Q1', deliveryDate: '2026-12-16', deliverySlot: '10:00 – 12:00',
    });
  } catch (err) {
    caught = err;
  }
  assert.ok(caught && caught.code === 'OUT_OF_STOCK');
  assert.ok(caught.details?.shortages?.some((s) => s.productId === 'p7' && s.sizeId === 's16'));
  // Đảm bảo p9 không bị trừ nửa chừng
  const p9After = (await invSvc.listInventory()).items.find((r) => r.productId === 'p9' && r.sizeId === 'one').stock;
  assert.equal(p9After, p9Before);
});

await test('Tồn kho: khách huỷ đơn hoàn tồn, điều chỉnh không cho âm và bắt buộc có lý do', async () => {
  const before = (await invSvc.listInventory()).items.find((r) => r.productId === 'p10' && r.sizeId === 'loaf').stock;
  const ord = await ordersSvc.createOrder({
    items: [{ type: 'product', productId: 'p10', sizeId: 'loaf', sizeLabel: 'Ổ 250g', name: 'Brioche sữa tươi', unitPrice: 65000, quantity: 1 }],
    subtotal: 65000, discount: 0, shippingFee: 30000, total: 95000,
    paymentMethod: 'cod', paymentStatus: 'unpaid',
    customer: { fullName: 'Khách Huỷ', phone: '0911223377', email: 'cancel@bakery.vn' },
    shippingAddress: '12 Lê Lợi, Q1', deliveryDate: '2026-12-17', deliverySlot: '10:00 – 12:00',
  });
  await ordersSvc.cancelOrder(ord.id, 'Đổi kế hoạch');
  const after = (await invSvc.listInventory()).items.find((r) => r.productId === 'p10' && r.sizeId === 'loaf').stock;
  assert.equal(after, before);

  // Điều chỉnh thiếu lý do -> lỗi REASON_REQUIRED
  await expectError(() => invSvc.adjustStock({ productId: 'p10', sizeId: 'loaf', delta: 5, reason: '' }), 'REASON_REQUIRED');
  // Điều chỉnh vượt tồn -> lỗi NEGATIVE_STOCK
  await expectError(() => invSvc.adjustStock({ productId: 'p10', sizeId: 'loaf', delta: -(after + 1), reason: 'damaged' }), 'NEGATIVE_STOCK');
  // Nhập thêm hợp lệ -> cộng đúng và lưu vết
  const adj = await invSvc.adjustStock({ productId: 'p10', sizeId: 'loaf', delta: 4, reason: 'import', note: 'Mẻ nướng chiều' });
  assert.equal(adj.size.stock, after + 4);
});

await test('Giới hạn bánh làm theo đơn mỗi ngày: chặn ngày đã kín lịch và kiểm tra AI tồn kho', async () => {
  const s = await settingsSvc.adminGetSettings();
  s.maxCustomCakesPerDay = 2;
  s.showOutOfStock = true;
  await settingsSvc.adminSaveSettings(s);

  const testDate = '2026-12-28';
  // Đặt 2 bánh làm theo đơn vào cùng ngày -> thành công
  await ordersSvc.createOrder({
    items: [{ type: 'custom', productId: 'custom', name: 'Bánh thiết kế riêng', unitPrice: 520000, quantity: 2 }],
    subtotal: 1040000, discount: 0, shippingFee: 0, total: 1040000,
    paymentMethod: 'cod', paymentStatus: 'unpaid',
    customer: { fullName: 'Khách Đặt Lịch', phone: '0911223388', email: 'cap@bakery.vn' },
    shippingAddress: '12 Lê Lợi, Q1', deliveryDate: testDate, deliverySlot: '14:00 – 16:00',
  });
  const cap = await invSvc.getCustomCakeCountByDate(testDate);
  assert.equal(cap.isFull, true);
  assert.equal(cap.count, 2);

  // Đặt thêm 1 bánh vào ngày đã kín -> bị chặn DAILY_CAPACITY_FULL
  await expectError(() => ordersSvc.createOrder({
    items: [{ type: 'custom', productId: 'custom', name: 'Bánh thiết kế 3', unitPrice: 520000, quantity: 1 }],
    subtotal: 520000, discount: 0, shippingFee: 0, total: 520000,
    paymentMethod: 'cod', paymentStatus: 'unpaid',
    customer: { fullName: 'Khách Bị Chặn', phone: '0911223399', email: 'cap2@bakery.vn' },
    shippingAddress: '12 Lê Lợi, Q1', deliveryDate: testDate, deliverySlot: '16:00 – 18:00',
  }), 'DAILY_CAPACITY_FULL');

  // Trợ lý AI admin và khách trả lời theo tồn kho thật
  const aiAdmin = await chatSvc.askAdminAssistant('Tồn kho croissant còn bao nhiêu?');
  assert.ok(aiAdmin.reply.includes('Croissant') && aiAdmin.table?.rows?.length >= 2);
  const aiCust = await chatSvc.askCustomerAssistant('Mousse xoài còn hàng không?');
  assert.ok(aiCust.reply.toLowerCase().includes('hết hàng'));
});

// 10. Phân quyền & Vai trò (RBAC)
await test('Phân quyền RBAC: vai trò mặc định, CRUD vai trò, ma trận quyền và nhân sự', async () => {
  // Đăng nhập bằng admin để kiểm tra guard chống tự sửa/khoá chính mình
  await authSvc.login('admin@bakery.vn', 'Admin@123');
  const roles = await rolesSvc.adminListRoles();
  assert.ok(roles.length >= 4);
  assert.equal(rolesSvc.hasPermission({ role: 'baker' }, 'inventory.adjust'), true);
  assert.equal(rolesSvc.hasPermission({ role: 'staff' }, 'inventory.adjust'), false);
  assert.equal(rolesSvc.hasPermission({ role: 'baker' }, 'roles.manage'), false);
  assert.equal(rolesSvc.getDefaultAdminPath({ role: 'baker' }), '/admin/don-hang');

  // Chặn xoá vai trò hệ thống hoặc đang có nhân sự
  await expectError(() => rolesSvc.adminDeleteRole('admin'), 'SYSTEM_ROLE');
  await expectError(() => rolesSvc.adminDeleteRole('staff'), 'ROLE_IN_USE');

  // Tạo vai trò mới, bật/tắt quyền, gán cho nhân sự mới, rồi dọn sạch
  const created = await rolesSvc.adminSaveRole({
    name: 'Thu ngân',
    description: 'Kiểm soát đơn và thanh toán.',
    badge: 'badge-green',
    permissions: ['dashboard.view', 'orders.view'],
  });
  assert.equal(created.code, 'thu_ngan');

  const toggled = await rolesSvc.adminToggleRolePermission('thu_ngan', 'orders.update');
  assert.ok(toggled.permissions.includes('orders.update'));

  const newStaff = await rolesSvc.adminCreateStaff({
    fullName: 'Lê Thu Ngân',
    email: 'thungan.smoke@bakery.vn',
    phone: '0909998877',
    password: 'Staff@123',
    role: 'thu_ngan',
  });
  await expectError(() => rolesSvc.adminDeleteRole('thu_ngan'), 'ROLE_IN_USE');

  // Đổi vai trò nhân sự sang staff rồi xoá vai trò thu_ngan
  await rolesSvc.adminAssignUserRole(newStaff.id, 'staff');
  await rolesSvc.adminDeleteRole('thu_ngan');

  // Chặn tự khoá hoặc tự đổi vai trò chính mình (u1)
  await expectError(() => rolesSvc.adminAssignUserRole('u1', 'manager'), 'CANNOT_CHANGE_SELF');
  await expectError(() => rolesSvc.adminToggleStaffLock('u1'), 'CANNOT_LOCK_SELF');
});

// 11. Giả lập F5 (nạp lại module với cùng localStorage)
await test('Dữ liệu tồn kho và cài đặt lưu bền trong localStorage sau khi nạp lại (F5)', async () => {
  const reloadedSettings = await import('../public/assets/js/services/settings.js?reload=1');
  const reloadedInv = await import('../public/assets/js/services/inventory.js?reload=1');
  const pub = await reloadedSettings.getPublicSettings();
  assert.equal(pub.shipping.baseFee, 35000);
  assert.equal(pub.maxCustomCakesPerDay, 2);
  const p10 = (await reloadedInv.listInventory()).items.find((r) => r.productId === 'p10' && r.sizeId === 'loaf');
  assert.equal(p10.stock, 7); // 3 ban đầu + 4 nhập thêm
});

console.log(`\nKết quả: ${passed} PASS, ${failed} FAIL`);
if (failed > 0) process.exit(1);

