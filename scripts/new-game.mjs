#!/usr/bin/env node
/**
 * 交互式新建一个游戏条目
 *
 *   npm run new
 *
 * 会生成 src/content/games/<slug>.md，frontmatter 填好后直接改正文就行。
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameFile } from './lib/game-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const contentDir = join(root, 'src', 'content', 'games');
mkdirSync(contentDir, { recursive: true });

const rl = createInterface({ input: stdin, output: stdout });

async function ask(label, fallback = '') {
  const suffix = fallback ? ` (${fallback})` : '';
  const answer = (await rl.question(`${label}${suffix}: `)).trim();
  return answer || fallback;
}

function slugify(input) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const toList = (s) =>
  s
    .split(/[,，]/)
    .map((x) => x.trim())
    .filter(Boolean);

const yamlList = (arr) => arr.map((x) => `'${x.replace(/'/g, "''")}'`).join(', ');

console.log('\n=== 新建游戏条目 ===\n');

const title = await ask('标题（必填）');
if (!title) {
  console.log('标题不能为空，已退出。');
  rl.close();
  process.exit(1);
}

const slug = await ask('URL 标识（小写字母/数字/短横线）', slugify(title));
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  console.log('标识只能由小写字母、数字和单个短横线组成；中文标题请手动指定英文标识，例如 hollow-knight。已退出。');
  rl.close();
  process.exit(1);
}

const summary = await ask('一句话简介（卡片上显示）', '');
const tagInput = await ask('标签，逗号分隔（按游戏实际情况填写）');
const platformInput = await ask('平台，逗号分隔（按游戏实际情况填写）');

const today = new Date().toISOString().slice(0, 10);
const esc = (s) => s.replace(/'/g, "''");

const body = `---
title: '${esc(title)}'
summary: '${esc(summary)}'
tags: [${yamlList(toList(tagInput))}]
platforms: [${yamlList(toList(platformInput))}]
license: ''
size: ''
version: ''
updated: ${today}
downloads: [] # 确认真实获取链接后再填写
# 下载渠道示例：
# downloads:
#   - disk: official
#     url: 'https://真实官网/下载页'
#     label: '官方下载'
#   - disk: baidu
#     url: 'https://pan.baidu.com/s/xxxx'
#     code: 'abcd'
#     label: '游戏本体'
#     size: '2.3 GB'
# cover: 'https://图片地址'   # 可选，不填就用标题生成的渐变色块
# badge: '已汉化'             # 可选，卡片左上角角标
---

## 是什么

在这里写一两段介绍。

## 值得试的理由

- 第一条
- 第二条

## 上手提示

写点实际能帮到新手的注意事项。
`;

let filePath;
try {
  filePath = createGameFile(contentDir, slug, body);
} catch (error) {
  if (error?.code === 'EEXIST') {
    console.log(`\n${join(contentDir, `${slug}.md`)} 已存在，换个标识再试。`);
  } else {
    console.error(`\n无法安全创建条目：${error instanceof Error ? error.message : '未知错误'}`);
  }
  rl.close();
  process.exit(1);
}
rl.close();

console.log(`\n已创建 src/content/games/${slug}.md`);
console.log(`本地看效果：npm run dev  →  http://localhost:4321/game/${slug}/\n`);
