import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join, dirname, basename, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { validateNewShare, validateShareContents, validateFileTrees, publicationDecision, snapshotShare, sourceFingerprint, validateSourceBinding, parseImportArgs, validateManifest, bindBatchState, validateManifestTargets, sumFileBytes, capacityPreflight, transferOne } from '../import-games.mjs';
import { getTransferredFids, runQuark } from './quark.mjs';
import { renderGame } from './render.mjs';
import { collectGame } from './collector.mjs';

const transfer = { code: 0, type: 'result', action: 'saveas', data: { status: 2, save_as: { save_as_top_fids: ['own-file'], to_pdir_fid: 'unrelated-parent' } } };
const source = { downloads: [{ url: 'https://pan.quark.cn/s/aaa111' }] };
const editorial = { slug: 'sample-game', title: '示例游戏', summary: '测试简介', tags: ['策略'], platforms: ['Windows'], bodyMarkdown: '## 玩法\n\n人工整理的内容。' };

test('password-protected download pages are diagnosed without submitting or following them', async () => {
  const articleUrl = 'https://www.gamer520.com/123.html';
  const goUrl = 'https://www.gamer520.com/go?post_id=123';
  const protectedUrl = 'https://520.gamers520.com/456.html';
  const fixtures = new Map([
    [articleUrl, '<article id="post-123"><h1 class="entry-title">示例游戏|V1.0</h1><div class="entry-content"><p>游戏介绍</p></div><a href="/go?post_id=123">立即获取</a></article>'],
    [goUrl, `<script>window.location='${protectedUrl}';</script>`],
    [protectedUrl, '<div class="entry-content"><form class="post-password-form" action="/wp-login.php?action=postpass" method="post"><p>This content is password-protected.</p><input name="post_password" type="password"></form></div><script>window.location="https://520.gamers520.com/789.html";</script>'],
  ]);
  const requests = [];
  const result = await collectGame({ id: '123' }, {
    delayMs: 0,
    fetchImpl: async (url, options) => {
      requests.push(String(url));
      assert.equal(options.method, undefined);
      assert.equal(options.body, undefined);
      assert.ok(fixtures.has(String(url)), `Unexpected request: ${url}`);
      return new Response(fixtures.get(String(url)), { headers: { 'content-type': 'text/html' } });
    },
  });
  assert.deepEqual(requests, [articleUrl, goUrl, protectedUrl]);
  assert.deepEqual(result.downloads, []);
  assert.equal(result.downloadPageUrl, protectedUrl);
  assert.ok(result.warnings.some((warning) => warning.code === 'PASSWORD_REQUIRED' && warning.url === protectedUrl));
  assert.ok(result.warnings.some((warning) => warning.code === 'QUARK_SHARE_MISSING'));
});

test('custom manifests cannot share the pilot state or escape a batch directory', () => {
  const pilot = parseImportArgs(['status']);
  const custom = parseImportArgs(['collect', '--manifest', 'scripts/import/hot-20.json', '--batch', 'hot-20']);
  assert.equal(pilot.batch, 'pilot-10');
  assert.notEqual(custom.workDir, pilot.workDir);
  assert.notEqual(custom.statePath, pilot.statePath);
  assert.throws(() => parseImportArgs(['transfer', '--manifest', 'scripts/import/hot-20.json']), /separate --batch/);
  assert.throws(() => parseImportArgs(['transfer', '--manifest', 'scripts/import/hot-20.json', '--batch', 'pilot-10']), /separate --batch/);
  assert.throws(() => parseImportArgs(['transfer', '--batch', '../pilot-10']), /safe lowercase/);
  assert.throws(() => parseImportArgs(['collect', '--batch', 'con']), /safe lowercase/);
  assert.throws(() => parseImportArgs(['collect', '--manifest', '../outside.json', '--batch', 'hot-20']), /inside the repository/);
  assert.throws(() => parseImportArgs(['collect', '--manifest', 'C:\\outside.json', '--batch', 'hot-20']), /repository-relative/);
});

