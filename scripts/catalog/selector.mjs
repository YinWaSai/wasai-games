/** Build a self-contained, local selection list. This never imports or shares games. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

function safeJson(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => ({
    '<': '\\u003c', '>': '\\u003e', '&': '\\u0026', '\u2028': '\\u2028', '\u2029': '\\u2029',
  })[character]);
}

function selectorClient() {
  'use strict';
  const catalog = JSON.parse(document.getElementById('catalog-data').textContent);
  const items = catalog.items;
  const byId = new Map(items.map((item) => [item.id, item]));
  const normalize = (value) => String(value || '').normalize('NFKC').toLocaleLowerCase('zh-CN');
  const searchText = new Map(items.map((item) => [item.id, normalize([item.id, item.title, item.rawTitle, item.localTitle, item.version, item.note].join(' '))]));
  const counts = { total: items.length, existing: 0, downlisted: 0, new: 0 };
  for (const item of items) counts[item.status]++;
  const labels = { new: '待选择', existing: '已上站', downlisted: '已下架' };
  const storageKey = 'wasai-pc-catalog-selection-v1';
  const selected = new Set();
  const ui = Object.fromEntries(['search', 'status', 'selected-only', 'page-size', 'rows', 'result-count', 'selection-count', 'copy', 'export', 'clear', 'notice', 'copy-fallback', 'copy-text', 'select-page', 'unselect-page', 'summary', 'snapshot', 'empty'].map((id) => [id, document.getElementById(id)]));
  let page = 1;
  let filtered = [];
  let visible = [];
  let storageAvailable = true;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) for (const id of saved) if (byId.has(String(id))) selected.add(String(id));
  } catch { storageAvailable = false; }

  function announce(text, error = false) {
    ui.notice.textContent = text;
    ui.notice.dataset.error = String(error);
  }

  function persist() {
    ui['copy-fallback'].hidden = true;
    ui['copy-text'].value = '';
    try { localStorage.setItem(storageKey, JSON.stringify([...selected])); }
    catch { storageAvailable = false; }
    if (!storageAvailable) announce('浏览器未允许保存本地选择，请在关闭页面前复制清单或导出选择文件。', true);
  }

  function selectedItems() { return items.filter((item) => selected.has(item.id)); }

  function updateSelectionCount() {
    ui['selection-count'].textContent = `已选 ${selected.size.toLocaleString('zh-CN')} 条`;
    ui.copy.disabled = ui.export.disabled = ui.clear.disabled = selected.size === 0;
  }

  function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function day(value) { return typeof value === 'string' && value.length >= 10 ? value.slice(0, 10) : '—'; }

  function renderRows() {
    const size = Number(ui['page-size'].value);
    const pages = Math.max(1, Math.ceil(filtered.length / size));
    page = Math.min(Math.max(page, 1), pages);
    const first = (page - 1) * size;
    visible = filtered.slice(first, first + size);
    const fragment = document.createDocumentFragment();
    for (const item of visible) {
      const row = el('tr');
      row.dataset.id = item.id;
      if (selected.has(item.id)) row.classList.add('is-selected');
      const choiceCell = el('td', 'choice-cell');
      const choiceLabel = el('label', 'row-choice');
      const checkbox = el('input');
      checkbox.type = 'checkbox';
      checkbox.checked = selected.has(item.id);
      checkbox.setAttribute('aria-label', `选择 ${item.title}`);
      checkbox.addEventListener('change', () => {
        checkbox.checked ? selected.add(item.id) : selected.delete(item.id);
        row.classList.toggle('is-selected', checkbox.checked);
        persist();
        updateSelectionCount();
        if (ui['selected-only'].checked && !checkbox.checked) filter(false);
      });
      choiceLabel.append(checkbox, el('span', 'sr-only', `选择 ${item.title}`));
      choiceCell.append(choiceLabel);
      const titleCell = el('td', 'title-cell');
      titleCell.append(el('span', 'game-title', item.title));
      const meta = el('div', 'row-meta');
      meta.append(el('span', 'entry-id', `编号 ${item.id}`));
      if (item.version) meta.append(el('span', '', item.version));
      titleCell.append(meta);
      if (item.rawTitle && item.rawTitle !== item.title) {
        const details = el('details', 'raw-title');
        details.append(el('summary', '', '查看完整条目名'), el('p', '', item.rawTitle));
        titleCell.append(details);
      }
      if (item.note) titleCell.append(el('p', 'row-note', item.note));
      if (item.localTitle && item.localTitle !== item.title) titleCell.append(el('p', 'row-note', `站内名称：${item.localTitle}`));
      const stateCell = el('td', 'state-cell');
      stateCell.append(el('span', `state state-${item.status}`, labels[item.status]));
      if (item.status === 'downlisted') stateCell.append(el('small', '', '手动选择也只加入待确认清单'));
      const dateCell = el('td', 'date-cell', day(item.updatedAt || item.publishedAt));
      const linkCell = el('td', 'link-cell');
      if (item.url) {
        const link = el('a', '', '查看条目');
        link.href = item.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.setAttribute('aria-label', `查看 ${item.title} 的源条目`);
        linkCell.append(link);
      } else linkCell.textContent = '—';
      row.append(choiceCell, titleCell, stateCell, dateCell, linkCell);
      fragment.append(row);
    }
    ui.rows.replaceChildren(fragment);
    ui.empty.hidden = filtered.length !== 0;
    const from = filtered.length ? first + 1 : 0;
    const to = Math.min(first + size, filtered.length);
    ui['result-count'].textContent = `当前范围 ${filtered.length.toLocaleString('zh-CN')} 条 · 显示 ${from.toLocaleString('zh-CN')}–${to.toLocaleString('zh-CN')} 条`;
    document.querySelectorAll('.page-info').forEach((element) => { element.textContent = `第 ${page} / ${pages} 页`; });
    document.querySelectorAll('.prev-page').forEach((button) => { button.disabled = page === 1; });
    document.querySelectorAll('.next-page').forEach((button) => { button.disabled = page === pages; });
    ui['select-page'].disabled = ui['unselect-page'].disabled = visible.length === 0;
    updateSelectionCount();
  }

  function filter(resetPage = true) {
    if (resetPage) page = 1;
    const terms = normalize(ui.search.value).trim().split(/\s+/).filter(Boolean);
    const status = ui.status.value;
    const onlySelected = ui['selected-only'].checked;
    filtered = items.filter((item) => {
      if (onlySelected ? !selected.has(item.id) : status !== 'all' && item.status !== status) return false;
      return terms.every((term) => searchText.get(item.id).includes(term));
    });
    ui.status.disabled = onlySelected;
    renderRows();
  }

  ui.summary.textContent = `共 ${counts.total.toLocaleString('zh-CN')} 条 · 待选择 ${counts.new.toLocaleString('zh-CN')} 条 · 已上站 ${counts.existing.toLocaleString('zh-CN')} 条 · 已下架 ${counts.downlisted.toLocaleString('zh-CN')} 条`;
  const generated = new Date(catalog.generatedAt);
  ui.snapshot.textContent = `清单采集时间：${Number.isNaN(generated.getTime()) ? String(catalog.generatedAt) : generated.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}。每条对应来源站的一篇文章，同一游戏的不同版本可能分别列出。`;
  for (const option of ui.status.options) {
    if (option.value === 'all') option.textContent = `全部（${counts.total.toLocaleString('zh-CN')}）`;
    else option.textContent = `${labels[option.value]}（${counts[option.value].toLocaleString('zh-CN')}）`;
  }
  let searchTimer;
  ui.search.addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => filter(), 120); });
  ui.status.addEventListener('change', () => filter());
  ui['selected-only'].addEventListener('change', () => filter());
  ui['page-size'].addEventListener('change', () => filter());
  document.querySelectorAll('.prev-page').forEach((button) => button.addEventListener('click', () => { page--; renderRows(); }));
  document.querySelectorAll('.next-page').forEach((button) => button.addEventListener('click', () => { page++; renderRows(); }));
  ui['select-page'].addEventListener('click', () => { for (const item of visible) selected.add(item.id); persist(); renderRows(); announce(`已勾选当前页 ${visible.length} 条。`); });
  ui['unselect-page'].addEventListener('click', () => { for (const item of visible) selected.delete(item.id); persist(); filter(false); announce('已取消勾选当前页。'); });
  ui.clear.addEventListener('click', () => { selected.clear(); persist(); filter(false); announce('已清空本地选择。'); });

  ui.copy.addEventListener('click', async () => {
    const chosen = selectedItems();
    const text = `我选择以下 ${chosen.length} 个条目，请先核对后加入我的网站：\n` + chosen.map((item) => `${item.id}｜${item.title}${item.status === 'downlisted' ? '（站内已下架，需另行确认）' : item.status === 'existing' ? '（站内已有）' : ''}`).join('\n');
    ui['copy-text'].value = text;
    ui['copy-fallback'].hidden = false;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(text);
      announce(`已复制 ${chosen.length} 条，回到聊天粘贴发送即可。`);
    } catch {
      ui['copy-text'].focus();
      ui['copy-text'].select();
      announce('浏览器未允许直接复制，清单已显示并选中，请手动复制后发回聊天。');
    }
  });

  ui.export.addEventListener('click', () => {
    const chosen = selectedItems();
    const payload = {
      schemaVersion: 1,
      selectedAt: new Date().toISOString(),
      catalogGeneratedAt: catalog.generatedAt,
      sourceCategoryId: catalog.source?.categoryId,
      count: chosen.length,
      items: chosen.map(({ id, title, version, url, status, localSlug }) => ({ id, title, version, url, status, ...(localSlug ? { localSlug } : {}) })),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `wasai-selected-games-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce(`已导出 ${chosen.length} 条选择。`);
  });
  filter();
  if (!storageAvailable) announce('浏览器未允许保存本地选择，请在关闭页面前复制清单或导出选择文件。', true);
}

/**
 * @param {{schemaVersion:number,generatedAt:string,source:object,items:object[]}} catalog
 * @param {{outputPath:string}} options
 * @returns {Promise<string>} Absolute standalone HTML path.
 */
