// aiService.js – tầng tích hợp nhà cung cấp AI (Google Gemini API qua biến môi trường).
// Không hardcode API key; có timeout, xử lý lỗi / hết hạn mức để tầng gọi fallback an toàn.
import { env } from '../config/env.js';

export function isAiConfigured() {
  return Boolean(env.ai.apiKey && env.ai.provider === 'gemini');
}

function toGeminiContents(messages = []) {
  return messages
    .filter((m) => m && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({
      role: m.role === 'assistant' || m.role === 'model' ? 'model' : 'user',
      parts: [{ text: m.text.trim().slice(0, 2000) }],
    }));
}

function extractTextFromGeminiResponse(payload) {
  const parts = payload?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  // Bỏ qua các phần suy luận nội bộ (thought: true) của dòng Gemini 2.5+ để không làm hỏng JSON/câu trả lời
  const answerParts = parts.filter((p) => !p?.thought && typeof p?.text === 'string');
  const source = answerParts.length > 0 ? answerParts : parts.filter((p) => typeof p?.text === 'string');
  return source
    .map((p) => p.text)
    .join('')
    .trim();
}

function stripMarkdownJsonFence(text) {
  const trimmed = String(text || '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function parseGeminiJson(text) {
  const cleaned = stripMarkdownJsonFence(text);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('INVALID_JSON');
  }
}

/**
 * Gọi Google Gemini generateContent API.
 * Luôn trả về object { ok, text?, json?, reason?, status? } thay vì ném lỗi làm sập endpoint.
 */
export async function generateGemini({
  systemInstruction = '',
  messages = [],
  temperature = 0.4,
  maxOutputTokens = 700,
  expectJson = false,
} = {}) {
  if (!isAiConfigured()) {
    return { ok: false, reason: 'AI_NOT_CONFIGURED' };
  }

  const contents = toGeminiContents(messages);
  if (contents.length === 0) {
    return { ok: false, reason: 'EMPTY_MESSAGES' };
  }

  const modelPath = encodeURIComponent(env.ai.model);
  const url = `${env.ai.baseUrl}/models/${modelPath}:generateContent`;

  // Dòng Gemini 2.5 Flash mặc định bật thinking (có thể mất >15s gây timeout hoặc ăn hết token JSON).
  // Tắt thinkingBudget=0 cho gemini-2.5-flash* giúp phản hồi JSON nhanh ~1-2 giây và không cắt cụt.
  const isGemini25Flash = /^gemini-2\.5-flash/i.test(String(env.ai.model || ''));
  const effectiveMaxTokens = isGemini25Flash
    ? Math.max(Number(maxOutputTokens) || 700, 1024)
    : Math.max(Number(maxOutputTokens) || 700, 2048);

  const body = {
    contents,
    generationConfig: {
      temperature,
      maxOutputTokens: effectiveMaxTokens,
      ...(expectJson ? { responseMimeType: 'application/json' } : {}),
      ...(isGemini25Flash ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };
  if (systemInstruction) {
    body.systemInstruction = { parts: [{ text: systemInstruction }] };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), env.ai.timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.ai.apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      let errMsg = `HTTP_${response.status}`;
      try {
        const errJson = await response.json();
        errMsg = errJson?.error?.status || errJson?.error?.message || errMsg;
      } catch { /* bỏ qua nếu body không phải JSON */ }
      console.warn(`[AI] Gemini trả lỗi (${response.status}): ${String(errMsg).slice(0, 120)}`);
      return {
        ok: false,
        reason: response.status === 429 ? 'AI_QUOTA_EXCEEDED' : 'AI_PROVIDER_ERROR',
        status: response.status,
      };
    }

    const payload = await response.json();
    const text = extractTextFromGeminiResponse(payload);
    if (!text) {
      return { ok: false, reason: 'AI_EMPTY_RESPONSE' };
    }

    if (expectJson) {
      try {
        const parsed = parseGeminiJson(text);
        return { ok: true, text, json: parsed };
      } catch {
        const finishReason = payload?.candidates?.[0]?.finishReason || 'UNKNOWN';
        console.warn(`[AI] Gemini không trả JSON hợp lệ (finishReason=${finishReason}), chuyển sang fallback.`);
        return { ok: false, reason: 'AI_INVALID_JSON', text };
      }
    }

    return { ok: true, text };
  } catch (error) {
    const isTimeout = error?.name === 'AbortError';
    console.warn(`[AI] Lỗi gọi Gemini (${isTimeout ? 'timeout' : 'network'}): ${error?.message || 'unknown'}`);
    return {
      ok: false,
      reason: isTimeout ? 'AI_TIMEOUT' : 'AI_NETWORK_ERROR',
    };
  } finally {
    clearTimeout(timer);
  }
}
