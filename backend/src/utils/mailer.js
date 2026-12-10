// mailer.js – NƠI CẮM dịch vụ gửi email (chưa cấu hình SMTP).
// Hiện tại: môi trường dev in mã OTP ra console để demo. Muốn gửi email thật, cài `nodemailer`
// và thay phần thân hàm sendResetCodeEmail bằng transporter.sendMail({...}).
import { env } from '../config/env.js';

export async function sendResetCodeEmail(to, code) {
  if (!env.isProduction) {
    console.log(`[mail] (giả lập) Mã đặt lại mật khẩu cho ${to}: ${code}`);
  } else {
    console.warn('[mail] Chưa cấu hình dịch vụ gửi email – chưa gửi được mã đặt lại mật khẩu tới khách.');
  }
}
