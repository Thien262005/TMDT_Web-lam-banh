// config.js – cấu hình chung của frontend (chỉ gọi API thật từ Express backend tại /api)
export const API_URL = '/api';

export const SHOP_NAME = 'Tiệm Bánh Mây';
export const SHOP_URL = typeof window !== 'undefined' && window.location && window.location.origin
  ? window.location.origin
  : 'http://localhost:4000';
export const HOTLINE = '1900 6868';
export const SHOP_EMAIL = 'xinchao@tiembanhmay.vn';
export const SHOP_ADDRESS = '25 Nguyễn Thị Minh Khai, Quận 1, TP. Hồ Chí Minh';
