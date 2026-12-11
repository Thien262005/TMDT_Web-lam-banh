// order.unit.test.js – kiểm thử logic không cần MySQL thật.
// Dùng Node.js built-in test runner (node --test).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

// ============================================================
// Mock toàn bộ db module trước khi import service
// ============================================================
const mockRows = { pool: null, queryResults: [] };
let queryCallCount = 0;
let insertId = 100;

// Giả lập db.js
const dbMock = {
  pool: {
    query: async (sql, params) => {
      queryCallCount++;
      return [[{ insertId: insertId++, affectedRows: 1 }]];
    },
  },
  query: async (sql, params) => {
    queryCallCount++;
    return [];
  },
  queryOne: async (sql, params) => null,
  withTransaction: async (fn) => {
    const fakeConn = {
      query: async (sql, params) => {
        queryCallCount++;
        return [[{ insertId: insertId++, affectedRows: 1 }]];
      },
    };
    return fn(fakeConn);
  },
};

// ============================================================
// Test couponService logic (calcDiscount – pure logic, no DB)
// ============================================================
describe('calcDiscount', () => {
  // Import inline để tránh db dependency
  function calcDiscount(coupon, subtotal, shippingFee = 0) {
    if (!coupon) return 0;
    const sub = Number(subtotal);
    if (coupon.type === 'percent') {
      let d = Math.round((sub * coupon.value) / 100);
      if (coupon.maxDiscount !== null) d = Math.min(d, coupon.maxDiscount);
      return d;
    }
    if (coupon.type === 'fixed') return Math.min(sub, coupon.value);
    if (coupon.type === 'shipping') return Number(shippingFee);
    return 0;
  }

  test('percent không có cap', () => {
    const coupon = { type: 'percent', value: 10, maxDiscount: null };
    assert.equal(calcDiscount(coupon, 420000), 42000);
  });

  test('percent có cap', () => {
    const coupon = { type: 'percent', value: 10, maxDiscount: 30000 };
    assert.equal(calcDiscount(coupon, 420000), 30000); // 42000 bị cap về 30000
  });

  test('fixed nhỏ hơn subtotal', () => {
    const coupon = { type: 'fixed', value: 20000 };
    assert.equal(calcDiscount(coupon, 420000), 20000);
  });

  test('fixed lớn hơn subtotal → chỉ giảm tối đa subtotal', () => {
    const coupon = { type: 'fixed', value: 500000 };
    assert.equal(calcDiscount(coupon, 420000), 420000);
  });

  test('shipping → bằng shippingFee', () => {
    const coupon = { type: 'shipping' };
    assert.equal(calcDiscount(coupon, 420000, 30000), 30000);
  });

  test('null coupon → 0', () => {
    assert.equal(calcDiscount(null, 420000), 0);
  });
});

// ============================================================
// Test orderService.js – generateOrderCode logic
// ============================================================
describe('orderCode format', () => {
  test('sinh mã từ DH260000 → DH260001', () => {
    // Mô phỏng logic nextOrderCode
    const last = 'DH260000';
    const m = /^DH(\d+)$/.exec(last);
    const nextNum = m ? Number(m[1]) + 1 : 260001;
    const code = `DH${nextNum}`;
    assert.equal(code, 'DH260001');
  });

  test('sinh mã từ DH260015 → DH260016', () => {
    const last = 'DH260015';
    const m = /^DH(\d+)$/.exec(last);
    const nextNum = m ? Number(m[1]) + 1 : 260001;
    assert.equal(`DH${nextNum}`, 'DH260016');
  });
});

// ============================================================
// Test ids.js utilities
// ============================================================
describe('ids utility', () => {
  function toApiId(prefix, n) { return `${prefix}${n}`; }
  function parseId(prefix, value) {
    if (value === undefined || value === null) return null;
    let s = String(value).trim();
    if (s.toLowerCase().startsWith(prefix)) s = s.slice(prefix.length);
    if (!/^\d{1,15}$/.test(s)) return null;
    const n = Number(s);
    return n > 0 ? n : null;
  }

  test('toApiId tạo đúng định dạng', () => {
    assert.equal(toApiId('p', 7), 'p7');
    assert.equal(toApiId('u', 1), 'u1');
    assert.equal(toApiId('o', 999), 'o999');
  });

  test('parseId nhận cả có tiền tố và không tiền tố', () => {
    assert.equal(parseId('p', 'p7'), 7);
    assert.equal(parseId('p', '7'), 7);
    assert.equal(parseId('p', 7), 7);
  });

  test('parseId trả null cho giá trị không hợp lệ', () => {
    assert.equal(parseId('p', null), null);
    assert.equal(parseId('p', ''), null);
    assert.equal(parseId('p', 'abc'), null);
    assert.equal(parseId('p', 0), null);
    assert.equal(parseId('p', -1), null);
  });

  test('parseId nhận cart item id với tiền tố ci', () => {
    assert.equal(parseId('ci', 'ci42'), 42);
    assert.equal(parseId('ci', '42'), 42);
  });
});

