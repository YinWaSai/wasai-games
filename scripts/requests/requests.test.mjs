import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createGameRequest, ensureGameRequestsSchema, GAME_REQUEST_SCHEMA, listGameRequests, readRequestBody, updateGameRequest, validateGameRequest, validateRequestList } from '../../functions/_lib/game-requests.js';
import { REQUESTS } from '../../src/config/requests.js';
import { onRequest as submit } from '../../functions/api/game-requests.js';
import { onRequest as manage } from '../../functions/manage/api/game-requests.js';
import { onRequest as authenticate } from '../../functions/manage/_middleware.js';

const origin = 'https://wasai.dpdns.org';
const uuid = (last) => `c213129d-b913-44f7-9e90-${String(last).padStart(12, '0')}`;
const valid = (overrides = {}) => ({ id: uuid(1), game: '空洞骑士', contactType: 'qq', contact: '123456789', notes: '希望有中文版本', website: '', ...overrides });
const instant = new Date('2026-12-06T01:00:00.000Z');

function database(t, initialize = true) {
  const sqlite = new DatabaseSync(':memory:');
  if (initialize) sqlite.exec(readFileSync(new URL('../../migrations/0002_game_requests.sql', import.meta.url), 'utf8'));
  t.after(() => sqlite.close());
  const db = {
    prepare(sql) {
      let params = [];
      return {
        bind(...values) { params = values; return this; },
        async run() { return { success: true, meta: sqlite.prepare(sql).run(...params) }; },
        async all() { return { success: true, results: sqlite.prepare(sql).all(...params) }; },
      };
    },
    async batch(statements) { return Promise.all(statements.map((statement) => statement.all())); },
  };
  return { db, sqlite, env: { ANALYTICS_DB: db, MANAGE_USER: 'owner', MANAGE_PASS: 'test-secret' } };
}

function request(body = valid(), options = {}) {
  return new Request(origin + '/api/game-requests', {
    method: 'POST', body: JSON.stringify(body),
    ...options,
    headers: { Origin: origin, 'Content-Type': 'application/json', 'CF-Connecting-IP': '192.0.2.1', ...options.headers },
  });
}

function adminRequest(options = {}) {
  return new Request(origin + '/manage/api/game-requests' + (options.query || ''), {
    ...Object.fromEntries(Object.entries(options).filter(([key]) => key !== 'query')),
    headers: { Authorization: `Basic ${btoa('owner:test-secret')}`, Origin: origin, 'Content-Type': 'application/json', ...options.headers },
  });
}

function admin(request, env) {
  return authenticate({ request, env, next: () => manage({ request, env }) });
}

test('automatic additive schema matches migration, works in empty D1 and shares concurrent initialization', async (t) => {
  const strip = (sql) => sql.replace(/--[^\n]*/g, '').replace(/\s+/g, '').toLowerCase();
  assert.equal(strip(GAME_REQUEST_SCHEMA.join('\n')), strip(readFileSync(new URL('../../migrations/0002_game_requests.sql', import.meta.url), 'utf8')));
  const { db, sqlite, env } = database(t, false);
  sqlite.exec('CREATE TABLE analytics_marker (value TEXT); INSERT INTO analytics_marker VALUES (\'unchanged\');');
  let calls = 0;
  const originalBatch = db.batch.bind(db);
  db.batch = async (...args) => { calls++; return originalBatch(...args); };
  await Promise.all(Array.from({ length: 10 }, () => ensureGameRequestsSchema(db)));
  assert.equal(calls, 1);
  assert.equal(sqlite.prepare('SELECT value FROM analytics_marker').get().value, 'unchanged');
  assert.equal((await submit({ request: request(), env })).status, 201);
  assert.equal((await admin(adminRequest(), env)).status, 200);
  assert.equal(calls, 2); // one initialization batch plus one admin listing batch
});

test('failed schema initialization returns unavailable and remains retryable', async (t) => {
  const { db, env } = database(t, false);
  const originalBatch = db.batch.bind(db);
  db.batch = async () => [{ success: false }];
  assert.equal((await submit({ request: request(), env })).status, 503);
  assert.equal((await admin(adminRequest(), env)).status, 503);
  db.batch = originalBatch;
  assert.equal((await submit({ request: request(), env })).status, 201);
});

