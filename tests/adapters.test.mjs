// tests/adapters.test.mjs – kiểm thử adapter chuyển đổi DTO backend -> cấu trúc FE (M4)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

// Giả lập tối thiểu môi trường trình duyệt cho các module services/
const store = {};
globalThis.localStorage = {
  getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  clear: () => { Object.keys(store).forEach((k) => delete store[k]); },
};
globalThis.sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.window = { dispatchEvent() {} };

const ordersSvc = await import('../public/assets/js/services/orders.js');
const couponsSvc = await import('../public/assets/js/services/coupons.js');
const cartSvc = await import('../public/assets/js/services/cart.js');
const chatSvc = await import('../public/assets/js/services/chat.js');
const settingsSvc = await import('../public/assets/js/services/settings.js');
const validateUtil = await import('../public/assets/js/utils/validate.js');

describe('M4 DTO Adapters (Backend -> Frontend)', () => {
  it('adaptOrderFromApi chuyển orderCode thành id hiển thị (#DH...), map items & customOptions.toppings, số tiền nguyên và ngày ISO', () => {
    assert.equal(typeof ordersSvc.adaptOrderFromApi, 'function', 'Thiếu export adaptOrderFromApi');
    const beOrder = {
      id: 'o17',
      orderCode: 'DH260017',
      userId: 'u5',
      couponCode: 'CHAOBAN10',
      customer: { fullName: 'Nguyễn Văn A', phone: '0912345678', email: 'a@example.com' },
      shippingAddress: '12 Lê Lợi, Q1, TP.HCM',
      deliveryDate: '2026-12-20',
      deliverySlot: '10:00 – 12:00',
      note: 'Giao giờ hành chính',
      subtotal: '805000',
      shippingFee: '0',
      discount: '60000',
      total: '745000',
      paymentMethod: 'vietqr',
      paymentStatus: 'unpaid',
      status: 'pending',
      createdAt: '2026-12-13 10:30:00',
      updatedAt: '2026-12-13 10:30:00',
      items: [
        {
          id: 'oi1',
          itemType: 'custom',
          productId: null,
          productName: 'Bánh thiết kế riêng (20 cm – 1 tầng)',
          productSlug: null,
          productImage: '/assets/images/custom-cake.jpg',
          sizeLabel: '20 cm – 1 tầng',
          flavorLabel: 'Socola Bỉ / Kem phô mai',
          cakeNote: 'Happy Birthday',
          customOptions: JSON.stringify({
            sizeId: '20cm-1',
            size: '20 cm – 1 tầng',
            sponge: 'Socola Bỉ',
            cream: 'Kem phô mai',
            color: 'Hồng dâu nhạt',
            filling: 'Mứt dâu Đà Lạt',
            toppingIds: ['dau-tay', 'macaron'],
            toppings: [
              { id: 'dau-tay', label: 'Dâu tây tươi', price: 60000 },
              { id: 'macaron', label: 'Macaron (4 chiếc)', price: 80000 },
            ],
            inscription: 'Happy Birthday',
          }),
          unitPrice: '805000',
          quantity: 1,
          lineTotal: '805000',
        },
      ],
      timeline: [{ status: 'pending', at: '2026-12-13 10:30:00', note: 'Đơn mới' }],
      payment: {
        method: 'vietqr',
        amount: '745000',
        referenceCode: 'TBM DH260017 A1B2C3',
        status: 'pending',
        expiresAt: '2026-12-13 10:45:00',
      },
    };

    const adapted = ordersSvc.adaptOrderFromApi(beOrder);
    assert.equal(adapted.id, 'DH260017');
    assert.equal(adapted.orderCode, 'DH260017');
    assert.equal(adapted.rawId, 'o17');
    assert.equal(adapted.subtotal, 805000);
    assert.equal(adapted.discount, 60000);
    assert.equal(adapted.total, 745000);
    assert.equal(adapted.createdAt, '2026-12-13T10:30:00');
    assert.equal(adapted.timeline[0].at, '2026-12-13T10:30:00');
    assert.equal(adapted.payment.amount, 745000);
    assert.equal(adapted.payment.expiresAt, '2026-12-13T10:45:00');

    const item = adapted.items[0];
    assert.equal(item.type, 'custom');
    assert.equal(item.name, 'Bánh thiết kế riêng (20 cm – 1 tầng)');
    assert.equal(item.image, '/assets/images/custom-cake.jpg');
    assert.equal(item.note, 'Happy Birthday');
    assert.equal(item.unitPrice, 805000);
    assert.deepEqual(item.customDetails.toppings, ['Dâu tây tươi', 'Macaron (4 chiếc)']);
    assert.deepEqual(item.customDetails.toppingIds, ['dau-tay', 'macaron']);
  });

  it('adaptPublicLookupOrder giữ nguyên dữ liệu đã che PII cho khách vãng lai', () => {
    assert.equal(typeof ordersSvc.adaptPublicLookupOrder, 'function', 'Thiếu export adaptPublicLookupOrder');
    const lookupRes = {
      orderCode: 'DH260018',
      status: 'making',
      items: [{ itemType: 'product', productName: 'Croissant', unitPrice: 38000, quantity: 2, lineTotal: 76000 }],
      subtotal: 76000,
      shippingFee: 30000,
      discount: 0,
      total: 106000,
      paymentMethod: 'vietqr',
      paymentStatus: 'paid',
      deliveryDate: '2026-12-20',
      deliverySlot: '10:00 – 12:00',
      phoneMasked: '0912***678',
      shippingArea: 'Quận 1, TP. Hồ Chí Minh',
      createdAt: '2026-12-13 11:00:00',
      timeline: [{ status: 'pending', at: '2026-12-13 11:00:00' }],
    };
    const adapted = ordersSvc.adaptPublicLookupOrder(lookupRes);
    assert.equal(adapted.id, 'DH260018');
    assert.equal(adapted.isPublicLookup, true);
    assert.equal(adapted.phoneMasked, '0912***678');
    assert.equal(adapted.shippingArea, 'Quận 1, TP. Hồ Chí Minh');
    assert.equal(adapted.items[0].name, 'Croissant');
    assert.equal(adapted.createdAt, '2026-12-13T11:00:00');
  });

  it('adaptCouponFromApi chuyển usedCount -> used và chuẩn hoá số nguyên', () => {
    assert.equal(typeof couponsSvc.adaptCouponFromApi, 'function', 'Thiếu export adaptCouponFromApi');
    const beCoupon = {
      id: 'cp1',
      code: 'CHAOBAN10',
      description: 'Giảm 10%',
      type: 'percent',
      value: '10',
      maxDiscount: '60000',
      minOrder: '200000',
      usageLimit: '100',
      usedCount: '14',
      startsAt: '2026-01-01',
      expiresAt: '2026-12-31',
      isActive: 1,
    };
    const adapted = couponsSvc.adaptCouponFromApi(beCoupon);
    assert.equal(adapted.used, 14);
    assert.equal(adapted.usedCount, 14);
    assert.equal(adapted.value, 10);
    assert.equal(adapted.maxDiscount, 60000);
    assert.equal(adapted.minOrder, 200000);
    assert.equal(adapted.usageLimit, 100);
    assert.equal(adapted.isActive, true);
  });
});

