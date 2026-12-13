// chatHistoryService.js – liệt kê, xem chi tiết và xoá lịch sử phiên chat AI trong MySQL
// Luôn kiểm tra đúng quyền sở hữu (user_id + scope) để không lộ hội thoại giữa các tài khoản.
import { pool, query, queryOne } from '../config/db.js';
import { HttpError } from '../utils/httpError.js';
import { parseId, toApiId } from '../utils/ids.js';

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
    id: toApiId('cs', r.id),
    scope: r.scope,
    title: truncate(r.first_user_msg || r.last_msg || 'Cuộc trò chuyện', 68),
    lastMessage: truncate(r.last_msg || '', 90),
    messageCount: Number(r.message_count) || 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function getChatSessionDetail(rawSessionId, userId, scope) {
  const sid = parseId('cs', rawSessionId);
  if (!sid) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }

  const session = await queryOne(
    'SELECT id, user_id, scope, created_at, updated_at FROM chat_sessions WHERE id = ? AND user_id = ? AND scope = ? LIMIT 1',
    [sid, userId, scope],
  );
  if (!session) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }

  const msgRows = await query(
    'SELECT id, sender, content, metadata_json, created_at FROM chat_messages WHERE session_id = ? ORDER BY id ASC',
    [sid],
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

    // scope === 'customer'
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
    sessionId: toApiId('cs', session.id),
    scope: session.scope,
    createdAt: session.created_at,
    updatedAt: session.updated_at,
    messages,
  };
}

export async function deleteChatSession(rawSessionId, userId, scope) {
  const sid = parseId('cs', rawSessionId);
  if (!sid) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }
  const [res] = await pool.query(
    'DELETE FROM chat_sessions WHERE id = ? AND user_id = ? AND scope = ?',
    [sid, userId, scope],
  );
  if (!res.affectedRows) {
    throw new HttpError(404, 'CHAT_SESSION_NOT_FOUND', 'Không tìm thấy cuộc trò chuyện.');
  }
  return { ok: true };
}

