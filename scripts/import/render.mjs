import { mkdir, readFile, writeFile, rename, stat } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { createHash } from 'node:crypto';
import { dump } from 'js-yaml';
import sharp from 'sharp';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 40_000_000;
const IMAGE_TIMEOUT_MS = 25_000;
const STEAM_HOSTS = new Set([
  'shared.cdn.queniuqe.com',
  'shared.fastly.steamstatic.com',
  'shared.akamai.steamstatic.com',
  'cdn.akamai.steamstatic.com',
  'cdn.cloudflare.steamstatic.com',
  'steamcdn-a.akamaihd.net',
]);

function validateEditorial(editorial) {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(editorial?.slug ?? '')) {
    throw new Error('条目必须提供有效的英文 slug');
  }
  if (!editorial.title?.trim() || !editorial.summary?.trim() || !editorial.bodyMarkdown?.trim()) {
    throw new Error(`${editorial.slug}: 标题、摘要和人工整理正文不能为空`);
  }
  if (/(?:gamer520|gamers520|老区长|内容整理自|原文地址)/i.test(editorial.bodyMarkdown)) {
    throw new Error(`${editorial.slug}: 正文包含来源信息，请先人工整理`);
  }
}

function eligibleImage(image) {
  try {
    const url = new URL(image.url);
    return url.protocol === 'https:' && STEAM_HOSTS.has(url.hostname) &&
      /\/(?:store_item_assets\/)?steam\/apps\/\d+\//.test(url.pathname) &&
      /\/(?:capsule[^/]*|header[^/]*|ss_[^/]*)\.(?:jpg|jpeg|png|webp|avif)$/i.test(url.pathname);
  } catch {
    return false;
  }
}

function selectImages(game, editorial, maxImages) {
  const candidates = (game.images ?? []).map((image, index) => ({ ...image, sourceIndex: index }));
  if (editorial.imageIndexes) {
    if (!Array.isArray(editorial.imageIndexes)) throw new Error('imageIndexes 必须为数组');
    return [...new Set(editorial.imageIndexes)].slice(0, maxImages).map((index) => {
      const image = candidates[index];
      if (!image || !eligibleImage(image)) throw new Error(`图片 ${index} 不是已识别的 Steam 图片`);
      return image;
    });
  }
  const safe = candidates.filter(eligibleImage);
  const cover = safe.find((image) => image.kind === 'cover') ?? safe[0];
  if (!cover) return [];
  const shots = safe.filter((image) => image.sourceIndex !== cover.sourceIndex && image.kind === 'screenshot');
  const count = Math.min(maxImages - 1, shots.length);
  const selected = count === 1 ? [shots[0]] : Array.from({ length: count }, (_, index) =>
    shots[Math.round(index * (shots.length - 1) / (count - 1))]);
  return [cover, ...selected];
}

async function writeAtomic(path, content) {
  const temporary = `${path}.tmp-${process.pid}`;
  await writeFile(temporary, content);
  await rename(temporary, path);
}

async function readImageBytes(url, fetchImpl) {
  const response = await fetchImpl(url, {
    signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    headers: { 'User-Agent': 'WaSaiGamesImport/1.0', Accept: 'image/*' },
  });
  if (!response.ok) throw new Error(`图片下载失败 HTTP ${response.status}`);
  const responseUrl = response.url ? new URL(response.url) : new URL(url);
  if (responseUrl.protocol !== 'https:' || !STEAM_HOSTS.has(responseUrl.hostname)) {
    await response.body?.cancel();
    throw new Error('图片跳转到了未识别的图片域名');
  }
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_IMAGE_BYTES) {
    await response.body?.cancel();
    throw new Error('图片超过 10 MB 限制');
  }
  if (!response.body) throw new Error('图片响应缺少内容');
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error('图片超过 10 MB 限制');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

