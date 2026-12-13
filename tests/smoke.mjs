// tests/smoke.mjs – kiểm thử tự động các hàm trong services/ ở chế độ mock (chạy: node tests/smoke.mjs)
// Chỉ dùng module có sẵn của Node, tự giả lập localStorage và CustomEvent.
import assert from 'node:assert/strict';

// Bật tường minh chế độ mock (vì USE_MOCK mặc định là false để nối API thật)
globalThis.__TBM_USE_MOCK__ = true;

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
  assert.equal(caught.code, expectedCode, `Mã lỗi thực tế ${caught.code} != ${expectedCode} (${caught.message})`);
}

const productsSvc = await import('../public/assets/js/services/products.js');
const cartSvc = await import('../public/assets/js/services/cart.js');
const couponsSvc = await import('../public/assets/js/services/coupons.js');
const ordersSvc = await import('../public/assets/js/services/orders.js');
const customersSvc = await import('../public/assets/js/services/customers.js');
const authSvc = await import('../public/assets/js/services/auth.js');
const settingsSvc = await import('../public/assets/js/services/settings.js');
const invSvc = await import('../public/assets/js/services/inventory.js');
const statsSvc = await import('../public/assets/js/services/stats.js');
const chatSvc = await import('../public/assets/js/services/chat.js');
const rolesSvc = await import('../public/assets/js/services/roles.js');
const auditSvc = await import('../public/assets/js/services/audit.js');

// 0. Khi chưa đăng nhập, mọi service quản trị đều phải từ chối 401 UNAUTHORIZED
await test('Chặn truy cập service quản trị khi chưa đăng nhập (401 UNAUTHORIZED)', async () => {
  await authSvc.logout();
  await expectError(() => statsSvc.getDashboardStats(), 'UNAUTHORIZED');
  await expectError(() => productsSvc.adminListProducts(), 'UNAUTHORIZED');
  await expectError(() => invSvc.listInventory(), 'UNAUTHORIZED');
  await expectError(() => ordersSvc.adminListOrders(), 'UNAUTHORIZED');
  await expectError(() => customersSvc.adminListCustomers(), 'UNAUTHORIZED');
  await expectError(() => couponsSvc.adminListCoupons(), 'UNAUTHORIZED');
  await expectError(() => settingsSvc.adminGetSettings(), 'UNAUTHORIZED');
  await expectError(() => rolesSvc.adminListRoles(), 'UNAUTHORIZED');
  await expectError(() => auditSvc.adminListAuditLogs(), 'UNAUTHORIZED');
  await expectError(() => chatSvc.askAdminAssistant('Doanh thu'), 'UNAUTHORIZED');
});

// Đăng nhập tài khoản Quản trị viên cho nhóm kiểm thử chức năng cốt lõi
await authSvc.login('admin@bakery.vn', 'Admin@123');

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
  await productsSvc.adminToggleProduct('p1'); // bật lại p1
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
  assert.equal(synced[0].unitPrice, 460000);
  const cp = await couponsSvc.validateCoupon('CHAOBAN10', 920000);
  const totals = cartSvc.calculateCartTotals(synced, cp);
  assert.equal(totals.discount, 60000);
  await expectError(() => couponsSvc.validateCoupon('HETHAN', 500000), 'COUPON_EXPIRED');

  // Chọn từng sản phẩm muốn mua trong giỏ hàng
  cartSvc.addToCart({ key: 'p9__one', productId: 'p9', slug: 'croissant-bo-phap', name: 'Croissant', sizeId: 'one', sizeLabel: '1 cái', unitPrice: 38000, quantity: 2 });
  assert.equal(cartSvc.getSelectedCartItems().length, 2);
  cartSvc.setCartItemSelected('p2__s16', false);
  const selectedOnly = cartSvc.getSelectedCartItems();
  assert.equal(selectedOnly.length, 1);
  assert.equal(selectedOnly[0].key, 'p9__one');
  assert.equal(cartSvc.calculateCartTotals(selectedOnly, null).subtotal, 76000);
  cartSvc.removeCartItemsByKeys(selectedOnly.map((i) => i.key));
  const remaining = cartSvc.getCartItems();
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].key, 'p2__s16');
  assert.equal(cartSvc.isCartItemSelected(remaining[0]), false);
  cartSvc.setAllCartItemsSelected(true);
  assert.equal(cartSvc.getSelectedCartItems().length, 1);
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
  // Đăng nhập lại admin cho các kiểm thử kế tiếp
  await authSvc.login('admin@bakery.vn', 'Admin@123');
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

