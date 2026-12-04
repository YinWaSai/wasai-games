/** Read public catalogue metadata only. No downloads, cloud writes or publishing. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseFragment } from 'parse5';

const ORIGIN = 'https://www.gamer520.com';
export const CATEGORY_IDS = [1471, 1477, 1491, 1489];
const PAGE_SIZE = 100;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

function plain(value) {
  const root = parseFragment(String(value || ''));
  const text = (node) => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(text).join('');
  return text(root).replace(/\s+/g, ' ').trim();
}

async function getJson(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000), redirect: 'error' });
    if ((response.status === 429 || response.status >= 500) && attempt < 2) {
      await response.body?.cancel();
      await pause(2000 * (attempt + 1));
      continue;
    }
    if (!response.ok) throw new Error(`Public catalogue returned HTTP ${response.status}: ${url}`);
    if (!/application\/json/i.test(response.headers.get('content-type') || '')) throw new Error('Expected public JSON catalogue; stopped at non-JSON response.');
    const json = await response.json();
    return { url: String(url), fetchedAt: new Date().toISOString(), total: Number(response.headers.get('x-wp-total')), pages: Number(response.headers.get('x-wp-totalpages')), json };
  }
}

function pageUrl(page, perPage = PAGE_SIZE, order = 'asc') {
  const url = new URL('/wp-json/wp/v2/posts', ORIGIN);
  url.search = new URLSearchParams({ categories: CATEGORY_IDS.join(','), per_page: String(perPage), page: String(page), orderby: 'id', order, _fields: 'id,date,modified,link,title,categories' });
  return url.href;
}

function validatePage(envelope, page, expectedTotal) {
  if (!Number.isSafeInteger(envelope.total) || envelope.total < 1 || envelope.pages !== Math.ceil(envelope.total / PAGE_SIZE)) throw new Error(`Invalid pagination headers on page ${page}.`);
  if (expectedTotal !== undefined && envelope.total !== expectedTotal) throw new Error('Source count changed during collection. Rerun with --refresh to obtain a complete new snapshot.');
  const expected = Math.min(PAGE_SIZE, envelope.total - (page - 1) * PAGE_SIZE);
  if (!Array.isArray(envelope.json) || envelope.json.length !== expected) throw new Error(`Incomplete page ${page}: expected ${expected} records.`);
  let previous = 0;
  for (const item of envelope.json) {
    if (!Number.isSafeInteger(item.id) || item.id <= previous || !item.title?.rendered || !item.categories?.some((id) => CATEGORY_IDS.includes(id))) throw new Error(`Unexpected public catalogue record on page ${page}.`);
    const link = new URL(item.link);
    if (link.origin !== ORIGIN || link.pathname !== `/${item.id}.html` || link.search || link.hash) throw new Error(`Unexpected article URL: ${item.id}`);
    previous = item.id;
  }
}

export async function discoverCatalog({ outputDir = '.local/catalog', refresh = false, delayMs = 900 } = {}) {
  const dir = resolve(outputDir);
  const cacheDir = resolve(dir, 'cache', 'pc-1471-1477-1491-1489');
  await mkdir(cacheDir, { recursive: true });
  const categoriesResponse = await getJson(`${ORIGIN}/wp-json/wp/v2/categories?per_page=100&_fields=id,name,slug,parent,count,link`);
  const categories = CATEGORY_IDS.map((id) => categoriesResponse.json.find((category) => category.id === id));
  if (categories.some((category) => !category)) throw new Error('A requested PC category is missing.');
  const pages = [];
  let total;
  let pageCount = 1;
  for (let page = 1; page <= pageCount; page++) {
    const url = pageUrl(page);
    const file = resolve(cacheDir, `page-${String(page).padStart(3, '0')}.json`);
    let envelope;
    if (!refresh) {
      try {
        envelope = JSON.parse(await readFile(file, 'utf8'));
        if (envelope.url !== url) throw new Error(`Cache URL mismatch: ${file}`);
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!envelope) {
      await pause(delayMs);
      envelope = await getJson(url);
      validatePage(envelope, page, total);
      await writeFile(file, JSON.stringify(envelope) + '\n', 'utf8');
    }
    validatePage(envelope, page, total);
    total = envelope.total;
    pageCount = envelope.pages;
    pages.push(envelope);
    if (page === 1 || page % 10 === 0 || page === pageCount) console.log(`PC catalogue: ${page}/${pageCount} pages, ${Math.min(page * PAGE_SIZE, total)}/${total} entries`);
  }
  const raw = pages.flatMap((page) => page.json);
  if (raw.length !== total || new Set(raw.map((item) => item.id)).size !== total || raw.some((item, index) => index > 0 && item.id <= raw[index - 1].id)) throw new Error('Catalogue has gaps, duplicates or invalid ordering.');
  for (const category of categories) {
    const observed = raw.filter((item) => item.categories.includes(category.id)).length;
    if (observed !== category.count) throw new Error(`Category ${category.id} count differs: ${observed} read vs ${category.count} declared. Refresh snapshot.`);
  }
  await pause(delayMs);
  const finalProbe = await getJson(pageUrl(1, 1, 'desc'));
  if (finalProbe.total !== total || finalProbe.json[0]?.id !== raw.at(-1).id) throw new Error('Source catalogue changed during collection. Refresh snapshot.');
  const items = raw.map((item) => {
    const rawTitle = plain(item.title.rendered);
    const title = rawTitle.split(/[|｜]/)[0].trim();
    const version = rawTitle.match(/(?:^|[|｜+\s])((?:Build\.?\s*|[vV])\d[\da-z._-]*|\d+(?:\.\d+){1,3}[a-z]*)/i)?.[1]?.replace(/[._-]+$/, '') || '';
    const categoryNames = categories.filter((category) => item.categories.includes(category.id)).map((category) => plain(category.name));
    const notes = [];
    if (!item.categories.includes(1471)) notes.push(`PC 补充分类：${categoryNames.join('、')}`);
    if (/汇总|合集|整合|合辑/.test(title)) notes.push('可能包含合集或整合内容，请查看条目后选择');
    if (/修改器|工具|教程|驱动|运行库|汇总贴/.test(title)) notes.push('分类内的工具或汇总条目，请人工确认');
    return { id: String(item.id), title, rawTitle, version, url: item.link, publishedAt: item.date, updatedAt: item.modified, categoryIds: item.categories, categoryNames, status: 'new', ...(notes.length ? { note: notes.join('；') } : {}) };
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || Number(b.id) - Number(a.id));
  const fetchedTimes = pages.map(({ fetchedAt }) => fetchedAt).sort();
  const catalog = {
    schemaVersion: 1,
    generatedAt: fetchedTimes.at(-1),
    assembledAt: new Date().toISOString(),
    source: { origin: ORIGIN, categoryId: 1471, categoryIds: CATEGORY_IDS, categories, startedAt: fetchedTimes[0], pageSize: PAGE_SIZE, pageCount, total, countVerified: true, firstId: raw[0].id, lastId: raw.at(-1).id, pageFetchedAt: pages.map(({ fetchedAt }) => fetchedAt) },
    items,
  };
  const outputPath = resolve(dir, 'catalog-source.json');
  await writeFile(outputPath, JSON.stringify(catalog, null, 2) + '\n', 'utf8');
  console.log(`Saved complete public metadata: ${outputPath}`);
  return catalog;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await discoverCatalog({ refresh: process.argv.includes('--refresh') });
}