export async function writeSelector(catalog, { outputPath } = {}) {
  if (!outputPath) throw new TypeError('outputPath is required.');
  if (!catalog || !Array.isArray(catalog.items)) throw new TypeError('catalog.items must be an array.');
  const ids = new Set();
  const allowedStatuses = new Set(['new', 'existing', 'downlisted']);
  const items = catalog.items.map((item) => {
    const id = String(item.id);
    if (!/^\d+$/.test(id) || ids.has(id)) throw new TypeError(`Duplicate or invalid catalog ID: ${id}`);
    ids.add(id);
    if (!item.title || !allowedStatuses.has(item.status)) throw new TypeError(`Invalid catalog title/status: ${id}`);
    let url = '';
    if (item.url) {
      const parsed = new URL(item.url);
      if (parsed.protocol !== 'https:' || !/^(?:www\.)?gamer520\.com$/.test(parsed.hostname) || parsed.username || parsed.password) throw new TypeError(`Unexpected source URL: ${id}`);
      url = parsed.href;
    }
    return { id, title: String(item.title), rawTitle: String(item.rawTitle || ''), version: String(item.version || ''), url, publishedAt: String(item.publishedAt || ''), updatedAt: String(item.updatedAt || ''), status: item.status, ...(item.localSlug ? { localSlug: String(item.localSlug) } : {}), ...(item.localTitle ? { localTitle: String(item.localTitle) } : {}), ...(item.note ? { note: String(item.note) } : {}) };
  });
  const siteStyles = await readFile(new URL('../../src/styles/global.css', import.meta.url), 'utf8');
  const lightTheme = siteStyles.match(/:root\s*\{([^}]+)\}/)?.[1];
  const darkTheme = siteStyles.match(/html\[data-theme=['"]dark['"]\]\s*\{([^}]+)\}/)?.[1];
  if (!lightTheme || !darkTheme) throw new Error('Could not read both site color themes.');
  const data = { schemaVersion: catalog.schemaVersion || 1, generatedAt: String(catalog.generatedAt || ''), source: { categoryId: catalog.source?.categoryId }, items };
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>PC 游戏选择清单 · 哇噻库</title>
<style>
:root {${lightTheme}}
@media (prefers-color-scheme:dark) { :root {${darkTheme}} }
* { box-sizing:border-box; }
body { margin:0; background:var(--bg); color:var(--text); font:15px/1.6 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif; }
main { max-width:var(--max); margin:0 auto; padding:30px 24px 60px; }
h1 { margin:0 0 8px; font-size:28px; letter-spacing:-.03em; }
p { margin:8px 0; }
.lead { font-size:17px; margin-bottom:14px; }
.muted,.row-meta,.row-note,.raw-title,.date-cell { color:var(--muted); }
.snapshot { font-size:13px; }
.summary { font-variant-numeric:tabular-nums; }
.controls { display:flex; flex-wrap:wrap; gap:14px; align-items:end; margin:26px 0 18px; }
.field { display:flex; flex-direction:column; gap:5px; min-width:150px; }
.search-field { flex:1; min-width:230px; }
input[type=search],select,textarea { background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:9px; padding:10px 12px; font:inherit; min-height:44px; }
input[type=search] { width:100%; }
button { background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:9px; padding:9px 13px; font:inherit; min-height:42px; cursor:pointer; }
button:disabled { opacity:.45; cursor:default; }
button.primary { background:var(--accent); color:var(--on-accent); border-color:var(--accent); }
button:not(:disabled):hover { border-color:var(--accent); }
input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible,a:focus-visible,summary:focus-visible { outline:3px solid var(--accent); outline-offset:3px; }
input[type=checkbox] { width:19px; height:19px; margin:0; accent-color:var(--accent); }
.toggle { display:flex; align-items:center; gap:8px; min-height:44px; }
.actions,.pager,.range-actions { display:flex; align-items:center; flex-wrap:wrap; gap:9px; }
.actions { padding:16px 0; border-top:1px solid var(--border); border-bottom:1px solid var(--border); }
.selected-count { color:var(--accent-text); font-weight:700; margin-right:7px; }
.notice { min-height:24px; color:var(--accent-text); font-size:14px; }
.notice[data-error=true] { color:var(--status-warning); }
.result-line { display:flex; flex-wrap:wrap; justify-content:space-between; gap:14px; align-items:center; margin:18px 0 12px; }
.page-info { min-width:102px; text-align:center; font-variant-numeric:tabular-nums; }
.range-actions { margin-bottom:12px; }
.range-actions button { min-height:36px; padding:5px 10px; font-size:13px; }
table { width:100%; table-layout:fixed; border-collapse:collapse; background:var(--surface); }
th,td { text-align:left; vertical-align:top; border-bottom:1px solid var(--border); padding:13px 12px; overflow-wrap:anywhere; }
th { background:var(--surface-2); font-size:13px; color:var(--muted); font-weight:600; }
th:first-child,.choice-cell { width:56px; text-align:center; padding:10px 4px; }
th:nth-child(3),.state-cell { width:120px; }
th:nth-child(4),.date-cell { width:115px; font-size:13px; }
th:last-child,.link-cell { width:102px; }
.row-choice { display:flex; justify-content:center; align-items:center; min-height:35px; cursor:pointer; }
.game-title { display:block; font-weight:650; font-size:16px; line-height:1.55; }
.row-meta { display:flex; gap:12px; flex-wrap:wrap; font-size:12px; margin-top:4px; }
.raw-title { font-size:12px; margin-top:7px; }
.raw-title summary { cursor:pointer; }
.raw-title p { margin:5px 0 0; }
.row-note { margin:5px 0 0; font-size:12px; }
.state { display:inline-block; font-size:12px; font-weight:650; }
.state-new { color:var(--accent-text); }
.state-existing { color:var(--status-success); }
.state-downlisted { color:var(--status-warning); }
.state-cell small { display:block; color:var(--muted); font-size:11px; margin-top:4px; }
a { color:var(--accent-text); text-underline-offset:3px; }
.link-cell a { display:inline-block; padding:4px 0; font-size:13px; }
tr.is-selected { background:var(--accent-soft); }
.empty { text-align:center; padding:40px 16px; color:var(--muted); background:var(--surface); }
.bottom-pager { justify-content:center; margin-top:20px; }
.copy-fallback { margin-top:16px; }
.copy-fallback label { display:block; margin-bottom:6px; }
textarea { width:100%; min-height:180px; resize:vertical; font-size:13px; }
.footnote { font-size:12px; color:var(--muted); margin-top:26px; }
.sr-only { position:absolute; width:1px; height:1px; padding:0; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
[hidden] { display:none!important; }
@media(max-width:720px) { main { padding:22px 14px 40px; } h1 { font-size:24px; } th,td { padding:11px 8px; } th:nth-child(4),.date-cell { display:none; } th:nth-child(3),.state-cell { width:82px; } th:last-child,.link-cell { width:75px; } .game-title { font-size:15px; } }
@media(max-width:480px) { .controls { gap:10px; } .field { min-width:0; flex:1 1 45%; } .search-field { flex-basis:100%; } th:first-child,.choice-cell { width:40px; } th:nth-child(3),.state-cell { width:66px; } th:last-child,.link-cell { width:64px; } .actions button { flex:1 1 auto; } .selected-count { flex-basis:100%; } .row-meta { gap:3px 8px; } .state-cell small { font-size:10px; } }
</style>
</head>
<body>
<main>
<header>
<h1>PC 游戏选择清单</h1>
<p class="lead">勾选想要的游戏，再点「复制所选清单」发给我。</p>
<p id="summary" class="summary"></p>
<p id="snapshot" class="snapshot muted"></p>
</header>
<section class="controls" aria-label="搜索与筛选">
<label class="field search-field">搜索游戏名或编号<input id="search" type="search" placeholder="例如：艾尔登法环、星露谷、89490" autocomplete="off"></label>
<label class="field">站内状态<select id="status"><option value="new">待选择</option><option value="existing">已上站</option><option value="downlisted">已下架</option><option value="all">全部</option></select></label>
<label class="field">每页条数<select id="page-size"><option value="50">50 条</option><option value="100">100 条</option></select></label>
<label class="toggle"><input id="selected-only" type="checkbox">仅看已选</label>
</section>
<section class="actions" aria-label="处理选择">
<span id="selection-count" class="selected-count" aria-live="polite">已选 0 条</span>
<button id="copy" class="primary" type="button">复制所选清单</button>
<button id="export" type="button">导出选择文件</button>
<button id="clear" type="button">清空选择</button>
</section>
<p id="notice" class="notice" role="status" aria-live="polite"></p>
<section id="copy-fallback" class="copy-fallback" hidden>
<label for="copy-text">所选清单（可手动复制后发回聊天）</label>
<textarea id="copy-text" readonly></textarea>
</section>
<div class="result-line">
<span id="result-count" class="muted" aria-live="polite"></span>
<nav class="pager" aria-label="上方分页"><button class="prev-page" type="button">上一页</button><span class="page-info"></span><button class="next-page" type="button">下一页</button></nav>
</div>
<div class="range-actions"><button id="select-page" type="button">勾选当前页</button><button id="unselect-page" type="button">取消当前页</button></div>
<table aria-label="PC 游戏条目"><thead><tr><th scope="col">选择</th><th scope="col">游戏 / 版本</th><th scope="col">站内状态</th><th scope="col">来源更新</th><th scope="col">详情</th></tr></thead><tbody id="rows"></tbody></table>
<p id="empty" class="empty" hidden>没有匹配的条目，试试其他关键词或切换筛选范围。</p>
<nav class="pager bottom-pager" aria-label="下方分页"><button class="prev-page" type="button">上一页</button><span class="page-info"></span><button class="next-page" type="button">下一页</button></nav>
<p class="footnote">选择只保存在当前浏览器中，不会自动转存或上线。已上站、已下架条目均已标记；需要恢复已下架内容时会单独核对。换浏览器或清理浏览数据前，请先导出选择文件。</p>
<noscript>这个选择清单需要启用 JavaScript 才能搜索和勾选。</noscript>
</main>
<script id="catalog-data" type="application/json">${safeJson(data)}</script>
<script>(${selectorClient.toString()})();</script>
</body>
</html>
`;
  const absolutePath = resolve(outputPath);
  await mkdir(dirname(absolutePath), { recursive: true });
  await writeFile(absolutePath, html, 'utf8');
  return absolutePath;
}
