import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { annotateCatalog } from './local-match.mjs';
import { writeSelector } from './selector.mjs';

const dir = resolve('.local/catalog');
const source = JSON.parse(await readFile(resolve(dir, 'catalog-source.json'), 'utf8'));
if (!source.source?.countVerified || source.items.length !== source.source.total) throw new Error('Build requires a complete, verified catalogue snapshot.');
const { items, localGames, unmatchedLocalGames, matches } = await annotateCatalog(source.items);
const localBySlug = new Map(localGames.map((game) => [game.slug, game]));
const versionKey = (value) => String(value || '').trim().toLowerCase().replace(/^v/, '');
for (const item of items) {
  const local = localBySlug.get(item.localSlug);
  if (local?.version && item.version && versionKey(local.version) !== versionKey(item.version)) {
    item.note = [item.note, `站内版本 ${local.version}；来源版本 ${item.version}，版本不同，需核对`].filter(Boolean).join('；');
  }
}
const counts = { total: items.length, new: 0, existing: 0, downlisted: 0 };
for (const item of items) counts[item.status]++;
const catalog = { ...source, items, localGames, unmatchedLocalGames, matches, counts };
await writeFile(resolve(dir, 'pc-games.json'), JSON.stringify(catalog, null, 2) + '\n', 'utf8');
const outputPath = await writeSelector(catalog, { outputPath: resolve(dir, 'pc-games.html') });
const labels = { new: '待选择', existing: '已上站', downlisted: '已下架' };
const lines = [
  'PC 游戏完整候选清单（本地选择用途）',
  `采集完成时间：${new Date(source.generatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}（北京时间）`,
  `分类范围：${source.source.categories.map((category) => `${category.name}（${category.count}）`).join('、')}`,
  `按来源文章 ID 去重，共 ${counts.total} 条；待选择 ${counts.new}，已上站 ${counts.existing}，已下架 ${counts.downlisted}。`,
  '这是文章级清单，并非独立游戏数量。同一游戏的不同版本、合集和分类内工具保留供人工选择。',
  '编号是来源文章 ID；待选择表示没有匹配到本地条目，不代表已验证可下载。',
  '勾选页面：同目录 pc-games.html。选完复制编号和名称发回聊天即可。',
  '',
  ...items.map((item) => `${item.id}｜${labels[item.status]}｜${item.title}${item.version ? `｜${item.version}` : ''}\n  ${item.url}${item.note ? `\n  备注：${item.note}` : ''}`),
];
await writeFile(resolve(dir, 'pc-games.txt'), lines.join('\n') + '\n', 'utf8');
console.log(JSON.stringify({ outputPath, counts, localCount: localGames.length, matchedLocalCount: new Set(matches.map((match) => match.slug)).size, unmatchedLocalGames, matches }, null, 2));