test('a batch cannot be retargeted to different source IDs or local slugs', () => {
  const options = parseImportArgs(['--manifest', 'scripts/import/hot-20.json', '--batch', 'hot-20']);
  const manifest = validateManifest([{ ...editorial, id: '123' }]);
  const state = { version: 1, games: {} };
  bindBatchState(state, manifest, options);
  assert.doesNotThrow(() => bindBatchState(state, [{ ...manifest[0], bodyMarkdown: 'Reviewed text' }], options));
  assert.throws(() => bindBatchState(state, [{ ...manifest[0], slug: 'other-game' }], options), /IDs or slugs changed/);
  assert.throws(() => bindBatchState(state, manifest, { ...options, manifestRelative: 'scripts/import/other.json' }), /different manifest/);
  assert.throws(() => validateManifest([{ ...editorial, id: '123' }, { ...editorial, id: 123, slug: 'other-game' }]), /Duplicate/);
  const legacyPilot = { version: 1, games: { 123: { slug: editorial.slug, status: 'collected' } } };
  assert.doesNotThrow(() => bindBatchState(legacyPilot, manifest, parseImportArgs([])));
});

test('new imports preserve existing or downlisted content before cloud operations', async (t) => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'wasai-import-test-'));
  t.after(async () => {
    if (dirname(temporaryRoot) !== resolve(tmpdir()) || !basename(temporaryRoot).startsWith('wasai-import-test-')) throw new Error('Unexpected test cleanup directory.');
    await rm(temporaryRoot, { recursive: true, force: true });
  });
  const targetDirectory = join(temporaryRoot, 'src/content/games');
  await mkdir(targetDirectory, { recursive: true });
  const manifest = [{ ...editorial, id: '123' }];
  const state = { version: 1, games: {} };
  await assert.doesNotReject(validateManifestTargets(manifest, state, temporaryRoot));
  const content = '---\ntitle: 示例游戏\ndraft: true\n---\nManual content';
  await writeFile(join(targetDirectory, 'sample-game.md'), content);
  await assert.rejects(validateManifestTargets(manifest, state, temporaryRoot), /already exists/);
  state.games[123] = { slug: 'sample-game', contentHash: createHash('sha256').update(content).digest('hex') };
  await assert.doesNotReject(validateManifestTargets(manifest, state, temporaryRoot));
  await writeFile(join(targetDirectory, 'sample-game.md'), content + '\nManual edit');
  await assert.rejects(validateManifestTargets(manifest, state, temporaryRoot), /edited or deleted manually/);
  await rm(join(targetDirectory, 'sample-game.md'));
  await assert.rejects(validateManifestTargets(manifest, state, temporaryRoot), /edited or deleted manually/);
});

test('publishing requires a completed transfer and a different, valid Quark share', () => {
  assert.throws(() => validateNewShare({ url: source.downloads[0].url }, source, transfer), /source share/);
  assert.throws(() => validateNewShare({ url: 'https://pan.quark.cn/s/aaa111?pwd=new' }, source, transfer), /source share/);
  assert.throws(() => validateNewShare({ url: 'https://pan.quark.cn.evil.test/s/bbb222' }, source, transfer));
  assert.throws(() => validateNewShare({ url: 'https://pan.quark.cn/s/bbb222' }, source, { ...transfer, data: { status: 1 } }));
  assert.doesNotThrow(() => validateNewShare({ url: 'https://pan.quark.cn/s/bbb222' }, source, transfer));
});

test('shares only the new game files, never the source or destination parent', () => {
  assert.deepEqual(getTransferredFids(transfer), ['own-file']);
  assert.throws(() => getTransferredFids({ ...transfer, data: { status: 2, save_as: { to_pdir_fid: 'unrelated-parent' } } }), /does not expose/);
  assert.throws(() => getTransferredFids({ ...transfer, action: 'share-detail' }));
});