// 9. Quản lý tồn kho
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

  await ordersSvc.adminUpdateOrder(order.id, { status: 'making' });
  const afterMaking = (await invSvc.listInventory()).items.find((r) => r.productId === 'p9' && r.sizeId === 'one');
  assert.equal(afterMaking.stock, after.stock);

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

  await expectError(() => invSvc.adjustStock({ productId: 'p10', sizeId: 'loaf', delta: 5, reason: '' }), 'REASON_REQUIRED');
  await expectError(() => invSvc.adjustStock({ productId: 'p10', sizeId: 'loaf', delta: -(after + 1), reason: 'damaged' }), 'NEGATIVE_STOCK');
  const adj = await invSvc.adjustStock({ productId: 'p10', sizeId: 'loaf', delta: 4, reason: 'import', note: 'Mẻ nướng chiều' });
  assert.equal(adj.size.stock, after + 4);
});

await test('Giới hạn bánh làm theo đơn mỗi ngày: chặn ngày đã kín lịch và kiểm tra AI tồn kho', async () => {
  const s = await settingsSvc.adminGetSettings();
  s.maxCustomCakesPerDay = 2;
  s.showOutOfStock = true;
  await settingsSvc.adminSaveSettings(s);

  const testDate = '2026-12-28';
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

  await expectError(() => ordersSvc.createOrder({
    items: [{ type: 'custom', productId: 'custom', name: 'Bánh thiết kế 3', unitPrice: 520000, quantity: 1 }],
    subtotal: 520000, discount: 0, shippingFee: 0, total: 520000,
    paymentMethod: 'cod', paymentStatus: 'unpaid',
    customer: { fullName: 'Khách Bị Chặn', phone: '0911223399', email: 'cap2@bakery.vn' },
    shippingAddress: '12 Lê Lợi, Q1', deliveryDate: testDate, deliverySlot: '16:00 – 18:00',
  }), 'DAILY_CAPACITY_FULL');

  const aiAdmin = await chatSvc.askAdminAssistant('Tồn kho croissant còn bao nhiêu?');
  assert.ok(aiAdmin.reply.includes('Croissant') && aiAdmin.table?.rows?.length >= 2);
  const aiCust = await chatSvc.askCustomerAssistant('Mousse xoài còn hàng không?');
  assert.ok(aiCust.reply.toLowerCase().includes('hết hàng'));
});

