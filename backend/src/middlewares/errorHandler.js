// errorHandler.js – mọi lỗi đều trả về { code, message, details? } đúng api-contract.
import { HttpError } from '../utils/httpError.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ code: 'NOT_FOUND', message: 'Không tìm thấy đường dẫn yêu cầu.' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err instanceof HttpError) {
    const body = { code: err.code, message: err.message };
    if (err.details !== undefined) body.details = err.details;
    return res.status(err.status).json(body);
  }

  // Lỗi của body-parser
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ code: 'INVALID_JSON', message: 'Dữ liệu gửi lên không phải JSON hợp lệ.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ code: 'PAYLOAD_TOO_LARGE', message: 'Dữ liệu gửi lên quá lớn.' });
  }

  // Lỗi của multer (upload)
  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ code: 'FILE_TOO_LARGE', message: 'Ảnh quá lớn, vượt quá dung lượng cho phép.' });
    }
    return res.status(400).json({ code: 'INVALID_UPLOAD', message: 'Tệp tải lên không hợp lệ.' });
  }

  // Lỗi ràng buộc MySQL mà tầng nghiệp vụ chưa bắt trước (phòng race condition)
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ code: 'DUPLICATE_ENTRY', message: 'Dữ liệu đã tồn tại.' });
  }
  if (err.code === 'ER_ROW_IS_REFERENCED_2') {
    return res.status(409).json({ code: 'IN_USE', message: 'Dữ liệu đang được sử dụng nên không thể xoá.' });
  }

  console.error(`[lỗi] ${req.method} ${req.originalUrl}`, err);
  return res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Máy chủ gặp sự cố. Vui lòng thử lại sau.' });
}
