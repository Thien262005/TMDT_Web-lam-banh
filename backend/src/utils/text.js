// text.js – chuẩn hoá chuỗi tiếng Việt (khớp utils/format.js của Frontend)

// "Bánh Đào" -> "banh dao"
export function removeAccents(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
}

// "Bánh kem dâu tây!" -> "banh-kem-dau-tay"
export function slugify(text) {
  return removeAccents(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Escape ký tự đặc biệt của LIKE để người dùng gõ % hoặc _ không phá câu truy vấn
export function escapeLike(text) {
  return String(text).replace(/[\\%_]/g, (ch) => '\\' + ch);
}

// Biểu thức SQL bỏ dấu chữ đ/Đ (collation utf8mb4_unicode_ci đã bỏ qua dấu và hoa/thường
// cho các chữ khác, riêng đ vẫn là một chữ cái riêng nên phải thay thủ công)
export const sqlNoD = (column) => `REPLACE(REPLACE(${column}, 'đ', 'd'), 'Đ', 'D')`;