test('partial shares, missing archives and changed file sizes block publication', () => {
  const detail = { code: 0, data: { files: [{ filename: 'Game', file_type: '0' }], share_info: { size: 100 } } };
  assert.doesNotThrow(() => validateShareContents(detail, detail));
  assert.throws(() => validateShareContents({ ...detail, data: { ...detail.data, share_info: { partial_violation: true } } }, detail));
  const expected = [{ path: 'Game/part01.rar', type: '1', size: 10 }, { path: 'Game/part02.rar', type: '1', size: 12 }];
  assert.throws(() => validateFileTrees(expected.slice(0, 1), expected));
  assert.throws(() => validateFileTrees([{ ...expected[0], size: 9 }, expected[1]], expected));
});

test('full share inspection follows subfolders and catches empty games', async () => {
  const run = async (args) => ({ code: 0, data: { files: args[args.indexOf('--pdir-fid') + 1] === '0'
    ? [{ fid: 'game-folder', filename: 'Game', file_type: '0', size: 0 }]
    : [{ fid: 'part', filename: 'part01.rar', file_type: '1', size: 42 }] } });
  assert.deepEqual(await snapshotShare(run, source.downloads[0].url), [{ path: 'Game', type: '0', size: 0 }, { path: 'Game/part01.rar', type: '1', size: 42 }]);
  await assert.rejects(snapshotShare(async () => ({ code: 0, data: { files: [] } }), source.downloads[0].url), /no nonempty files/);
});

test('file byte totals reject unknown sizes and ignore directory aggregate sizes', async () => {
  assert.equal(sumFileBytes([{ type: '0', size: 900 }, { type: '1', size: 40 }, { type: '1', size: 2 }]), 42);
  for (const size of [undefined, null, NaN, Infinity, -1, 1.5, '42', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => sumFileBytes([{ type: '1', size }]), /safe integer/);
    await assert.rejects(snapshotShare(async () => ({ code: 0, data: { files: [{ fid: 'part', filename: 'part.rar', file_type: '1', size }] } }), source.downloads[0].url), /safe integer/);
  }
  assert.throws(() => sumFileBytes([{ type: '1', size: Number.MAX_SAFE_INTEGER }, { type: '1', size: 1 }]), /safe integer range/);
});

test('capacity checks use exact remaining bytes and reject invalid account quotas', () => {
  const quota = (capacity, used) => ({ code: 0, data: { vipInfo: { capacity, used } } });
  assert.equal(capacityPreflight(quota(100, 60), 40).bytes, 40);
  assert.throws(() => capacityPreflight(quota(100, 60), 41), { code: 'CAPACITY_PREFLIGHT' });
  assert.equal(capacityPreflight(quota(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1), 1).used, Number.MAX_SAFE_INTEGER - 1);
  for (const result of [quota(undefined, 0), quota('100', 0), quota(100, '0'), quota(100, -1), quota(100, 101), quota(100, NaN), quota(Infinity, 0), { code: 1 }]) {
    assert.throws(() => capacityPreflight(result, 1), { code: 'CAPACITY_PREFLIGHT' });
  }
});

