/**
 * Collect public game metadata and share candidates. This module never signs in,
 * transfers files, executes page scripts, or writes Astro content.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse, serialize } from 'parse5';

const DEFAULT_BASE_URL = 'https://www.gamer520.com';
const OMIT_TAGS = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'form']);
const BLOCK_TAGS = new Set(['p', 'div', 'section', 'article', 'li', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre']);
const OMIT_CLASSES = /(?:^|\s)(?:sidebar|widget|avatar|related-posts?|related-post|recommendations?|post-recommend|share|social-share)(?:\s|$)/i;
let networkQueue = Promise.resolve();
let nextRequestAt = 0;

export class CollectorError extends Error {
  constructor(code, message, url, options) {
    super(message, options);
    this.name = 'CollectorError';
    this.code = code;
    this.url = url;
  }
}

const attr = (node, name) => node?.attrs?.find((item) => item.name === name)?.value ?? '';
const classes = (node) => attr(node, 'class').split(/\s+/);
const hasClass = (node, name) => classes(node).includes(name);
const compact = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function findAll(root, predicate) {
  const results = [];
  function visit(node) {
    if (!node) return;
    if (predicate(node)) results.push(node);
    for (const child of node?.childNodes ?? []) visit(child);
  }
  visit(root);
  return results;
}

function find(root, predicate) {
  if (!root) return undefined;
  if (predicate(root)) return root;
  for (const child of root?.childNodes ?? []) {
    const result = find(child, predicate);
    if (result) return result;
  }
  return undefined;
}

function excluded(node) {
  return OMIT_TAGS.has(node?.tagName) || OMIT_CLASSES.test(attr(node, 'class'));
}

function textOf(node, preserveLines = false) {
  if (!node || excluded(node)) return '';
  if (node.nodeName === '#text') return node.value;
  if (node.tagName === 'br') return preserveLines ? '\n' : ' ';
  const text = (node.childNodes ?? []).map((child) => textOf(child, preserveLines)).join('');
  return preserveLines && BLOCK_TAGS.has(node.tagName) ? `${text}\n` : text;
}

function cleanText(node) {
  return textOf(node, true)
    .split('\n')
    .map(compact)
    .filter(Boolean)
    .join('\n');
}

function httpUrl(value, baseUrl) {
  try {
    const url = new URL(value, baseUrl);
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url : undefined;
  } catch {
    return undefined;
  }
}

function publicPageUrl(value, baseUrl, allowedOrigins) {
  const url = httpUrl(value, baseUrl);
  if (!url) throw new CollectorError('INVALID_URL', 'Expected a public HTTP(S) page URL.', String(value));
  if (!allowedOrigins.has(url.origin) && !/^(?:[a-z0-9-]+\.)?(?:gamer520|gamers520)\.com$/i.test(url.hostname)) {
    throw new CollectorError('UNEXPECTED_REDIRECT', 'The page redirects outside the configured public source sites.', url.href);
  }
  return url.href;
}

async function readLimited(response, maxBytes, url) {
  if (Number(response.headers.get('content-length')) > maxBytes) {
    throw new CollectorError('PAGE_TOO_LARGE', 'The response is too large for an HTML metadata page.', url);
  }
  if (!response.body?.getReader) {
    const text = await response.text();
    if (Buffer.byteLength(text) > maxBytes) throw new CollectorError('PAGE_TOO_LARGE', 'HTML response exceeded the size limit.', url);
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        throw new CollectorError('PAGE_TOO_LARGE', 'HTML response exceeded the size limit.', url);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function pacedRequest(url, options) {
  const previous = networkQueue;
  let release;
  networkQueue = new Promise((resolve) => { release = resolve; });
  await previous;
  try {
    await sleep(Math.max(0, nextRequestAt - Date.now()));
    const response = await options.fetchImpl(url, {
      signal: AbortSignal.timeout(options.timeoutMs),
      redirect: 'manual',
      headers: {
        'User-Agent': 'WaSaiGameMetadataImporter/1.0',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    nextRequestAt = Date.now() + options.delayMs;
    return response;
  } finally {
    release();
  }
}

async function fetchPage(requestUrl, options, fetches) {
  const key = createHash('sha256').update(requestUrl).digest('hex').slice(0, 24);
  const htmlPath = options.cacheDir ? join(options.cacheDir, `${key}.html`) : undefined;
  const metaPath = options.cacheDir ? join(options.cacheDir, `${key}.json`) : undefined;
  if (htmlPath && !options.refresh) {
    try {
      const [html, metaText] = await Promise.all([readFile(htmlPath, 'utf8'), readFile(metaPath, 'utf8')]);
      const metadata = JSON.parse(metaText);
      if (metadata.requestUrl === requestUrl && metadata.status === 200) {
        const url = publicPageUrl(metadata.url, requestUrl, options.allowedOrigins);
        const entry = { requestUrl, url, status: 200, fetchedAt: metadata.fetchedAt, fromCache: true };
        fetches.push(entry);
        return { html, ...entry };
      }
    } catch (error) {
      if (error instanceof CollectorError) throw error;
      // Missing or incomplete caches are refreshed, never treated as successful pages.
    }
  }

  let lastError;
  for (let attempt = 0; attempt <= options.retries; attempt++) {
    let currentUrl = requestUrl;
    try {
      for (let hop = 0; hop < 6; hop++) {
        const response = await pacedRequest(currentUrl, options);
        if (response.status >= 300 && response.status < 400) {
          const target = response.headers.get('location');
          await response.body?.cancel?.();
          if (!target) throw new CollectorError('INVALID_REDIRECT', 'HTTP redirect is missing Location.', currentUrl);
          currentUrl = publicPageUrl(target, currentUrl, options.allowedOrigins);
          continue;
        }
        if (!response.ok) {
          await response.body?.cancel?.();
          const error = new CollectorError(`HTTP_${response.status}`, `Public source returned HTTP ${response.status}.`, currentUrl);
          error.retryable = response.status === 429 || response.status >= 500;
          throw error;
        }
        const contentType = response.headers.get('content-type') ?? '';
        if (contentType && !/html|text\/plain/i.test(contentType)) {
          await response.body?.cancel?.();
          throw new CollectorError('NOT_HTML', `Expected an HTML page, received ${contentType}.`, currentUrl);
        }
        const html = await readLimited(response, options.maxHtmlBytes, currentUrl);
        const entry = { requestUrl, url: currentUrl, status: response.status, fetchedAt: new Date().toISOString(), fromCache: false };
        if (htmlPath) {
          await mkdir(options.cacheDir, { recursive: true });
          await writeFile(htmlPath, html, 'utf8');
          await writeFile(metaPath, `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
        }
        fetches.push(entry);
        return { html, ...entry };
      }
      throw new CollectorError('TOO_MANY_REDIRECTS', 'Public source exceeded the redirect limit.', currentUrl);
    } catch (error) {
      lastError = error;
      if (attempt === options.retries || (error instanceof CollectorError && !error.retryable)) break;
      await sleep(Math.min(5000, 1000 * (attempt + 1)));
    }
  }
  if (lastError instanceof CollectorError) throw lastError;
  throw new CollectorError('FETCH_FAILED', `Could not read public source: ${lastError?.message ?? 'network error'}`, requestUrl, { cause: lastError });
}

function challengePage(root) {
  const title = compact(textOf(find(root, (node) => node.tagName === 'title')));
  return /just a moment|attention required|安全验证|人机验证/i.test(title)
    || Boolean(find(root, (node) => ['challenge-form', 'cf-challenge-running'].includes(attr(node, 'id'))));
}

function entryContent(root) {
  return find(root, (node) => hasClass(node, 'entry-content'));
}

function meta(root, name) {
  return attr(find(root, (node) => node.tagName === 'meta' && [attr(node, 'name'), attr(node, 'property')].includes(name)), 'content');
}

function isoDate(value) {
  const text = compact(value);
  const chinese = text.match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/);
  if (chinese) return `${chinese[1]}-${chinese[2].padStart(2, '0')}-${chinese[3].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(text) && !Number.isNaN(Date.parse(text)) ? text : '';
}

function detailDates(root) {
  const header = find(root, (node) => hasClass(node, 'cao_entry_header')) ?? root;
  const publishedAt = isoDate(attr(find(header, (node) => node.tagName === 'time'), 'datetime'))
    || isoDate(meta(root, 'article:published_time'));
  const payWidget = find(root, (node) => hasClass(node, 'widget-pay'));
  const modifiedRow = find(payWidget, (node) => node.tagName === 'li' && /^最近更新/.test(compact(textOf(node))));
  const updatedAt = isoDate(compact(textOf(modifiedRow)).replace(/^最近更新\s*/, ''))
    || isoDate(meta(root, 'article:modified_time'));
  return { publishedAt, updatedAt, updated: (updatedAt || publishedAt).slice(0, 10) };
}

