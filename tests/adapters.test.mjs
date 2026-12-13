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