describe('Cart stock enforcement (LỖI #1)', () => {
  it('reconcileCartWithStock tự hạ số lượng vượt tồn, chặn chọn món hết hàng, không giới hạn bánh làm theo đơn', async () => {
    localStorage.clear();
    if (typeof cartSvc.clearCartStockSnapshot === 'function') cartSvc.clearCartStockSnapshot();
    cartSvc.saveCartItems([
      {
        key: 'p9|s250|',
        type: 'product',
        productId: 'p9',
        sizeId: 's250',
        name: 'Brioche sữa tươi',
        unitPrice: 85000,
        quantity: 4,
        selected: true,
      },
      {
        key: 'p5|s16|',
        type: 'product',
        productId: 'p5',
        sizeId: 's16',
        name: 'Mousse xoài mặt gương',
        unitPrice: 410000,
        quantity: 1,
        selected: true,
      },
      {
        key: 'custom|1',
        type: 'custom',
        productId: 'custom',
        name: 'Bánh thiết kế riêng',
        unitPrice: 520000,
        quantity: 2,
        selected: true,
      },
    ]);

    assert.equal(typeof cartSvc.syncCartStockWithServer, 'function', 'Thiếu export syncCartStockWithServer');
    const mockServer = async () => ({
      ok: false,
      shortages: [
        { productId: 'p9', sizeId: 's250', available: 3, requested: 4, keys: ['p9|s250|'] },
        { productId: 'p5', sizeId: 's16', available: 0, requested: 1, keys: ['p5|s16|'] },
      ],
      variants: [
        { productId: 'p9', sizeId: 's250', available: 3, requested: 4, trackStock: true, keys: ['p9|s250|'] },
        { productId: 'p5', sizeId: 's16', available: 0, requested: 1, trackStock: true, keys: ['p5|s16|'] },
      ],
    });

    const res = await cartSvc.syncCartStockWithServer(mockServer);
    assert.equal(res.checked, true);
    assert.equal(res.error, null);
    assert.ok(res.adjustments.length >= 2, 'Phải có thông báo điều chỉnh cho món vượt tồn và hết hàng');
    assert.deepEqual(res.outOfStockKeys, ['p5|s16|']);

    const brioche = res.items.find((i) => i.key === 'p9|s250|');
    const mousse = res.items.find((i) => i.key === 'p5|s16|');
    const custom = res.items.find((i) => i.key === 'custom|1');
    assert.equal(brioche.quantity, 3, 'Số lượng vượt tồn phải tự hạ về mức tối đa 3');
    assert.equal(cartSvc.getCartItemMaxStock(brioche), 3, 'getCartItemMaxStock phải trả 3 theo tồn thực');
    assert.equal(mousse.selected, false, 'Món hết hàng phải bị bỏ chọn thanh toán');
    assert.equal(cartSvc.getCartItemMaxStock(mousse), 0);
    assert.equal(custom.quantity, 2, 'Bánh thiết kế riêng không bị giới hạn tồn');
    assert.equal(cartSvc.getCartItemMaxStock(custom), 99);
  });

  it('syncCartStockWithServer xử lý lỗi mạng thân thiện, không làm mất giỏ hàng', async () => {
    localStorage.clear();
    cartSvc.saveCartItems([
      { key: 'p9|s250|', type: 'product', productId: 'p9', sizeId: 's250', name: 'Brioche', unitPrice: 85000, quantity: 2, selected: true },
    ]);
    const failingServer = async () => { throw new Error('Mất kết nối máy chủ'); };
    const res = await cartSvc.syncCartStockWithServer(failingServer);
    assert.equal(res.checked, false);
    assert.ok(res.error);
    assert.equal(cartSvc.getCartItems().length, 1);
  });
});