/** Generate only curated Markdown; raw source HTML and original share URLs are never rendered. */
export function renderGame(game, editorial, { assets = [], download, draft = true } = {}) {
  validateEditorial(editorial);
  if (!draft && !download) throw new Error('正式上架必须先提供自己的有效分享链接');
  const downloads = [];
  if (download) {
    const url = new URL(download.url);
    if (url.protocol !== 'https:' || url.hostname !== 'pan.quark.cn' || !/^\/s\/[a-zA-Z0-9]+\/?$/.test(url.pathname)) {
      throw new Error('下载链接必须为夸克 HTTPS 分享链接');
    }
    downloads.push({
      disk: 'quark',
      url: download.url,
      ...(download.code ? { code: String(download.code) } : {}),
      label: download.label || '游戏本体',
      ...(download.size ? { size: String(download.size) } : {}),
    });
  }
  const frontmatter = {
    title: editorial.title,
    summary: editorial.summary,
    tags: editorial.tags ?? [],
    platforms: editorial.platforms ?? ['Windows'],
    license: editorial.license ?? '',
    size: editorial.size ?? download?.size ?? '',
    version: game.version ?? '',
    ...(game.updated ? { updated: game.updated } : {}),
    featured: false,
    draft: Boolean(draft),
    ...(assets[0] ? { cover: assets[0].publicPath } : {}),
    ...(editorial.badge ? { badge: editorial.badge } : {}),
    ...(game.unzipPassword ? { unzipPassword: game.unzipPassword } : {}),
    downloads,
  };
  const screenshots = assets.slice(1).map((asset, index) =>
    `![${editorial.title} 游戏截图 ${index + 1}](${asset.publicPath})`).join('\n\n');
  return `---\n${dump(frontmatter, { lineWidth: -1, noRefs: true, sortKeys: false, quotingType: "'" })}---\n\n${editorial.bodyMarkdown.trim()}${screenshots ? `\n\n## 游戏截图\n\n${screenshots}` : ''}\n`;
}

/** Prepare unpublished drafts and bounded local image assets. Never writes src/ or public/. */
export async function prepareDraft(game, editorial, { workDir, fetchImpl = fetch, maxImages = 4 } = {}) {
  validateEditorial(editorial);
  if (!workDir) throw new Error('prepareDraft 必须明确指定本地工作目录');
  if (!Number.isInteger(maxImages) || maxImages < 1 || maxImages > 4) throw new Error('每款图片数量必须为 1 到 4');
  const root = resolve(workDir);
  const assetDir = join(root, 'assets', editorial.slug);
  const originalsDir = join(assetDir, '.originals');
  const draftsDir = join(root, 'drafts');
  await Promise.all([mkdir(originalsDir, { recursive: true }), mkdir(draftsDir, { recursive: true })]);
  const selected = selectImages(game, editorial, maxImages);
  const assets = [];
  const warnings = [];
  for (let index = 0; index < selected.length; index++) {
    const source = selected[index];
    const fileName = `${String(index).padStart(2, '0')}-${index === 0 ? 'cover' : 'shot'}.webp`;
    const localPath = join(assetDir, fileName);
    const metaPath = `${localPath}.json`;
    let cached;
    try {
      cached = JSON.parse(await readFile(metaPath, 'utf8'));
      // Read into memory so libvips does not keep the Windows output file open when replacing it.
      const info = await sharp(await readFile(localPath), { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
      const fileInfo = await stat(localPath);
      if (cached.sourceUrl !== source.url || info.format !== 'webp' || info.width > 1440 || !fileInfo.size) cached = null;
    } catch {
      cached = null;
    }
    if (cached) {
      assets.push({ ...cached, localPath, publicPath: `/${editorial.slug}/${fileName}` });
      continue;
    }
    const hash = createHash('sha256').update(source.url).digest('hex');
    const extension = extname(new URL(source.url).pathname).toLowerCase();
    const originalPath = join(originalsDir, `${hash}${extension}`);
    let original;
    try {
      original = await readFile(originalPath);
      if (original.length > MAX_IMAGE_BYTES) throw new Error('缓存图片超过 10 MB 限制');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      original = await readImageBytes(source.url, fetchImpl);
      await writeAtomic(originalPath, original);
    }
    const { data, info } = await sharp(original, { limitInputPixels: MAX_IMAGE_PIXELS })
      .rotate().resize({ width: 1440, withoutEnlargement: true }).webp({ quality: 83, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    if (!info.width || !info.height || info.width < 200 || info.height < 100) {
      throw new Error(`${editorial.slug}: 图片尺寸过小，需人工检查`);
    }
    await writeAtomic(localPath, data);
    const asset = {
      fileName,
      localPath,
      publicPath: `/${editorial.slug}/${fileName}`,
      width: info.width,
      height: info.height,
      bytes: info.size,
      sourceUrl: source.url,
      sourceIndex: source.sourceIndex,
    };
    await writeAtomic(metaPath, `${JSON.stringify(asset, null, 2)}\n`);
    assets.push(asset);
  }
  if (!assets.length) warnings.push('未找到可自动确认的封面或截图，保留渐变封面');
  const draftPath = join(draftsDir, `${editorial.slug}.md`);
  await writeAtomic(draftPath, renderGame(game, editorial, { assets, draft: true }));
  return { id: String(game.id), slug: editorial.slug, draftPath, assets, warnings };
}