function passwordValues(root, labelPattern) {
  const values = [];
  const expression = new RegExp(`(?:${labelPattern})\\s*[:：]\\s*([^\\s|｜，,;；<>“”\"'）)]+)`, 'gi');
  for (const match of cleanText(root).matchAll(expression)) {
    const value = match[1].replace(/[。]+$/, '');
    if (value && !values.includes(value)) values.push(value);
  }
  return values;
}

function imageInfo(node, baseUrl) {
  const preferred = ['data-src', 'data-original', 'data-lazy-src', 'src'];
  let url;
  for (const name of preferred) {
    const raw = attr(node, name);
    if (!raw) continue;
    url = httpUrl(raw, baseUrl);
    if (url) break;
  }
  if (!url) return undefined;
  const alt = compact(attr(node, 'alt'));
  if (/avatar|gravatar|qrcode|qr-code|二维码/i.test(`${attr(node, 'class')} ${url.href} ${alt}`)) return undefined;
  const width = Number(attr(node, 'width')) || null;
  const height = Number(attr(node, 'height')) || null;
  if ((width && width < 120) || (height && height < 60)) return undefined;
  const kind = /(?:^|\/)ss_[^/]+\.(?:\d+x\d+\.)?(?:jpe?g|png|webp)/i.test(url.pathname)
    ? 'screenshot'
    : /capsule|header|library|cover|hero/i.test(url.pathname) ? 'cover' : 'image';
  return { url: url.href, alt, width, height, kind };
}

