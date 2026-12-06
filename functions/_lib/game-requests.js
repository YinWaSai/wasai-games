import { REQUESTS } from '../../src/config/requests.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const SINGLE_LINE = /[\r\n\t]/;
const FIELDS = `id, game, contact_type AS contactType, contact, notes, status,
  created_at AS createdAt, reply_due_at AS replyDueAt, replied_at AS repliedAt`;

/** Additive schema only. Existing analytics tables and records are untouched.
 * Keep this equivalent to migrations/0002_game_requests.sql (verified in tests). */
export const GAME_REQUEST_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS game_requests (
    id TEXT PRIMARY KEY,
    game TEXT NOT NULL CHECK (length(game) BETWEEN 1 AND 120),
    contact_type TEXT NOT NULL CHECK (contact_type IN ('qq', 'wechat', 'email')),
    contact TEXT NOT NULL CHECK (length(contact) BETWEEN 1 AND 254),
    notes TEXT NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'replied')),
    created_at TEXT NOT NULL,
    reply_due_at TEXT NOT NULL,
    replied_at TEXT,
    source_hash TEXT,
    contact_hash TEXT
  );`,
  'CREATE INDEX IF NOT EXISTS game_requests_status_created ON game_requests(status, created_at);',
  'CREATE INDEX IF NOT EXISTS game_requests_created ON game_requests(created_at);',
  'CREATE INDEX IF NOT EXISTS game_requests_source_created ON game_requests(source_hash, created_at);',
  'CREATE INDEX IF NOT EXISTS game_requests_contact_created ON game_requests(contact_hash, created_at);',
  `CREATE TRIGGER IF NOT EXISTS game_requests_digest_cleanup
    AFTER INSERT ON game_requests
    BEGIN
      UPDATE game_requests SET source_hash = NULL, contact_hash = NULL
      WHERE created_at < strftime('%Y-%m-%dT%H:%M:%fZ', NEW.created_at, '-24 hours')
        AND (source_hash IS NOT NULL OR contact_hash IS NOT NULL);
    END;`,
];

const initialization = new WeakMap();

/** Concurrent first requests share initialization; failure can be retried.
 * No success is returned until D1 confirms all additive statements succeeded. */
export async function ensureGameRequestsSchema(db) {
  let pending = initialization.get(db);
  if (!pending) {
    pending = (async () => {
      const results = await db.batch(GAME_REQUEST_SCHEMA.map((sql) => db.prepare(sql)));
      if (results.length !== GAME_REQUEST_SCHEMA.length) throw new Error('request-schema-unavailable');
      results.forEach(successful);
    })();
    initialization.set(db, pending);
  }
  try {
    await pending;
  } catch (error) {
    if (initialization.get(db) === pending) initialization.delete(db);
    throw error;
  }
}

export class RequestValidationError extends Error {
  constructor(message, field = '') {
    super(message);
    this.field = field;
  }
}

function normalizedText(value, field, label, maximum, optional = false) {
  if (optional && value === undefined) return '';
  if (typeof value !== 'string') throw new RequestValidationError(`请填写${label}。`, field);
  const text = value.trim().normalize('NFC');
  if ((!optional && !text) || text.length > maximum || CONTROL.test(text)) {
    throw new RequestValidationError(`${label}${optional ? '' : '不能为空，且'}最多 ${maximum} 个字符。`, field);
  }
  return text;
}

export function validateGameRequest(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new RequestValidationError('提交内容格式不正确，请重新填写。');
  if (typeof input.id !== 'string' || !UUID.test(input.id)) throw new RequestValidationError('提交编号无效，请刷新页面后重试。');
  if (input.website !== undefined && (typeof input.website !== 'string' || input.website.trim())) {
    throw new RequestValidationError('提交内容无效，请重新填写。');
  }
  const game = normalizedText(input.game, 'game', '游戏名称', REQUESTS.maxGameLength);
  if (SINGLE_LINE.test(game)) throw new RequestValidationError('游戏名称请填写在同一行。', 'game');
  const notes = normalizedText(input.notes, 'notes', '补充说明', REQUESTS.maxNotesLength, true);
  if (!REQUESTS.contactTypes.some((type) => type.value === input.contactType)) {
    throw new RequestValidationError('请选择 QQ、微信或邮箱作为联系方式。', 'contactType');
  }
  const contact = normalizedText(input.contact, 'contact', '联系方式', 254);
  const emailLocal = contact.split('@')[0];
  const valid = input.contactType === 'qq'
    ? /^[1-9][0-9]{4,11}$/.test(contact)
    : input.contactType === 'wechat'
      ? /^[a-zA-Z][-_a-zA-Z0-9]{5,19}$/.test(contact)
      : emailLocal.length <= 64 && !emailLocal.startsWith('.') && !emailLocal.endsWith('.') && !emailLocal.includes('..') &&
        /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/.test(contact);
  if (!valid) {
    const message = input.contactType === 'qq' ? '请填写正确的 QQ 号（5–12 位数字）。'
      : input.contactType === 'wechat' ? '请填写正确的微信号（6–20 位，以字母开头）。'
        : '请填写正确的邮箱地址。';
    throw new RequestValidationError(message, 'contact');
  }
  return { id: input.id.toLowerCase(), game, contactType: input.contactType, contact, notes };
}

/** Enforce actual streamed bytes even when Content-Length is absent or misleading. */
export async function readRequestBody(request) {
  if (Number(request.headers.get('Content-Length') || 0) > REQUESTS.maxBytes) throw new RangeError('body-too-large');
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > REQUESTS.maxBytes) {
        await reader.cancel();
        throw new RangeError('body-too-large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

async function digest(value, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function successful(result) {
  if (!result || result.success === false) throw new Error('request-database-unavailable');
  return result;
}

function receipt(row) {
  return { id: row.id, createdAt: row.createdAt, replyDueAt: row.replyDueAt };
}

/** Limit check and insertion occur in one SQLite statement, so parallel POSTs
 * cannot all pass an earlier non-atomic SELECT. Bound values are never SQL text. */
export async function createGameRequest(db, input, request, secret, now = new Date()) {
  const contactHash = await digest(`game-requests:contact:${input.contactType}:${input.contact.toLowerCase()}`, secret);
  const ip = (request.headers.get('CF-Connecting-IP') || '').trim().slice(0, 64);
  const sourceHash = await digest(ip ? `game-requests:source:${ip}` : `game-requests:fallback:${contactHash}`, secret);
  const createdAt = now.toISOString();
  const replyDueAt = new Date(now.getTime() + REQUESTS.replyHours * 3600000).toISOString();
  const cutoff = new Date(now.getTime() - 3600000).toISOString();
  const result = successful(await db.prepare(`INSERT OR IGNORE INTO game_requests
    (id, game, contact_type, contact, notes, status, created_at, reply_due_at, source_hash, contact_hash)
    SELECT ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?
    WHERE (SELECT COUNT(*) FROM game_requests WHERE source_hash = ? AND created_at > ?) < ?
      AND (SELECT COUNT(*) FROM game_requests WHERE contact_hash = ? AND created_at > ?) < ?
    RETURNING id, created_at AS createdAt, reply_due_at AS replyDueAt`).bind(
    input.id, input.game, input.contactType, input.contact, input.notes, createdAt, replyDueAt, sourceHash, contactHash,
    sourceHash, cutoff, REQUESTS.hourlyLimit, contactHash, cutoff, REQUESTS.hourlyLimit
  ).all());
  if (result.results?.length) return { status: 201, body: receipt(result.results[0]) };
  const existing = successful(await db.prepare(`SELECT ${FIELDS} FROM game_requests WHERE id = ?`).bind(input.id).all()).results?.[0];
  if (existing) {
    // A caller must know every original field, including the private contact,
    // before receiving the same minimal receipt. No arbitrary lookup endpoint.
    if (existing.game === input.game && existing.contactType === input.contactType &&
        existing.contact === input.contact && existing.notes === input.notes) {
      return { status: 200, body: receipt(existing) };
    }
    return { status: 409, body: { error: 'request-conflict', message: '该提交编号已使用，请刷新页面后重新提交。' } };
  }
  return { status: 429, body: { error: 'too-many-requests', message: '提交较频繁，请一小时后再试；已提交的需求会正常处理。' } };
}

export function validateRequestList(url) {
  const status = url.searchParams.get('status') || 'pending';
  const pageText = url.searchParams.get('page') || '1';
  if (!['pending', 'replied', 'all'].includes(status) || !/^[1-9][0-9]{0,6}$/.test(pageText)) {
    throw new RequestValidationError('筛选或页码无效，请重新选择。');
  }
  return { status, page: Number(pageText) };
}

export async function listGameRequests(db, { status, page }, now = new Date()) {
  const retentionCutoff = new Date(now.getTime() - REQUESTS.repliedRetentionDays * 24 * 60 * 60 * 1000).toISOString();
  successful(await db.prepare(`DELETE FROM game_requests
    WHERE status = 'replied' AND replied_at IS NOT NULL AND replied_at < ?`).bind(retentionCutoff).run());
  const where = status === 'all' ? '' : 'WHERE status = ?';
  const filter = status === 'all' ? [] : [status];
  const order = status === 'pending' ? 'ASC' : 'DESC';
  const results = await db.batch([
    db.prepare(`SELECT COUNT(*) AS total FROM game_requests ${where}`).bind(...filter),
    db.prepare(`SELECT COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pendingCount,
      COUNT(CASE WHEN status = 'pending' AND reply_due_at <= ? THEN 1 END) AS overdueCount FROM game_requests`).bind(now.toISOString()),
    db.prepare(`SELECT ${FIELDS} FROM game_requests ${where} ORDER BY created_at ${order}, id ${order} LIMIT ? OFFSET ?`)
      .bind(...filter, REQUESTS.pageSize, (page - 1) * REQUESTS.pageSize),
  ]);
  results.forEach(successful);
  return {
    items: results[2].results || [], page, total: Number(results[0].results?.[0]?.total || 0), pageSize: REQUESTS.pageSize,
    pendingCount: Number(results[1].results?.[0]?.pendingCount || 0), overdueCount: Number(results[1].results?.[0]?.overdueCount || 0),
  };
}

export function validateRequestUpdate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      typeof input.id !== 'string' || !UUID.test(input.id) || !['pending', 'replied'].includes(input.status)) {
    throw new RequestValidationError('记录编号或处理状态无效。');
  }
  return { id: input.id.toLowerCase(), status: input.status };
}

export async function updateGameRequest(db, { id, status }, now = new Date()) {
  const result = successful(await db.prepare(`UPDATE game_requests SET status = ?,
    replied_at = CASE WHEN ? = 'pending' THEN NULL WHEN status = 'replied' THEN replied_at ELSE ? END
    WHERE id = ? RETURNING ${FIELDS}`).bind(status, status, now.toISOString(), id).all());
  return result.results?.[0] || null;
}
