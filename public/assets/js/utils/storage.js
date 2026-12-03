// storage.js – đọc/ghi JSON an toàn vào localStorage
export function readStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    return fallback; // dữ liệu hỏng thì dùng giá trị mặc định
  }
}

export function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    // localStorage đầy hoặc bị chặn: bỏ qua
  }
}

export function removeStorage(key) {
  localStorage.removeItem(key);
}
