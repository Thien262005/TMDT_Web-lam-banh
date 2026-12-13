// upload.js – multer nhận multipart/form-data, giữ file trong RAM (buffer) để kiểm tra chữ ký ảnh
// rồi mới ghi đĩa (xem utils/images.js). Tên trường: "file".
import multer from 'multer';
import { env } from '../config/env.js';

export const uploadSingleImage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.uploadMaxBytes, files: 1, fields: 5 },
  fileFilter: (req, file, cb) => {
    // Lớp lọc sơ bộ theo MIME; lớp lọc thật là kiểm tra magic bytes ở saveImageBuffer()
    cb(null, ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype));
  },
}).single('file');
