// authService.js – nghiệp vụ tài khoản: đăng ký, đăng nhập, quên/đặt lại/đổi mật khẩu, hồ sơ, địa chỉ.
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { pool, withTransaction } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { toApiId } from '../utils/ids.js';
import { recordAudit } from '../utils/audit.js';
import { sendResetCodeEmail } from '../utils/mailer.js';
import {
  assertValid, cleanText, isPlainObject, normalizePhone, passwordProblem,
  requiredText, validateEmail, validateName, validatePhone, validationError,
} from '../utils/validate.js';
import { findUserByEmail, findUserById, buildPublicUser, replaceAddresses } from './userService.js';
import { signToken } from '../middlewares/auth.js';

const hashPassword = (plain) => bcrypt.hash(plain, env.bcryptRounds);
// So khớp với hash giả khi email không tồn tại -> thời gian phản hồi không lộ email nào đã đăng ký
const DUMMY_HASH = bcrypt.hashSync('khong-ton-tai-Aa1', env.bcryptRounds);

const RESET_CODE_MINUTES = 15;
const MAX_WRONG_CODES = 5;
const wrongCodeAttempts = new Map(); // userId -> { count, expiresAt } (bộ nhớ tiến trình; đủ cho đồ án)

const asBody = (value) => (isPlainObject(value) ? value : {});
const normalizeEmail = (value) => cleanText(value).toLowerCase();

function weakPassword(value) {
  const problem = passwordProblem(value);
  if (problem) throw new HttpError(400, 'WEAK_PASSWORD', problem);
}

export async function register(input, req) {
  const body = asBody(input);
  const email = normalizeEmail(body.email);
  assertValid({
    fullName: validateName(body.fullName),
    email: validateEmail(email),
    phone: validatePhone(body.phone),
  });
  weakPassword(body.password);

  const passwordHash = await hashPassword(String(body.password));
  let insertId;
  try {
    // Vai trò LUÔN là 'customer' – không bao giờ đọc từ body (chống tự nâng quyền)
    const [result] = await pool.query(
      `INSERT INTO users (full_name, email, phone, password_hash, role, status, must_change_password)
       VALUES (?, ?, ?, ?, 'customer', 'active', 0)`,
      [cleanText(body.fullName), email, normalizePhone(body.phone), passwordHash],
    );
    insertId = result.insertId;
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'EMAIL_EXISTS', 'Email này đã được đăng ký trước đó.');
    throw error;
  }
  const row = await findUserById(insertId);
  return { user: await buildPublicUser(row), token: signToken(row) };
}

export async function login(input, req) {
  const body = asBody(input);
  const email = normalizeEmail(body.email);
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) throw validationError('Vui lòng nhập email và mật khẩu.');

  const row = await findUserByEmail(email);
  const matched = password.length <= 200 && (await bcrypt.compare(password, row ? row.password_hash : DUMMY_HASH));
  const isStaffAttempt = Boolean(row && row.is_staff);
  const audit = (action, result, detail) => recordAudit({
    userId: row.id, action, targetType: 'user', targetId: toApiId('u', row.id), detail, result,
  }, req);

  if (!row || !matched) {
    if (isStaffAttempt) await audit('auth.login_failed', 'failed', { reason: 'INVALID_CREDENTIALS' });
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
  }
  if (row.status === 'locked') {
    if (isStaffAttempt) await audit('auth.login_failed', 'failed', { reason: 'ACCOUNT_LOCKED' });
    throw new HttpError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khoá. Vui lòng liên hệ cửa hàng.');
  }
  if (isStaffAttempt) await audit('auth.login_success', 'success', { channel: 'web' });
  return { user: await buildPublicUser(row), token: signToken(row) };
}

/* ---------- Quên / đặt lại mật khẩu bằng mã OTP 6 số ---------- */

// Chỉ lưu HMAC của mã (không lưu mã gốc); gắn userId để cùng một mã của 2 người không bao giờ trùng nhau
const codeHash = (userId, code) => crypto.createHmac('sha256', env.jwtSecret).update(`${userId}:${code}`).digest('hex');

