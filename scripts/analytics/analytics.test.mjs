import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { chinaDay, getTraffic, hashVisitor, periodFor, readEventBody, recordEvent, validateEvent } from '../../functions/_lib/analytics.js';
import { onRequest as collect } from '../../functions/api/events.js';
import { onRequest as authenticate } from '../../functions/manage/_middleware.js';
import { onRequest as stats } from '../../functions/manage/api/stats.js';
import { getComments } from '../../functions/_lib/comments.js';

const uuid = (last) => `c213129d-b913-44f7-9e90-${String(last).padStart(12, '0')}`;
const validEvent = (overrides = {}) => ({
  id: uuid(1), visitor: uuid(99), type: 'pageview', path: '/game/elden-ring/',
  referrer: 'www.google.com', device: 'desktop', ...overrides,
});

function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../migrations/0001_analytics.sql', import.meta.url), 'utf8'));
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let params = [];
      return {
        bind(...values) { params = values; return this; },
        async run() { return { success: true, meta: statement.run(...params) }; },
        async all() { return { success: true, results: statement.all(...params) }; },
      };
    },
    async batch(statements) { return Promise.all(statements.map((statement) => statement.all())); },
  };
  return { db, sqlite };
}

function request(body = validEvent(), options = {}) {
  return new Request('https://wasai.dpdns.org/api/events', {
    method: 'POST',
    headers: { Origin: 'https://wasai.dpdns.org', 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0', ...options.headers },
    body: JSON.stringify(body),
    ...Object.fromEntries(Object.entries(options).filter(([key]) => key !== 'headers')),
  });
}

test('China calendar boundaries and period include today exactly once', () => {
  assert.equal(chinaDay(new Date('2026-12-03T15:59:59Z')), '2026-12-03');
  assert.equal(chinaDay(new Date('2026-12-03T16:00:00Z')), '2026-12-04');
  assert.deepEqual(periodFor(7, new Date('2026-12-03T16:00:00Z')), { days: 7, start: '2026-11-28', end: '2026-12-04' });
});

test('event validation rejects private paths, query strings, arbitrary URLs and cross-game clicks', () => {
  assert.ok(validateEvent(validEvent()));
  assert.ok(validateEvent(validEvent({ path: '/', referrer: '' })));
  assert.ok(validateEvent(validEvent({ type: 'download', slug: 'elden-ring' })));
  for (const overrides of [
    { path: '/manage/' }, { path: '/game/elden-ring/?token=secret' }, { path: 'https://example.com/' },
    { referrer: 'https://google.com/search?q=private' }, { referrer: '127.0.0.1' }, { type: 'download', slug: 'different' },
    { type: 'download', path: '/', slug: 'elden-ring' }, { id: [uuid(1)] }, { visitor: 'invalid' }, { device: 'unknown' },
  ]) assert.equal(validateEvent(validEvent(overrides)), null, JSON.stringify(overrides));
});

test('collection rejects wrong origin and method before touching the database', async () => {
  let touched = false;
  const env = { ANALYTICS_DB: { prepare() { touched = true; throw new Error(); } }, MANAGE_PASS: 'test-secret' };
  assert.equal((await collect({ request: request(validEvent(), { headers: { Origin: 'https://evil.example' } }), env })).status, 403);
  assert.equal((await collect({ request: new Request('https://wasai.dpdns.org/api/events'), env })).status, 405);
  assert.equal((await collect({ request: request(validEvent(), { headers: { 'Content-Type': 'text/html' } }), env })).status, 415);
  assert.equal(touched, false);
});

test('body size checks cover both Content-Length and streamed actual bytes', async () => {
  assert.equal((await collect({ request: request({ x: 'a'.repeat(3000) }), env: { ANALYTICS_DB: {}, MANAGE_PASS: 'x' } })).status, 413);
  await assert.rejects(() => readEventBody(request(validEvent(), { headers: { 'Content-Length': '3000' } })), RangeError);
});

test('bots are ignored and missing configuration never fabricates success', async () => {
  assert.equal((await collect({ request: request(validEvent(), { headers: { 'User-Agent': 'Googlebot/2.1' } }), env: {} })).status, 204);
  assert.equal((await collect({ request: request(), env: {} })).status, 503);
});

test('configured edge rate limiter blocks valid event writes by Cloudflare client address', async () => {
  let writes = 0;
  let key;
  const env = {
    MANAGE_PASS: 'test-secret',
    ANALYTICS_DB: { prepare() { return { bind() { return this; }, async run() { writes += 1; return { success: true }; } }; } },
    ANALYTICS_RATE_LIMITER: { async limit(input) { key = input.key; return { success: false }; } },
  };
  const response = await collect({
    request: request(validEvent(), { headers: { 'CF-Connecting-IP': '203.0.113.8' } }),
    env,
  });

  assert.equal(response.status, 429);
  assert.equal(key, '203.0.113.8');
  assert.equal(writes, 0);
});

test('event IDs are idempotent; period UV deduplicates browsers across days', async (t) => {
  const { db, sqlite } = database();
  t.after(() => sqlite.close());
  const first = validateEvent(validEvent());
  await recordEvent(db, first, 'test-secret', new Date('2026-12-03T17:00:00Z'));
  await recordEvent(db, first, 'test-secret', new Date('2026-12-03T17:00:01Z'));
  await recordEvent(db, validateEvent(validEvent({ id: uuid(2) })), 'test-secret', new Date('2026-12-04T17:00:00Z'));
  await recordEvent(db, validateEvent(validEvent({ id: uuid(3), visitor: uuid(100), path: '/' })), 'test-secret', new Date('2026-12-04T18:00:00Z'));
  await recordEvent(db, validateEvent(validEvent({ id: uuid(4), type: 'download', slug: 'elden-ring' })), 'test-secret', new Date('2026-12-04T18:00:01Z'));
  const { traffic, trackingSince } = await getTraffic(db, periodFor(7, new Date('2026-12-04T18:00:02Z')));
  assert.equal(traffic.pageviews, 3);
  assert.equal(traffic.visitors, 2);
  assert.equal(traffic.downloads, 1);
  assert.equal(traffic.series.length, 7);
  assert.equal(traffic.series.reduce((sum, row) => sum + row.visitors, 0), 3);
  assert.deepEqual(traffic.downloadsByGame.map((row) => ({ ...row })), [{ slug: 'elden-ring', clicks: 1 }]);
  assert.equal(trackingSince, '2026-12-03T17:00:00.000Z');
  const saved = sqlite.prepare('SELECT visitor FROM analytics_events LIMIT 1').get().visitor;
  assert.equal(saved.length, 64);
  assert.notEqual(saved, first.visitor);
  assert.equal(saved, await hashVisitor(first.visitor, 'test-secret'));
  assert.notEqual(saved, await hashVisitor(first.visitor, 'different-secret'));
});

test('daily retention deletes old details while preserving original tracking start', async (t) => {
  const { db, sqlite } = database();
  t.after(() => sqlite.close());
  await recordEvent(db, validateEvent(validEvent()), 'test-secret', new Date('2026-01-01T00:00:00Z'));
  await recordEvent(db, validateEvent(validEvent({ id: uuid(2) })), 'test-secret', new Date('2026-12-04T00:00:00Z'));
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM analytics_events').get().n, 1);
  const { trackingSince } = await getTraffic(db, periodFor(1, new Date('2026-12-04T00:00:00Z')));
  assert.equal(trackingSince, '2026-01-01T00:00:00.000Z');
});

test('successful collection stores only whitelisted fields and returns no event data', async (t) => {
  const { db, sqlite } = database();
  t.after(() => sqlite.close());
  const response = await collect({ request: request(validEvent({ ip: '1.2.3.4', password: 'do-not-store' })), env: { ANALYTICS_DB: db, MANAGE_PASS: 'test-secret' } });
  assert.equal(response.status, 204);
  assert.equal(await response.text(), '');
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM analytics_events').get().n, 1);
  const rows = JSON.stringify(sqlite.prepare('SELECT * FROM analytics_events').all());
  assert.equal(rows.includes('1.2.3.4'), false);
  assert.equal(rows.includes('do-not-store'), false);
});

test('stats enforce supported ranges and expose database errors as unavailable', async (t) => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ message: 'unavailable' }, { status: 503 });
  t.after(() => { globalThis.fetch = previous; });
  const req = (days) => new Request(`https://example.com/manage/api/stats?days=${days}`);
  assert.equal((await stats({ request: req('999'), env: {} })).status, 400);
  assert.equal((await stats({ request: req('7'), env: {} })).status, 503);
  const response = await stats({ request: req('7'), env: { ANALYTICS_DB: { prepare() { throw new Error('private-db-details'); } } } });
  assert.equal(response.status, 503);
  assert.equal((await response.text()).includes('private-db-details'), false);
});

