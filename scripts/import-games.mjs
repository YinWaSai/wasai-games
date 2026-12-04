#!/usr/bin/env node
/** Local-only, resumable batch importer. Account credentials never enter Astro. */
import { readFile, writeFile, mkdir, rename, copyFile, open, unlink, stat } from 'node:fs/promises';
import { dirname, resolve, join, relative, isAbsolute, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const defaultManifest = 'scripts/import/pilot-10.json';
const commands = new Set(['collect', 'prepare', 'transfer', 'publish', 'status']);
const usage = 'Usage: npm run import -- collect|prepare|transfer|publish|status [--manifest scripts/import/example.json --batch example]';
const hash = (value) => createHash('sha256').update(value).digest('hex');

export function parseImportArgs(args, repositoryRoot = root) {
  let command = 'status', commandSeen = false, manifest = defaultManifest, batch = 'pilot-10';
  const seen = new Set();
  for (let index = 0; index < args.length; index++) {
    const value = args[index];
    if (value === '--manifest' || value === '--batch') {
      if (seen.has(value) || !args[index + 1] || args[index + 1].startsWith('--')) throw new Error(usage);
      seen.add(value);
      if (value === '--manifest') manifest = args[++index];
      else batch = args[++index];
    } else if (commands.has(value) && !commandSeen) {
      command = value; commandSeen = true;
    } else throw new Error(usage);
  }
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(batch) || batch.length > 64 || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(batch)) {
    throw new Error('Batch must be a safe lowercase name, such as hot-20.');
  }
  if (isAbsolute(manifest) || win32.isAbsolute(manifest) || !/\.json$/i.test(manifest)) throw new Error('Manifest must be a repository-relative JSON path.');
  const manifestPath = resolve(repositoryRoot, manifest);
  const manifestRelative = relative(repositoryRoot, manifestPath).replaceAll('\\', '/');
  if (!manifestRelative || manifestRelative === '..' || manifestRelative.startsWith('../') || isAbsolute(manifestRelative)) throw new Error('Manifest must stay inside the repository.');
  const isDefaultManifest = manifestPath === resolve(repositoryRoot, defaultManifest);
  if (!isDefaultManifest && (!seen.has('--batch') || batch === 'pilot-10')) throw new Error('A custom manifest requires a separate --batch; pilot-10 is reserved for its original manifest.');
  const workDir = join(repositoryRoot, '.local/imports', batch);
  return { command, batch, manifestPath, manifestRelative, workDir, statePath: join(workDir, 'state.json'), sessionPath: batch === 'pilot-10' ? join(repositoryRoot, '.local/imports/quark-session.json') : join(workDir, 'quark-session.json') };
}

export function validateManifest(manifest) {
  if (!Array.isArray(manifest) || manifest.length === 0) throw new Error('Manifest must contain at least one game.');
  const ids = new Set(), slugs = new Set();
  return manifest.map((item) => {
    const id = String(item?.id ?? '');
    if (!/^\d+$/.test(id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item?.slug ?? '') || ids.has(id) || slugs.has(item.slug)) throw new Error('Duplicate or invalid game ID/slug.');
    if (typeof item.title !== 'string' || !item.title.trim()) throw new Error(`Missing title for game ${id}.`);
    ids.add(id); slugs.add(item.slug);
    return { ...item, id };
  });
}