function contentImages(content, baseUrl) {
  const images = [];
  const seen = new Set();
  function visit(node) {
    if (excluded(node)) return;
    if (node.tagName === 'img') {
      const image = imageInfo(node, baseUrl);
      if (image && !seen.has(image.url)) {
        seen.add(image.url);
        images.push(image);
      }
    }
    for (const child of node.childNodes ?? []) visit(child);
  }
  visit(content);
  return images;
}

function contentBlocks(content, baseUrl) {
  const blocks = [];
  function visit(node) {
    if (excluded(node)) return;
    const text = cleanText(node);
    if (/^h[1-6]$/.test(node.tagName)) {
      if (text) blocks.push({ type: 'heading', level: Number(node.tagName[1]), text });
      return;
    }
    if (node.tagName === 'ul' || node.tagName === 'ol') {
      const items = (node.childNodes ?? []).filter((child) => child.tagName === 'li').map(cleanText).filter(Boolean);
      if (items.length) blocks.push({ type: 'list', ordered: node.tagName === 'ol', items });
      return;
    }
    if (node.tagName === 'table') {
      const rows = findAll(node, (child) => child.tagName === 'tr').map((row) =>
        (row.childNodes ?? []).filter((cell) => cell.tagName === 'td' || cell.tagName === 'th').map(cleanText));
      if (rows.length) blocks.push({ type: 'table', rows });
      return;
    }
    if (node.tagName === 'blockquote' || node.tagName === 'pre') {
      if (text) blocks.push({ type: node.tagName === 'pre' ? 'code' : 'quote', text });
      return;
    }
    if (node.tagName === 'p') {
      if (text) blocks.push({ type: 'paragraph', text });
      for (const image of contentImages(node, baseUrl)) blocks.push({ type: 'image', ...image });
      return;
    }
    if (node.tagName === 'img') {
      const image = imageInfo(node, baseUrl);
      if (image) blocks.push({ type: 'image', ...image });
      return;
    }
    if (node.nodeName === '#text' && compact(node.value)) {
      blocks.push({ type: 'paragraph', text: compact(node.value) });
      return;
    }
    for (const child of node.childNodes ?? []) visit(child);
  }
  visit(content);
  return blocks;
}