// 10. Ràng buộc phụ thuộc quyền + CRUD vai trò + bảo vệ chính mình & Admin cuối cùng
await test('RBAC phụ thuộc quyền: từ chối tổ hợp sai, tự thêm cha / tự bỏ con, chống tự khoá & Admin cuối cùng', async () => {
  await authSvc.login('admin@bakery.vn', 'Admin@123');
  const roles = await rolesSvc.adminListRoles();
  assert.ok(roles.length >= 4);

  // Từ chối tổ hợp quyền sai (thiếu quyền cha)
  await expectError(() => rolesSvc.adminSaveRole({
    name: 'Vai trò lỗi 1', permissions: ['orders.update'],
  }), 'INVALID_PERMISSION_DEPENDENCY');
  await expectError(() => rolesSvc.adminSaveRole({
    name: 'Vai trò lỗi 2', permissions: ['inventory.adjust'],
  }), 'INVALID_PERMISSION_DEPENDENCY');
  await expectError(() => rolesSvc.adminSaveRole({
    name: 'Vai trò lỗi 3', permissions: ['customers.manage'],
  }), 'INVALID_PERMISSION_DEPENDENCY');
  await expectError(() => rolesSvc.adminSaveRole({
    name: 'Vai trò lỗi 4', permissions: ['ai.use'],
  }), 'INVALID_PERMISSION_DEPENDENCY');

  // Chặn xoá vai trò hệ thống hoặc đang có nhân sự
  await expectError(() => rolesSvc.adminDeleteRole('admin'), 'SYSTEM_ROLE');
  await expectError(() => rolesSvc.adminDeleteRole('staff'), 'ROLE_IN_USE');

  // Tạo vai trò hợp lệ, tick quyền con tự thêm cha, bỏ cha tự bỏ con
  const created = await rolesSvc.adminSaveRole({
    name: 'Thu ngân',
    description: 'Kiểm soát đơn và thanh toán.',
    badge: 'badge-green',
    permissions: ['dashboard.view'],
  });
  assert.equal(created.code, 'thu_ngan');

  const resAddChild = await rolesSvc.adminToggleRolePermission('thu_ngan', 'orders.update');
  assert.ok(resAddChild.role.permissions.includes('orders.update'));
  assert.ok(resAddChild.role.permissions.includes('orders.view'));
  assert.deepEqual(resAddChild.addedParents, ['orders.view']);

  const resRemoveParent = await rolesSvc.adminToggleRolePermission('thu_ngan', 'orders.view');
  assert.ok(!resRemoveParent.role.permissions.includes('orders.view'));
  assert.ok(!resRemoveParent.role.permissions.includes('orders.update'));
  assert.ok(resRemoveParent.removedChildren.includes('orders.update'));

  await rolesSvc.adminDeleteRole('thu_ngan');

  // Chặn tự khoá / tự đổi vai trò chính mình (u1)
  await expectError(() => rolesSvc.adminAssignUserRole('u1', 'manager'), 'CANNOT_CHANGE_SELF');
  await expectError(() => rolesSvc.adminToggleStaffLock('u1'), 'CANNOT_LOCK_SELF');

  // Chặn hạ quyền hoặc khoá Quản trị viên hoạt động cuối cùng (thực hiện bởi 1 tài khoản có roles.manage khác u1)
  const hrRole = await rolesSvc.adminSaveRole({
    name: 'Phụ trách phân quyền',
    permissions: ['roles.manage'],
  });
  const hrPass = rolesSvc.generateTemporaryPassword(12);
  const hrUser = await rolesSvc.adminCreateStaff({
    fullName: 'Trần Nhân Sự',
    email: 'hr.smoke@bakery.vn',
    phone: '0909887766',
    password: hrPass,
    role: hrRole.code,
  });
  await authSvc.login('hr.smoke@bakery.vn', hrPass);
  await expectError(() => rolesSvc.adminAssignUserRole('u1', 'manager'), 'LAST_ADMIN');
  await expectError(() => rolesSvc.adminToggleStaffLock('u1'), 'LAST_ADMIN');

  // Dọn sạch tài khoản & vai trò phụ
  await authSvc.login('admin@bakery.vn', 'Admin@123');
  await rolesSvc.adminAssignUserRole(hrUser.id, 'staff');
  await rolesSvc.adminToggleStaffLock(hrUser.id);
  await rolesSvc.adminDeleteRole(hrRole.code);
});

