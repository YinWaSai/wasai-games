import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { auditContent } from './lib/content-audit.mjs';

test('content audit reports stale and missing dates, skips drafts, and respects the cutoff', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wasai-content-audit-'));
  const contentDirectory = join(root, 'games');
  await mkdir(contentDirectory);
  t.after(() => rm(root, { recursive: true, force: true }));

  await writeFile(join(contentDirectory, 'old.md'), '---\ntitle: Old\nupdated: 2026-09-10\n---\n', 'utf8');
  await writeFile(join(contentDirectory, 'fresh.md'), '---\ntitle: Fresh\nupdated: 2026-09-11\n---\n', 'utf8');
  await writeFile(join(contentDirectory, 'missing.md'), '---\ntitle: Missing date\n---\n', 'utf8');
  await writeFile(join(contentDirectory, 'draft.md'), '---\ntitle: Draft\ndraft: true\nupdated: 2025-01-01\n---\n', 'utf8');

  const report = await auditContent(contentDirectory, { asOf: '2026-12-09', maxAgeDays: 90 });
  assert.equal(report.publishedCount, 3);
  assert.deepEqual(report.entries.map((entry) => entry.slug), ['missing', 'old']);
  assert.equal(report.entries[0].ageDays, null);
  assert.equal(report.entries[1].ageDays, 90);
});

test('content audit rejects an invalid report date and malformed frontmatter', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'wasai-content-audit-invalid-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'broken.md'), 'title: Missing delimiters\n', 'utf8');

  await assert.rejects(() => auditContent(root, { asOf: 'not-a-date' }), /YYYY-MM-DD/);
  await assert.rejects(() => auditContent(root, { asOf: '2026-12-09' }), /broken\.md: 缺少有效的 YAML frontmatter/);
});