export function bindBatchState(state, manifest, options) {
  if (state.version !== 1 || !state.games || typeof state.games !== 'object' || Array.isArray(state.games)) throw new Error('Unexpected import state format.');
  const manifestFingerprint = hash(JSON.stringify(manifest.map(({ id, slug }) => ({ id, slug })).sort((a, b) => a.id.localeCompare(b.id))));
  if (state.batch && state.batch !== options.batch) throw new Error('State belongs to a different batch.');
  if (state.manifestRelative && state.manifestRelative !== options.manifestRelative) throw new Error('Batch is already bound to a different manifest.');
  if (state.manifestFingerprint && state.manifestFingerprint !== manifestFingerprint) throw new Error('Batch game IDs or slugs changed; use a new reviewed batch.');
  // Only the original pilot may adopt legacy state lacking batch metadata.
  if (!state.manifestFingerprint && Object.keys(state.games).length && options.batch !== 'pilot-10') throw new Error('Unbound existing state requires inspection before this batch can continue.');
  const byId = new Map(manifest.map((item) => [item.id, item]));
  for (const [id, entry] of Object.entries(state.games)) {
    if (!byId.has(id) || entry.slug !== byId.get(id).slug) throw new Error('State game IDs or target slugs do not match the manifest.');
  }
  Object.assign(state, { batch: options.batch, manifestRelative: options.manifestRelative, manifestFingerprint });
}

export async function validateManifestTargets(manifest, state, repositoryRoot = root) {
  for (const item of manifest) {
    const entry = state.games[item.id];
    let existing = null;
    try { existing = await readFile(join(repositoryRoot, 'src/content/games', `${item.slug}.md`), 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (existing !== null && !entry?.contentHash) throw new Error(`${item.slug}: local content already exists; refusing a new import over it.`);
    if (entry?.contentHash && (existing === null || hash(existing) !== entry.contentHash)) throw new Error(`${item.slug}: previously published content was edited or deleted manually; refusing to overwrite or restore it.`);
    if (!entry?.contentHash) {
      const assetDirectoryExists = await stat(join(repositoryRoot, 'public', item.slug)).then(() => true, (error) => { if (error.code === 'ENOENT') return false; throw error; });
      if (assetDirectoryExists) throw new Error(`${item.slug}: public asset directory already exists; inspect the target before importing.`);
    }
  }
}

export async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT' && fallback !== undefined) return fallback; throw error; }
}

async function saveJson(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.tmp`;
  await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`);
  await rename(temp, path);
}

export function shareId(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'pan.quark.cn' || !/^\/s\/[a-z0-9]+\/?$/i.test(url.pathname) || url.username || url.password) {
    throw new Error('Expected an HTTPS Quark share URL.');
  }
  return url.pathname.split('/')[2];
}

export function sourceFingerprint(game) {
  const source = game.downloads?.[0];
  if (!source) throw new Error('No source share available.');
  return hash(JSON.stringify({ id: String(game.id), share: shareId(source.url), code: source.code || '', version: game.version || '', unzipPassword: game.unzipPassword || '' }));
}

export function validateSourceBinding(entry, game) {
  if (!entry.sourceFingerprint || entry.sourceFingerprint !== sourceFingerprint(game)) throw new Error('Source share or version changed; create a reviewed version task instead of reusing the previous transfer.');
}

export function validateNewShare(download, game, transfer) {
  if (!transfer || transfer.code !== 0 || transfer.data?.status !== 2) throw new Error('Transfer has not completed.');
  if (!download?.url) throw new Error('A new share is required.');
  const id = shareId(download.url);
  if (game.downloads.some((source) => shareId(source.url) === id)) throw new Error('Refusing to publish a source share.');
}

export function validateShareContents(detail, sourceDetail) {
  if (detail.code !== 0 || !detail.data?.files?.length) throw new Error('Share is empty or inaccessible.');
  const { share_info: info = {}, files } = detail.data;
  if (info.partial_violation || info.violation_cnt > 0 || info.status === 0) throw new Error('Share has blocked or unavailable files.');
  const names = (items) => items.map((item) => `${item.filename}\0${item.file_type}`).sort();
  if (JSON.stringify(names(files)) !== JSON.stringify(names(sourceDetail.data.files))) throw new Error('Share contents differ from the source top-level files.');
  if (Number(info.size) > 0 && Number(sourceDetail.data.share_info?.size) > 0 && info.size !== sourceDetail.data.share_info.size) throw new Error('Share size differs from the source.');
}

