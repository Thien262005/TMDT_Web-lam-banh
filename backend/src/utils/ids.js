// ids.js – quy ước ID công khai của API.
// DB dùng BIGINT tự tăng; API (theo api-contract và dữ liệu mẫu audit_logs) dùng ID có tiền tố:
//   người dùng 'u2', sản phẩm 'p7', danh mục 'c3', đánh giá 'r12', địa chỉ 'a5'.
// parseId nhận cả 'p7', '7' lẫn số 7 để tương thích giỏ hàng cũ trong localStorage của FE mock.
export const toApiId = (prefix, n) => `${prefix}${n}`;

export function parseId(prefix, value) {
  if (value === undefined || value === null) return null;
  let s = String(value).trim();
  if (s.toLowerCase().startsWith(prefix)) s = s.slice(prefix.length);
  if (!/^\d{1,15}$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}
