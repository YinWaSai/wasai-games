import { ANALYTICS } from '../../src/config/analytics.js';

export const TIMEZONE = ANALYTICS.timezone;
export const MAX_EVENT_BYTES = ANALYTICS.maxEventBytes;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const GAME_PATH = /^\/game\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/;
const HOSTNAME = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i;

export function jsonResponse(body, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

/** Calendar days are always China time, including requests made around UTC midnight. */
export function chinaDay(now = new Date()) {
  return new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function addDays(day, offset) {
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
}

export function periodFor(days, now = new Date()) {
  const end = chinaDay(now);
  return { days, start: addDays(end, 1 - days), end };
}

export function isBot(request) {
  return /bot\b|crawler|spider|headless|lighthouse|slurp|bingpreview|facebookexternalhit|preview\b/i.test(
    request.headers.get('User-Agent') || ''
  );
}

export function validateEvent(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (typeof input.id !== 'string' || typeof input.visitor !== 'string' || !UUID.test(input.id) || !UUID.test(input.visitor)) return null;
  if (input.type !== 'pageview' && input.type !== 'download') return null;
  if (typeof input.path !== 'string' || input.path.length > 200) return null;
  const game = input.path.match(GAME_PATH);
  if (input.path !== '/' && input.path !== '/about/' && !game) return null;
  if (!['mobile', 'tablet', 'desktop'].includes(input.device)) return null;
  if (typeof input.referrer !== 'string' || (input.referrer !== '' && !HOSTNAME.test(input.referrer))) return null;
  if (input.type === 'download' && (!game || input.slug !== game[1])) return null;
  return {
    id: input.id.toLowerCase(),
    visitor: input.visitor.toLowerCase(),
    type: input.type,
    path: input.path,
    slug: input.type === 'download' ? game[1] : '',
    referrer: input.referrer.toLowerCase(),
    device: input.device,
  };
}

/** Read incrementally so a request without Content-Length cannot allocate an unbounded body. */
export async function readEventBody(request) {
  const length = Number(request.headers.get('Content-Length') || 0);
  if (length > MAX_EVENT_BYTES) throw new RangeError('body-too-large');
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_EVENT_BYTES) {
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

export async function hashVisitor(visitor, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(`analytics:${visitor}`)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function recordEvent(db, event, secret, now = new Date()) {
  const visitor = await hashVisitor(event.visitor, secret);
  const result = await db.prepare(`INSERT OR IGNORE INTO analytics_events
    (id, type, path, visitor, slug, referrer, device, day, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
    event.id, event.type, event.path, visitor, event.slug, event.referrer, event.device,
    chinaDay(now), now.toISOString()
  ).run();
  if (result.success === false) throw new Error('analytics-insert-failed');
}

export async function getTraffic(db, period) {
  const where = 'day >= ? AND day <= ?';
  const query = (sql) => db.prepare(sql).bind(period.start, period.end);
  const results = await db.batch([
    query(`SELECT SUM(type = 'pageview') AS pageviews,
      COUNT(DISTINCT CASE WHEN type = 'pageview' THEN visitor END) AS visitors,
      SUM(type = 'download') AS downloads FROM analytics_events WHERE ${where}`),
    query(`SELECT day AS date, SUM(type = 'pageview') AS pageviews,
      COUNT(DISTINCT CASE WHEN type = 'pageview' THEN visitor END) AS visitors,
      SUM(type = 'download') AS downloads FROM analytics_events WHERE ${where} GROUP BY day ORDER BY day`),
    query(`SELECT path, COUNT(*) AS pageviews, COUNT(DISTINCT visitor) AS visitors
      FROM analytics_events WHERE ${where} AND type = 'pageview'
      GROUP BY path ORDER BY pageviews DESC, path LIMIT 50`),
    query(`SELECT slug, COUNT(*) AS clicks FROM analytics_events
      WHERE ${where} AND type = 'download' GROUP BY slug ORDER BY clicks DESC, slug LIMIT 50`),
    query(`SELECT referrer AS name, COUNT(*) AS pageviews FROM analytics_events
      WHERE ${where} AND type = 'pageview' GROUP BY referrer ORDER BY pageviews DESC, referrer LIMIT 20`),
    query(`SELECT device AS name, COUNT(*) AS pageviews FROM analytics_events
      WHERE ${where} AND type = 'pageview' GROUP BY device ORDER BY pageviews DESC, device`),
    db.prepare("SELECT value FROM analytics_meta WHERE key = 'tracking_since'"),
  ]);
  if (results.some((result) => result.success === false)) throw new Error('analytics-query-failed');
  const rows = results.map((result) => result.results || []);
  const summary = rows[0][0] || {};
  const byDate = new Map(rows[1].map((row) => [row.date, row]));
  const series = Array.from({ length: period.days }, (_, offset) => {
    const date = addDays(period.start, offset);
    return byDate.get(date) || { date, pageviews: 0, visitors: 0, downloads: 0 };
  });
  return {
    trackingSince: rows[6][0]?.value || null,
    traffic: {
      pageviews: Number(summary.pageviews || 0),
      visitors: Number(summary.visitors || 0),
      downloads: Number(summary.downloads || 0),
      series,
      pages: rows[2],
      downloadsByGame: rows[3],
      referrers: rows[4],
      devices: rows[5],
    },
  };
}
