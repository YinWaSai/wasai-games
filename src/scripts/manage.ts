type Daily = { date: string; pageviews: number; visitors: number; downloads: number };
type Stats = {
  generatedAt: string;
  timezone: string;
  period: { days: number; start: string; end: string };
  trackingSince: string | null;
  traffic: {
    pageviews: number;
    visitors: number;
    downloads: number;
    series: Daily[];
    pages: { path: string; pageviews: number; visitors: number }[];
    downloadsByGame: { slug: string; clicks: number }[];
    referrers: { name: string; pageviews: number }[];
    devices: { name: string; pageviews: number }[];
  };
  comments: {
    available: boolean;
    total: number;
    discussionCount: number;
    recent: { body: string; url: string; author: string; createdAt: string; title: string; path: string }[];
    error?: string;
  };
};

const dashboard = document.querySelector<HTMLElement>('[data-dashboard]');

if (dashboard) {
  const titles: Record<string, string> = JSON.parse(dashboard.dataset.gameTitles || '{}');
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const period = get<HTMLSelectElement>('stats-period');
  const refresh = get<HTMLButtonElement>('stats-refresh');
  const status = get('stats-status');
  const error = get('stats-error');
  const content = get('stats-content');
  const metrics = get('stats-metrics');
  const number = new Intl.NumberFormat('zh-CN');
  const dateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const text = (id: string, value: string) => { get(id).textContent = value; };
  const formatDateTime = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value.slice(0, 16) : dateTime.format(date);
  };
  const gameTitle = (slug: string) => titles[slug] || slug;
  const pageTitle = (path: string) => {
    if (path === '/') return '首页';
    if (/^\/about\/?$/.test(path)) return '关于本站';
    const match = path.match(/^\/game\/([a-z0-9-]+)\/?$/);
    return match ? gameTitle(match[1]) : path;
  };
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, value?: string) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = value;
    return node;
  };
  const emptyRow = (target: string, columns: number, message = '这段时间还没有数据') => {
    const row = element('tr');
    const cell = element('td', 'dashboard-empty', message);
    cell.colSpan = columns;
    row.append(cell);
    get(target).replaceChildren(row);
  };
  const pageCell = (path: string, title: string) => {
    const cell = element('td');
    if (/^\/(?:game\/[a-z0-9-]+\/|about\/)?$/.test(path)) {
      const link = element('a', 'dashboard-page-link', title);
      link.href = path;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      cell.append(link);
    } else {
      cell.append(element('span', 'dashboard-page-link', title));
    }
    cell.append(element('span', 'dashboard-page-path', path));
    return cell;
  };
  const countCell = (value: number) => element('td', undefined, number.format(value));

  function renderTables(data: Stats) {
    const { traffic } = data;
    get('stats-pages').replaceChildren(...traffic.pages.map((page) => {
      const row = element('tr');
      row.append(pageCell(page.path, pageTitle(page.path)), countCell(page.pageviews), countCell(page.visitors));
      return row;
    }));
    if (!traffic.pages.length) emptyRow('stats-pages', 3);

    get('stats-downloads').replaceChildren(...traffic.downloadsByGame.map((game) => {
      const row = element('tr');
      row.append(pageCell(`/game/${game.slug}/`, gameTitle(game.slug)), countCell(game.clicks));
      return row;
    }));
    if (!traffic.downloadsByGame.length) emptyRow('stats-downloads', 2, '这段时间还没有下载点击');

    get('stats-referrers').replaceChildren(...traffic.referrers.map((source) => {
      const row = element('tr');
      const name = ['direct', '(direct)', ''].includes(source.name) ? '直接 / 站内访问 / 未知来源' : source.name;
      row.append(element('td', undefined, name), countCell(source.pageviews));
      return row;
    }));
    if (!traffic.referrers.length) emptyRow('stats-referrers', 2);

    get('stats-daily').replaceChildren(...[...traffic.series].reverse().map((day) => {
      const row = element('tr');
      row.append(element('td', undefined, day.date), countCell(day.pageviews), countCell(day.visitors), countCell(day.downloads));
      return row;
    }));
    if (!traffic.series.length) emptyRow('stats-daily', 4);

    const deviceNames: Record<string, string> = {
      desktop: '电脑', mobile: '手机', tablet: '平板', other: '其他', unknown: '未知',
    };
    const total = traffic.devices.reduce((sum, device) => sum + device.pageviews, 0);
    get('stats-devices').replaceChildren(...traffic.devices.map((device) => {
      const item = element('div', 'dashboard-device');
      const label = element('div', 'dashboard-device-label');
      const name = element('span', undefined, deviceNames[device.name] || device.name);
      const percent = total ? device.pageviews / total * 100 : 0;
      name.append(element('small', undefined, `${percent.toFixed(1)}%`));
      label.append(name, element('span', undefined, number.format(device.pageviews)));
      const track = element('div', 'dashboard-device-track');
      track.setAttribute('aria-hidden', 'true');
      const fill = element('span', 'dashboard-device-fill');
      fill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
      track.append(fill);
      item.append(label, track);
      return item;
    }));
    if (!traffic.devices.length) get('stats-devices').append(element('p', 'dashboard-empty', '这段时间还没有数据'));
  }

  function renderChart(series: Daily[]) {
    const chart = get('stats-chart');
    chart.replaceChildren();
    if (!series.some((day) => day.pageviews || day.downloads)) {
      chart.append(element('p', 'dashboard-empty', '这段时间还没有访问记录，接入后的数据会显示在这里。'));
      return;
    }
    const ns = 'http://www.w3.org/2000/svg';
    const svgNode = (name: string, attributes: Record<string, string | number>, value?: string) => {
      const node = document.createElementNS(ns, name);
      for (const [key, val] of Object.entries(attributes)) node.setAttribute(key, String(val));
      if (value !== undefined) node.textContent = value;
      return node;
    };
    const width = Math.max(340, chart.clientWidth - 44);
    const height = 230;
    const left = 38, right = 15, top = 18, bottom = 30;
    const plotWidth = width - left - right;
    const plotHeight = height - top - bottom;
    const maximum = Math.max(1, ...series.map((day) => Math.max(day.pageviews, day.downloads)));
    const upper = maximum <= 4 ? 4 : Math.ceil(maximum / 4) * 4;
    const svg = svgNode('svg', { viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': '每日页面浏览与下载点击趋势，详细数据可展开下方每日明细查看。' });
    for (let i = 0; i <= 4; i++) {
      const y = top + plotHeight * i / 4;
      svg.append(svgNode('line', { x1: left, x2: width - right, y1: y, y2: y, class: 'chart-grid' }));
      svg.append(svgNode('text', { x: left - 8, y: y + 4, 'text-anchor': 'end', class: 'chart-label' }, number.format(upper * (4 - i) / 4)));
    }
    const x = (i: number) => left + (series.length === 1 ? plotWidth / 2 : i / (series.length - 1) * plotWidth);
    const y = (value: number) => top + (1 - value / upper) * plotHeight;
    for (const key of ['pageviews', 'downloads'] as const) {
      const points = series.map((day, i) => `${x(i)},${y(day[key])}`).join(' ');
      const className = key === 'downloads' ? 'chart-line chart-download-line' : 'chart-line';
      svg.append(svgNode('polyline', { points, class: className }));
      if (series.length <= 31) series.forEach((day, i) => {
        const dot = svgNode('circle', { cx: x(i), cy: y(day[key]), r: series.length === 1 ? 4 : 2.7, class: key === 'downloads' ? 'chart-dot chart-download-dot' : 'chart-dot' });
        dot.append(svgNode('title', {}, `${day.date} ${key === 'downloads' ? '下载点击' : '浏览'} ${day[key]}`));
        svg.append(dot);
      });
    }
    const labelCount = width < 500 ? 3 : 6;
    const indices = new Set<number>([0, series.length - 1]);
    for (let i = 1; i < labelCount - 1; i++) indices.add(Math.round(i / (labelCount - 1) * (series.length - 1)));
    for (const i of indices) svg.append(svgNode('text', { x: x(i), y: height - 5, 'text-anchor': 'middle', class: 'chart-label' }, series[i].date.slice(5).replace('-', '/')));
    chart.append(svg);
  }

  function renderComments(comments: Stats['comments']) {
    const list = get('stats-comments');
    const message = get('stats-comments-status');
    list.replaceChildren();
    message.hidden = true;
    if (!comments.available) {
      text('metric-comments', '—');
      text('metric-comments-note', '评论数据暂不可用');
      message.textContent = comments.error || '评论服务暂时无法连接，请稍后刷新。';
      message.hidden = false;
      return;
    }
    text('metric-comments', number.format(comments.total));
    text('metric-comments-note', `包含回复 · ${number.format(comments.discussionCount)} 个讨论`);
    for (const comment of comments.recent) {
      const item = element('li', 'dashboard-comment');
      const header = element('div', 'dashboard-comment-header');
      const time = element('time', undefined, formatDateTime(comment.createdAt));
      if (!Number.isNaN(new Date(comment.createdAt).getTime())) time.dateTime = comment.createdAt;
      header.append(element('span', 'dashboard-comment-author', comment.author || '访客'), time);
      const context = element('div', 'dashboard-comment-context');
      const label = comment.path ? pageTitle(comment.path) : comment.title || '查看讨论';
      try {
        const url = new URL(comment.url);
        if (url.protocol === 'https:' && url.hostname === 'github.com') {
          const link = element('a', 'dashboard-text-link', `${label} ↗`);
          link.href = url.href;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          context.append(link);
        } else context.textContent = label;
      } catch { context.textContent = label; }
      item.append(header, element('p', 'dashboard-comment-body', comment.body), context);
      list.append(item);
    }
    if (!comments.recent.length) {
      message.textContent = '还没有评论，新的留言会显示在这里。';
      message.hidden = false;
    }
  }

  let currentSeries: Daily[] = [];
  let resizeTimer: ReturnType<typeof setTimeout>;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (!content.hidden) renderChart(currentSeries); }, 150);
  });

  async function load() {
    refresh.disabled = true;
    period.disabled = true;
    metrics.setAttribute('aria-busy', 'true');
    error.hidden = true;
    content.hidden = true;
    for (const key of ['pageviews', 'visitors', 'downloads', 'comments']) text(`metric-${key}`, '—');
    text('metric-comments-note', '包含回复');
    status.textContent = '正在读取数据…';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch(`/manage/api/stats?days=${encodeURIComponent(period.value)}`, {
        credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (response.status === 401) throw new Error('登录已失效，请重新打开后台并输入账号密码。');
      if (!response.ok) {
        let message = '数据服务暂时不可用，请稍后重试。';
        try {
          const detail = await response.json();
          if (typeof detail.message === 'string') message = detail.message;
        } catch { /* A proxy may return an HTML error page. */ }
        throw new Error(message);
      }
      const data: Stats = await response.json();
      if (!data.traffic || !data.period || !Array.isArray(data.traffic.series) ||
          !Array.isArray(data.traffic.pages) || !Array.isArray(data.traffic.downloadsByGame) ||
          !Array.isArray(data.traffic.referrers) || !Array.isArray(data.traffic.devices) ||
          ![data.traffic.pageviews, data.traffic.visitors, data.traffic.downloads].every((n) => Number.isFinite(n) && n >= 0)) {
        throw new Error('数据格式暂时异常，请稍后重试。');
      }
      text('metric-pageviews', number.format(data.traffic.pageviews));
      text('metric-visitors', number.format(data.traffic.visitors));
      text('metric-downloads', number.format(data.traffic.downloads));
      text('stats-dates', `${data.period.start} — ${data.period.end} · 北京时间`);
      renderTables(data);
      renderComments(data.comments || { available: false, total: 0, discussionCount: 0, recent: [] });
      text('stats-tracking', data.trackingSince
        ? `自 ${formatDateTime(data.trackingSince)} 起累计统计，接入前的访问与下载无法追溯。`
        : '统计已接入，等待第一条访问记录。接入前的访问与下载无法追溯。');
      content.hidden = false;
      currentSeries = data.traffic.series;
      renderChart(currentSeries);
      status.textContent = `已更新 · ${formatDateTime(data.generatedAt)}`;
    } catch (cause) {
      const message = cause instanceof Error && cause.name === 'AbortError'
        ? '读取超时，请检查网络后重试。'
        : cause instanceof Error ? cause.message : '网络连接异常，请稍后重试。';
      text('stats-error-text', message);
      error.hidden = false;
      status.textContent = '未能读取数据';
    } finally {
      clearTimeout(timer);
      refresh.disabled = false;
      period.disabled = false;
      metrics.setAttribute('aria-busy', 'false');
    }
  }

  period.addEventListener('change', load);
  refresh.addEventListener('click', load);
  get('stats-retry').addEventListener('click', load);
  load();
}