test('empty configured database yields genuine zero metrics with complete calendar series', async (t) => {
  const previous = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ message: 'unavailable' }, { status: 503 });
  t.after(() => { globalThis.fetch = previous; });
  const { db, sqlite } = database();
  t.after(() => sqlite.close());
  const response = await stats({ request: new Request('https://example.com/manage/api/stats?days=30'), env: { ANALYTICS_DB: db } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const result = await response.json();
  assert.equal(result.trackingSince, null);
  assert.equal(result.traffic.pageviews, 0);
  assert.equal(result.traffic.series.length, 30);
  assert.equal(result.comments.available, false);
  assert.equal('total' in result.comments, false);
});

test('public GitHub comments paginate, include replies and expose upstream errors', async (t) => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const comment = (id, createdAt, parent = null, children = 0) => ({
    id, body: `Text ${id}`, html_url: `https://github.com/example/discussions/1#${id}`, created_at: createdAt,
    user: { login: 'reader' }, parent_id: parent, child_comment_count: children,
  });
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, undefined);
    if (!String(url).includes('/comments')) {
      return Response.json([{ id: 1001, number: 1, title: 'game/elden-ring/', comments: 3, category: { node_id: 'DIC_kwDOWD65E84DMeVx' } }]);
    }
    if (!String(url).includes('page=2')) return Response.json([comment(1, '2026-12-03T10:00:00Z', null, 1)], {
      headers: { Link: '<https://api.github.com/repos/YinWaSai/wasai-games/discussions/1/comments?per_page=100&page=2>; rel="next"' },
    });
    return Response.json([comment(2, '2026-12-04T10:00:00Z', 1), comment(3, '2026-12-03T11:00:00Z')]);
  };
  const result = await getComments({});
  assert.equal(result.available, true);
  assert.equal(result.total, 3);
  assert.equal(result.discussionCount, 1);
  assert.equal(result.recent[0].body, 'Text 2');
  assert.equal(result.recent[0].path, '/game/elden-ring/');
  globalThis.fetch = async (url) => String(url).includes('/comments')
    ? Response.json([comment(1, '2026-12-03T10:00:00Z', null, 1)])
    : Response.json([{ id: 1001, number: 1, title: 'game/elden-ring/', comments: 2, category: { node_id: 'DIC_kwDOWD65E84DMeVx' } }]);
  assert.equal((await getComments({})).available, false);
  globalThis.fetch = async () => Response.json({ message: 'secret-error' }, { status: 403 });
  const failed = await getComments({});
  assert.equal(failed.available, false);
  assert.equal('total' in failed, false);
  assert.equal(JSON.stringify(failed).includes('secret-error'), false);
});