// 11. Ma trận kiểm tra thực thi quyền cho đủ 5 vai trò (admin, manager, staff, baker, customer)
await test('Ma trận thực thi quyền 5 vai trò: sidebar, route guard, service FORBIDDEN đúng chuẩn', async () => {
  const matrix = [
    {
      email: 'admin@bakery.vn', pass: 'Admin@123', role: 'admin', isStaff: true,
      nav: ['/admin', '/admin/san-pham', '/admin/kho-hang', '/admin/danh-muc', '/admin/don-hang', '/admin/khach-hang', '/admin/ma-giam-gia', '/admin/banner', '/admin/cai-dat', '/admin/phan-quyen', '/admin/nhat-ky', '/admin/tro-ly-ai'],
      allow: { dash: true, prodList: true, prodEdit: true, invList: true, invAdj: true, ordList: true, ordUpd: true, cust: true, mkt: true, set: true, roles: true, audit: true, ai: true },
    },
    {
      email: 'quanly@bakery.vn', pass: 'Staff@123', role: 'manager', isStaff: true,
      nav: ['/admin', '/admin/san-pham', '/admin/kho-hang', '/admin/danh-muc', '/admin/don-hang', '/admin/khach-hang', '/admin/ma-giam-gia', '/admin/banner', '/admin/tro-ly-ai'],
      allow: { dash: true, prodList: true, prodEdit: true, invList: true, invAdj: true, ordList: true, ordUpd: true, cust: true, mkt: true, set: false, roles: false, audit: false, ai: true },
    },
    {
      email: 'nhanvien@bakery.vn', pass: 'Staff@123', role: 'staff', isStaff: true,
      nav: ['/admin', '/admin/kho-hang', '/admin/don-hang'],
      allow: { dash: true, prodList: true, prodEdit: false, invList: true, invAdj: false, ordList: true, ordUpd: true, cust: false, mkt: false, set: false, roles: false, audit: false, ai: false },
    },
    {
      email: 'tho@bakery.vn', pass: 'Staff@123', role: 'baker', isStaff: true,
      nav: ['/admin/kho-hang', '/admin/don-hang'],
      allow: { dash: false, prodList: true, prodEdit: false, invList: true, invAdj: true, ordList: true, ordUpd: true, cust: false, mkt: false, set: false, roles: false, audit: false, ai: false },
    },
    {
      email: 'khach@bakery.vn', pass: 'Khach@123', role: 'customer', isStaff: false,
      nav: [],
      allow: { dash: false, prodList: false, prodEdit: false, invList: false, invAdj: false, ordList: false, ordUpd: false, cust: false, mkt: false, set: false, roles: false, audit: false, ai: false },
    },
  ];

  async function checkService(shouldAllow, fn, label) {
    if (shouldAllow) {
      await fn();
    } else {
      await expectError(fn, 'FORBIDDEN');
    }
  }

  for (const row of matrix) {
    const u = await authSvc.login(row.email, row.pass);
    assert.equal(u.role, row.role);
    assert.equal(Boolean(u.mustChangePassword), false, `Tài khoản demo ${row.email} phải có mustChangePassword=false`);
    assert.equal(rolesSvc.isStaffRole(u.role), row.isStaff, `isStaffRole sai cho ${row.role}`);

    // Kiểm tra mục sidebar hiển thị đúng ma trận
    const navHrefs = rolesSvc.getVisibleAdminNav(u).map((n) => n.href);
    assert.deepEqual(navHrefs, row.nav, `Sidebar sai cho vai trò ${row.role}`);

    // Kiểm tra route guard cho từng trang admin
    for (const item of rolesSvc.ADMIN_NAV) {
      const expectedAccess = row.nav.includes(item.href);
      assert.equal(rolesSvc.canAccessAdminPath(u, item.href), expectedAccess, `Route guard ${item.href} sai cho ${row.role}`);
    }

    // Kiểm tra thực thi quyền ở tầng services
    await checkService(row.allow.dash, () => statsSvc.getDashboardStats(), `${row.role}:dash`);
    await checkService(row.allow.prodList, () => productsSvc.adminListProducts({ pageSize: 2 }), `${row.role}:prodList`);
    await checkService(row.allow.prodEdit, () => productsSvc.adminToggleProduct('p1').then(() => productsSvc.adminToggleProduct('p1')), `${row.role}:prodEdit`);
    await checkService(row.allow.invList, () => invSvc.listInventory(), `${row.role}:invList`);
    await checkService(row.allow.invAdj, async () => {
      await invSvc.adjustStock({ productId: 'p9', sizeId: 'one', delta: 1, reason: 'audit', note: 'smoke' });
      await invSvc.adjustStock({ productId: 'p9', sizeId: 'one', delta: -1, reason: 'audit', note: 'smoke revert' });
    }, `${row.role}:invAdj`);
    await checkService(row.allow.ordList, () => ordersSvc.adminListOrders({ pageSize: 2 }), `${row.role}:ordList`);
    await checkService(row.allow.ordUpd, () => ordersSvc.adminUpdateOrder('DH260004', { note: 'smoke check' }), `${row.role}:ordUpd`);
    await checkService(row.allow.cust, () => customersSvc.adminListCustomers(), `${row.role}:cust`);
    await checkService(row.allow.mkt, () => couponsSvc.adminListCoupons(), `${row.role}:mkt`);
    await checkService(row.allow.set, () => settingsSvc.adminGetSettings(), `${row.role}:set`);
    await checkService(row.allow.roles, () => rolesSvc.adminListRoles(), `${row.role}:roles`);
    await checkService(row.allow.audit, () => auditSvc.adminListAuditLogs({ pageSize: 2 }), `${row.role}:audit`);
    await checkService(row.allow.ai, () => chatSvc.askAdminAssistant('Tổng quan doanh thu'), `${row.role}:ai`);
  }
});

