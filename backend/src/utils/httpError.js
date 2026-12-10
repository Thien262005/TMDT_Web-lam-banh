// httpError.js – lỗi nghiệp vụ có mã HTTP + `code` thống nhất theo api-contract:
//   { "code": "STRING_CODE", "message": "Thông báo tiếng Việt", "details"?: {...} }
export class HttpError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new HttpError(400, code, message, details);
export const unauthorized = (message = 'Vui lòng đăng nhập để tiếp tục.') => new HttpError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = 'Bạn không có quyền thực hiện thao tác này.', details) => new HttpError(403, 'FORBIDDEN', message, details);
export const notFound = (code, message) => new HttpError(404, code, message);
export const conflict = (code, message, details) => new HttpError(409, code, message, details);

// Bọc handler async để mọi lỗi (throw / reject) đều chuyển tới errorHandler
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
