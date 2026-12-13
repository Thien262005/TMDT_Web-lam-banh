// server.js – server dev đơn giản, chỉ dùng module có sẵn của Node (http, fs, path).
// Chạy:  node server.js   rồi mở http://localhost:3000
//
// Nhiệm vụ:
//  1. Phục vụ file tĩnh trong thư mục public/.
//  2. URL sạch: /banh-kem  ->  public/banh-kem/index.html
//  3. URL động: /banh-kem/banh-sinh-nhat, /san-pham/ten-slug, /don-hang/DH260001
//     đều trả về index.html của thư mục cha; JS trong trang đọc phần cuối URL để biết cần hiển thị gì.
//  4. Không tìm thấy -> trả public/404.html với mã 404.
// Khi làm backend Express, BE chỉ cần express.static('public') và làm lại 3 quy tắc này (xem hàm resolveFile).

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

// Các thư mục có "trang động": mọi URL con đều dùng chung index.html của thư mục đó
const DYNAMIC_ROUTES = ['banh-kem', 'san-pham', 'don-hang', 'dat-hang-thanh-cong', 'admin/don-hang', 'admin/khach-hang'];

function isInsidePublic(filePath) {
  // Chặn tấn công ../ để đọc file ngoài thư mục public
  return filePath.startsWith(PUBLIC_DIR + path.sep) || filePath === PUBLIC_DIR;
}

function fileExists(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch (error) {
    return false;
  }
}

// Trả về đường dẫn file cần phục vụ, hoặc null nếu không có
function resolveFile(urlPath) {
  const cleanPath = path.normalize(decodeURIComponent(urlPath)).replace(/^([/\\])+/, '');
  const target = path.join(PUBLIC_DIR, cleanPath);
  if (!isInsidePublic(target)) return null;

  // File thật (css, js, ảnh...)
  if (fileExists(target)) return target;

  // Thư mục có index.html
  const indexInDir = path.join(target, 'index.html');
  if (fileExists(indexInDir)) return indexInDir;

  // Trang động: /san-pham/abc -> public/san-pham/index.html
  const segments = cleanPath.split(path.sep).filter(Boolean);
  for (const base of DYNAMIC_ROUTES) {
    const baseSegments = base.split('/');
    const matches = baseSegments.every((seg, i) => segments[i] === seg) && segments.length > baseSegments.length;
    if (matches) {
      const dynamicIndex = path.join(PUBLIC_DIR, ...baseSegments, 'index.html');
      if (fileExists(dynamicIndex)) return dynamicIndex;
    }
  }
  return null;
}

function sendFile(res, filePath, statusCode) {
  const ext = path.extname(filePath).toLowerCase();
  const headers = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
  // Ảnh, CSS, JS cho cache ngắn; HTML luôn tải mới
  // Server dev: HTML, CSS, JS luôn tải mới để sửa giao diện thấy ngay; chỉ ảnh/phông mới cache ngắn
  headers['Cache-Control'] = ['.html', '.css', '.js'].includes(ext) ? 'no-cache' : 'public, max-age=300';
  res.writeHead(statusCode, headers);
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end('Method Not Allowed');
  }
  const urlPath = req.url.split('?')[0];
  let filePath = null;
  try {
    filePath = resolveFile(urlPath);
  } catch (error) {
    filePath = null; // URL lỗi mã hoá
  }
  if (filePath) return sendFile(res, filePath, 200);
  return sendFile(res, path.join(PUBLIC_DIR, '404.html'), 404);
});

server.listen(PORT, () => {
  console.log('Tiệm Bánh Mây (server tĩnh FE) đang chạy tại http://localhost:' + PORT);
  console.log('------------------------------------------------------------------------');
  console.log('[LƯU Ý] Frontend hiện mặc định dùng API thật (USE_MOCK = false).');
  console.log('  - Để chạy đầy đủ với Backend + MySQL:  cd backend && npm start  -> mở http://localhost:4000');
  console.log('  - Để xem bản demo tĩnh (mock localStorage):  mở http://localhost:' + PORT + '/?mock=1');
  console.log('------------------------------------------------------------------------');
});