export async function requestPasswordReset(input) {
  const email = normalizeEmail(asBody(input).email);
  assertValid({ email: validateEmail(email) });

  const row = await findUserByEmail(email);
  if (!row) throw new HttpError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản với email này.');
  if (row.status === 'locked') throw new HttpError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khoá. Vui lòng liên hệ cửa hàng.');

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  await withTransaction(async (conn) => {
    await conn.query('DELETE FROM password_reset_tokens WHERE user_id = ?', [row.id]);
    await conn.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ${RESET_CODE_MINUTES} MINUTE))`,
      [row.id, codeHash(row.id, code)],
    );
  });
  wrongCodeAttempts.delete(row.id);
  await sendResetCodeEmail(row.email, code);
  return env.exposeResetCode ? { ok: true, demoCode: code } : { ok: true };
}

export async function resetPassword(input, req) {
  const body = asBody(input);
  const email = normalizeEmail(body.email);
  assertValid({ email: validateEmail(email) });
  const code = String(body.code ?? '').trim();
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'INVALID_OTP', 'Mã xác nhận gồm 6 chữ số.');
  weakPassword(body.newPassword);

  const row = await findUserByEmail(email);
  if (!row) throw new HttpError(404, 'USER_NOT_FOUND', 'Không tìm thấy tài khoản.');
  if (row.status === 'locked') throw new HttpError(403, 'ACCOUNT_LOCKED', 'Tài khoản đã bị khoá. Vui lòng liên hệ cửa hàng.');

  // Chặn dò mã: sai 5 lần thì huỷ mã hiện tại, phải xin mã mới
  const tries = wrongCodeAttempts.get(row.id);
  if (tries && tries.expiresAt > Date.now() && tries.count >= MAX_WRONG_CODES) {
    await pool.query('DELETE FROM password_reset_tokens WHERE user_id = ?', [row.id]);
    throw new HttpError(429, 'TOO_MANY_REQUESTS', 'Bạn nhập sai mã quá nhiều lần. Vui lòng yêu cầu mã mới.');
  }

  const newHash = await hashPassword(String(body.newPassword));
  const ok = await withTransaction(async (conn) => {
    const [found] = await conn.query(
      `SELECT id FROM password_reset_tokens
       WHERE user_id = ? AND token_hash = ? AND used_at IS NULL AND expires_at > NOW()
       LIMIT 1 FOR UPDATE`,
      [row.id, codeHash(row.id, code)],
    );
    if (found.length === 0) return false;
    await conn.query('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [newHash, row.id]);
    await conn.query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL', [row.id]);
    return true;
  });

  if (!ok) {
    const current = tries && tries.expiresAt > Date.now() ? tries : { count: 0, expiresAt: Date.now() + RESET_CODE_MINUTES * 60 * 1000 };
    current.count += 1;
    wrongCodeAttempts.set(row.id, current);
    throw new HttpError(400, 'INVALID_OTP', 'Mã xác nhận không đúng hoặc đã hết hạn.');
  }
  wrongCodeAttempts.delete(row.id);
  if (row.is_staff) {
    await recordAudit({
      userId: row.id, action: 'staff.password_change', targetType: 'user', targetId: toApiId('u', row.id),
      detail: { firstLoginReset: false, via: 'forgot_password' },
    }, req);
  }
  return { ok: true };
}

/* ---------- Tài khoản đang đăng nhập ---------- */

export async function getMe(userId) {
  return buildPublicUser(await findUserById(userId));
}

export async function updateProfile(userId, input) {
  const body = asBody(input);
  const current = await findUserById(userId);
  const fullName = body.fullName === undefined ? current.full_name : cleanText(body.fullName);
  const phone = body.phone === undefined ? current.phone : normalizePhone(body.phone);
  assertValid({ fullName: validateName(fullName), phone: validatePhone(phone) });
  await pool.query('UPDATE users SET full_name = ?, phone = ? WHERE id = ?', [fullName, phone, userId]);
  return buildPublicUser(await findUserById(userId));
}

export async function changePassword(userId, input, req) {
  const body = asBody(input);
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  weakPassword(newPassword);
  if (newPassword === currentPassword) {
    throw new HttpError(400, 'SAME_PASSWORD', 'Mật khẩu mới không được trùng mật khẩu hiện tại.');
  }
  const row = await findUserById(userId);
  if (!currentPassword || !(await bcrypt.compare(currentPassword, row.password_hash))) {
    throw new HttpError(400, 'WRONG_PASSWORD', 'Mật khẩu hiện tại chưa chính xác.');
  }
  await pool.query('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', [await hashPassword(newPassword), userId]);

  if (row.is_staff) {
    await recordAudit({
      userId, action: 'staff.password_change', targetType: 'user', targetId: toApiId('u', userId),
      detail: { firstLoginReset: Boolean(row.must_change_password) },
    }, req);
  }
  return { ok: true, user: await buildPublicUser(await findUserById(userId)) };
}

export async function saveAddresses(userId, input) {
  const list = asBody(input).addresses;
  if (!Array.isArray(list)) throw validationError('Danh sách địa chỉ không hợp lệ.');
  if (list.length > 10) throw validationError('Mỗi tài khoản chỉ lưu tối đa 10 địa chỉ.');

  const cleaned = list.map((raw, index) => {
    const a = asBody(raw);
    const item = {
      label: cleanText(a.label) || 'Nhà riêng',
      fullName: cleanText(a.fullName),
      phone: normalizePhone(a.phone),
      line: cleanText(a.line),
      ward: cleanText(a.ward),
      district: cleanText(a.district),
      city: cleanText(a.city) || 'TP. Hồ Chí Minh',
      isDefault: a.isDefault === true || a.isDefault === 1,
    };
    const errors = {
      label: requiredText(item.label, 'tên gợi nhớ', 30),
      fullName: validateName(item.fullName),
      phone: validatePhone(item.phone),
      line: requiredText(item.line, 'số nhà, tên đường', 120),
      ward: requiredText(item.ward, 'phường/xã', 60),
      district: requiredText(item.district, 'quận/huyện', 60),
      city: requiredText(item.city, 'tỉnh/thành phố', 60),
    };
    const first = Object.values(errors).find(Boolean);
    if (first) throw validationError(`Địa chỉ #${index + 1}: ${first}`, errors);
    return item;
  });

  await replaceAddresses(userId, cleaned);
  return getMe(userId);
}