describe('Chat cache scoping per user (LỖI #2)', () => {
  it('tách riêng khóa localStorage cho khách A, khách B, khách vãng lai và admin; không rò rỉ sau khi dọn cache', () => {
    assert.equal(typeof chatSvc.getCustomerChatKeys, 'function', 'Thiếu export getCustomerChatKeys');
    assert.equal(typeof chatSvc.getAdminChatKeys, 'function', 'Thiếu export getAdminChatKeys');
    assert.equal(typeof chatSvc.clearLegacyAndUserChatCache, 'function', 'Thiếu export clearLegacyAndUserChatCache');

    const keysA = chatSvc.getCustomerChatKeys({ id: 'u5' });
    const keysB = chatSvc.getCustomerChatKeys({ id: 'u18' });
    const keysGuest = chatSvc.getCustomerChatKeys(null);

    assert.notEqual(keysA.historyKey, keysB.historyKey);
    assert.notEqual(keysA.sessionIdKey, keysB.sessionIdKey);
    assert.notEqual(keysA.historyKey, keysGuest.historyKey);
    assert.ok(keysGuest.historyKey.endsWith(':guest'));

    const adminKeys1 = chatSvc.getAdminChatKeys({ id: 'u1' });
    const adminKeys2 = chatSvc.getAdminChatKeys({ id: 'u2' });
    assert.notEqual(adminKeys1.historyKey, adminKeys2.historyKey);
    assert.notEqual(adminKeys1.sessionIdKey, adminKeys2.sessionIdKey);

    localStorage.clear();
    localStorage.setItem('tbm_customer_chat', '["legacy"]');
    localStorage.setItem('tbm_admin_chat', '["legacy_admin"]');
    localStorage.setItem(keysA.historyKey, '["tin nhan cua A"]');
    localStorage.setItem(keysA.sessionIdKey, '"cs_a"');
    localStorage.setItem(keysGuest.historyKey, '["tin nhan khach vang lai"]');

    chatSvc.clearLegacyAndUserChatCache('u5');
    assert.equal(localStorage.getItem('tbm_customer_chat'), null, 'Phải xoá khoá legacy không gắn user');
    assert.equal(localStorage.getItem('tbm_admin_chat'), null, 'Phải xoá khoá admin legacy');
    assert.equal(localStorage.getItem(keysA.historyKey), null, 'Phải xoá cache chat của u5 khi đăng xuất');
    assert.equal(localStorage.getItem(keysA.sessionIdKey), null);
    assert.equal(localStorage.getItem(keysGuest.historyKey), '["tin nhan khach vang lai"]', 'Không xoá nhầm dữ liệu guest');
  });
});