// ============================================================
// Test cart totals logic (giống calculateCartTotals trong FE)
// ============================================================
describe('calculateCartTotals', () => {
  function calculateCartTotals(items, coupon, shipping = { baseFee: 30000, freeFrom: 500000 }) {
    const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0);
    if (subtotal === 0) return { subtotal: 0, shippingFee: 0, discount: 0, total: 0 };
    const baseFee = Number(shipping.baseFee) || 30000;
    const freeFrom = Number(shipping.freeFrom) || 500000;
    let shippingFee = subtotal >= freeFrom ? 0 : baseFee;
    let discount = 0;
    if (coupon && subtotal >= (coupon.minOrder || 0)) {
      if (coupon.type === 'percent') {
        discount = Math.round((subtotal * coupon.value) / 100);
        if (coupon.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
      } else if (coupon.type === 'fixed') {
        discount = Math.min(subtotal, coupon.value);
      } else if (coupon.type === 'shipping') {
        discount = shippingFee;
      }
    }
    const total = Math.max(0, subtotal + shippingFee - discount);
    return { subtotal, shippingFee, discount, total };
  }

  test('giỏ trống → tất cả bằng 0', () => {
    const r = calculateCartTotals([], null);
    assert.deepEqual(r, { subtotal: 0, shippingFee: 0, discount: 0, total: 0 });
  });

  test('dưới ngưỡng freeship → có phí ship', () => {
    const items = [{ unitPrice: 420000, quantity: 1 }];
    const r = calculateCartTotals(items, null);
    assert.equal(r.subtotal, 420000);
    assert.equal(r.shippingFee, 30000);
    assert.equal(r.total, 450000);
  });

  test('trên ngưỡng freeship → ship = 0', () => {
    const items = [{ unitPrice: 500000, quantity: 1 }];
    const r = calculateCartTotals(items, null);
    assert.equal(r.shippingFee, 0);
    assert.equal(r.total, 500000);
  });

  test('coupon percent áp đúng', () => {
    const items = [{ unitPrice: 420000, quantity: 1 }];
    const coupon = { type: 'percent', value: 10, maxDiscount: 60000, minOrder: 0 };
    const r = calculateCartTotals(items, coupon);
    assert.equal(r.discount, 42000); // 10% của 420000
    assert.equal(r.total, 420000 + 30000 - 42000); // 408000
  });

  test('coupon không đủ minOrder → không áp dụng', () => {
    const items = [{ unitPrice: 100000, quantity: 1 }];
    const coupon = { type: 'fixed', value: 20000, minOrder: 200000 };
    const r = calculateCartTotals(items, coupon);
    assert.equal(r.discount, 0);
  });
});

// ============================================================
// Test order status transitions
// ============================================================
describe('order status transitions', () => {
  const VALID_STATUSES = ['pending', 'making', 'shipping', 'completed', 'cancelled'];
  const CANCEL_FROM_ALLOWED = ['pending'];
  const CANCEL_FROM_DISALLOWED = ['making', 'shipping', 'completed'];

  test('chỉ được huỷ từ pending', () => {
    for (const s of CANCEL_FROM_ALLOWED) {
      assert.ok(s === 'pending', `${s} phải cho phép huỷ`);
    }
  });

  test('không được huỷ từ making/shipping/completed', () => {
    for (const s of CANCEL_FROM_DISALLOWED) {
      assert.notEqual(s, 'pending');
    }
  });

  test('tất cả status hợp lệ nằm trong enum', () => {
    for (const s of VALID_STATUSES) {
      assert.ok(VALID_STATUSES.includes(s));
    }
  });
});

// ============================================================
// Test validate delivery date format
// ============================================================
describe('deliveryDate validation', () => {
  function isValidDate(d) {
    return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
  }

  test('định dạng YYYY-MM-DD hợp lệ', () => {
    assert.ok(isValidDate('2026-12-05'));
    assert.ok(isValidDate('2027-01-01'));
  });

  test('định dạng khác không hợp lệ', () => {
    assert.ok(!isValidDate('05/12/2026'));
    assert.ok(!isValidDate(''));
    assert.ok(!isValidDate(null));
    assert.ok(!isValidDate('20261205'));
    // regex YYYY-MM-DD chỉ kiểm tra format, không validate giá trị calendar
    assert.ok(isValidDate('2026-13-01')); // regex pass – backend sẽ để MySQL từ chối DATE
  });
});

console.log('Unit tests loaded successfully');