test('game and contact are required, normalized and type-checked; valid QQ, WeChat and email are supported', () => {
  assert.equal(validateGameRequest(valid({ game: '  空洞骑士  ', contact: ' 123456789 ', notes: undefined })).game, '空洞骑士');
  assert.equal(validateGameRequest(valid({ notes: undefined })).notes, '');
  assert.ok(validateGameRequest(valid({ contactType: 'wechat', contact: 'wxid_reader_123' })));
  assert.ok(validateGameRequest(valid({ contactType: 'email', contact: 'reader+games@example.com' })));
  for (const override of [
    { game: '' }, { game: ' '.repeat(2) }, { game: 'a'.repeat(121) }, { game: 'a\nb' },
    { game: '<test>\u0000' }, { notes: 'a'.repeat(1001) }, { notes: 12 }, { id: 'bad-id' },
    { contactType: 'phone' }, { contact: '' }, { contact: '012345' }, { contact: 'abcde' },
    { contactType: 'wechat', contact: '1badid' }, { contactType: 'wechat', contact: 'short' },
    { contactType: 'email', contact: 'bad-email' }, { contactType: 'email', contact: 'a@b' },
    { contactType: 'email', contact: '.reader@example.com' }, { contactType: 'email', contact: 'a..b@example.com' },
    { contactType: 'email', contact: 'a'.repeat(65) + '@example.com' },
    { contactType: 'email', contact: 'a\r\n@b.com' }, { contactType: 'email', contact: 'a'.repeat(250) + '@x.com' },
    { website: 'https://spam.example' }, { website: 1 },
  ]) assert.throws(() => validateGameRequest(valid(override)), undefined, JSON.stringify(override));
  for (const value of [null, [], 'text']) assert.throws(() => validateGameRequest(value));
});

test('public endpoint rejects GET, missing/wrong Origin and unsupported body types without database access', async () => {
  let touched = false;
  const env = { ANALYTICS_DB: { prepare() { touched = true; throw new Error(); } }, MANAGE_PASS: 'test-secret' };
  const get = await submit({ request: new Request(origin + '/api/game-requests'), env });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('Allow'), 'POST');
  for (const headers of [{ Origin: 'https://attacker.example' }, { Origin: '' }]) {
    assert.equal((await submit({ request: request(valid(), { headers }), env })).status, 403);
  }
  assert.equal((await submit({ request: request(valid(), { headers: { 'Content-Type': 'text/plain' } }), env })).status, 415);
  assert.equal(touched, false);
});

test('body limits cover announced bytes, streamed bytes and invalid UTF-8/JSON', async () => {
  await assert.rejects(() => readRequestBody(request(valid(), { headers: { 'Content-Length': '8193' } })), RangeError);
  assert.equal((await submit({ request: request({ x: 'a'.repeat(8193) }), env: {} })).status, 413);
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(4096)); controller.enqueue(new Uint8Array(4097)); controller.close(); } });
  await assert.rejects(() => readRequestBody(new Request(origin, { method: 'POST', body: stream, duplex: 'half' })), RangeError);
  assert.equal((await submit({ request: request(valid(), { body: '{broken' }), env: {} })).status, 400);
  assert.equal((await submit({ request: request(valid(), { body: new Uint8Array([0xff]) }), env: {} })).status, 400);
});

test('unconfigured and broken storage return genuine failures without exception details', async () => {
  assert.equal((await submit({ request: request(), env: {} })).status, 503);
  const failed = await submit({ request: request(), env: { ANALYTICS_DB: { prepare() { throw new Error('private-database-password'); } }, MANAGE_PASS: 'test-secret' } });
  assert.equal(failed.status, 503);
  assert.equal((await failed.text()).includes('private-database-password'), false);
  const rejected = await submit({ request: request(), env: { ANALYTICS_DB: { prepare() { return { bind() { return this; }, run: async () => ({ success: false }) }; } }, MANAGE_PASS: 'test-secret' } });
  assert.equal(rejected.status, 503);
});

