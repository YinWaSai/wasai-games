import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { load } from 'js-yaml';

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

function dayKey(value) {
  const text = value instanceof Date
    ? value.toISOString().slice(0, 10)
    : typeof value === 'string'
      ? value.trim().slice(0, 10)
      : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;

  const timestamp = Date.parse(`${text}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString().slice(0, 10) !== text) return null;
  return text;
}

function parseFrontmatter(source, fileName) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error(`${fileName}: 缺少有效的 YAML frontmatter`);

  const metadata = load(match[1]);
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new Error(`${fileName}: frontmatter 必须是 YAML 对象`);
  }
  return metadata;
}

export async function auditContent(contentDirectory, { asOf, maxAgeDays = 90 } = {}) {
  const asOfDay = dayKey(asOf);
  if (!asOfDay) throw new TypeError('巡检日期必须使用 YYYY-MM-DD 格式');
  if (!Number.isInteger(maxAgeDays) || maxAgeDays < 1) throw new TypeError('巡检天数必须是正整数');

  const asOfTimestamp = Date.parse(`${asOfDay}T00:00:00.000Z`);
  const fileNames = (await readdir(contentDirectory))
    .filter((fileName) => fileName.endsWith('.md'))
    .sort((a, b) => a.localeCompare(b, 'en'));
  const entries = [];
  let publishedCount = 0;

  for (const fileName of fileNames) {
    const metadata = parseFrontmatter(await readFile(join(contentDirectory, fileName), 'utf8'), fileName);
    if (metadata.draft === true) continue;
    publishedCount += 1;

    const updated = dayKey(metadata.updated);
    const ageDays = updated
      ? Math.floor((asOfTimestamp - Date.parse(`${updated}T00:00:00.000Z`)) / DAY_MILLISECONDS)
      : null;

    if (ageDays === null || ageDays >= maxAgeDays) {
      entries.push({
        slug: basename(fileName, '.md'),
        title: typeof metadata.title === 'string' ? metadata.title : basename(fileName, '.md'),
        updated,
        ageDays,
      });
    }
  }

  return { asOf: asOfDay, maxAgeDays, publishedCount, entries };
}
