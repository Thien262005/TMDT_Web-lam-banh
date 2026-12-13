// cartService.js – giỏ hàng server-side (bảng cart_items).
// Chỉ dành cho khách đã đăng nhập; khách vãng lai giữ giỏ ở localStorage (FE).
// Mỗi dòng giỏ hàng được nhận diện bằng cặp (user_id, product_id, variant_id) cho sản phẩm
// thông thường, hoặc UUID tạm thời trong custom_options_json cho bánh thiết kế riêng.
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { parseId, toApiId } from '../utils/ids.js';

/* ---------- Ánh xạ DB → DTO ---------- */
function toDto(row) {
  return {
    id: toApiId('ci', row.id),
    itemType: row.item_type,
    productId: row.product_id ? toApiId('p', row.product_id) : null,
    variantId: row.variant_id ? toApiId('v', row.variant_id) : null,
    productName: row.product_name ?? null,
    productSlug: row.product_slug ?? null,
    productImage: row.product_image ?? null,
    sizeLabel: row.size_label ?? null,
    flavorLabel: row.flavor_label ?? null,
    cakeNote: row.cake_note ?? null,
    customOptions: row.custom_options_json ?? null,
    unitPrice: Number(row.unit_price),
    quantity: row.quantity,
    selected: true, // server không lưu selected; FE manage locally sau khi sync
    key: row.item_type === 'custom'
      ? `custom-${row.id}`
      : `${row.product_id ?? 'c'}-${row.variant_id ?? 'x'}`,
  };
}

/* ---------- Đọc giỏ hàng ---------- */
export async function getCartByUser(userId) {
  const rows = await query(
    `SELECT ci.*,
       p.name AS product_name, p.slug AS product_slug,
       pi.image_url AS product_image,
       pv.size_label, pv.variant_code AS size_id
     FROM cart_items ci
     LEFT JOIN products p ON p.id = ci.product_id
     LEFT JOIN product_variants pv ON pv.id = ci.variant_id
     LEFT JOIN product_images pi ON pi.product_id = ci.product_id AND pi.is_primary = 1
     WHERE ci.user_id = ?
     ORDER BY ci.created_at ASC`,
    [userId],
  );
  return rows.map(toDto);
}

/* ---------- Thêm / cập nhật dòng giỏ hàng ---------- */
export async function upsertCartItem(userId, body) {
  const { itemType = 'product', productId: rawPid, variantId: rawVid,
    flavorLabel, cakeNote, customOptions, unitPrice, quantity = 1 } = body;

  if (!['product', 'custom'].includes(itemType)) {
    throw new HttpError(400, 'INVALID_ITEM_TYPE', 'itemType phải là product hoặc custom.');
  }
  if (typeof unitPrice !== 'number' || unitPrice < 0) {
    throw new HttpError(400, 'INVALID_PRICE', 'unitPrice phải là số không âm.');
  }
  const qty = Math.max(1, Math.min(99, Number(quantity) || 1));

  if (itemType === 'product') {
    const pid = parseId('p', rawPid);
    if (!pid) throw new HttpError(400, 'MISSING_PRODUCT', 'productId không hợp lệ.');

    const product = await queryOne(
      'SELECT id, is_active FROM products WHERE id = ? LIMIT 1',
      [pid],
    );
    if (!product || !product.is_active) {
      throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Sản phẩm không tồn tại hoặc đã ngừng bán.');
    }

    const vid = rawVid ? parseId('v', rawVid) : null;

    // Kiểm tra tồn tại dòng giỏ hàng cùng (user, product, variant)
    const existing = await queryOne(
      'SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ? AND variant_id <=> ? AND item_type = ?',
      [userId, pid, vid, 'product'],
    );

    if (existing) {
      const newQty = Math.min(99, existing.quantity + qty);
      await pool.query('UPDATE cart_items SET quantity = ?, updated_at = NOW() WHERE id = ?', [newQty, existing.id]);
      return getCartByUser(userId);
    }

    await pool.query(
      `INSERT INTO cart_items (user_id, item_type, product_id, variant_id, flavor_label, cake_note, unit_price, quantity)
       VALUES (?, 'product', ?, ?, ?, ?, ?, ?)`,
      [userId, pid, vid, flavorLabel ?? null, cakeNote ?? null, unitPrice, qty],
    );
  } else {
    // Bánh thiết kế riêng — không merge, luôn thêm mới
    await pool.query(
      `INSERT INTO cart_items (user_id, item_type, product_id, variant_id, flavor_label, cake_note, custom_options_json, unit_price, quantity)
       VALUES (?, 'custom', NULL, NULL, NULL, ?, ?, ?, ?)`,
      [userId, cakeNote ?? null, customOptions ? JSON.stringify(customOptions) : null, unitPrice, qty],
    );
  }
  return getCartByUser(userId);
}

/* ---------- Cập nhật số lượng ---------- */
export async function updateCartItemQty(userId, cartItemId, quantity) {
  const qty = Math.max(1, Math.min(99, Number(quantity) || 1));
  const id = parseId('ci', cartItemId);
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID dòng giỏ hàng không hợp lệ.');

  const row = await queryOne('SELECT id FROM cart_items WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
  if (!row) throw new HttpError(404, 'CART_ITEM_NOT_FOUND', 'Không tìm thấy dòng giỏ hàng.');

  await pool.query('UPDATE cart_items SET quantity = ?, updated_at = NOW() WHERE id = ?', [qty, id]);
  return getCartByUser(userId);
}

/* ---------- Xoá một dòng ---------- */
export async function removeCartItem(userId, cartItemId) {
  const id = parseId('ci', cartItemId);
  if (!id) throw new HttpError(400, 'INVALID_ID', 'ID dòng giỏ hàng không hợp lệ.');
  await pool.query('DELETE FROM cart_items WHERE id = ? AND user_id = ?', [id, userId]);
  return getCartByUser(userId);
}

/* ---------- Xoá toàn bộ giỏ ---------- */
export async function clearCart(userId, conn = pool) {
  await conn.query('DELETE FROM cart_items WHERE user_id = ?', [userId]);
}

/* ---------- Xoá các dòng đã đặt hàng (sau khi tạo đơn thành công) ---------- */
export async function removeOrderedItems(userId, productVariantPairs, conn = pool) {
  if (!productVariantPairs || productVariantPairs.length === 0) return;
  for (const { productId, variantId } of productVariantPairs) {
    await conn.query(
      'DELETE FROM cart_items WHERE user_id = ? AND product_id = ? AND variant_id <=> ?',
      [userId, productId, variantId ?? null],
    );
  }
}