// 12. Trợ lý AI admin không lộ dữ liệu khi thiếu quyền theo chủ đề
await test('Trợ lý AI admin: chỉ trả lời chủ đề được cấp quyền, tuyệt đối không lộ số liệu khi thiếu quyền', async () => {
  await authSvc.login('admin@bakery.vn', 'Admin@123');
  const limitedRole = await rolesSvc.adminSaveRole({
    name: 'Phân tích tổng quan',
    permissions: ['dashboard.view', 'ai.use'],
  });
  const pass = rolesSvc.generateTemporaryPassword(12);
  const limitedUser = await rolesSvc.adminCreateStaff({
    fullName: 'Nguyễn Phân Tích',
    email: 'analyst.smoke@bakery.vn',
    phone: '0901122334',
    password: pass,
    role: limitedRole.code,
  });

  await authSvc.login('analyst.smoke@bakery.vn', pass);

  // Chủ đề doanh thu (có dashboard.view) -> được trả lời
  const rev = await chatSvc.askAdminAssistant('Doanh thu tháng này bao nhiêu?');
  assert.ok(!rev.denied && rev.reply.includes('doanh thu'));

  // Chủ đề tồn kho (thiếu inventory.view) -> từ chối, không lộ tên bánh/số lượng
  const invAns = await chatSvc.askAdminAssistant('Tồn kho croissant sắp hết hàng thế nào?');
  assert.equal(invAns.denied, true);
  assert.ok(invAns.reply.includes('chưa có quyền'));
  assert.ok(!invAns.reply.includes('Croissant') && !invAns.table);

  // Chủ đề đơn hàng (thiếu orders.view) -> từ chối
  const ordAns = await chatSvc.askAdminAssistant('Có bao nhiêu đơn hàng chờ xác nhận?');
  assert.equal(ordAns.denied, true);
  assert.ok(ordAns.reply.includes('chưa có quyền'));

  // Chủ đề khách hàng (thiếu customers.manage) -> từ chối
  const custAns = await chatSvc.askAdminAssistant('Khách hàng VIP chi tiêu nhiều nhất?');
  assert.equal(custAns.denied, true);
  assert.ok(custAns.reply.includes('chưa có quyền'));

  // Chủ đề mã giảm giá (thiếu marketing.manage) -> từ chối
  const cpAns = await chatSvc.askAdminAssistant('Thống kê mã giảm giá khuyến mãi');
  assert.equal(cpAns.denied, true);
  assert.ok(cpAns.reply.includes('chưa có quyền') && !cpAns.reply.includes('CHAOBAN10'));

  // Dọn sạch
  await authSvc.login('admin@bakery.vn', 'Admin@123');
  await rolesSvc.adminAssignUserRole(limitedUser.id, 'staff');
  await rolesSvc.adminToggleStaffLock(limitedUser.id);
  await rolesSvc.adminDeleteRole(limitedRole.code);
});