export function publicationDecision(existing, expectedHash, generated) {
  if (existing === null) {
    if (expectedHash) throw new Error('Previously published content was deleted manually; refusing to restore it.');
    return 'create';
  }
  if (existing === generated) return 'unchanged';
  if (!expectedHash || hash(existing) !== expectedHash) throw new Error('Existing content was edited manually; refusing to overwrite.');
  return 'update';
}

function fileBytes(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('File size must be a nonnegative safe integer in bytes.');
  return value;
}

export function sumFileBytes(files) {
  if (!Array.isArray(files)) throw new TypeError('File tree must be an array.');
  let total = 0;
  for (const file of files) {
    if (!file || !['0', '1'].includes(file.type)) throw new Error('Unexpected file tree entry type.');
    if (file.type !== '1') continue;
    total += fileBytes(file.size);
    if (!Number.isSafeInteger(total)) throw new Error('Total file size exceeds the safe integer range.');
  }
  return total;
}

export function capacityPreflight(userInfo, bytes) {
  const { capacity, used } = userInfo?.data?.vipInfo ?? {};
  const error = (reason) => Object.assign(new Error(`CAPACITY_PREFLIGHT: ${reason}`), { code: 'CAPACITY_PREFLIGHT' });
  if (userInfo?.code !== 0 || !Number.isSafeInteger(capacity) || capacity <= 0 || !Number.isSafeInteger(used) || used < 0 || used > capacity) {
    throw error('The account did not return valid capacity and used byte counts.');
  }
  if (!Number.isSafeInteger(bytes) || bytes < 0) throw error('The source byte count is invalid.');
  const preflight = { bytes, used, capacity, checkedAt: new Date().toISOString() };
  if (bytes > capacity - used) throw Object.assign(error(`Need ${bytes} bytes, but only ${capacity - used} bytes remain; no transfer was submitted.`), { capacityPreflight: preflight });
  return preflight;
}