test('transfer preflight refreshes the source and blocks insufficient capacity before pending or saveas', async (t) => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), 'wasai-capacity-test-'));
  t.after(async () => {
    if (dirname(temporaryRoot) !== resolve(tmpdir()) || !basename(temporaryRoot).startsWith('wasai-capacity-test-')) throw new Error('Unexpected test cleanup directory.');
    await rm(temporaryRoot, { recursive: true, force: true });
  });
  const game = { ...source, id: '123', version: '1.0' };
  const files = [{ path: 'part.rar', type: '1', size: 42 }];
  const entry = { slug: editorial.slug, status: 'prepared', sourceFingerprint: sourceFingerprint(game), sourceUrl: source.downloads[0].url, sourceDetail: {}, sourceFiles: files };
  const state = { version: 1, games: { 123: entry } };
  const statePath = join(temporaryRoot, 'state.json');
  const calls = [];
  const quark = {
    options: {},
    runQuark: async (args) => {
      calls.push(args[0]);
      if (args[0] === 'share-detail') return { result: { code: 0, data: { files: [{ fid: 'part', filename: 'part.rar', file_type: '1', size: 42 }] } } };
      assert.equal(args[0], 'get-user-info');
      return { result: { code: 0, data: { vipInfo: { capacity: 100, used: 60 } } } };
    },
  };
  await assert.rejects(transferOne(editorial, game, entry, state, quark, statePath), { code: 'CAPACITY_PREFLIGHT' });
  assert.deepEqual(calls, ['share-detail', 'get-user-info']);
  assert.equal(entry.pending, undefined);
  assert.equal(entry.transfer, undefined);
  const saved = JSON.parse(await readFile(statePath, 'utf8')).games[123];
  assert.equal(saved.pending, undefined);
  assert.deepEqual({ ...saved.capacityPreflight, checkedAt: '' }, { bytes: 42, used: 60, capacity: 100, checkedAt: '' });
  assert.ok(!Number.isNaN(Date.parse(saved.capacityPreflight.checkedAt)));
  calls.length = 0;
  entry.sourceFiles = [{ ...files[0], size: 43 }];
  await assert.rejects(transferOne(editorial, game, entry, state, quark, statePath), /directory structure differ/);
  assert.deepEqual(calls, ['share-detail']);
});

test('rerunning publication preserves manual edits and downlisting', () => {
  const original = 'draft: false\nmanual introduction';
  const expectedHash = createHash('sha256').update(original).digest('hex');
  assert.equal(publicationDecision(null, undefined, original), 'create');
  assert.equal(publicationDecision(original, expectedHash, original), 'unchanged');
  assert.throws(() => publicationDecision(original.replace('false', 'true'), expectedHash, original), /manually/);
  assert.throws(() => publicationDecision('existing unrelated entry', undefined, original), /overwrite/);
  assert.throws(() => publicationDecision(null, expectedHash, original), /deleted manually/);
});

test('a game update cannot reuse shares from a previous version', () => {
  const game = { ...source, id: '123', version: '1.0' };
  const entry = { sourceFingerprint: sourceFingerprint(game) };
  assert.doesNotThrow(() => validateSourceBinding(entry, game));
  assert.throws(() => validateSourceBinding(entry, { ...game, version: '2.0' }), /version changed/);
  assert.throws(() => validateSourceBinding(entry, { ...game, downloads: [{ url: 'https://pan.quark.cn/s/bbb222' }] }), /version changed/);
});

test('draft rendering cannot leak raw HTML or automatically publish without a new link', () => {
  const game = { version: '1.2', updated: '2026-12-04', unzipPassword: 'archive-password', body: { html: '<script>untrusted()</script>' } };
  const markdown = renderGame(game, editorial);
  assert.match(markdown, /draft: true/);
  assert.match(markdown, /downloads: \[\]/);
  assert.doesNotMatch(markdown, /untrusted|https:\/\/pan/);
  assert.throws(() => renderGame(game, editorial, { draft: false }));
});

test('CLI result parsing handles split output and never returns account tokens', async () => {
  const spawnImpl = (_exe, _args, options) => {
    assert.equal(options.shell, false);
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stderr = new PassThrough();
    queueMicrotask(() => {
      child.stdout.write('debug chatter\n{"type":"result","code":0,"action":"share","data":{"access_');
      child.stdout.write('token":"private","share_url":"https://pan.quark.cn/s/bbb222"},"notice":{"text":"notice"}}\n');
      child.stderr.write('private diagnostic');
      child.emit('close', 0, null);
    });
    return child;
  };
  let notice = '';
  const result = await runQuark(['share', 'own-file'], { cliPath: process.execPath, sessionInput: '先做10款 你开始吧', sessionId: '1790000000-abc123', spawnImpl, onNotice: (text) => { notice = text; } });
  assert.equal(result.result.data.access_token, undefined);
  assert.equal(result.result.data.share_url, 'https://pan.quark.cn/s/bbb222');
  assert.equal(notice, 'notice');
});