// 13. Mật khẩu tạm an toàn & cờ mustChangePassword
await test('Mật khẩu tạm an toàn: validate độ mạnh, sinh 12 ký tự, bắt đổi lần đầu và đặt lại mật khẩu', async () => {
  await authSvc.login('admin@bakery.vn', 'Admin@123');

  // Kiểm tra sinh mật khẩu ngẫu nhiên 12 ký tự đủ 4 nhóm ký tự
  const gen = rolesSvc.generateTemporaryPassword(12);
  assert.equal(gen.length, 12);
  assert.ok(/[A-Z]/.test(gen) && /[a-z]/.test(gen) && /\d/.test(gen) && /[^A-Za-z0-9]/.test(gen));

  // Chặn mật khẩu yếu khi tạo nhân sự
  await expectError(() => rolesSvc.adminCreateStaff({
    fullName: 'Test Yếu', email: 'weak1@bakery.vn', phone: '0900000001', password: 'abc123', role: 'staff',
  }), 'WEAK_PASSWORD');
  await expectError(() => rolesSvc.adminCreateStaff({
    fullName: 'Test Yếu 2', email: 'weak2@bakery.vn', phone: '0900000002', password: 'onlyletters', role: 'staff',
  }), 'WEAK_PASSWORD');

  // Tạo nhân sự hợp lệ -> mustChangePassword = true
  const staff = await rolesSvc.adminCreateStaff({
    fullName: 'Nhân Viên Mới',
    email: 'newstaff.smoke@bakery.vn',
    phone: '0908112233',
    password: gen,
    role: 'staff',
  });
  assert.equal(staff.mustChangePassword, true);

  // Đăng nhập lần đầu -> mustChangePassword = true
  const loggedIn = await authSvc.login('newstaff.smoke@bakery.vn', gen);
  assert.equal(loggedIn.mustChangePassword, true);

  // Đổi sang mật khẩu yếu bị chặn
  await expectError(() => authSvc.changePassword({ currentPassword: gen, newPassword: '12345678' }), 'WEAK_PASSWORD');

  // Đổi sang mật khẩu mạnh thành công -> mustChangePassword = false
  const newPass = 'MatKhauMoi@2026';
  const changed = await authSvc.changePassword({ currentPassword: gen, newPassword: newPass });
  assert.equal(changed.user.mustChangePassword, false);

  const relogin = await authSvc.login('newstaff.smoke@bakery.vn', newPass);
  assert.equal(relogin.mustChangePassword, false);

  // Admin đặt lại mật khẩu tạm -> mustChangePassword quay lại true
  await authSvc.login('admin@bakery.vn', 'Admin@123');
  const resetRes = await rolesSvc.adminResetStaffPassword(staff.id);
  assert.equal(resetRes.user.mustChangePassword, true);
  assert.equal(resetRes.temporaryPassword.length, 12);

  const afterReset = await authSvc.login('newstaff.smoke@bakery.vn', resetRes.temporaryPassword);
  assert.equal(afterReset.mustChangePassword, true);
});

// 14. Nhật ký hoạt động (audit_logs): ghi đủ sự kiện nhạy cảm, lọc/phân trang, không lộ mật khẩu
await test('Nhật ký hoạt động: ghi log nhạy cảm (kể cả đăng nhập lỗi), lọc/phân trang và không ghi mật khẩu', async () => {
  // Gây 1 lần đăng nhập thất bại của nhân sự để kiểm tra log auth.login_failed
  await expectError(() => authSvc.login('quanly@bakery.vn', 'SaiMatKhau999!'), 'INVALID_CREDENTIALS');

  await authSvc.login('admin@bakery.vn', 'Admin@123');
  const res = await auditSvc.adminListAuditLogs({ page: 1, pageSize: 200 });
  const actions = new Set(res.items.map((l) => l.action));

  for (const expectedAction of [
    'auth.login_success',
    'auth.login_failed',
    'role.create',
    'role.permission_toggle',
    'role.delete',
    'staff.create',
    'staff.role_change',
    'staff.password_reset',
    'staff.lock',
    'order.status_change',
    'order.cancel',
    'inventory.adjust',
    'settings.update',
    'product.delete',
    'category.delete',
  ]) {
    assert.ok(actions.has(expectedAction), `Thiếu nhật ký cho hành động ${expectedAction}`);
  }

  // Kiểm tra tuyệt đối không lưu mật khẩu hay chuỗi nhạy cảm nào trong nhật ký
  const serialized = JSON.stringify(res.items);
  for (const secret of ['Admin@123', 'SaiMatKhau999!', 'MatKhauMoi@2026', 'Manager@123']) {
    assert.ok(!serialized.includes(secret), `CẢNH BÁO BẢO MẬT: mật khẩu "${secret}" bị lộ trong nhật ký!`);
  }

  // Kiểm tra lọc theo hành động & phân trang
  const onlyFailed = await auditSvc.adminListAuditLogs({ action: 'auth.login_failed', page: 1, pageSize: 5 });
  assert.ok(onlyFailed.total >= 1 && onlyFailed.items.every((l) => l.action === 'auth.login_failed' && l.result === 'failed'));

  // Kiểm tra vai trò không có quyền audit.view bị chặn 403
  await authSvc.login('quanly@bakery.vn', 'Staff@123');
  await expectError(() => auditSvc.adminListAuditLogs(), 'FORBIDDEN');
});

// 15. Giả lập F5 (nạp lại module với cùng localStorage)
await test('Dữ liệu tồn kho và cài đặt lưu bền trong localStorage sau khi nạp lại (F5)', async () => {
  await authSvc.login('admin@bakery.vn', 'Admin@123');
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