function quarkUrls(raw) {
  const strings = [String(raw ?? '')];
  for (let index = 0; index < 2; index++) {
    try {
      const decoded = decodeURIComponent(strings.at(-1));
      if (decoded === strings.at(-1)) break;
      strings.push(decoded);
    } catch { break; }
  }
  const results = [];
  for (const value of strings) {
    // Restricted to a share URL, never arbitrary script content or an account API.
    for (const match of value.matchAll(/https?:\/\/pan\.quark\.cn\/s\/[a-z0-9]+(?:\?[^\s"'<>“”‘’|｜）)]+)?/gi)) {
      const parsed = httpUrl(match[0]);
      if (!parsed || !/^\/s\/[a-z0-9]+\/?$/i.test(parsed.pathname)) continue;
      const code = ['pwd', 'passcode', 'password', 'code', 'extract_code'].map((key) => parsed.searchParams.get(key)).find(Boolean) || '';
      const url = `https://pan.quark.cn${parsed.pathname.replace(/\/$/, '')}`;
      if (!results.some((item) => item.url === url && item.code === code)) results.push({ url, code });
    }
  }
  return results;
}

function nearbyCode(node) {
  let parent = node;
  while (parent && !hasClass(parent, 'entry-content')) {
    if (hasClass(parent, 'bdp-quark') || hasClass(parent, 'bdp-card')) return passwordValues(parent, '提取码|访问码')[0] ?? '';
    if (['p', 'li'].includes(parent.tagName) && !/百度|迅雷/.test(cleanText(parent))) {
      return passwordValues(parent, '提取码|访问码')[0] ?? '';
    }
    parent = parent.parentNode;
  }
  return '';
}

function shareCandidates(content, sourceUrl) {
  const found = [];
  function add(value, node, method, priority) {
    for (const share of quarkUrls(value)) {
      const code = share.code || nearbyCode(node);
      found.push({ disk: 'quark', url: share.url, code, sourceUrl, method, priority });
    }
  }
  function visit(node, inCurrentCard = false) {
    if (excluded(node)) return;
    const currentCard = inCurrentCard || hasClass(node, 'bdp-quark');
    const priority = currentCard ? 0 : 20;
    if (node.tagName === 'a') add(attr(node, 'href'), node, currentCard ? 'bdp-link' : 'link', currentCard ? 0 : 10);
    if (node.tagName === 'input' && /_content$/.test(attr(node, 'id'))) add(attr(node, 'value'), node, 'kaya-input', 30);
    if (node.tagName === 'img') {
      for (const name of ['src', 'data-src', 'data-original']) {
        const imageUrl = httpUrl(attr(node, name), sourceUrl);
        if (!imageUrl) continue;
        for (const key of ['data', 'text', 'content', 'url']) {
          const value = imageUrl.searchParams.get(key);
          if (value) add(value, node, currentCard ? 'bdp-qr-data' : 'qr-data', priority);
        }
      }
    }
    if (node.nodeName === '#text') add(node.value, node, 'text', currentCard ? 0 : 40);
    for (const child of node.childNodes ?? []) visit(child, currentCard);
  }
  visit(content);
  return found;
}

function literalRedirect(root) {
  const refresh = find(root, (node) => node.tagName === 'meta' && attr(node, 'http-equiv').toLowerCase() === 'refresh');
  const refreshed = attr(refresh, 'content').match(/(?:^|;)\s*url\s*=\s*["']?([^"']+)/i)?.[1]?.trim();
  if (refreshed) return refreshed;
  for (const script of findAll(root, (node) => node.tagName === 'script')) {
    const source = (script.childNodes ?? []).filter((node) => node.nodeName === '#text').map((node) => node.value).join('');
    const literal = source.match(/^\s*(?:window\.)?location(?:\.href)?\s*=\s*(['"])(https?:\/\/[^'"\r\n]+)\1\s*;/);
    if (literal) return literal[2].replace(/\\\//g, '/');
  }
  return '';
}

function mergeCandidates(candidates) {
  const unique = new Map();
  for (const item of candidates.sort((a, b) => a.priority - b.priority)) {
    const existing = unique.get(item.url);
    if (!existing) unique.set(item.url, item);
    else if (!existing.code && item.code) existing.code = item.code;
  }
  return [...unique.values()];
}

/**
 * @param {{id?: string|number, url?: string}} input Public numeric article ID or URL.
 * @param {{cacheDir?: string, baseUrl?: string, fetchImpl?: typeof fetch,
 * timeoutMs?: number, delayMs?: number, retries?: number, refresh?: boolean,
 * followDownloads?: boolean, maxHtmlBytes?: number}} settings
 * @returns {Promise<object>} JSON-serializable metadata and ordered Quark candidates.
 */
export async function collectGame(input, settings = {}) {
  const baseUrl = new URL(settings.baseUrl ?? DEFAULT_BASE_URL);
  const inputUrl = input.url ? httpUrl(input.url, baseUrl) : undefined;
  if (input.url && !inputUrl) throw new CollectorError('INVALID_URL', 'Expected a public HTTP(S) article URL.', input.url);
  const id = String(input.id ?? inputUrl?.pathname.match(/\/(\d+)\.html$/)?.[1] ?? '');
  if (!/^\d+$/.test(id)) throw new CollectorError('INVALID_ID', 'A numeric public article ID is required.', input.url ?? '');
  if (inputUrl && inputUrl.pathname.match(/\/(\d+)\.html$/)?.[1] !== id) {
    throw new CollectorError('ID_URL_MISMATCH', 'The article URL does not match its ID.', inputUrl.href);
  }
  const allowedOrigins = new Set([baseUrl.origin]);
  const sourceUrl = publicPageUrl(inputUrl?.href ?? new URL(`/${id}.html`, baseUrl).href, baseUrl, allowedOrigins);
  const options = {
    cacheDir: settings.cacheDir,
    fetchImpl: settings.fetchImpl ?? fetch,
    timeoutMs: Math.max(1000, settings.timeoutMs ?? 25000),
    delayMs: Math.max(0, settings.delayMs ?? 1200),
    retries: Math.min(3, Math.max(0, settings.retries ?? 1)),
    maxHtmlBytes: settings.maxHtmlBytes ?? 3 * 1024 * 1024,
    refresh: settings.refresh ?? false,
    allowedOrigins,
  };
  const fetches = [];
  const warnings = [];
  const page = await fetchPage(sourceUrl, options, fetches);
  const root = parse(page.html);
  if (challengePage(root)) throw new CollectorError('VERIFICATION_REQUIRED', 'The public source requires browser verification; no challenge was bypassed.', page.url);
  const content = entryContent(root);
  const rawTitle = compact(textOf(find(root, (node) => node.tagName === 'h1' && hasClass(node, 'entry-title')))) || meta(root, 'og:title');
  if (!content || !rawTitle) throw new CollectorError('ARTICLE_STRUCTURE_MISSING', 'The public page has no article title or entry-content.', page.url);
  const articleNode = find(root, (node) => node.tagName === 'article' && /^post-\d+$/.test(attr(node, 'id')));
  const actualId = attr(articleNode, 'id').replace(/^post-/, '');
  if (actualId && actualId !== id) throw new CollectorError('ARTICLE_ID_MISMATCH', 'The response belongs to a different article.', page.url);

  const title = compact(rawTitle.split(/[|｜]/)[0]);
  const version = (rawTitle.match(/(?:^|[|｜+\s])((?:Build\.?\s*|[vV])\d[\da-z._-]*|\d+(?:\.\d+){1,3}[a-z]*)/i)?.[1]?.trim() ?? '').replace(/[._-]+$/, '');
  const dates = detailDates(root);
  const header = find(root, (node) => hasClass(node, 'cao_entry_header'));
  const categories = [...new Set(findAll(header, (node) => node.tagName === 'a' && attr(node, 'rel').split(/\s+/).includes('category')).map((node) => compact(textOf(node))).filter(Boolean))];
  const filePasswordNode = find(root, (node) => hasClass(node, 'pwd'));
  const filePassword = attr(find(filePasswordNode, (node) => Boolean(attr(node, 'data-clipboard-text'))), 'data-clipboard-text')
    || passwordValues(filePasswordNode, '文件密码')[0] || '';
  const explicitPasswords = passwordValues(content, '解压(?:缩)?密码|解压口令').map((value) => ({ value, sourceUrl: page.url, method: 'detail-label' }));
  const candidates = shareCandidates(content, page.url);
  let downloadPageUrl = '';
  const downloadPages = [];

  if (settings.followDownloads !== false) {
    const goLink = find(root, (node) => {
      if (node.tagName !== 'a') return false;
      const target = httpUrl(attr(node, 'href'), page.url);
      return target && /^\/go\/?$/.test(target.pathname) && target.searchParams.get('post_id') === id;
    });
    if (goLink) {
      let nextUrl = publicPageUrl(attr(goLink, 'href'), page.url, allowedOrigins);
      const visited = new Set();
      try {
        for (let hop = 0; hop < 4; hop++) {
          if (visited.has(nextUrl)) throw new CollectorError('REDIRECT_LOOP', 'The public download pages contain a redirect loop.', nextUrl);
          visited.add(nextUrl);
          const downloadPage = await fetchPage(nextUrl, options, fetches);
          downloadPages.push(downloadPage.url);
          const downloadRoot = parse(downloadPage.html);
          if (challengePage(downloadRoot)) throw new CollectorError('VERIFICATION_REQUIRED', 'The public download page requires verification.', downloadPage.url);
          const downloadContent = entryContent(downloadRoot);
          if (downloadContent) {
            downloadPageUrl = downloadPage.url;
            if (find(downloadContent, (node) => node.tagName === 'form' && hasClass(node, 'post-password-form'))) {
              throw new CollectorError('PASSWORD_REQUIRED', 'The download page is password-protected; no password form was submitted.', downloadPage.url);
            }
            candidates.push(...shareCandidates(downloadContent, downloadPage.url));
            const explicitBadge = find(downloadContent, (node) => hasClass(node, 'bdp-unzip-badge'));
            const passwords = [...passwordValues(explicitBadge, '解压(?:缩)?密码|解压口令'), ...passwordValues(downloadContent, '解压(?:缩)?密码|解压口令')];
            explicitPasswords.unshift(...[...new Set(passwords)].map((value) => ({ value, sourceUrl: downloadPage.url, method: 'download-label' })));
          }
          const redirect = literalRedirect(downloadRoot);
          if (!redirect) break;
          nextUrl = publicPageUrl(redirect, downloadPage.url, allowedOrigins);
          if (hop === 3) warnings.push({ code: 'DOWNLOAD_REDIRECT_LIMIT', message: 'Public download-page redirect limit reached.', url: nextUrl });
        }
      } catch (error) {
        if (!(error instanceof CollectorError)) throw error;
        warnings.push({ code: error.code, message: error.message, url: error.url });
      }
    } else if (!candidates.length) {
      warnings.push({ code: 'DOWNLOAD_PAGE_MISSING', message: 'No public /go link or direct Quark share was found.', url: page.url });
    }
  }

  const downloads = mergeCandidates(candidates);
  const passwordCandidates = explicitPasswords.filter((item, index, values) => values.findIndex((other) => other.value === item.value) === index);
  if (!downloads.length) warnings.push({ code: 'QUARK_SHARE_MISSING', message: 'No Quark share URL was exposed in the public article or download pages.', url: downloadPageUrl || page.url });
  if (downloads.length > 1) warnings.push({ code: 'MULTIPLE_QUARK_SHARES', message: 'Multiple distinct Quark shares were found. Current bdp-card candidates sort before legacy QR candidates; validate the target game before transfer.', url: downloadPageUrl || page.url });
  if (passwordCandidates.length > 1) warnings.push({ code: 'UNZIP_PASSWORD_CONFLICT', message: 'Public pages show different explicit archive passwords; review the candidates.', url: downloadPageUrl || page.url });
  if (!passwordCandidates.length) warnings.push({ code: 'UNZIP_PASSWORD_MISSING', message: 'No explicit archive-password label was found. The sidebar file code was preserved separately.', url: page.url });

  return {
    id,
    sourceUrl: page.url,
    rawTitle,
    title,
    version,
    ...dates,
    categories,
    summary: meta(root, 'description') || meta(root, 'og:description') || '',
    body: { html: serialize(content), text: cleanText(content), blocks: contentBlocks(content, page.url) },
    images: contentImages(content, page.url),
    unzipPassword: passwordCandidates[0]?.value ?? '',
    unzipPasswordCandidates: passwordCandidates,
    filePassword,
    downloads,
    downloadPageUrl,
    downloadPages,
    fetches,
    warnings,
  };
}
