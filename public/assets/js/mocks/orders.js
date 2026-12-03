import { products } from './catalog.js'
import { users } from './users.js'

const FEE = 30000
const byId = Object.fromEntries(products.map((p) => [p.id, p]))
const userById = Object.fromEntries(users.map((u) => [u.id, u]))

const line = (productId, quantity = 1, sizeIdx = 0) => {
  const p = byId[productId]
  const size = p.sizes[sizeIdx]
  return {
    productId, name: p.name, image: p.image, slug: p.slug,
    sizeLabel: size.label, flavorLabel: p.flavorOptions[0].label,
    unitPrice: p.price + size.priceDelta, quantity,
  }
}

const FLOW = ['pending', 'making', 'shipping', 'completed']

// [id, userId, status, createdAt, items, method, paymentStatus, coupon, discount, daysAhead, slot]
const rows = [
  ['DH260001', 'u2', 'completed', '2026-09-05T09:10:00', [line('p1', 1, 1)], 'vietqr', 'paid', null, 0, 1, '14:00 – 16:00'],
  ['DH260002', 'u3', 'completed', '2026-09-18T15:40:00', [line('p6', 4), line('p9', 2, 1)], 'cod', 'paid', 'CHAOBAN10', 40000, 1, '08:00 – 10:00'],
  ['DH260003', 'u4', 'completed', '2026-10-02T11:05:00', [line('p4', 1)], 'bank', 'paid', null, 0, 6, '10:00 – 12:00'],
  ['DH260004', 'u2', 'completed', '2026-10-14T19:20:00', [line('p2', 1, 1)], 'vietqr', 'paid', null, 0, 1, '16:00 – 18:00'],
  ['DH260005', 'u5', 'completed', '2026-10-27T08:30:00', [line('p11', 1, 2)], 'cod', 'paid', null, 0, 1, '10:00 – 12:00'],
  ['DH260006', 'u3', 'cancelled', '2026-11-03T13:15:00', [line('p7', 1)], 'bank', 'unpaid', null, 0, 1, '14:00 – 16:00'],
  ['DH260007', 'u4', 'completed', '2026-11-10T10:00:00', [line('p3', 1, 1), line('p12', 6)], 'vietqr', 'paid', 'MAY20K', 20000, 2, '16:00 – 18:00'],
  ['DH260008', 'u2', 'completed', '2026-11-19T17:45:00', [line('p8', 1)], 'cod', 'paid', null, 0, 1, '10:00 – 12:00'],
  ['DH260009', 'u5', 'shipping', '2026-11-30T09:50:00', [line('p5', 1)], 'bank', 'paid', null, 0, 3, '14:00 – 16:00'],
  ['DH260010', 'u3', 'making', '2026-12-01T14:25:00', [line('p1', 1), line('p10', 2)], 'vietqr', 'paid', 'CHAOBAN10', 55000, 2, '10:00 – 12:00'],
  ['DH260011', 'u4', 'making', '2026-12-01T20:05:00', [line('p13', 1, 1)], 'cod', 'unpaid', null, 0, 3, '16:00 – 18:00'],
  ['DH260012', 'u2', 'pending', '2026-12-02T08:40:00', [line('p2', 1), line('p11', 6)], 'vietqr', 'paid', null, 0, 4, '14:00 – 16:00'],
  ['DH260013', 'u5', 'pending', '2026-12-02T16:10:00', [line('p14', 1, 1)], 'bank', 'unpaid', null, 0, 5, '10:00 – 12:00'],
  ['DH260014', 'u3', 'pending', '2026-12-03T07:55:00', [line('p6', 2), line('p7', 1)], 'cod', 'unpaid', 'MAY20K', 20000, 2, '08:00 – 10:00'],
  ['DH260015', 'u4', 'pending', '2026-12-03T10:30:00', [line('p4', 1, 1)], 'bank', 'unpaid', null, 0, 7, '10:00 – 12:00'],
]

const addHours = (iso, h) => new Date(new Date(iso).getTime() + h * 3600e3).toISOString()
const addDays = (iso, d) => new Date(new Date(iso).getTime() + d * 86400e3).toISOString().slice(0, 10)

export const orders = rows.map(([id, userId, status, createdAt, items, paymentMethod, paymentStatus, couponCode, discount, daysAhead, slot]) => {
  const u = userById[userId]
  const addr = u.addresses[0]
  const subtotal = items.reduce((s, i) => s + i.unitPrice * i.quantity, 0)
  const idx = FLOW.indexOf(status)
  const timeline =
    status === 'cancelled'
      ? [{ status: 'pending', at: createdAt }, { status: 'cancelled', at: addHours(createdAt, 3), note: 'Khách yêu cầu huỷ' }]
      : FLOW.slice(0, idx + 1).map((s, i) => ({ status: s, at: addHours(createdAt, i * 8) }))
  return {
    id, userId, status, createdAt, items, subtotal, discount, couponCode, shippingFee: FEE,
    total: subtotal - discount + FEE, paymentMethod, paymentStatus,
    customer: { fullName: u.fullName, phone: u.phone, email: u.email },
    shippingAddress: `${addr.line}, ${addr.ward}, ${addr.district}, ${addr.city}`,
    note: id === 'DH260012' ? 'Viết chữ "Chúc mừng sinh nhật Mẹ" bằng kem trắng.' : '',
    deliveryDate: addDays(createdAt, daysAhead), deliverySlot: slot, timeline,
  }
})


