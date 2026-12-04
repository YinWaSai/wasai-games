import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { validateNewShare, validateShareContents, validateFileTrees, publicationDecision, snapshotShare, sourceFingerprint, validateSourceBinding } from '../import-games.mjs';
import { getTransferredFids, runQuark } from './quark.mjs';
import { renderGame } from './render.mjs';

const transfer = { code: 0, type: 'result', action: 'saveas', data: { status: 2, save_as: { save_as_top_fids: ['own-file'], to_pdir_fid: 'unrelated-parent' } } };
const source = { downloads: [{ url: 'https://pan.quark.cn/s/aaa111' }] };
const editorial = { slug: 'sample-game', title: '示例游戏', summary: '测试简介', tags: ['策略'], platforms: ['Windows'], bodyMarkdown: '## 玩法\n\n人工整理的内容。' };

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
