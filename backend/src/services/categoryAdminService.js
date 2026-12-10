// categoryAdminService.js – quản trị danh mục (quyền products.manage).
import { pool, query, queryOne, withTransaction } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { parseId, toApiId } from '../utils/ids.js';
import { cleanupOrphanUploads, deleteUploadFile, resolveImageInput } from '../utils/images.js';
import { recordAudit } from '../utils/audit.js';
import { slugify } from '../utils/text.js';
import { cleanText, isPlainObject, toBool } from '../utils/validate.js';
import { DEFAULT_PRODUCT_IMAGE, toCategoryDto } from './catalogService.js';

const bad = (code, message) => new HttpError(400, code, message);
const notFound = () => new HttpError(404, 'CATEGORY_NOT_FOUND', 'Không tìm thấy danh mục.');

function parseCategoryId(raw) {
  const id = parseId('c', raw);
  if (!id) throw notFound();
  return id;
}

export async function adminListCategories() {
  const rows = await query(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
     FROM categories c ORDER BY c.sort_order ASC, c.id ASC`,
  );
  return rows.map((row) => ({ ...toCategoryDto(row), productCount: Number(row.product_count) }));
}

async function getCategoryDto(id, conn = pool) {
  const row = await queryOne(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count FROM categories c WHERE c.id = ?`,
    [id], conn,
  );
  return row ? { ...toCategoryDto(row), productCount: Number(row.product_count) } : null;
}

export async function saveCategory(data, rawId = null) {
  const body = isPlainObject(data) ? data : {};
  const id = rawId === null ? null : parseCategoryId(rawId);
  const newFiles = [];
  let removedImage = null;

  try {
    // Ảnh (data URL -> file) xử lý trước transaction để không giữ khoá lâu
    const imageUrl = await resolveImageInput(body.image, { newFiles });

    const savedId = await withTransaction(async (conn) => {
      const existing = id ? await queryOne('SELECT * FROM categories WHERE id = ? FOR UPDATE', [id], conn) : null;
      if (id && !existing) throw notFound();

      const name = cleanText(body.name !== undefined ? body.name : existing?.name);
      if (!name) throw bad('INVALID_NAME', 'Vui lòng nhập tên danh mục.');
      if (name.length > 100) throw bad('INVALID_NAME', 'Tên danh mục không được dài quá 100 ký tự.');

      const slug = slugify(cleanText(body.slug) || existing?.slug || name);
      if (!slug || slug.length > 100) throw bad('INVALID_SLUG', 'Slug danh mục không hợp lệ.');
      const duplicate = await queryOne('SELECT id FROM categories WHERE slug = ? AND id <> ? LIMIT 1', [slug, id || 0], conn);
      if (duplicate) throw new HttpError(409, 'DUPLICATE_SLUG', 'Slug danh mục đã tồn tại.');

      const description = cleanText(body.description !== undefined ? body.description : existing?.description);
      if (description.length > 300) throw bad('INVALID_DESCRIPTION', 'Mô tả danh mục không được dài quá 300 ký tự.');
      const isActive = body.isActive !== undefined ? toBool(body.isActive) : existing ? Boolean(existing.is_active) : true;

      let sortOrder = existing ? Number(existing.sort_order) : null;
      if (body.sortOrder !== undefined && body.sortOrder !== '') {
        const n = Number(body.sortOrder);
        if (!Number.isInteger(n) || n < 0 || n > 9999) throw bad('INVALID_SORT_ORDER', 'Thứ tự hiển thị phải là số nguyên từ 0 đến 9999.');
        sortOrder = n;
      }

      try {
        if (existing) {
          const image = imageUrl || existing.image_url;
          await conn.query(
            'UPDATE categories SET slug = ?, name = ?, description = ?, image_url = ?, sort_order = ?, is_active = ? WHERE id = ?',
            [slug, name, description, image, sortOrder, isActive ? 1 : 0, id],
          );
          if (image !== existing.image_url) removedImage = existing.image_url;
          return id;
        }
        if (sortOrder === null) {
          const max = await queryOne('SELECT COALESCE(MAX(sort_order), 0) + 1 AS next FROM categories', [], conn);
          sortOrder = Number(max.next);
        }
        const [result] = await conn.query(
          'INSERT INTO categories (slug, name, description, image_url, sort_order, is_active) VALUES (?, ?, ?, ?, ?, ?)',
          [slug, name, description, imageUrl || DEFAULT_PRODUCT_IMAGE, sortOrder, isActive ? 1 : 0],
        );
        return result.insertId;
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'DUPLICATE_SLUG', 'Slug danh mục đã tồn tại.');
        throw error;
      }
    });

    if (removedImage) await cleanupOrphanUploads([removedImage]);
    return getCategoryDto(savedId);
  } catch (error) {
    await Promise.all(newFiles.map(deleteUploadFile)); // giao dịch lỗi -> xoá ảnh vừa lưu
    throw error;
  }
}

export async function toggleCategory(rawId) {
  const id = parseCategoryId(rawId);
  const [result] = await pool.query('UPDATE categories SET is_active = 1 - is_active WHERE id = ?', [id]);
  if (result.affectedRows === 0) throw notFound();
  return getCategoryDto(id);
}

export async function deleteCategory(rawId, actorId, req) {
  const id = parseCategoryId(rawId);
  const inUse = () => new HttpError(400, 'CATEGORY_IN_USE', 'Không thể xoá danh mục đang có sản phẩm.');

  const removed = await withTransaction(async (conn) => {
    const row = await queryOne('SELECT * FROM categories WHERE id = ? FOR UPDATE', [id], conn);
    if (!row) throw notFound();
    const count = await queryOne('SELECT COUNT(*) AS n FROM products WHERE category_id = ?', [id], conn);
    if (Number(count.n) > 0) throw inUse();
    try {
      await conn.query('DELETE FROM categories WHERE id = ?', [id]);
    } catch (error) {
      if (error.code === 'ER_ROW_IS_REFERENCED_2') throw inUse(); // vừa có sản phẩm mới thêm vào
      throw error;
    }
    return row;
  });

  await recordAudit({
    userId: actorId, action: 'category.delete', targetType: 'category', targetId: toApiId('c', id),
    detail: { slug: removed.slug, name: removed.name },
  }, req);
  await cleanupOrphanUploads([removed.image_url]);
  return { ok: true };
}
