import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createGameFile } from './lib/game-files.mjs';

test('entry creation rejects path-like slugs and never writes outside the content directory', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wasai-game-entry-'));
  const content = join(root, 'games');
  const outside = join(root, 'escape.md');
  mkdirSync(content);
  t.after(() => rmSync(root, { recursive: true, force: true }));

  for (const slug of ['../escape', '../../escape', 'My-Game', '-game', 'game-', 'two--words', 'with.dot']) {
    assert.throws(() => createGameFile(content, slug, 'blocked'), TypeError, slug);
  }
  assert.equal(existsSync(outside), false);
});

test('entry creation writes the expected file once and refuses to overwrite it', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'wasai-game-entry-'));
  const content = join(root, 'games');
  const expected = join(content, 'hollow-knight.md');
  mkdirSync(content);
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const created = createGameFile(content, 'hollow-knight', 'first version');
  assert.equal(created, expected);
  assert.equal(readFileSync(expected, 'utf8'), 'first version');
  assert.throws(() => createGameFile(content, 'hollow-knight', 'overwrite'), { code: 'EEXIST' });
  assert.equal(readFileSync(expected, 'utf8'), 'first version');
});
