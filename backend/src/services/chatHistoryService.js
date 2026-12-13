// chatHistoryService.js – bảo vệ, liệt kê, xem chi tiết và xoá lịch sử phiên chat AI trong MySQL.
// Dùng mã phiên mờ đã mã hoá & xác thực (AES-256-GCM SIV-style, dạng cs_<44 ký tự base64url>)
// để không lộ ID tự tăng, chống đoán mã giữa người dùng và giới hạn số tin nhắn mỗi phiên.
import crypto from 'node:crypto';
import { pool, query, queryOne } from '../config/db.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/httpError.js';

export const MAX_MESSAGES_PER_SESSION = 60;
export const MAX_STORED_REPLY_LENGTH = 4000;

const ENC_KEY = crypto.createHash('sha256').update(`tbm-chat-enc-v1:${env.jwtSecret}`).digest();
const IV_KEY = crypto.createHash('sha256').update(`tbm-chat-iv-v1:${env.jwtSecret}`).digest();

export function encodeChatSessionToken(id, scope) {
  const numId = BigInt(id);
  const plain = Buffer.alloc(9);
  plain.writeBigUInt64BE(numId, 0);
  plain[8] = scope === 'admin' ? 2 : 1;

  const iv = crypto.createHmac('sha256', IV_KEY).update(plain).digest().subarray(0, 12);
  const cipher = crypto.createCipheriv('aes-256-gcm', ENC_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  const payload = Buffer.concat([iv, encrypted, tag]);
  return 'cs_' + payload.toString('base64url');
}

export function decodeChatSessionToken(rawToken, expectedScope = null) {
  if (typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  if (!trimmed.startsWith('cs_') || trimmed.length < 36 || trimmed.length > 120) return null;
  try {
    const buf = Buffer.from(trimmed.slice(3), 'base64url');
    // 12B iv + 9B plaintext + 16B GCM authTag = 37 bytes
    if (buf.length !== 37) return null;
    const iv = buf.subarray(0, 12);
    const encrypted = buf.subarray(12, 21);
    const tag = buf.subarray(21, 37);

    const decipher = crypto.createDecipheriv('aes-256-gcm', ENC_KEY, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]);
    if (plain.length !== 9) return null;

    const id = Number(plain.readBigUInt64BE(0));
    const scope = plain[8] === 2 ? 'admin' : plain[8] === 1 ? 'customer' : null;
    if (!Number.isSafeInteger(id) || id <= 0 || !scope) return null;
    if (expectedScope && scope !== expectedScope) return null;
    return { id, scope };
  } catch {
    return null;
  }
}

export async function assertSessionMessageLimit(sessionId) {
  const row = await queryOne('SELECT COUNT(*) AS cnt FROM chat_messages WHERE session_id = ?', [sessionId]);
  const cnt = Number(row?.cnt || 0);
  if (cnt >= MAX_MESSAGES_PER_SESSION) {
    throw new HttpError(
      400,
      'CHAT_SESSION_LIMIT',
      `Phiên trò chuyện đã đạt giới hạn tối đa (${MAX_MESSAGES_PER_SESSION} tin nhắn). Vui lòng tạo cuộc trò chuyện mới.`,
    );
  }
}

/**
 * Tìm phiên chat hợp lệ thuộc đúng chủ sở hữu (hoặc tạo phiên mới nếu không truyền rawToken).
 * Nếu client truyền rawToken nhưng mã không hợp lệ, sai scope, hoặc thuộc tài khoản khác -> ném 404.
 */
export async function resolveOwnedOrNewSession(rawToken, userId, scope) {
  const hasToken = rawToken !== undefined && rawToken !== null && String(rawToken).trim() !== '';
  if (hasToken) {
    const decoded = decodeChatSessionToken(String(rawToken), scope);
    if (!decoded) {
      throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
    }
    const existing = await queryOne(
      'SELECT id, user_id, scope FROM chat_sessions WHERE id = ? AND scope = ? LIMIT 1',
      [decoded.id, scope],
    );
    if (!existing) {
      throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
    }
    if (scope === 'admin') {
      if (!userId || existing.user_id !== userId) {
        throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
      }
    } else if (existing.user_id !== null) {
      // Phiên đã gắn tài khoản: chỉ đúng chủ sở hữu mới được ghi tiếp (chặn cả user khác lẫn khách ẩn danh)
      if (!userId || existing.user_id !== userId) {
        throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
      }
    } else if (userId) {
      // Phiên vãng lai không cho user khác chiếm dụng sau khi đăng nhập
      throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
    }
    return { id: existing.id, token: encodeChatSessionToken(existing.id, scope) };
  }

  const [res] = await pool.query(
    'INSERT INTO chat_sessions (user_id, scope) VALUES (?, ?)',
    [userId ?? null, scope],
  );
  return { id: res.insertId, token: encodeChatSessionToken(res.insertId, scope) };
}

function parseMeta(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

function truncate(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return s.slice(0, max - 1).trimEnd() + '…';
}

export async function listChatSessions(userId, scope, limit = 20) {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  const rows = await query(
    `SELECT
       s.id,
       s.scope,
       s.created_at,
       s.updated_at,
       (SELECT COUNT(*) FROM chat_messages m WHERE m.session_id = s.id) AS message_count,
       (SELECT m.content FROM chat_messages m
         WHERE m.session_id = s.id AND m.sender = 'user'
         ORDER BY m.id ASC LIMIT 1) AS first_user_msg,
       (SELECT m.content FROM chat_messages m
         WHERE m.session_id = s.id
         ORDER BY m.id DESC LIMIT 1) AS last_msg
     FROM chat_sessions s
     WHERE s.user_id = ? AND s.scope = ?
     HAVING message_count > 0
     ORDER BY s.updated_at DESC, s.id DESC
     LIMIT ?`,
    [userId, scope, safeLimit],
  );

  return rows.map((r) => ({
    id: encodeChatSessionToken(r.id, r.scope),
    scope: r.scope,
    title: truncate(r.first_user_msg || r.last_msg || 'Cuộc trò chuyện', 68),
    lastMessage: truncate(r.last_msg || '', 90),
    messageCount: Number(r.message_count) || 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function getChatSessionDetail(rawSessionToken, userId, scope) {
  const decoded = decodeChatSessionToken(String(rawSessionToken || ''), scope);
  if (!decoded) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }

  const session = await queryOne(
    'SELECT id, user_id, scope, created_at, updated_at FROM chat_sessions WHERE id = ? AND scope = ? LIMIT 1',
    [decoded.id, scope],
  );
  if (!session) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }

  if (scope === 'admin') {
    if (!userId || session.user_id !== userId) {
      throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
    }
  } else if (session.user_id !== null) {
    if (!userId || session.user_id !== userId) {
      throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
    }
  } else if (userId) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }

  const msgRows = await query(
    'SELECT id, sender, content, metadata_json, created_at FROM chat_messages WHERE session_id = ? ORDER BY id ASC LIMIT ?',
    [session.id, MAX_MESSAGES_PER_SESSION],
  );

  const messages = msgRows.map((m) => {
    const meta = parseMeta(m.metadata_json);
    if (scope === 'admin') {
      if (m.sender === 'user') {
        return {
          id: m.id,
          role: 'user',
          text: m.content,
          createdAt: m.created_at,
        };
      }
      return {
        id: m.id,
        role: 'assistant',
        reply: m.content,
        table: meta.table || null,
        chart: meta.chart || null,
        aiNotice: meta.aiNotice || null,
        denied: Boolean(meta.denied),
        createdAt: m.created_at,
      };
    }

    if (m.sender === 'user') {
      return {
        id: m.id,
        role: 'user',
        text: m.content,
        createdAt: m.created_at,
      };
    }
    return {
      id: m.id,
      role: 'assistant',
      text: m.content,
      products: Array.isArray(meta.suggestedProducts) ? meta.suggestedProducts : [],
      actions: Array.isArray(meta.actions) ? meta.actions : [],
      createdAt: m.created_at,
    };
  });

  return {
    sessionId: encodeChatSessionToken(session.id, session.scope),
    scope: session.scope,
    createdAt: session.created_at,
    updatedAt: session.updated_at,
    messages,
  };
}

export async function deleteChatSession(rawSessionToken, userId, scope) {
  const decoded = decodeChatSessionToken(String(rawSessionToken || ''), scope);
  if (!decoded || !userId) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }
  const [res] = await pool.query(
    'DELETE FROM chat_sessions WHERE id = ? AND user_id = ? AND scope = ?',
    [decoded.id, userId, scope],
  );
  if (!res.affectedRows) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }
  return { ok: true };
}