export async function snapshotShare(run, url) {
  const files = [], queue = [{ fid: '0', path: '', depth: 0 }], seen = new Set();
  while (queue.length) {
    const folder = queue.shift();
    if (folder.depth > 8 || files.length > 2000 || seen.has(folder.fid)) throw new Error('Share listing exceeds pilot limits or contains a directory cycle.');
    seen.add(folder.fid);
    let page = 1;
    while (true) {
      const detail = await run(['share-detail', '--url', url, '--pdir-fid', folder.fid, '--page', String(page), '--size', '100']);
      const children = detail.data?.files;
      if (!Array.isArray(children)) throw new Error('Missing share file listing.');
      for (const child of children) {
        if (!child.filename || !child.fid || !['0', '1'].includes(child.file_type) || child.filename.includes('/')) throw new Error('Unexpected share file metadata.');
        const path = folder.path ? `${folder.path}/${child.filename}` : child.filename;
        files.push({ path, type: child.file_type, size: child.file_type === '1' ? fileBytes(child.size) : 0 });
        if (child.file_type === '0') queue.push({ fid: child.fid, path, depth: folder.depth + 1 });
      }
      if (children.length < 100) break;
      if (++page > 20) throw new Error('Share has too many pages for this pilot.');
    }
  }
  if (sumFileBytes(files) === 0) throw new Error('Share has no nonempty files.');
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export function validateFileTrees(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error('Transferred file names, sizes or directory structure differ from the source.');
}

export async function transferOne(item, game, entry, state, quark, statePath) {
  const run = async (args) => (await quark.runQuark(args, quark.options)).result;
  if (entry.pending) throw new Error(`${item.title}: previous ${entry.pending} outcome is unknown; inspect it before resubmitting.`);
  if (!entry.sourceFingerprint && !entry.transfer) {
    entry.sourceFingerprint = sourceFingerprint(game);
    await saveJson(statePath, state);
  }
  validateSourceBinding(entry, game);
  const source = game.downloads[0];
  if (!source) throw new Error(`${item.title}: no Quark share found.`);
  const url = new URL(source.url);
  if (source.code) url.searchParams.set('pwd', source.code);
  if (!entry.sourceDetail) {
    const detail = await run(['share-detail', '--url', url.href]);
    if (!detail.data.files?.length || detail.data.file_count < detail.data.share_info?.file_num) throw new Error('Incomplete source listing; inspect additional pages first.');
    if (detail.data.share_info?.partial_violation || detail.data.share_info?.violation_cnt > 0) throw new Error('Source contains unavailable files.');
    entry.sourceDetail = detail;
    entry.sourceUrl = url.href;
    await saveJson(statePath, state);
  }
  if (!entry.sourceFiles) {
    entry.sourceFiles = await snapshotShare(run, entry.sourceUrl);
    await saveJson(statePath, state);
  }
  if (!entry.transfer) {
    const currentSourceFiles = await snapshotShare(run, entry.sourceUrl);
    validateFileTrees(currentSourceFiles, entry.sourceFiles);
    const userInfo = await run(['get-user-info']);
    try {
      entry.capacityPreflight = capacityPreflight(userInfo, sumFileBytes(currentSourceFiles));
    } catch (error) {
      if (error.capacityPreflight) {
        entry.capacityPreflight = error.capacityPreflight;
        await saveJson(statePath, state);
      }
      throw error;
    }
    await saveJson(statePath, state);
    entry.pending = 'transfer';
    await saveJson(statePath, state);
    try {
      entry.transfer = await run(['saveas', '--url', entry.sourceUrl]);
      delete entry.pending;
      entry.status = 'transferred';
      await saveJson(statePath, state);
    } catch (error) {
      entry.lastError = error.message;
      await saveJson(statePath, state);
      throw error;
    }
  }
  const fids = quark.getTransferredFids(entry.transfer);
  if (!entry.share) {
    entry.pending = 'share';
    await saveJson(statePath, state);
    entry.share = await run(['share', ...fids, '--title', item.title, '--url-type', '2', '--expired-type', '1']);
    delete entry.pending;
    entry.status = 'shared';
    await saveJson(statePath, state);
  }
  const download = { url: entry.share.data.share_url, code: entry.share.data.passcode || '', label: '游戏本体' };
  validateNewShare(download, game, entry.transfer);
  if (!entry.verified) {
    const ownUrl = new URL(download.url);
    if (download.code) ownUrl.searchParams.set('pwd', download.code);
    const detail = await run(['share-detail', '--url', ownUrl.href]);
    validateShareContents(detail, entry.sourceDetail);
    entry.verifiedFiles = await snapshotShare(run, ownUrl.href);
    validateFileTrees(entry.verifiedFiles, entry.sourceFiles);
    entry.verification = detail;
    entry.verified = new Date().toISOString();
    entry.status = 'verified';
    const bytes = sumFileBytes(entry.verifiedFiles);
    download.size = `约 ${(bytes / 1_000_000_000).toFixed(1)} GB`;
    entry.download = download;
    await saveJson(statePath, state);
  }
  console.log(`${item.title}: ${entry.status} ${entry.download.url} 提取码:${entry.download.code}`);
}

async function main() {
  const options = parseImportArgs(process.argv.slice(2));
  const { command, workDir, statePath, manifestPath } = options;
  await mkdir(workDir, { recursive: true });
  // Serialize local invocations, including account mutations and publication.
  const lockPath = join(workDir, '.lock');
  const lock = await open(lockPath, 'wx').catch(() => { throw new Error(`Importer is already running (or ${relative(root, lockPath)} needs inspection).`); });
  const transferLockPath = join(root, '.local/imports/.transfer.lock');
  let transferLock;
  try {
    if (command === 'transfer') {
      transferLock = await open(transferLockPath, 'wx').catch(() => { throw new Error('Another batch is transferring (or .local/imports/.transfer.lock needs inspection).'); });
    }
    const manifest = validateManifest(await readJson(manifestPath));
    const state = await readJson(statePath, { version: 1, games: {} });
    bindBatchState(state, manifest, options);
    if (command !== 'status') await validateManifestTargets(manifest, state);
    let quark;
    if (command === 'transfer') {
      const module = await import('./import/quark.mjs');
      const session = await readJson(options.sessionPath);
      quark = { ...module, options: { cliPath: process.env.QUARK_CLI_PATH || join(homedir(), '.codex/skills/quarkclouddrive/scripts/quark-drive.cjs'), sessionInput: session.sessionInput, sessionId: session.sessionId, logDir: join(workDir, 'quark-results'), onNotice: (notice) => console.log(`\n${notice}\n`) } };
    }
    for (const item of manifest) {
      const entry = state.games[item.id] ??= { slug: item.slug, status: 'pending' };
      const collectedPath = join(workDir, 'collected', `${item.id}.json`);
      if (command === 'status') { console.log(`${item.id}\t${item.title}\t${entry.status}`); continue; }
      if (command === 'collect') {
        const { collectGame } = await import('./import/collector.mjs');
        const game = await collectGame({ id: item.id }, { cacheDir: join(workDir, 'cache') });
        if (entry.sourceFingerprint) validateSourceBinding(entry, game);
        await saveJson(collectedPath, game);
        entry.status = entry.status === 'pending' ? 'collected' : entry.status;
        await saveJson(statePath, state);
        console.log(`${item.title}: collected (${game.downloads.length} share candidates)`);
        continue;
      }
      const game = await readJson(collectedPath);
      if (command === 'prepare') {
        const { prepareDraft } = await import('./import/render.mjs');
        const prepared = await prepareDraft(game, item, { workDir });
        await saveJson(join(workDir, 'prepared', `${item.id}.json`), prepared);
        if (['pending', 'collected'].includes(entry.status)) entry.status = 'prepared';
        await saveJson(statePath, state);
        console.log(`${item.title}: prepared`);
      }
      if (command === 'transfer') await transferOne(item, game, entry, state, quark, statePath);
      if (command === 'publish') {
        if (!entry.verified || !entry.verification) throw new Error(`${item.title}: share must be verified before publication.`);
        validateSourceBinding(entry, game);
        validateNewShare(entry.download, game, entry.transfer);
        validateShareContents(entry.verification, entry.sourceDetail);
        validateFileTrees(entry.verifiedFiles, entry.sourceFiles);
        const { renderGame } = await import('./import/render.mjs');
        const prepared = await readJson(join(workDir, 'prepared', `${item.id}.json`));
        const markdown = renderGame(game, item, { assets: prepared.assets, download: entry.download, draft: false });
        const destination = join(root, 'src/content/games', `${item.slug}.md`);
        let existing = null;
        try { existing = await readFile(destination, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        const decision = publicationDecision(existing, entry.contentHash, markdown);
        if (decision !== 'unchanged') {
          const assetDir = join(root, 'public', item.slug);
          await mkdir(assetDir, { recursive: true });
          for (const asset of prepared.assets) {
            if (!/^[a-z0-9-]+\.webp$/.test(asset.fileName) || resolve(asset.localPath) !== join(workDir, 'assets', item.slug, asset.fileName)) throw new Error('Unexpected asset path.');
            await copyFile(asset.localPath, join(assetDir, asset.fileName));
          }
          await writeFile(destination, markdown, { flag: decision === 'create' ? 'wx' : 'w' });
        }
        entry.contentHash = hash(markdown);
        entry.status = 'published-locally';
        await saveJson(statePath, state);
        console.log(`${item.title}: ${decision}`);
      }
    }
  } finally {
    try {
      if (transferLock) {
        try { await transferLock.close(); }
        finally { await unlink(transferLockPath); }
      }
    } finally {
      try { await lock.close(); }
      finally { await unlink(lockPath); }
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error.message); if (error.noticeText) console.error(error.noticeText); process.exitCode = 1; });
}
