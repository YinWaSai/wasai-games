/** Annotate source entries against local content, without changing either. */
import { readdir, readFile } from 'node:fs/promises';
import yaml from 'js-yaml';

// Add IDs here only after comparing the actual source entry with local content.
// The ten pilot IDs are read separately from their existing manifest.
export const VERIFIED_SOURCE_IDS = Object.freeze({
  '4121': 'cyberpunk-2077', // 赛博朋克2077 终极典藏版，V2.5Hix。
  '9348': 'mount-and-blade-2', // 骑马与砍杀2 霸主，Build.26566465。
  '15831': 'rdr2', // 荒野大镖客2，Build.22073296。
  '22679': 'diablo-2-resurrected', // 暗黑破坏神2 狱火重生 重制炼狱版，V3.3.94995。
  '24210': 'forza-horizon-5', // 极限竞速 地平线5，V1.688.109。
  '25591': 'final-fantasy-7-remake', // 最终幻想7 重制版，V1.007。
  '26361': 'god-of-war', // 战神4，Build.17639851；本地保持下架。
  '40746': 'gta5-enhanced', // 侠盗猎车手V 增强版，V1.0.1158.16。
  '44321': 'dave-the-diver', // 潜水员戴夫，含丛林 Content Pack。
  '53342': 'hogwarts-legacy', // 霍格沃茨之遗 金身已破版，含全 DLC。
  '62634': 'baldurs-gate-3', // 博德之门3 豪华版，V4.1.1.7631656。
  '85688': 'dynasty-warriors-origins', // 真・三国无双 起源，V1.0.1.2Fix。
  '109515': 'resident-evil-requiem', // 生化危机9 安魂曲，Build.22898177。
  '126537': 'gta6', // 侠盗猎车手6 完整版；来源现为 V1.0.2.1，本地为 v0.2.1。
});

// Exact aliases only: never use substring, fuzzy, or series-level matching.
// Keep edition names that distinguish different games or different releases.
const TITLE_ALIASES = Object.freeze({
  'baldurs-gate-3': ['博德之门3'],
  'cyberpunk-2077': ['赛博朋克2077'],
  'diablo-2-resurrected': ['暗黑破坏神2 重制版', '暗黑破坏神2 狱火重生'],
  'dynasty-warriors-origins': ['真三国无双 起源', '真三国无双：起源'],
  'final-fantasy-7-remake': ['最终幻想7 重制版', '最终幻想7 重制版 Intergrade', '最终幻想7 重制版 INTERGRADE'],
  'forza-horizon-5': ['极限竞速：地平线5', '极限竞速地平线5'],
  'god-of-war': ['战神4'],
  'gta5-enhanced': ['侠盗猎车手5 增强版', '侠盗猎车手V 增强版', 'GTA5 增强版', 'Grand Theft Auto V Enhanced'],
  gta6: ['侠盗猎车手6 完整版'],
  'hogwarts-legacy': ['霍格沃茨之遗'],
  'mount-and-blade-2': ['骑马与砍杀2 霸主', '骑马与砍杀2：霸主'],
  rdr2: ['荒野大镖客2', '荒野大镖客 救赎2', '荒野大镖客：救赎2'],
  'resident-evil-requiem': ['生化危机9 安魂曲', '生化危机：安魂曲', '生化危机 安魂曲'],
});

export function normalizedTitle(value) {
  return String(value ?? '').normalize('NFKC').toLocaleLowerCase('zh-CN')
    .replace(/[\p{White_Space}\p{Punctuation}]/gu, '');
}

function baseTitle(item) {
  return String(item.rawTitle || item.title || '').split(/[|｜]/u)[0].trim();
}

async function readLocalGames() {
  const directory = new URL('../../src/content/games/', import.meta.url);
  const names = (await readdir(directory)).filter((name) => name.endsWith('.md')).sort();
  return Promise.all(names.map(async (name) => {
    const text = await readFile(new URL(name, directory), 'utf8');
    const match = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
    if (!match) throw new Error(`Missing frontmatter: ${name}`);
    const data = yaml.load(match[1]);
    if (!data || typeof data.title !== 'string' || !data.title.trim()) {
      throw new Error(`Missing local title: ${name}`);
    }
    return {
      slug: name.slice(0, -3),
      title: data.title.trim(),
      version: String(data.version || ''),
      draft: data.draft === true,
      status: data.draft === true ? 'downlisted' : 'existing',
    };
  }));
}

/**
 * @param {Array<{id:string|number,title:string,rawTitle?:string}>} items
 * @returns {Promise<{items:object[],localGames:object[],unmatchedLocalGames:object[],matches:object[]}>}
 */
export async function annotateCatalog(items) {
  if (!Array.isArray(items)) throw new TypeError('items must be an array.');
  const localGames = await readLocalGames();
  const localBySlug = new Map(localGames.map((game) => [game.slug, game]));
  const pilot = JSON.parse(await readFile(new URL('../import/pilot-10.json', import.meta.url), 'utf8'));
  const exactIds = new Map();
  for (const [id, slug] of [...pilot.map((item) => [String(item.id), item.slug]), ...Object.entries(VERIFIED_SOURCE_IDS)]) {
    if (!localBySlug.has(slug)) continue;
    if (exactIds.has(id) && exactIds.get(id) !== slug) throw new Error(`Conflicting local source mapping: ${id}`);
    exactIds.set(id, slug);
  }
  const titleCandidates = new Map();
  for (const game of localGames) {
    const aliases = [game.title, ...(TITLE_ALIASES[game.slug] || [])];
    for (const alias of aliases) {
      const key = normalizedTitle(alias);
      if (!key) continue;
      if (!titleCandidates.has(key)) titleCandidates.set(key, new Set());
      titleCandidates.get(key).add(game.slug);
    }
  }
  const matches = [];
  const matchedSlugs = new Set();
  const annotated = items.map((item) => {
    const id = String(item.id);
    let slug = exactIds.get(id);
    let method = slug ? 'verified-source-id' : '';
    if (!slug) {
      const candidates = titleCandidates.get(normalizedTitle(baseTitle(item)));
      // Ambiguous aliases remain unmarked and require manual review.
      if (candidates?.size === 1) {
        slug = [...candidates][0];
        method = 'exact-title-or-alias';
      }
    }
    if (!slug) return { ...item, id, status: 'new' };
    const local = localBySlug.get(slug);
    matchedSlugs.add(slug);
    matches.push({ id, slug, title: baseTitle(item), localTitle: local.title, method });
    return { ...item, id, status: local.status, localSlug: slug, localTitle: local.title };
  });
  return {
    items: annotated,
    localGames,
    unmatchedLocalGames: localGames.filter((game) => !matchedSlugs.has(game.slug)),
    matches,
  };
}