describe('Active banner selection on Home (LỖI #3)', () => {
  it('selectActiveBanners giữ mọi banner đang bật kể cả order >= 4, sắp xếp theo order tăng dần, bỏ banner tắt/hết hạn và có ảnh dự phòng', () => {
    assert.equal(typeof settingsSvc.selectActiveBanners, 'function', 'Thiếu export selectActiveBanners');
    const now = new Date('2026-12-14T00:00:00+07:00');
    const raw = [
      { id: 'b4', title: 'Banner mới', subtitle: 'Khuyến mãi mới', image: '', link: '/banh-kem', order: 4, isActive: true },
      { id: 'b2', title: 'Banner tắt', image: '/a.jpg', order: 2, isActive: false },
      { id: 'b5', title: 'Banner hết hạn', image: '/b.jpg', order: 5, isActive: true, expiresAt: '2026-12-01' },
      { id: 'b3', title: 'Giáng sinh', image: '/assets/images/banner-uu-dai.jpg', link: '/banh-kem/banh-theo-mua', order: 3, isActive: true },
      { id: 'b1', title: 'Banner đầu', image: '/assets/images/hero.jpg', link: '/thiet-ke-banh', order: 1, isActive: true },
    ];
    const active = settingsSvc.selectActiveBanners(raw, now);
    assert.deepEqual(active.map((b) => b.id), ['b1', 'b3', 'b4']);
    assert.ok(active[2].image && active[2].image.startsWith('/assets/images/'), 'Banner thiếu ảnh phải có ảnh dự phòng');
  });
});

describe('Validation error message casing (LỖI #8)', () => {
  it('validateNumberRange và validateRequired viết hoa chữ cái đầu câu khi nhãn viết thường', () => {
    const errRange = validateUtil.validateNumberRange('150', 'giá trị', 1, 100);
    assert.equal(errRange, 'Giá trị phải từ 1 đến 100.');

    const errLen = validateUtil.validateRequired('a'.repeat(25), 'mã code', 20);
    assert.equal(errLen, 'Mã code không được dài quá 20 ký tự.');

    const errEmpty = validateUtil.validateRequired('', 'giá trị', 100);
    assert.equal(errEmpty, 'Vui lòng nhập giá trị.');
  });
});

describe('Cart scoping per user (logout / switch account)', () => {
  it('tách riêng giỏ hàng theo tài khoản: đăng xuất về giỏ guest trống, đăng nhập tài khoản khác không dính giỏ cũ, gộp giỏ guest khi đăng nhập', () => {
    localStorage.clear();
    // Tài khoản u5 thêm 1 món vào giỏ
    localStorage.setItem('tbm_session', JSON.stringify({ id: 'u5', role: 'customer' }));
    cartSvc.addToCart({ key: 'p1|s16|', type: 'product', productId: 'p1', sizeId: 's16', name: 'Bánh dâu', unitPrice: 420000, quantity: 1 });
    assert.equal(cartSvc.getCartCount(), 1);

    // Đăng xuất -> chuyển sang giỏ guest (trống, số lượng = 0)
    localStorage.removeItem('tbm_session');
    cartSvc.onCartAuthChanged();
    assert.equal(cartSvc.getCartCount(), 0);

    // Đăng nhập tài khoản khác u18 -> không thấy giỏ của u5
    localStorage.setItem('tbm_session', JSON.stringify({ id: 'u18', role: 'customer' }));
    cartSvc.mergeGuestCartToUser('u18');
    assert.equal(cartSvc.getCartCount(), 0);

    // Khách vãng lai thêm 2 món rồi đăng nhập u18 -> gộp vào u18 và dọn giỏ guest
    localStorage.removeItem('tbm_session');
    cartSvc.addToCart({ key: 'p2|s16|', type: 'product', productId: 'p2', sizeId: 's16', name: 'Socola', unitPrice: 460000, quantity: 2 });
    assert.equal(cartSvc.getCartCount(), 2);

    localStorage.setItem('tbm_session', JSON.stringify({ id: 'u18', role: 'customer' }));
    cartSvc.mergeGuestCartToUser('u18');
    assert.equal(cartSvc.getCartCount(), 2);

    // u18 đăng xuất -> giỏ guest trống (0)
    localStorage.removeItem('tbm_session');
    cartSvc.onCartAuthChanged();
    assert.equal(cartSvc.getCartCount(), 0);

    // u5 đăng nhập lại -> vẫn còn đúng 1 món của riêng u5
    localStorage.setItem('tbm_session', JSON.stringify({ id: 'u5', role: 'customer' }));
    cartSvc.mergeGuestCartToUser('u5');
    assert.equal(cartSvc.getCartCount(), 1);
  });
});