test('manage authentication denies missing, invalid and absent configured credentials', async () => {
  let reached = false;
  const next = async () => { reached = true; return new Response('private'); };
  const base = { env: { MANAGE_USER: 'owner', MANAGE_PASS: 'test-secret' }, next };
  assert.equal((await authenticate({ ...base, request: new Request('https://example.com/manage/api/stats') })).status, 401);
  assert.equal((await authenticate({ ...base, request: new Request('https://example.com/manage/api/stats', { headers: { Authorization: 'Basic ???' } }) })).status, 401);
  assert.equal((await authenticate({ ...base, request: new Request('https://example.com/manage/api/stats', { headers: { Authorization: `Basic ${btoa('owner:wrong-password')}` } }) })).status, 401);
  assert.equal((await authenticate({ ...base, env: {}, request: new Request('https://example.com/manage/') })).status, 503);
  assert.equal(reached, false);
  for (const path of ['/%6Danage/', '/manage%2Fapi/stats', '/manage//api/stats']) {
    assert.equal((await authenticate({ ...base, request: new Request(`https://example.com${path}`) })).status, 401);
  }
  const response = await authenticate({ ...base, request: new Request('https://example.com/manage/api/stats', { headers: { Authorization: `Basic ${btoa('owner:test-secret')}` } }) });
  assert.equal(await response.text(), 'private');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
});