test('successful POST stores private contact in D1, returns only receipt and promises exactly two hours', async (t) => {
  const { db, sqlite, env } = database(t);
  const response = await submit({ request: request(valid({ password: 'never-save', ip: 'sensitive-extra' })), env });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const receipt = await response.json();
  assert.deepEqual(Object.keys(receipt).sort(), ['createdAt', 'id', 'replyDueAt']);
  assert.equal(new Date(receipt.replyDueAt) - new Date(receipt.createdAt), 7200000);
  const saved = sqlite.prepare('SELECT * FROM game_requests').get();
  assert.equal(saved.contact, '123456789');
  assert.equal(saved.status, 'pending');
  assert.equal(saved.source_hash.length, 64);
  assert.equal(saved.contact_hash.length, 64);
  assert.equal(JSON.stringify(saved).includes('192.0.2.1'), false);
  assert.equal(JSON.stringify(saved).includes('sensitive-extra'), false);
  assert.equal(JSON.stringify(saved).includes('never-save'), false);
  const dated = await createGameRequest(db, validateGameRequest(valid({ id: uuid(2) })), request(), env.MANAGE_PASS, instant);
  assert.equal(dated.body.replyDueAt, '2026-12-06T03:00:00.000Z');
});

test('retries with same ID and payload are idempotent; conflicting UUIDs do not disclose original fields', async (t) => {
  const { sqlite, env } = database(t);
  const first = await (await submit({ request: request(), env })).json();
  const retry = await submit({ request: request(valid(), { headers: { 'CF-Connecting-IP': '192.0.2.99' } }), env });
  assert.equal(retry.status, 200);
  assert.deepEqual(await retry.json(), first);
  const conflict = await submit({ request: request(valid({ contact: '987654321' })), env });
  assert.equal(conflict.status, 409);
  const detail = await conflict.text();
  assert.equal(detail.includes('123456789'), false);
  assert.equal(detail.includes('空洞骑士'), false);
  assert.equal(detail.includes('createdAt'), false);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM game_requests').get().n, 1);
});

test('same source allows three requests per rolling hour atomically even for parallel attempts', async (t) => {
  const { sqlite, env } = database(t);
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => submit({ request: request(valid({ id: uuid(i + 1), contact: String(100000 + i) })), env })));
  assert.equal(results.filter((response) => response.status === 201).length, 3);
  assert.equal(results.filter((response) => response.status === 429).length, 7);
  assert.equal(results.find((response) => response.status === 429).headers.get('Retry-After'), '3600');
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM game_requests').get().n, 3);
  const retry = await submit({ request: request(valid({ contact: '100000' })), env });
  assert.equal(retry.status, 200);
});

test('contact rate limit survives changed IP and fallback source never stores raw contact as fingerprint', async (t) => {
  const { sqlite, env } = database(t);
  for (let i = 0; i < 3; i++) {
    assert.equal((await submit({ request: request(valid({ id: uuid(i + 1) }), { headers: { 'CF-Connecting-IP': `192.0.2.${i + 1}` } }), env })).status, 201);
  }
  assert.equal((await submit({ request: request(valid({ id: uuid(4) }), { headers: { 'CF-Connecting-IP': '192.0.2.100' } }), env })).status, 429);
  const response = await submit({ request: request(valid({ id: uuid(5), contact: '987654321' }), { headers: { 'CF-Connecting-IP': '' } }), env });
  assert.equal(response.status, 201);
  const hashes = sqlite.prepare('SELECT source_hash, contact_hash FROM game_requests WHERE id = ?').get(uuid(5));
  assert.equal(hashes.source_hash.length, 64);
  assert.notEqual(hashes.source_hash, hashes.contact_hash);
});

