import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditContent } from './lib/content-audit.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const contentDirectory = resolve(projectRoot, 'src/content/games');

function optionsFromArgs(args) {
  const options = { maxAgeDays: 90 };
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument !== '--days' && argument !== '--as-of') {
      throw new Error(`未知参数 ${argument}。用法：npm run audit:content -- [--days 90] [--as-of YYYY-MM-DD]`);
    }

    const value = args[index + 1];
    if (!value) throw new Error(`${argument} 缺少参数值`);
    index += 1;

    if (argument === '--days') {
      const days = Number(value);
      if (!Number.isInteger(days) || days < 1) throw new Error('--days 必须是正整数');
      options.maxAgeDays = days;
    } else {
      options.asOf = value;
    }
  }
  return options;
}

function shanghaiDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

try {
  const options = optionsFromArgs(process.argv.slice(2));
  const report = await auditContent(contentDirectory, { ...options, asOf: options.asOf ?? shanghaiDate() });
  console.log(`内容时效巡检 · 截至 ${report.asOf} · ${report.maxAgeDays} 天`);
  console.log(`需人工复核 ${report.entries.length} / ${report.publishedCount} 个上架条目`);

  for (const entry of report.entries) {
    const age = entry.ageDays === null ? '未填写更新日期' : `${entry.ageDays} 天未更新`;
    const date = entry.updated ?? '—';
    console.log(`- ${entry.title}（${entry.slug}） · ${date} · ${age}`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