test('rolling rate windows reopen after one hour; source digests expire independently of request text', async (t) => {
  const { db, sqlite, env } = database(t);
  for (let i = 0; i < 3; i++) assert.equal((await createGameRequest(db, validateGameRequest(valid({ id: uuid(i + 1) })), request(), env.MANAGE_PASS, instant)).status, 201);
  assert.equal((await createGameRequest(db, validateGameRequest(valid({ id: uuid(4) })), request(), env.MANAGE_PASS, new Date(instant.getTime() + 3599999))).status, 429);
  assert.equal((await createGameRequest(db, validateGameRequest(valid({ id: uuid(5) })), request(), env.MANAGE_PASS, new Date(instant.getTime() + 3600000))).status, 201);
  assert.equal((await createGameRequest(db, validateGameRequest(valid({ id: uuid(6) })), request(), env.MANAGE_PASS, new Date(instant.getTime() + 86400001))).status, 201);
  const oldest = sqlite.prepare('SELECT * FROM game_requests WHERE id = ?').get(uuid(1));
  assert.equal(oldest.source_hash, null);
  assert.equal(oldest.contact_hash, null);
  assert.equal(oldest.contact, '123456789');
});

test('SQL-looking and HTML-looking text remains literal data', async (t) => {
  const { db, sqlite, env } = database(t);
  const game = "Game'); DROP TABLE game_requests; --";
  const notes = '<img src=x onerror=alert(1)>';
  assert.equal((await createGameRequest(db, validateGameRequest(valid({ game, notes })), request(), env.MANAGE_PASS, instant)).status, 201);
  const result = await listGameRequests(db, { status: 'all', page: 1 }, instant);
  assert.equal(result.items[0].game, game);
  assert.equal(result.items[0].notes, notes);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM game_requests').get().n, 1);
});

test('only authenticated admin can read contacts or update status, including encoded manage paths', async (t) => {
  const { env } = database(t);
  await submit({ request: request(), env });
  for (const headers of [{ Authorization: '' }, { Authorization: 'Basic ???' }, { Authorization: `Basic ${btoa('owner:wrong')}` }]) {
    const response = await admin(adminRequest({ headers }), env);
    assert.equal(response.status, 401);
    assert.equal((await response.text()).includes('123456789'), false);
  }
  assert.equal((await admin(adminRequest(), {})).status, 503);
  for (const path of ['/%6Danage/api/game-requests', '/manage%2Fapi/game-requests', '/manage//api/game-requests']) {
    const response = await authenticate({ request: new Request(origin + path), env, next: () => { throw new Error('must not reach handler'); } });
    assert.equal(response.status, 401);
  }
  const response = await admin(adminRequest(), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  const list = await response.json();
  assert.equal(list.items[0].contact, '123456789');
  assert.equal('source_hash' in list.items[0], false);
  assert.equal('contact_hash' in list.items[0], false);
});

test('admin pending-first order, counts, pages and reply/reopen state preserve due time', async (t) => {
  const { db, sqlite, env } = database(t);
  for (let i = 1; i <= 23; i++) {
    await createGameRequest(db, validateGameRequest(valid({ id: uuid(i), contact: String(100000 + i) })),
      request(valid(), { headers: { 'CF-Connecting-IP': `192.0.2.${i}` } }), env.MANAGE_PASS, new Date(instant.getTime() + i * 1000));
  }
  const now = new Date(instant.getTime() + 7200000 + 15000);
  const first = await listGameRequests(db, { status: 'pending', page: 1 }, now);
  assert.equal(first.total, 23);
  assert.equal(first.pendingCount, 23);
  assert.equal(first.overdueCount, 15);
  assert.equal(first.items.length, 20);
  assert.equal(first.items[0].id, uuid(1));
  const second = await listGameRequests(db, { status: 'pending', page: 2 }, now);
  assert.equal(second.items.length, 3);
  const due = first.items[0].replyDueAt;
  const replied = await updateGameRequest(db, { id: uuid(1), status: 'replied' }, now);
  assert.equal(replied.repliedAt, now.toISOString());
  assert.equal(replied.replyDueAt, due);
  const repeated = await updateGameRequest(db, { id: uuid(1), status: 'replied' }, new Date(now.getTime() + 5000));
  assert.equal(repeated.repliedAt, now.toISOString());
  assert.equal((await listGameRequests(db, { status: 'pending', page: 1 }, now)).total, 22);
  assert.equal((await listGameRequests(db, { status: 'replied', page: 1 }, now)).total, 1);
  assert.equal((await listGameRequests(db, { status: 'all', page: 1 }, now)).items[0].id, uuid(23));
  const reopened = await updateGameRequest(db, { id: uuid(1), status: 'pending' }, now);
  assert.equal(reopened.repliedAt, null);
  assert.equal(reopened.replyDueAt, due);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM game_requests').get().n, 23);
});

test('admin listing removes replied requests older than retention but keeps pending and boundary records', async (t) => {
  const { db, sqlite, env } = database(t);
  const now = instant;
  const cutoff = new Date(now.getTime() - REQUESTS.repliedRetentionDays * 24 * 60 * 60 * 1000);
  const timestamps = [
    new Date(cutoff.getTime() - 1),
    cutoff,
    new Date(now.getTime() - 24 * 60 * 60 * 1000),
    new Date(cutoff.getTime() - 10 * 24 * 60 * 60 * 1000),
  ];

  for (let i = 0; i < timestamps.length; i++) {
    const id = uuid(i + 1);
    const response = await createGameRequest(db, validateGameRequest(valid({ id, contact: String(100000 + i) })),
      request(valid(), { headers: { 'CF-Connecting-IP': `192.0.2.${i + 1}` } }), env.MANAGE_PASS, timestamps[i]);
    assert.equal(response.status, 201);
    if (i < 3) await updateGameRequest(db, { id, status: 'replied' }, timestamps[i]);
  }

  const listed = await listGameRequests(db, { status: 'all', page: 1 }, now);
  assert.equal(listed.total, 3);
  assert.deepEqual(new Set(listed.items.map((item) => item.id)), new Set([uuid(2), uuid(3), uuid(4)]));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM game_requests WHERE status = \'pending\'').get().n, 1);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM game_requests WHERE status = \'replied\'').get().n, 2);
});

test('admin list query validation and unavailable storage do not fabricate empty lists', async (t) => {
  const { env } = database(t);
  for (const query of ['?page=0', '?page=-1', '?page=1.5', '?page=99999999', '?status=other']) {
    assert.equal((await admin(adminRequest({ query }), env)).status, 400);
    assert.throws(() => validateRequestList(new URL(origin + query)));
  }
  assert.equal((await admin(adminRequest(), { MANAGE_USER: 'owner', MANAGE_PASS: 'test-secret' })).status, 503);
  const broken = await admin(adminRequest(), { ...env, ANALYTICS_DB: { prepare() { throw new Error('private-db-message'); } } });
  assert.equal(broken.status, 503);
  assert.equal((await broken.text()).includes('private-db-message'), false);
  const empty = await (await admin(adminRequest(), env)).json();
  assert.deepEqual(empty, { items: [], page: 1, total: 0, pageSize: 20, pendingCount: 0, overdueCount: 0 });
});

test('admin PATCH checks origin, JSON and IDs, reports missing rows and changes state only after auth', async (t) => {
  const { env } = database(t);
  await submit({ request: request(), env });
  const patch = (body = { id: uuid(1), status: 'replied' }, options = {}) => adminRequest({ method: 'PATCH', body: JSON.stringify(body), ...options });
  assert.equal((await admin(patch(undefined, { headers: { Origin: 'https://attacker.example' } }), env)).status, 403);
  assert.equal((await admin(patch(undefined, { headers: { 'Content-Type': 'text/plain' } }), env)).status, 415);
  assert.equal((await admin(patch(undefined, { headers: { Authorization: '' } }), env)).status, 401);
  assert.equal((await admin(patch({ id: 'bad', status: 'replied' }), env)).status, 400);
  assert.equal((await admin(patch({ id: uuid(1), status: 'deleted' }), env)).status, 400);
  assert.equal((await admin(patch({ id: uuid(99), status: 'replied' }), env)).status, 404);
  const response = await admin(patch(), env);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).item.status, 'replied');
  assert.equal((await admin(patch({ id: uuid(1), status: 'pending' }), env)).status, 200);
  const unsupported = await admin(adminRequest({ method: 'DELETE' }), env);
  assert.equal(unsupported.status, 405);
  assert.equal(unsupported.headers.get('Allow'), 'GET, PATCH');
});
