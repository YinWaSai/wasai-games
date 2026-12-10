# AGENTS.md — 哇噻游戏库

> **给所有接手这个项目的 AI 的强制规则**
>
> 1. 动手前先把这个文件读完，不要靠猜。
> 2. **每次改动完成后，必须在文末「变更记录」追加一条**，写清日期、改了什么、为什么改、动了哪些文件。不写等于没做完。
> 3. 改配置优先于改组件。文案、域名、导航、网盘这类东西都在 `src/config/`，不要硬编码进模板。
> 4. 改完必须本地跑一次 `npm run build`，构建不通过不要提交。
> 5. **每次改动完成并通过构建后，直接提交本次改动并推送到 `main`，触发 Cloudflare Pages 线上部署，无需再次确认。** 推送后检查部署结果与线上页面；不要混入无关文件、账号凭据或本地缓存。

---

## 1. 这是什么

一个纯静态的游戏资源索引站。收录 PC 游戏、社区移植与实用工具，**不托管任何文件**，下载链接只指向网盘或官方直链。

- 生产地址：https://wasai.dpdns.org
- Pages 地址：https://wasai-games.pages.dev
- 仓库：https://github.com/YinWaSai/wasai-games（公开）
- 语种：简体中文，只在 `zh-CN` 下维护

### 技术栈

| 层 | 选型 | 版本约束 |
|---|---|---|
| 框架 | Astro | 5.x（`src/content.config.ts` + `glob()` loader，**不是** Astro 4 的 `src/content/config.ts` + `type: content`） |
| 内容 | Markdown + Zod schema | — |
| 样式 | 原生 CSS + CSS 变量，无 Tailwind | — |
| 运行时 | 内容页面静态生成；站长统计使用 Pages Functions + D1，无 SSR | — |
| 构建 | Node 22（见 `.nvmrc`） | 低于 18.17 会构建失败 |
| 托管 | Cloudflare Pages | 构建命令 `npm run build`，输出 `dist` |

**内容架构铁律：不要为游戏内容引入后端或 SSR。** 搜索、筛选、主题切换、复制提取码、评论 iframe 都用客户端 JS 在静态 HTML 上实现。

**用户于 2026-12-04 明确授权的例外**：站长后台可使用 Cloudflare D1 与少量统计接口，保存匿名访问与下载按钮点击；`/manage` 及其统计查询仍使用现有 `MANAGE_USER` / `MANAGE_PASS` 验证。`public/_routes.json` 将函数限定为 `/manage`、`/manage/*`、`/api/events`，普通内容页面仍由静态资源直接返回。不要将此例外扩展为内容数据库或其它业务后端。

**用户于 2026-12-06 明确授权的求游戏功能例外**：允许静态 `/request/` 表单通过 `/api/game-requests` 将访客手填的游戏名称、必填联系方式和选填说明保存到现有 D1 `ANALYTICS_DB` 的独立 `game_requests` 表；联系方式只供沿用现有认证的 `/manage/api/game-requests` 读取，不进入公开页面、仓库或统计。界面承诺提交后 2 小时内回复，后台显示截止和超时提醒，由站长通过所填渠道实际回复后标记状态；不表示系统自动发送消息或保证 2 小时内上架。新增接口允许幂等初始化自身表、索引与摘要清理触发器（与 `migrations/0002_game_requests.sql` 一致），不得变动游戏内容或已有统计表。函数路由仅新增 `/api/game-requests`，游戏页面继续静态分发。

---

## 2. 快速开始

```bash
npm install       # 首次
npm run dev       # 开发服务器 http://localhost:4321
npm run build     # 构建到 dist/
npm run preview   # 预览构建产物（必须先 build）
npm run new       # 交互式生成一个新条目的 .md 骨架
```

---

## 3. 目录结构与职责

```
.
├── AGENTS.md                    ← 本文件
├── astro.config.mjs             site/集成/sitemap 配置，site 从 SITE.url 读取
├── package.json                 scripts: dev / build / preview / new
├── .nvmrc                       22，Cloudflare Pages 靠它选 Node 版本
├── .gitattributes               统一 LF，避免 Windows 换行污染
├── public/favicon.svg
├── scripts/new-game.mjs         交互式新建条目
├── functions/
│   ├── manage/_middleware.js    /manage 的 Basic Auth 中间件
│   ├── manage/api/stats.js      验证后的站长统计查询
│   ├── api/events.js            匿名访问与下载点击采集
│   └── _lib/                   统计与公开评论读取辅助模块
├── migrations/0001_analytics.sql  统计 D1 schema 与明细保留策略
└── src/
    ├── config/
    │   ├── site.ts              ★ 站点全局配置（改文案/域名/导航/评论都在这）
    │   ├── popularity.ts        ★ 首页热门推荐顺序、精选与首屏封面数量
    │   └── netdisks.ts          ★ 网盘清单（加一个网盘只需加一行）
    ├── content.config.ts        ★ Zod schema，所有 frontmatter 字段的真相来源
    ├── content/games/*.md       ★ 内容，一个文件 = 一个条目 = 一个页面
    ├── layouts/Base.astro       <html>/<head>/主题初始化/Header/Footer
    ├── components/
    │   ├── Header.astro         顶栏 + 深浅色切换按钮
    │   ├── Footer.astro         页脚
    │   ├── GameCard.astro       首页卡片（哈希渐变封面 / 自定义封面 / 角标）
    │   └── Comments.astro       Giscus 评论区（读 SITE.comments）
    ├── pages/
    │   ├── index.astro          首页：搜索 + 标签筛选（纯 DOM 过滤）
    │   ├── game/[slug].astro    条目详情页：元信息 + 下载列表 + 正文 + 评论
    │   ├── manage.astro         站长数据后台（noindex，不进 sitemap）
    │   ├── about.astro          关于页（静态文案，手改）
    │   └── 404.astro
    └── styles/global.css        ★ 全站样式 + 深浅色变量
```

---

## 4. 配置层

### 4.1 `src/config/site.ts`

改全站只需要动这一个文件，`Header` / `Footer` / `index` / `Base` / `astro.config.mjs` 全部从它读。

| 字段 | 作用 |
|---|---|
| `url` | 站点正式地址。**同时决定** canonical、og:url、sitemap 里的域名。换域名只改这里 |
| `name` / `shortName` / `brandLetter` | 站名、顶栏缩写、logo 字母 |
| `tagline` | 首页 `<title>` 的后缀 |
| `lang` | `<html lang>` |
| `description` | 默认 meta description |
| `author` / `email` | 作者信息（email 留空则不渲染） |
| `community` | QQ 交流群开关、群号、加群链接、二维码与弹窗文案，供首页和全站页脚共用 |
| `gameRequests` | 求游戏入口、表单字段提示、联系方式说明、提交结果与 2 小时回复承诺；共享接口和限制在 `src/config/requests.js`，后台文案在 `src/config/manage-requests.ts` |
| `hero` | 首页大标题三段：`title` + `accent`（渐变字）+ `text` |
| `nav` | 顶部导航数组 `{ href, label }` |
| `library` | 首页搜索提示、常用标签数量与全部标签展开/收起文案 |
| `sections` | 首页区块标题：`featured` / `featuredNote` / `all` |
| `footer` | `copyright` 文案 + `links` 数组 |
| `theme.default` | `'auto' \| 'dark' \| 'light'`，写入 `<html data-theme-default>` |
| `tagsPerCard` | 卡片上最多显示几个标签 |
| `repo` | `{ owner, name, branch }`，维护页拼 GitHub 编辑/新建链接用 |
| `comments` | `{ enabled, repoId, category, categoryId, mapping, reactions, inputPosition }` |

### 4.2 `src/config/netdisks.ts`

网盘清单。**加一个网盘 = 在 `NETDISKS` 数组里加一行**，不用改任何组件：

```ts
{ key: 'pikpak', name: 'PikPak', color: '#7b5cff' }
```

已内置：`baidu` `quark` `aliyun` `123pan` `lanzou` `xunlei` `onedrive` `gdrive` `mega` `github` `official` `other`

`resolveDisk(key, fallbackName)` 负责把 key 解析成 `{ name, color }`。key 写错只在构建时 `console.warn`，并回退成灰色 `#6b7280`，**不会让构建失败**——这是有意为之，别改成抛错。

---

## 5. 内容层

### 5.1 新增一个条目

在 `src/content/games/` 下新建 `xxx.md`。**文件名就是 slug，就是 URL**：

```
src/content/games/hollow-knight.md  →  https://wasai.dpdns.org/game/hollow-knight/
```

⚠️ 文件名只用小写字母、数字、短横线。中文标题必须自己指定英文 slug，否则 URL 会出现百分号编码。

也可以用 `npm run new` 交互式生成。

### 5.2 Frontmatter 全字段

```yaml
---
title: '游戏名'                 # 必填
summary: '一句话介绍'            # 必填，卡片上显示，建议 ≤ 45 字（超出会被 2 行截断）
tags: ['开源游戏', '策略']       # 可选，默认 []，驱动标签筛选
platforms: ['Windows', 'macOS', 'Linux']   # 可选，默认 []
license: 'GPL v3'               # 可选，默认 ''
size: '约 500 MB'               # 可选，默认 ''
version: '1.4'                  # 可选，默认 ''
updated: 2026-12-02             # 可选，Date，维护页及热门顺序未配置时的排序依据
featured: false                 # 可选，保留兼容旧条目；首页精选现在由 popularity.ts 前几款决定
draft: false                    # 可选，默认 false，true = 下架：不生成页面、不进首页/sitemap
cover: 'https://.../cover.jpg'  # 可选，不填则用标题哈希生成的渐变色块
badge: '已汉化'                 # 可选，卡片/封面左上角角标
unzipPassword: 'laoquzhang.com' # 可选，整包共用的解压密码，渲染在「获取方式」下方，点击复制
downloads:                      # 可选，默认 []
  - disk: baidu                 # 网盘 key，见 netdisks.ts
    url: 'https://pan.baidu.com/s/xxxx'   # 必填，且必须是合法 URL
    code: 'abcd'                # 可选，提取码，渲染成点击复制的按钮
    label: '游戏本体'            # 可选，主文案，不填用网盘名
    size: '2.3 GB'              # 可选
  - name: '官网直链'             # 备选写法：不查网盘表，直接给名字
    url: 'https://example.com/download'
---
```

正文是标准 Markdown，支持标题 / 列表 / 表格 / 引用 / 代码块 / 链接，样式在 `global.css` 的 `.prose` 下。

### 5.3 列表页 / 详情页不要写死的地方

- **热门顺序**：统一维护在 `src/config/popularity.ts` 的 slug 数组中。首页全部资源、精选前 6 款、首屏有封面的前 3 款共用同一顺序，草稿仍先过滤；未配置的条目按更新时间、中文标题和 slug 稳定排序。该顺序为编辑推荐，不代表实时流量或在线人数。
- **标签没有独立路由**。为了规避中文 URL 编码问题，标签筛选走首页的 query 参数 `/?tag=开源游戏`，由 `index.astro` 里的客户端 JS 处理。**不要新加 `/tag/[tag]/` 路由**，会踩编码坑。
- **搜索也是纯 DOM 过滤**，不是全文索引。卡片上有 `data-search`（标题+简介+标签小写拼接）和 `data-tags`（`|` 分隔）。条目过千再考虑换 Pagefind。
- **封面**：`GameCard.astro` 里 `hue = 标题字符码之和 % 360`，配合 `--h` CSS 变量生成渐变。同一标题永远同一颜色，不依赖图片，永不裂图。

### 5.4 不写来源与原文链接

条目的正文和 `downloads` 里**不要出现**任何来源标注：

- 正文末尾不要加「内容整理自 XX」「原文地址」「原作者：XX」这类收尾段落
- `downloads` 里不要挂原文页、资讯页、媒体页，只放真正能拿到文件的链接（网盘、官方直链）
- 正文里也不要出现原作者的人名、原始站点域名
- 原因：本站是资源索引，不是转载站。来源标注对访问者没有价值，还会把访问者导去别的站点

---

## 6. 样式约定

- 所有颜色走 `src/styles/global.css` 顶部的 CSS 变量，**不要在组件里写死色值**。
- 深浅色靠 `<html data-theme="dark|light">` 切换，变量在 `:root` 和 `html[data-theme='dark']` 两处定义，**新增颜色必须两处都加**。
- 语义色：`--status-success` / `--status-warning` / `--status-danger` / `--status-warning-surface`。
- 卡片类通用样式（`.card` `.chip` `.btn` `.grid`）是全局的，页面级样式写在各自 `<style>` 里（Astro 默认 scoped）。
- 断点：主用 `max-width: 560px`（窄屏）和 `max-width: 720px`（表格）。

---

## 7. 部署链路

```
本地 git commit  →  GitHub main  →  Cloudflare Pages 构建  →  CDN  →  wasai.dpdns.org
                     (公开仓库)      npm run build → dist      SSL 自动
```

- **推 `main` 就自动部署**，约 2 分钟。Cloudflare 后台 Deployments 可回滚。
- 按用户长期要求，每次完成修改、更新变更记录并通过本地构建后，直接提交并推送 `main`；确认 Cloudflare Pages 部署成功及线上内容更新后再结束任务。
- 域名 NS 在 Cloudflare（`chloe.ns.cloudflare.com` / `roan.ns.cloudflare.com`），来自 DigitalPlat 的免费二级域名 `wasai.dpdns.org`。
- 免费额度：无限带宽、无限请求、每月 500 次构建。
- **改 `SITE.url` 后必须重新部署**，否则 canonical 和 sitemap 还是旧域名。

---

## 8. 已知坑

| 坑 | 说明 |
|---|---|
| Astro 版本差异 | 本项目用 Astro 5 的 `src/content.config.ts` + `glob()` + `import { render } from 'astro:content'`。照抄 Astro 4 教程会构建失败 |
| Node 版本 | Cloudflare Pages 必须用 Node ≥ 18.17，已在 `.nvmrc` 写死 22。若仍报错，去后台加环境变量 `NODE_VERSION=22` |
| 中文标签路由 | 见 5.3，标签不生成路由 |
| `astro.config.mjs` 导入 TS | 直接 `import { SITE } from './src/config/site'`（不带扩展名）是可行的，别再改成重复定义域名 |
| 本机 git 代理 | 这台机器全局配了 `http.proxy=127.0.0.1:7890` 但实际监听 7897，已在仓库内用 `git config --local http.proxy ""` 覆盖。新克隆要注意 |
| 本机 DNS | Clash fake-ip 会把查询劫持成 `198.18.x.x`。查真实解析用 DoH：`curl --noproxy '*' -H "accept: application/dns-json" "https://cloudflare-dns.com/dns-query?name=X&type=A"` |
| Cloudflare 建站入口 | 新版控制台「创建应用」默认进 **Workers** 流程（有 `wrangler deploy` 字段）。静态站必须点底部「**前往旧版 Pages**」，那个表单才有「构建输出目录」 |

---

## 9. 评论系统（Giscus）

评论存在 GitHub Discussions，仓库必须**公开**才能让访客匿名读取。

当前配置（`src/config/site.ts` → `comments`）：

| 项 | 值 |
|---|---|
| repo | `YinWaSai/wasai-games` |
| repoId | `R_kgDOWD65Ew` |
| category | `Announcements` |
| categoryId | `DIC_kwDOWD65E84DMeVx` |
| mapping | `pathname`（一条讨论对应一个页面路径） |
| lang | `zh-CN` |

换仓库时用这两条重新取 ID：

```bash
gh api repos/OWNER/REPO --jq .node_id
gh api graphql -f query='query{repository(owner:"OWNER",name:"REPO"){discussionCategories(first:25){nodes{id name}}}}'
```

`Comments.astro` 是**客户端注入** giscus script（不是 SSR 拼标签），目的是让主题能跟随站点深浅色切换 —— 通过 `MutationObserver` 监听 `data-theme`，再 `postMessage` 给 iframe。改这块时别退化成静态 script 标签。

---

## 10. 站长后台与访问控制（/manage）

`/manage` 用 HTTP Basic Auth 保护，实现是 `functions/manage/_middleware.js`。

- 凭据存在 Cloudflare Pages 的环境变量里：`MANAGE_USER` / `MANAGE_PASS`（Production 与 Preview 都要配）
- **凭据缺失时返回 503 拒绝访问**，不会退化成公开。这是刻意设计的 fail-closed，别改成 fail-open
- 密码建议只用英文数字，避免 Basic Auth 的编码歧义
- 比较用了常数时间算法，别简化成 `===`
- 后台沿用原内容维护的账号密码；不再提供手工编辑/删除入口，内容修改交给 AI 在仓库完成
- 生产环境绑定 D1 `ANALYTICS_DB` → `wasai-games-analytics`，初始表结构见 `migrations/0001_analytics.sql`；不把凭据写入仓库
- 页面访问与下载按钮点击从接入后累计；UV 按匿名浏览器标识去重，下载点击不等于网盘下载完成。报表支持今日、7/30/90 天，统一北京时间，原始明细自动保留 120 天
- 匿名浏览器标识经服务端 HMAC 后保存；不保存 IP、完整 User-Agent 或 URL 查询参数；仅正式域名采集，后台、404、本地和预览页不采集，遵从浏览器 DNT/GPC
- `/api/events` 可绑定 Cloudflare Rate Limiting binding `ANALYTICS_RATE_LIMITER`，使用 `CF-Connecting-IP` 做边缘限流，不把 IP 写入 D1。生产与 Preview 都需配置 binding，并在 Cloudflare 为该 binding 设定限额；未绑定时维持当前统计行为
- 评论经 GitHub 公开只读 REST 接口读取，包含回复，缓存 5 分钟，无需额外令牌；上游不可用时显示不可用，不能假装是 0
- Cloudflare Pages「出故障时自动打开/关闭」必须设为 **Fail closed**，防止函数免费额度耗尽时将后台静态文件公开
- `npm run build` 会把生成的后台 HTML 从 `dist/manage` 移入忽略的 `functions/_generated/admin-html.js`，由已认证的 `functions/manage/index.js` 返回；不得将后台 HTML 重新作为公开静态资产发布（编码路径可能绕过资产路由）
- `npm run test:analytics` 验证统计与认证（本地测试需要 Node ≥ 22.13）；`npm run build` 仍为每次改动必做检查
- 中间件只拦 `/manage` 前缀，其它路径直接 `next()` 放行
- 本地 `astro preview` **不会**执行 Functions，想看效果要用 `npx wrangler pages dev dist`
- 想升级成正规身份管理（邮箱一次性验证码、Google/GitHub SSO、按人授权、访问日志），用 Cloudflare Zero Trust 的 Access，给路径 `/manage*` 建一条策略即可，免费额度 50 个用户

## 11. 变更记录

> 新记录加在最上面。格式：`### YYYY-MM-DD — 一句话标题`，下面列改动与原因。

### 2026-12-10 — GTA6 改用本站夸克分享并移除来源分享

- `src/content/games/gta6.md`：将 v0.2.8 下载入口替换为本站账号转存后新建的永久夸克分享，移除未转存的百度和迅雷来源链接
- `docs/baidu-downloads.md`：更正 GTA6 分享记录，注明百度新版目录已转存但新分享接口返回 `errno=20013`，以及夸克已生成本站自有分享；旧夸克启动器版本仍留在账号目录，等待登录网盘网页后清理
- 原因：遵循用户要求先转存到自有网盘再重新分享，避免网站继续指向来源分享
- 验证：`npm run build` 成功生成 108 页；检查 GTA6 构建页含新夸克分享和 v0.2.8，旧夸克、百度、迅雷来源链接均已移除。构建仍输出既有 `Duplicate id "gta6"` 警告

### 2026-12-10 — 更新 GTA6 v0.2.8 内容与网盘

- `src/content/games/gta6.md`：按当前更新补入游戏文件 V1.0.2.1、启动器整合版 v0.2.8、LarpCity v1.3.0、ReVIctory v0.10.0 及 Foxhound 移除信息；将旧百度、夸克链接换成最新百度、夸克、迅雷分享，补充尝鲜版限制并移除 v0.2.3 启动器截图引用
- `public/gta6/01-launcher-v023.webp`：删除过期启动器截图
- `docs/baidu-downloads.md`：从本站账号现行分享清单移除已删除的 GTA6 旧分享，说明网站已改用外部当前分享并保留历史报备表
- 原因：让游戏条目与最新可用版本、分享入口和尝鲜版实际说明一致，避免继续展示已替换的分享
- 验证：`npm run build` 成功生成 108 页；检查 GTA6 构建页确认三条新网盘入口与提取码、v0.2.8 更新说明和尝鲜版提示均已输出，旧分享地址与过期截图引用已移除。构建仍显示既有 `Duplicate id "gta6"` 警告，页面正常生成

### 2026-12-09 — 增加内容复核、图片优化与回归检查

- `scripts/audit-content.mjs`、`scripts/lib/content-audit.mjs`、`scripts/content-audit.test.mjs`、`package.json`、`README.md`：新增 90 天内容时效巡检和 `npm test` 汇总命令；巡检只报告上架条目，不自动改内容或下架。按 2026-12-09 检查时，103 个上架条目中 54 个待人工复核；文档说明可选的 Cloudflare Pages Rate Limiting binding 配置
- `.github/workflows/ci.yml`：在 Pull Request 和推送 `main` 时使用 `.nvmrc` 的 Node 版本运行全部测试与生产构建
- `src/pages/game/[slug].astro`、`functions/api/events.js`：相关游戏按共享标签数、首页推荐顺序及标题稳定排序；旧剪贴板接口返回失败时明确提示手动复制；统计接口支持可选的 Cloudflare Rate Limiting binding，按客户端地址限流且不写入 D1。实际启用还需在 Cloudflare Pages 配置 binding
- `scripts/analytics/analytics.test.mjs`：验证绑定限流触发时返回 429，并在 D1 写入前阻断事件
- `public/{baldurs-gate-3,cyberpunk-2077,dave-the-diver,diablo-2-resurrected,dynasty-warriors-origins,forza-horizon-5,hogwarts-legacy,mount-and-blade-2,rdr2,resident-evil-requiem}/`：将 22 张正文 JPG 转为 1440px WebP，沿用导入工具的质量参数并同步更新 10 个游戏条目；图片总量从约 14.08 MB 降至 4.24 MB，交流群二维码保留原图
- 原因：让站长更容易发现需要复核的旧条目，减少详情页图片传输量，避免回归测试漏跑，并改善复制失败提示与相关推荐
- 验证：最终 `npm test` 的 49 项测试全部通过；`npm run build` 成功生成 108 页；检查 24 处 WebP 内容引用及其源文件和构建产物路径均存在，首页生成 103 张游戏卡片。巡检在 2026-12-09 报告 54 个待复核条目


### 2026-12-06 — 完善游戏库性能、数据保留与维护工具

- `astro.config.mjs`、`scripts/rehype-lazy-images.mjs`：为 Markdown 正文图片在构建期添加延迟加载与异步解码，避免影响页面封面
- `src/components/GameCard.astro`、`src/pages/index.astro`：改用 JSON 标签列表和完整值比较，修复「生存」等短标签误匹配长标签
- `scripts/lib/game-files.mjs`、`scripts/new-game.mjs`、`scripts/new-game.test.mjs`、`package.json`：校验 slug、将写入限制在条目目录并禁止覆盖；移除过时精选问题、误导性默认标签和示例下载链接，添加安全回归测试
- `functions/_lib/game-requests.js`、`src/config/requests.js`、`src/config/site.ts`、`src/config/manage-requests.ts`、`docs/game-requests.md`、`scripts/requests/requests.test.mjs`：已回复请求在后台读取列表时，删除回复时间超过 90 天的记录；待回复记录保留，并向访客与站长说明保留方式
- `src/layouts/Base.astro`、`src/pages/game/[slug].astro`：补充绝对 Open Graph 页面地址与游戏封面预览；无封面的页面使用标准摘要卡片
- `README.md`：将已关闭的精选推荐描述更新为当前首页推荐封面和游戏库
- 原因：降低长详情页的图片加载开销，修正标签筛选与条目创建的边界风险，缩短已处理请求中联系方式的保留时间，并改善分享预览和项目说明
- 验证：`npm run build` 生成 108 页；`npm run test:new-game`、`npm run test:requests`、`npm run test:analytics`、`npm run test:import` 共 46 项通过；检查构建产物中的图片加载属性、标签数据和分享元信息

### 2026-12-06 — 显式放开抓取并覆盖旧规则缓存

- `public/robots.txt`：仅保留 `User-agent: *` 与 `Allow: /`，明确放开本站自定义规则范围内的抓取，不再设置搜索白名单、采集黑名单或任何禁止路径
- 原因：删除文件的部署虽已成功且新版本源站已无自定义规则，双域名无查询参数的旧资源缓存仍返回此前禁令；以允许抓取的新资产覆盖同一路径，避免等待旧文件缓存过期
- `AGENTS.md`：记录本次撤回的缓存兼容处理；Cloudflare 原有托管策略未修改。验证包含 `npm run build`、允许规则原样输出、部署状态与双域名最终响应、公开页面和后台认证检查

### 2026-12-06 — 撤回本次新增爬虫规则

- `public/robots.txt`：按用户最新要求删除本次新增的自定义爬虫文件，撤回搜索白名单、默认禁止抓取和训练爬虫限制，恢复本轮修改前的网站配置
- `AGENTS.md`：保留历史变更并记录本次撤回；本轮始终没有更改 Cloudflare 原有托管爬虫设置，原有后台认证与隐私保护继续保留，不将恢复原状称为关闭 Cloudflare 全部既有策略
- 验证包含 `npm run build`、源文件与构建产物不再包含自定义 robots、双域名线上规则与部署结果核对，以及公开页面和后台认证检查

### 2026-12-06 — 保留正规搜索引擎并限制采集爬虫

- `public/robots.txt`：按用户补充要求，将上一版全禁改为允许百度、Google、必应、搜狗、360、神马、华为花瓣、DuckDuckGo、Apple 与 Yandex 的正常搜索抓取；搜索组仍禁止抓取后台与接口，其他爬虫默认禁止，训练与通用数据采集爬虫单独拒绝
- 正式域名存在 Cloudflare 自动追加的通配 `Allow: /`；使用 RFC 9309 的更长全路径拒绝模式 `Disallow: /*$` 避免同长规则放行，保留传统 `Disallow: /`，并核对线上合并结果；没有更改 Cloudflare 管理设置
- `AGENTS.md`：记录本次范围修正；验证包含 `npm run build`、原始与边缘合并规则的解析检查、搜索引擎允许与采集爬虫拒绝、双域名和部署结果核对。robots.txt 依赖爬虫遵守，不能强制阻止恶意或冒名抓取

### 2026-12-06 — 禁止所有爬虫抓取全站

- `public/robots.txt`：按用户要求增加根路径爬虫规则，以 `User-agent: *` 和 `Disallow: /` 禁止所有遵守协议的爬虫抓取全站页面与资源；不设置例外放行
- `AGENTS.md`：记录本次规则与保障边界；robots.txt 是爬虫自律协议，不能强制拦截恶意采集，也不会清除已抓取的数据，实际访问拦截需另行使用 Cloudflare 防护
- 验证包含 `npm run build`、构建产物原样复制、生产域名与 Pages 域名的规则响应及部署状态核对；页面、下载、统计与后台认证保持现状

### 2026-12-06 — 返回游戏库时恢复原浏览位置

- `src/config/navigation.js`、`src/scripts/library-navigation.ts`、`src/layouts/Base.astro`：在当前标签页记住离开游戏库时的位置、游戏卡片与搜索/标签 URL；正常返回优先使用浏览器原历史记录，详情刷新保留上下文，相关游戏跳转后也可回原卡片，记录仅临时保存在当前标签页，不记录表单联系方式
- `src/scripts/library-navigation.ts`：显式返回前统一保存恢复请求，首页每次 `pageshow`（含前进后退缓存）重新读取并校准原卡片位置，原生恢复准确时不重复滚动，避免浏览器未恢复时退回首行
- `src/pages/{request.astro,game/[slug].astro}`：详情页和求游戏页的返回入口接入位置恢复，沿用首页搜索与标签历史状态；直接访问、存储不可用或无 JavaScript 时仍保留安全的游戏库链接，保留此前固定导航的锚点留白
- `AGENTS.md`：记录本次返回行为修复；验证包含 `npm run build`、桌面与手机真实点击、筛选与滚动恢复、刷新和相关游戏、直接访问及降级、部署与线上核对

### 2026-12-06 — 将求游戏提示移至游戏库底部

- `src/pages/index.astro`：按用户截图要求，将「没找到想玩的游戏？」及两小时回复说明移到全部游戏卡片之后、页脚之前；手机、平板和电脑统一位置，保留原入口、文案与外观
- 检索区直接衔接游戏列表，筛选无结果时求游戏入口仍位于结果提示下方；仅调整提示块位置和相邻间距
- `AGENTS.md`：记录本次位置调整；验证包含 `npm run build`、三端深浅主题底部布局、筛选空状态、求游戏跳转、部署及线上核对

### 2026-12-06 — 协调首页组合与三端浏览节奏

- `src/pages/index.astro`：保留现有封面、按钮和资源卡片外观，压缩首页首屏的外围留白；电脑与宽屏平板并列展示文案和封面，窄屏采用紧凑标题与横滑封面，避免平板堆叠占满首屏
- 将游戏库标题、数量、搜索与标签组织为同一检索区，求游戏提示继续位于搜索下方；统一检索到资源列表的间距，保留游戏库锚点与固定导航留白
- `src/config/site.ts`、`src/pages/index.astro`：常用标签默认展示 8 个，提供全部标签展开与收起；保留所有标签、原搜索筛选、URL 恢复及无 JavaScript 退化，选中的冷门标签始终可访问；新文案和数量集中配置
- `AGENTS.md`：记录本次响应式组合优化；验证包含 `npm run build`、手机/平板/电脑深浅主题、断点与横向溢出、键盘与筛选交互、部署及线上核对

### 2026-12-06 — 将全部资源统一改名为游戏库

- `src/config/site.ts`：按用户截图反馈，将顶部导航与首页列表标题的「全部资源」统一改为「游戏库」，沿用现有配置引用及 `/#all` 跳转，便于全站文案一致维护
- `AGENTS.md`：记录本次文案更新；验证包含 `npm run build`、构建产物中的导航和列表标题、部署结果与线上首页核对

### 2026-12-06 — 修复返回游戏库后标题被导航遮挡

- `src/pages/index.astro`：为游戏库 `#all` 锚点增加滚动留白，桌面与手机分别适配单行、双行固定导航；修复详情页和求游戏页返回、首页入口及直接访问锚点时标题和首排卡片被覆盖的问题
- `AGENTS.md`：记录本次锚点定位修复；保持原有内容排布、跳转目标与导航行为，验证包含 `npm run build`、桌面和手机深浅主题实际点击定位、部署及线上核对

### 2026-12-06 — 简化首页并下移求游戏入口

- `src/config/popularity.ts`：通过现有配置关闭「精选推荐 / 编辑挑了这几个」区块，避免与全部资源重复展示；首页首屏封面与全部资源顺序继续沿用原配置
- `src/pages/index.astro`：将「没找到想玩的游戏？」求游戏提示移至搜索与标签筛选区下方，方便检索后直接提交心愿；复用现有组件与配置文案
- `AGENTS.md`：记录本次首页调整；验证包含 `npm run build`、桌面和手机深浅主题布局、搜索与标签筛选、部署结果及线上页面核对

### 2026-12-06 — 将详情页返回文案统一为返回游戏库

- `src/config/site.ts`、`src/pages/game/[slug].astro`：按用户截图反馈，将所有游戏详情页的「返回全部资源」改为「返回游戏库」，与求游戏页共用同一配置文案；保留原有胶囊样式和 `/#all` 跳转
- `AGENTS.md`：记录本次文案统一；验证包含 `npm run build`、全部详情页构建产物及线上页面核对

### 2026-12-06 — 统一求游戏页返回按钮

- `src/pages/request.astro`：顶部「返回游戏库」复用详情页与关于页的全局 `.back` 胶囊按钮及箭头图标，移除独立纯文本链接样式，并复用窄屏 44px 点击高度
- 原因：修复用户反馈的返回入口外观不一致；保留文案和 `/#all` 跳转，沿用现有深浅主题与页面布局
- `AGENTS.md`：记录本次一致性修复；验证包含 `npm run build`、桌面与手机深浅主题按钮对照、部署和线上页面核对

### 2026-12-06 — 增加求游戏表单与两小时回复承诺

- `src/config/{site.ts,requests.js,manage-requests.ts}`、`src/components/GameRequestPrompt.astro`、`src/pages/{index.astro,request.astro}`、`src/scripts/game-request.ts`：在首页、导航和页脚增加求游戏入口，支持填写游戏、必填 QQ/微信/邮箱及选填说明；明确提交后 2 小时内回复，成功后提供请求编号与北京时间截止，提交失败保留内容并支持同编号重试
- `functions/{_lib/game-requests.js,api/game-requests.js,manage/api/game-requests.js}`、`migrations/0002_game_requests.sql`、`public/_routes.json`：复用现有 D1 保存独立请求，联系方式只经认证后台读取；增加服务端校验、流式请求大小限制、同源限制、原子限流、幂等提交及新表自动初始化，不保存原始 IP；限流摘要超过 24 小时在后续提交时清除
- `src/pages/manage.astro`、`src/scripts/manage-requests.ts`：新增独立于访问统计的请求面板，显示待回复/超时、联系方式、截止时间，支持筛选、分页、复制与回复状态管理；标记操作不会自动向访客发消息
- `src/styles/global.css`：窄屏导航提前换行，适配新增求游戏入口；`package.json`、`scripts/requests/requests.test.mjs`：接入请求校验、隐私、认证、真实 SQLite、初始化及状态管理测试；`AGENTS.md`：记录用户本次授权的后台功能例外与维护方式
- `docs/game-requests.md`、`README.md`：补充入口、回复流程与部署说明，明确站长需实际联系访客、后台标记不发送消息
- 验证：16 项求游戏测试与 12 项统计/认证回归通过，真实本地 Pages Functions + D1 的首次建表、必填联系方式、回执、幂等及回复状态通过；浏览器检查表单校验、失败重试、后台状态与 320/390/401/430/560/1280px 深浅主题布局，执行 `npm run build`

### 2026-12-06 — 替换 GTA6 为 v0.2.3 并更新下载入口

- `src/content/games/gta6.md`：按用户指定的新页面更新启动器 v0.2.3、四款移植项目与启动步骤，移除旧帧率保证，保持早期移植包的准确说明；替换百度和夸克下载入口、提取码与大小，移除站内两个旧链接，首页第一位与既有 URL 保留
- `public/gta6/01-launcher-v023.webp`：加入已视觉检查的新版启动器截图；删除不再引用的 `public/gta6/01-fps-test.jpg`，其余七图与当前页面文件哈希一致，继续沿用
- `docs/baidu-downloads.md`：同步百度新版永久分享与旧报备链接的更新提示；复用未变本体，补入新启动器并迁到新目录，用户明确要求清理后删除原目录和四个旧启动器，新版 51 个文件、207,822,582,960 字节的目录与分享元数据一致，原百度分享已无文件；未下载或运行游戏本体
- 夸克当前仅更新为已核验包含 v0.2.3 的公开新入口；完整转存因容量不足失败，官方 CLI 缺少删除功能、界面工具启动失败，故本站账号内旧目录与旧分享仍待清理，未声称这部分完成
- 验证：核对新分享版本、文件名、字节数及目录结构、图片与旧链接移除，本地 `npm run build` 通过（107 页）；推送后复核 Cloudflare Pages 部署及线上页面

### 2026-12-06 — 更新首页热爱主题与永久免费文案

- `src/config/site.ts`：首页标题改为「愿热爱不被辜负」，沿用现有分行与渐变强调；介绍改为「游戏资源，永久免费。让热爱尽兴，让快乐延续。」，明确表达用户要求的永久免费分享主张
- `AGENTS.md`：记录本次文案更新；通过统一配置调整首页内容，便于后续维护
- 验证：`npm run build` 通过（107 页），构建产物中的首页标题与介绍均与配置一致

### 2026-12-05 — 增加 QQ 交流群入口

- `src/config/site.ts`：集中配置「哇噻游戏库」QQ 群号 `1136710393`、用户提供的加群链接、二维码路径及交互文案，便于后续统一维护
- `src/pages/index.astro`、`src/components/Footer.astro`、`src/styles/global.css`：在首页主按钮旁及全站页脚增加「加入交流群」，沿用现有深浅色配色并适配窄屏
- `src/components/CommunityDialog.astro`、`src/layouts/Base.astro`、`public/community/qq-group.jpg`：接入原生弹窗，提供二维码、复制群号与直接加群，支持键盘关闭、焦点恢复、遮罩关闭及复制失败提示；二维码保留用户原图，仅通过 CSS 展示码区，无 JavaScript 时入口仍可直接打开 QQ 链接
- 原因：让访客有统一的游戏交流与失效链接反馈入口；验证包含本地构建、手机和桌面深浅主题、复制与键盘交互、部署状态及线上页面

### 2026-12-05 — 修复任推邦报备表的导出兼容性

- 用户反馈合并 Excel 上传时出现「表格解析失败」。对比原模板后发现，导出文件正文使用 `t="str"`、缺少工作表范围声明，且工作簿内容类型与原模板不同；文件可由本地工具读取，不能据此确认任推邦可解析
- 以平台原模板压缩包为基础生成 69 条兼容版，仅更新数据、共享字符串、工作表范围及列宽，保留原工作簿关系、内容类型、样式和主题；全部 UK、分享链接和申请口令与原合并表逐格一致，成品仅在本机 `outputs/` 交付
- `docs/baidu-downloads.md`：更新兼容版交付说明，明确平台接收以实际上传为准；本次未执行网盘或推广平台写入
- 验证：检查压缩包、XML、共享字符串和关系完整性，独立读取并核对 69 条数据及表格显示；执行 `npm run build`

### 2026-12-05 — 合并六十九条百度网盘报备资料

- 按用户尚未上传任推邦的情况，将原 40 行与新增 29 行报备 Excel 合并为一份 69 条文件，保留原模板三列、网盘 UK、分享链接及全部自定义申请口令，便于一次导入；成品仅在本机 `outputs/` 交付，不进入公开仓库
- `docs/baidu-downloads.md`：同步说明以合并表作为完整报备文件；本次未执行新的网盘转存或分享
- 验证：逐行对照两份输入表与已发布下载渠道，检查 69 条无重复、无遗漏及表格显示；执行 `npm run build`

### 2026-12-05 — 按热门顺序和现有容量新增 29 款百度渠道

- src/content/games/ 中 29 个条目：按现有综合热度顺序追加本站账号百度永久分享、独立提取码及自动填码链接；原有 40 款、全部夸克渠道、原正文与版本字段保持原样，战神4继续下架
- 按用户本轮决定使用现有容量，完成 29 款后，下一款「蝙蝠侠：阿卡姆骑士」文件约 53.72 GB（含预留需 53.86 GB），当时剩余 23.20 GB，立即停止；其后共 34 款没有执行转存或生成分享，不跳过大游戏继续填充低热度资源
- 本批逐项核对 456 个文件、1,885,271,740,572 字节的来源、已存目录与新分享，三份名称、大小及目录结构严格相同；只狼标明版号未标，最终幻想16、寂静岭2与战锤3按实际包型标注渠道差异，未将不同网盘的包误称相同，未下载或运行游戏本体
- docs/baidu-downloads.md：更新全部 69 款百度渠道清单及容量停止原因。本次增量 Excel 共 29 行，沿用原模板及网盘 UK，口令从「哇噻游戏0041」顺延至「哇噻游戏0069」；原 40 行表格和口令继续使用，合计 69 条。表格仅在本机交付，不提交公开仓库，口令仍需推广平台申请审核
- 构建与发布核对包含 103 款上架页面、所有百度/夸克按钮及提取码、首页统一热门顺序、sitemap、下架与后台认证边界；本地状态、账号返回、Excel 及来源证据均留在仓库忽略或未提交目录


### 2026-12-05 — 增加项目 README

- `README.md`：新增面向访客与开发者的中文项目介绍，突出站点定位、搜索筛选、条目信息、获取方式与内容原则，并补充本地运行、添加条目、项目结构、技术栈和部署说明
- 原因：让 GitHub 仓库首页更容易理解项目用途，也方便新贡献者快速开始
- 验证：执行 `npm run build`

### 2026-12-05 — 将《侠盗猎车手6 完整版》移到首页第一位

- `src/config/popularity.ts`：按用户要求将 `gta6` 移到推荐顺序的首位，使首页首屏封面、精选推荐及全部资源均优先展示该条目；其余游戏的相对顺序保持原样。

### 2026-12-05 — 优化首页热门游戏排序

- `src/config/popularity.ts`：重排首页综合推荐顺序，将高认知度作品放在首屏前列，并交替安排开放世界、动作、赛车、沙盒、合作与独立游戏，让精选区和 Hero 封面更有吸引力
- 原因：改善第一次访问时的点击入口和浏览节奏，精选前 6 款、首屏前 3 张封面继续统一读取同一份排序配置
- 验证：检查排序配置中的 slug 无重复且均来自现有条目，随后执行 `npm run build`

### 2026-12-05 — 发布四十款百度渠道并交付批量报备表

- `src/content/games/` 中 40 个条目：接续此前已转存、分享及核验的百度渠道，保留夸克下载、游戏正文与原版本字段；百度链接追加各自的 `?pwd=` 参数，点击即可自动填入提取码，继续支持页面复制提取码
- `docs/baidu-downloads.md`：记录本次发布范围和报备表用途；当前 103 款上架资源中覆盖 40 款，其余新上架 60 款及历史暂缓 3 款共 63 款待补，战神4继续下架
- 按用户提供的 Excel 模板生成 40 行报备资料，保留原三列表头及已核对的网盘 UK，填入固定格式链接与独立自定义申请口令；交付文件仅保存在本机 `outputs/`，不提交公开仓库，口令仍需推广平台申请审核
- 复用既有 630 个文件、2,530,511,694,777 字节的转存与分享核验证据，无待确认操作，不重复执行云端转存；构建与发布检查涵盖百度链接和提取码、夸克保留、103 款页面与 sitemap、下架和后台边界

### 2026-12-04 — 发布已完成的六十款热门游戏并整理全站顺序

- `scripts/import/capacity-6tb-main.json`、`capacity-6tb-extra.json` 及对应 60 个 `src/content/games/*.md`：接续既有主批 51 款与补充批 9 款的完成进度，按十款试点相同流程发布；复核来源绑定、独立分享、提取码及新旧文件树，无待确认的转存结果，不重复执行云端转存
- `public/` 新增 58 个游戏图片目录、223 张 WebP，约 28.23 MB；心灵杀手2与边缘世界缺少可确认的本体图片，使用现有渐变封面，避免混入 DLC 或推荐位图片
- `src/config/popularity.ts`：将全部 104 个已入库 slug 纳入唯一的综合热度编辑顺序，结合长期知名度、近期关注及 Steam 公开活跃参考，让新旧热门游戏共同排序；首页列表、精选 6 款与首屏 3 张封面继续共用配置，不宣称实时排行，战神4仍保持下架
- `scripts/import-games.mjs`、`scripts/import/import.test.mjs`：保留本批配套的严格字节数校验、转存前容量检查及跨批次转存锁，防止空间不足或并发造成重复、超量转存；原有内容覆盖保护继续生效
- `docs/import-capacity-60.md`：记录 60 款版本、本站新分享、提取码与核验范围；合计核对 962 个文件、约 3,845.98 GB 的名称、大小及目录结构，没有下载或运行游戏本体。发布后共 103 款上架、1 款下架
- 验证：15 项导入保护测试通过；仅含本次发布内容的独立副本 `npm run build` 通过（107 页），核对全部游戏页、本站分享与图片、首页统一排序及 sitemap，下架与后台认证边界保持有效

### 2026-12-04 — 网站更名为哇噻游戏库

- `src/config/site.ts`：将统一站名由「哇噻库」改为「哇噻游戏库」，按用户要求同步更新顶栏、页脚、各页面标题、关于页文案与分享元信息
- `src/styles/global.css`：400px 及以下顶栏将导航移至第二行，避免完整站名挤压导航、导致中文竖排或溢出
- `AGENTS.md`：记录本次更名；沿用现有配置引用，让全站名称保持一致
- 验证：仅含本次改动的独立副本 `npm run build` 通过（47 页），生成页面均使用新站名；浏览器检查 320/360/390/401/560/1280px 顶栏，导航文字完整显示

### 2026-12-04 — 为四十款游戏补充本账号百度网盘渠道

- `src/content/games/` 中原有 40 个条目：在保留夸克链接、正文、页面版本和更新时间的基础上追加百度下载项，满足多网盘获取需求；没有纳入其它任务尚未发布的新游戏
- 百度渠道均通过官方 `baidu-drive` Skill 先转存到本站账号，再创建各自的永久分享及提取码；重新打开新分享，逐层核对来源、账号内文件与新分享的目录、名称、数量及字节数，共 630 个文件、约 2,530.51 GB。没有下载或运行游戏本体，不将元数据核验称为归档内容的逐字节校验
- `dave-the-diver.md`、`hogwarts-legacy.md`：仅在新增百度下载项分别注明 `V1.0.6.2143`、`Build.20773316`，不把百度渠道版本套用到原夸克渠道；40 款的解压密码均与页面现有字段一致
- 原 43 款上架资源中，本次暂缓只狼（无明确版号且两盘末分卷大小不同）、泰坦陨落2（下载页受密码保护）和 GTA6（来源版号与当前条目不符）；战神4仍保持下架
- `docs/baidu-downloads.md`：记录本账号新分享、提取码、百度渠道版本与核验范围。来源页面缓存、原分享证据及账号操作结果仅保留在已忽略的 `.local/`，凭据由官方 CLI 管理；网站组件、样式与后端未因本次补链改动

### 2026-12-04 — 增加联系邮箱与受保护的站长数据后台

- `src/config/site.ts`、`src/components/Footer.astro`、`src/pages/about.astro`：移除页脚「内容维护」「站点地图」链接，加入「站长后台」及联系邮箱 `yif12138@gmail.com`；站点地图文件继续用于搜索引擎
- `src/pages/manage.astro`、`src/scripts/manage.ts`：原手工维护面板改为站长统计，展示 PV、期间去重 UV、下载点击、趋势、热门页面、下载排行、来源、设备与最近评论，支持今日及 7/30/90 天；出错与空数据明确区分，手机和深浅主题可用
- `src/components/Analytics.astro`、`src/scripts/analytics.ts`、`src/layouts/Base.astro`、`src/pages/game/[slug].astro`、`src/config/analytics.js`：接入正式页面的匿名浏览及下载按钮点击，保持正常跳转，仅记录路径、来源域名和设备类别，遵从 DNT/GPC
- `functions/{api/events.js,manage/api/stats.js,_lib/analytics.js,_lib/comments.js}`、`migrations/0001_analytics.sql`、`public/_routes.json`：按用户明确确认的统计例外增加 D1 与少量接口，游戏页面继续静态分发；明细保留 120 天，评论免令牌只读获取并缓存
- `functions/manage/_middleware.js`：后台及统计查询继续沿用现有账号密码、无缓存与 noindex；修复中文 Basic Auth realm 的 Headers 编码异常。Cloudflare 生产环境已建立统计 D1 绑定，并将函数故障策略改为 Fail closed
- `scripts/analytics/analytics.test.mjs`、`package.json`：增加真实 SQLite 统计、事件校验、幂等、UV、时区、保留策略、评论与认证测试；内容维护交由 AI 在仓库执行
- `scripts/build-admin.mjs`、`functions/manage/index.js`、`.gitignore`：构建后将后台 HTML 移出公开资产，仅在认证成功后返回，阻断编码路径绕过；`src/pages/404.astro` 禁止索引与统计，避免已下架及不存在的游戏被误计 PV
- 验证：12 项统计/认证测试通过；仅含本次改动的独立副本 `npm run build` 通过（47 页），Wrangler 函数编译及本地真实 D1 端到端验证通过；320/390/1280px 布局、空数据、错误重试与评论文本安全检查通过。`package-lock.json` 增加官方 Wrangler 开发工具依赖，既有依赖版本未变

### 2026-12-04 — 记录修改后自动推送部署规则

- `AGENTS.md`：按用户要求，将「每次改完并通过构建后直接提交、推送 main、检查线上部署，无需重复确认」写入顶部强制规则及部署链路，供后续任务持续遵循
- 本次将已完成的二十款热门游戏、首页热门排序及本地候选清单工具一并提交上线；上一条记录中的「未推送部署」指当时的本地完成状态，本次按用户指令继续发布

### 2026-12-04 — 新增二十款热门游戏并统一首页热门排序

- 新增 `scripts/import/hot-20.json` 及对应 20 个 `src/content/games/*.md`：艾尔登法环黄金树幽影、生化危机8、只狼、对马岛之魂、天国拯救2、33号远征队、泰坦陨落2、泰拉瑞亚、幻兽帕鲁、哈迪斯2、丝之歌、地平线4、死亡细胞、生化危机4重制版、大镖客救赎、最后生还者2重制版、怪物猎人世界、蜘蛛侠2、最终幻想7重生、黑夜君临；正文原创整理，版本与密码取自实际公开页面
- 20 款均通过夸克官方 Skill 转存并生成独立永久分享及提取码，逐层核对 288 个文件、约 1,226.30 GB 的名称、大小及目录结构；`docs/import-hot-20.md` 记录新分享清单。本次没有下载或运行游戏本体，未推送部署
- `public/` 新增 20 个游戏目录、79 张 WebP，合计约 9.44 MB；逐张检查正文内图片，避开本体与 DLC 混排、只狼评分宣传封面及失效图片，宽度不超过 1440px
- 新增 `src/config/popularity.ts`，修改 `src/pages/index.astro`：全部资源、精选前 6 款、首屏封面前 3 款使用同一热门推荐顺序；顺序由配置维护，不虚构实时统计，原有搜索/筛选与战神4下架状态保留，当前 43 款上架、1 款下架
- `scripts/import-games.mjs`、`scripts/import/README.md`、`import.test.mjs`：支持独立清单与批次，原十款默认行为保留；缓存、状态、锁与会话按批次隔离，防止批次串用与覆盖手改内容。`collector.mjs` 明确识别密码保护页并停止；五款受保护的初选条目已改为可核验候选
- 验证：12 项导入保护测试通过，`npm run build` 通过，共 47 页；所有新条目的下载均为本账号新分享，旧有条目未被覆盖

### 2026-12-04 — 整理 PC 资源全量候选与本地勾选清单

- 新增 `scripts/catalog/discover.mjs`：只读采集公开 PC PLAY、PC 小仓库、PC 移植与虚拟机分类元数据，顺序限速并缓存；核对 128 页、分类计数、唯一 ID 与末尾记录，按文章去重共 12,703 条，保留不同版本、合集和分类内工具供人工选择，不将其称为独立游戏数量
- 新增 `scripts/catalog/local-match.mjs`、`build-list.mjs`：通过试点映射、人工核对来源 ID 及精确名称对照现有内容，24 款全部匹配；清单标记 12,679 条待选择、23 条已上站、1 条已下架，保留战神4下架状态，并提示站内与来源的版本差异
- 复用已有 `scripts/catalog/selector.mjs` 本地选择器，补充版本与备注搜索，修复改变勾选后仍展示旧复制文本的问题；新增 `serve.mjs`、`README.md`，提供搜索、分页、勾选、复制与导出选择，仅监听本机并返回单一选择页面
- 完整 JSON、文本、独立 HTML 和分页缓存均放在已忽略的 `.local/catalog/`，不进入公开站点；本次只整理候选，未修改游戏条目、执行网盘操作或部署，原因是先让用户从全量清单选择入库范围
- 验证：浏览器验证搜索、勾选、复制、刷新保存及下架筛选；本地条目 24/24 精确匹配，无重复或遗漏；`npm run build` 通过，共 27 页

### 2026-12-04 — 完成十款游戏的夸克转存与批量入库试点

- 新增十个条目：`cities-skylines-2`、`crusader-kings-3`、`split-fiction`、`no-rest-for-the-wicked`、`adventures-of-elliot`、`new-legend-of-sword-and-fairy`、`civilization-7`、`cronos-the-new-dawn`、`replaced`、`survival-log`；正文重新整理，版本与解压密码按页面实际信息填写，《文明7》明确标注虚拟机运行版本
- 十款均已通过夸克官方 Skill 转存至用户账号并重新生成永久分享及独立提取码；逐层核对新旧分享的文件名、大小、目录结构，77 个文件合计约 294.94 GB，正文和下载区不挂原分享或原文链接
- `public/` 新增对应十个目录、39 张 WebP，合计约 4.4 MB；仅选正文内已确认的游戏图片，排除 DLC 宣传封面与推荐位混图，图片宽度不超过 1440px
- 新增 `scripts/import-games.mjs`、`scripts/import/{collector,quark,render}.mjs`、`pilot-10.json`、`import.test.mjs`、`README.md`：在本机完成采集、草稿、转存、分享、核验及入库；支持缓存和断点继续，来源版本变化、结果不明、原分享上架、手工修改或删除均阻断自动覆盖
- `.gitignore` 忽略 `.local/`，本地任务状态、HTML 缓存、原始图片与账号操作结果不进公开仓库；`package.json`、`package-lock.json` 增加导入命令、测试命令与本地工具依赖，网站保持纯静态，无新增后端
- `src/pages/about.astro`：更新获取方式说明，准确反映部分资源经本站账号转存后分享；`docs/import-pilot-10.md` 记录本批新分享清单
- 验证：导入保护测试通过，`npm run build` 通过，共 27 页；原有条目与《战神4》的下架状态保留。未下载或运行游戏本体，文件核验只涉及云端清单

### 2026-12-04 — 修复手机详情页返回入口间距

- `src/styles/global.css`：容器左右留白与详情页上下留白改用独立的逻辑属性，避免手机端 `.wrap` 把详情页顶部间距清零；桌面详情页也与导航内容恢复对齐
- 手机详情页在导航下方保留 20px 留白，返回按钮高度调整为 44px、下方间距调整为 20px，让返回入口与封面排布更均衡
- 原因：修复返回按钮紧贴导航栏的视觉问题，同时保留直达全部资源的原有行为

### 2026-12-04 — 下架战神4

- `src/content/games/god-of-war.md`：`featured: false` 下加 `draft: true`
- 效果：不再生成 `/game/god-of-war/` 页面，首页列表与 sitemap 均不再收录；`.md` 文件保留在仓库，随时去掉 `draft` 即可恢复上架
- 构建验证：`npm run build` 通过，17 页，路由列表里已无 `god-of-war`

### 2026-12-03 — 首页 Hero 背景衔接优化

- `src/styles/global.css`：移除 Hero 内被容器边缘截断的装饰光斑，保留全页渐变背景，消除首屏左上角的矩形色差
- 原因：让 Hero 与页面背景自然过渡，避免内容区边缘看起来像突兀的色块

### 2026-12-03 — 重做品牌标志与首页视觉

- `public/favicon.svg`、`src/components/Header.astro`：新增几何 W 与索引方块组成的原创标志，并接入站点顶栏和 favicon
- `src/config/site.ts`、`src/pages/index.astro`：标题恢复为「好游戏，装了就能玩」，补充站点内容说明和游戏库入口；首页改为文案与真实游戏封面并列的发现式布局，封面按更新时间稳定展示
- `src/styles/global.css`：调整为靛蓝/青色品牌色，加入封面拼贴、精致按钮和焦点状态；平板与手机端改为文案在上、封面横滑，避免窄屏封面遮挡和拥挤
- `src/pages/game/[slug].astro`：详情页返回入口直达首页资源列表，并改为更醒目的胶囊按钮样式
- 原因：让首页更有游戏内容吸引力，恢复用户认可的主张，同时让品牌识别和详情页导航更清晰

### 2026-12-03 — 首页与卡片视觉升级

- `src/styles/global.css`：统一浅色与深色主题的海松绿配色，强化首页 Hero、搜索筛选区、资源卡片和详情页层次，并改善窄屏卡片与标签浏览体验
- `src/pages/index.astro`：新增站点定位眉题、资源/标签统计和跳转到全部资源的按钮，数量随内容更新
- 原因：提升首页第一屏的视觉辨识度和资源浏览效率，同时保持现有搜索、标签筛选及主题切换行为

### 2026-12-04 — 再新增六个条目

- 新增 `forza-horizon-5.md`：V1.688.109 全 DLC，墨西哥地图 / 季节变化 / EventLab
- 新增 `diablo-2-resurrected.md`：V3.3.94995 终极包（重制版 + 毁灭之王 + 术士君临），八职业八人联机，含配置表
- 新增 `mount-and-blade-2.md`：Build.26566465 全 DLC + 修改器，含沙盒战役 / 经济系统 / 方向性战斗
- 新增 `resident-evil-requiem.md`：Build.22898177，格蕾斯 + 里昂双主角，拉昆市舞台，含配置表
- 新增 `final-fantasy-7-remake.md`：V1.007，含尤菲新篇章与 MOD 整合包
- 新增 `god-of-war.md`：Build.17639851，含 PC 特性（4K / DLSS / Reflex / 21:9）。**这次用户没给夸克链接，`downloads: []`，页面不渲染「获取方式」区块，等补**
- 封面取舍：地平线5 和骑砍2 的自制封面都带 `LAOQUZHANG.COM` 水印，改用自带的 1920×1080 游戏截图当 cover；暗黑2 的自制封面（AI 风格）没水印，保留
- 踩坑：用大尺寸截图当 cover 时，headless 截图会因 `loading="lazy"` 先渲染成黑块，等久一点（`--virtual-time-budget` 给到 15s 以上）或加大视口就正常，别误判成图片损坏

### 2026-12-04 — 一次新增四个条目

- 新增 `baldurs-gate-3.md`：V4.1.1.7631656 豪华版，预购奖励 + 全 DLC + 修改器，9 张图
- 新增 `dynasty-warriors-origins.md`：V1.0.1.2Fix，梦幻四英杰 DLC + 金兔马 + 预购特典，含最低/推荐配置对照表，8 张图
- 新增 `gta5-enhanced.md`：增强版 V1.0.1158.16，光追 / DLSS / 在线模式 / Rockstar 编辑器，7 张图
- 新增 `hogwarts-legacy.md`：数码豪华版，夜骐坐骑 + 黑魔法套装，含最低配置表，7 张图
- 四条都带 `unzipPassword: 'laoquzhang.com'`，网盘均为夸克
- 坑：GTA5 源目录里的 `a614549db5f563542c448e578701b6bc.jpg` 是一张带 **LAOQUZHANG.COM** 水印的定制宣传图（AI 风格的黄车 + 汉服人物），已弃用，改用自带的 `ss_600x338` 截图。以后看到"像主视觉"的图先确认有没有水印
- GTA5 的截图只有 600×338，比其它条目的 1920×1080 小一圈。`.prose img` 是 `width:auto`，按原尺寸显示不会拉糊，但观感上会小一块
- 注：2026-12-04 用户自行提交了三个视觉改版（`aae4773` 美化界面、`7f92fe6` 重做品牌标志与首页视觉、`31c19ae` 柔化主视觉背景过渡），首页 hero 已改成左右分栏 + 倾斜卡片堆，`SITE.hero` 多了一个 `action` 字段

### 2026-12-03 — 新增潜水员戴夫

- 新增 `src/content/games/dave-the-diver.md`：含「丛林」内容包，正文分「白天潜水，晚上开店」「丛林内容包」两节，6 张截图
- 新增 `public/dave-the-diver/`：`00-cover`（丛林 DLC 封面）、`01-header`（经典蓝底封面）、`02~07-shot`
- frontmatter：`unzipPassword: 'laoquzhang.com'`、夸克 `pan.quark.cn/s/240b06963697`、提取码 `ctKB`、`badge: '含丛林 DLC'`；`version` 留空（原文没给版本号）
- 原文页**没有系统需求区块**，这次就没做配置表。别照着前几个条目硬套，没有就不写
- 原文正文塞了 15 张截图 + 9 张 capsule/header，只挑了 6 张有代表性的入库。这类 Steam 长文页要学会砍，不然正文会长得没法看
- 条目数 4，首页标签：开放世界 3 / 动作 3 / 冒险 2 / PC 移植 1 / 角色扮演 1 / 休闲 1 / 模拟 1

### 2026-12-03 — 新增赛博朋克2077

- 新增 `src/content/games/cyberpunk-2077.md`：中字国语 V2.5Hix，含《往日之影》+ 全 DLC + 「边缘行者 2」内容 + 修改器，支持手柄；正文含最低/推荐配置对照表、故事、资料片、6 张截图
- 新增 `public/cyberpunk-2077/`：`00-cover`（边缘行者 2 主视觉）、`01-header`（中文 logo 头图）、`02~07-shot` 共 8 张
- frontmatter：`unzipPassword: 'laoquzhang.com'`、夸克 `pan.quark.cn/s/753fa49d55e9`、提取码 `FycR`、`badge: '全 DLC'`
- 原文页的「关于此游戏」区块只有 6 个自动播放的 Steam 宣传视频，**没有任何文字**。故事与资料片两节是按公开设定补写的，不是从原文抄的；以后遇到视频占位的条目，正文要自己补
- 条目数到 3 个，首页标签筛选：开放世界 3 / 动作 3 / 角色扮演 1 / 冒险 1 / PC 移植 1

### 2026-12-03 — 新增荒野大镖客2

- 新增 `src/content/games/rdr2.md`：官方中文 Build.22073296，全 DLC + 预购特典 + 终极版奖励解锁 + 「是小姐姐呐」MOD + 线下内置修改器；正文含最低配置表、故事、PC 版画面改进、在线模式、5 张截图
- 新增 `public/rdr2/`：`00-cover.jpg`（横版 key art）、`01-header.jpg`、`02~06-shot.jpg` 共 7 张
- frontmatter：`unzipPassword: 'laoquzhang.com'`、夸克 `pan.quark.cn/s/e1077f4e229d`、提取码 `19KX`、`badge: '全 DLC'`
- 按 5.4 规则，正文和 `downloads` 都没写来源、原文链接、原作者
- 坑：原始页面存档的 `_files` 目录里混着推荐位的其他游戏封面，`6958fa…jpg` 是《ENTROPY EFFECT》的封面、`0ac5696a…jpg` 来路不明，**都不是本作截图**。取图前要确认它出现在 `entry-content` 区间内

### 2026-12-03 — 解压密码挪到获取方式区，支持点击复制

- `content.config.ts`：新增可选字段 `unzipPassword`，注释写明用途
- `game/[slug].astro`：在 `.dl-list` 下方渲染「解压密码」按钮，复用 `.code-btn` 和 `data-copy`，跟提取码共用页面底部那套点击复制逻辑（含 execCommand 降级）
- `global.css`：新增 `.dl-pass`，只负责 `margin-top: 10px`
- `gta6.md`：frontmatter 加 `unzipPassword: 'laoquzhang.com'`，同时删掉正文「包里都有什么」里的密码提示块，避免同一信息出现两次
- 做成字段而不是写死模板：以后别的条目带密码，frontmatter 填一行就生效

### 2026-12-03 — GTA6 补解压密码

- `gta6.md`：「包里都有什么」开头加了解压密码 `laoquzhang.com`，用 blockquote 突出，并注明 GAME 与 PLAY 都要用
- 正文里的 `<code>` 是纯文本，没有 `data-copy`，手机上靠长按复制。`data-copy` 那套点击复制只对 `downloads` 渲染出的按钮生效
- 遗留：`01-fps-test.jpg` 截图里有明显的 GAMER520 启动器 branding 和 laoquzhang 水印，和 5.4「不写来源」在观感上冲突，要不要打码或换图待定

### 2026-12-03 — 条目去掉来源标注，新增 5.4 规则

- `gta6.md`：删掉正文末尾「内容整理自 Switch520（gamer520.com）…原作者『老区长』」整段（连带上面的分隔线）
- `gta6.md`：`downloads` 删掉「Switch520 原文页」条目，只保留夸克网盘
- `AGENTS.md`：新增 5.4「不写来源与原文链接」——正文和 `downloads` 都不放来源标注、原文页、原作者，`downloads` 只放能直接拿到文件的链接
- `AGENTS.md` 第 1 节的定位描述同步改为「收录 PC 游戏、社区移植与实用工具，下载链接只指向网盘或官方直链」，原文的「免费 / 开源 / 可自由分发」已不成立

### 2026-12-03 — GTA6 加夸克网盘下载链接

- `gta6.md`：`downloads` 新增夸克条目 `https://pan.quark.cn/s/5adaabd6751c`，提取码 `p4ng`，label「游戏本体」
- 原 Switch520 原文页降为备用，label 由「获取游戏本体」改为「原文页」
- 坑：build 偶尔报 `Duplicate id "gta6" found`。内容目录确认只有一份文件，`rm -rf .astro` 也不一定消掉。已核对产物：首页只有 1 张卡片（`card-title` 计数 1）、sitemap 只有 1 条 gta6，说明只是加载阶段的告警，输出已按 id 去重，**不影响结果，可以忽略**

### 2026-12-03 — 页脚只留版权行

- `Footer.astro`：版权行改为 `© {year} {SITE.name}`，当 `SITE.footer.copyright` 为空时不再渲染「 · xxx」后缀
- `site.ts`：`footer.copyright` 置空；`description` 改为「把散落各处的好游戏整理到一起，挑一款就能开玩。」
- 原因：页脚不再挂定位说明，只保留版权。以后想加回后缀，填 `footer.copyright` 即可，模板不用动

### 2026-12-03 — 站名改「哇噻库」，首页副标题重写

- `site.ts`：`name` 由「哇噻游戏库」改为「哇噻库」，影响顶栏、页脚、`<title>`、`og:site_name`
- `hero.text` 换成「逛一圈，挑一款，今晚就不缺游戏玩了。」，首页不再罗列「PC 游戏、社区移植、模组与工具」这类清单式表述
- `description` 改为「哇噻库是一个游戏资源索引站，整理游戏的获取方式与相关信息，不托管任何文件。」（只进 meta，页面不可见）
- `about.astro` / `404.astro`：原先硬编码的站名改为读 `SITE.name`，以后改名不会再漏改
- 已确认 `src/` 与 `dist/` 中均无「哇噻游戏库」残留

### 2026-12-03 — 首页与关于页文案去掉「免费开源」

- `src/config/site.ts`：`tagline` 改「PC 游戏资源索引」；`description` 与 `hero.text` 统一为「PC 游戏、社区移植、模组与工具，只做索引，不托管任何文件」；`hero.title` 改「好游戏，」（`accent` 仍为「装了就能玩」）；`footer.copyright` 改「只做资源索引，不托管任何游戏文件」
- `src/pages/about.astro`：第一段去掉「免费、开源、可自由分发」；收录原则第 1 条原为「只收录官方渠道可免费获取的内容，不做破解、不做搬运」，与站内 GTA6 移植包**直接矛盾**，改为「只做信息整理，不托管、不转存、不二次打包任何文件」；第 2 条的下载链接说明改为「原始发布页或作者指定的渠道」
- 原因：站点定位和实际内容脱节。原来的「免费、开源、所有资源均为官方出处」在挂上商业游戏的社区移植包之后三条全部不成立
- 首页副标题刻意压到一行（34 字），断成两行时最后一行只剩半句，观感很差
- ⚠️ 遗留：about 页「标注每一项的授权协议」一条对移植类条目并不适用（这类资源没有可标注的授权协议），后续可能要改成「标注来源与授权情况」

### 2026-12-03 — GTA6 换成 PC 移植整合版内容

- 重写 `src/content/games/gta6.md`：标题改「侠盗猎车手6 完整版」，内容换成 PC 移植整合包形态——12.3 更新说明、GAME／PLAY 目录说明、Foxhound 与 Mandy 两个社区重编译项目对比、三步启动流程、游戏简介、游戏截图
- `downloads` 新增一条指向 Switch520 原文页（`name` 写法，不走网盘表），因为真正的网盘链接在原文页里
- frontmatter 同步调整：`platforms: ['Windows']`、`license: '社区移植（非官方）'`、`version: 'v0.2.1'`、`badge: 'PC 移植'`、`cover: '/gta6/00-cover.jpg'`；`size` 留空（原文没给体积，不要沿用旧的主机版 212 GB）
- 新增 `public/gta6/`：`00-cover` `01-fps-test` `02~07-shot` 共 8 张图，正文用绝对路径 `/gta6/xxx.jpg` 引用
- `global.css`：新增 `.prose img` 规则（居中、圆角 10px、1px 边框、`max-height: 540px`）。此前正文图片只有全局 `max-width:100%`，多图页面会贴边堆叠
- 旧封面 `public/covers/gta6.jpg`（自建插画）**保留未删**，要回退封面只需把 `cover` 改回 `/covers/gta6.jpg`
- ⚠️ 新封面与截图均来自 Switch520 原文，属 Rockstar 官方 key art 与游戏画面，与下文 2026-12-02 那条「不要把官方美术塞进仓库」的约定**直接冲突**。仓库是公开的，有被 DMCA 投诉的风险，需要自行决定是否保留

### 2026-12-02 — GTA 6 封面

- 新增 `public/covers/gta6.jpg`（1536×930，约 395 KB）
- `gta6.md` 加 `cover: '/covers/gta6.jpg'`
- 封面是 AI 生成的原创霓虹迈阿密风格插画，**不是** Rockstar 官方美术。官方封面/key art 属 Rockstar 版权，不要下载后塞进仓库；要换图请用自己拍的、CC 授权的，或同样自建
- 图片放在 `public/covers/`，用绝对路径引用（`/covers/xxx.jpg`），不走 Astro 图片优化管线

### 2026-12-02 — 清空示例内容，新增 GTA 6

- 删除全部 10 个示例条目（`0ad` / `wesnoth` / `openttd` / `cdda` / `luanti` / `veloren` / `supertuxkart` / `powdertoy` / `godot` / `unciv`），需要找回用 `git checkout <删除前的提交> -- src/content/games/`
- 新增 `gta6.md`：以信息页形态呈现（发售信息、平台、PC 版状态），`downloads` 留空，网盘模板以注释形式写在 frontmatter 里
- `content.config.ts`：`tags` / `platforms` / `downloads` 改为 `nullish().transform(v => v ?? [])`。原因：YAML 里写 `downloads:` 后面全是注释时会被解析成 `null`，旧写法 `.default([])` 只兜底 `undefined`，会导致构建失败
- ⚠️ 内容方向变了：当前首页文案（`SITE.hero`）仍是「免费、开源」，与 GTA 6 这种商业付费游戏不匹配，需要时改 `src/config/site.ts`

### 2026-12-02 — 维护页支持删除与下架

- `src/content.config.ts`：新增 `draft` 字段（默认 false）
- `index.astro` / `game/[slug].astro`：过滤 `draft: true` 的条目，不生成页面、不进首页
- `manage.astro`：新增「删除」链接（跳 GitHub `/{owner}/{repo}/delete/{branch}/{path}`）、下架条目置灰加标签、统计卡增加「已下架」
- 说明：静态站无法真正「删除」，删除 = 在仓库删掉 .md 并触发一次构建。维护页只提供跳转入口

### 2026-12-02 — 给维护页加账号密码

- 新增 `functions/manage/_middleware.js`：`/manage` 及其子路径的 HTTP Basic Auth
- 凭据走环境变量 `MANAGE_USER` / `MANAGE_PASS`，未配置时 fail-closed 返回 503
- `.gitignore` 增加 `.dev.vars`
- 作用域刻意限制在子目录，避免根级中间件把每次页面访问都算成一次函数调用

### 2026-12-02 — 加评论、维护面板、本文档

- 新增 `src/components/Comments.astro`：Giscus 客户端注入 + 深浅色联动。挂在 `game/[slug].astro` 底部
- 新增 `src/pages/manage.astro`：内容维护面板，按「完整度 7 项」排序，每行给 GitHub 编辑直链。`noindex`，已从 sitemap 过滤
- 新增 `AGENTS.md`：本文件
- `src/config/site.ts`：新增 `repo` 和 `comments` 两段配置；页脚加「内容维护」入口
- `src/layouts/Base.astro`：新增 `noindex` prop
- `src/styles/global.css`：补 `--status-*` 语义色（深浅两套），维护页用到
- `astro.config.mjs`：sitemap 过滤 `/manage/`
- 仓库由私有转为**公开**（Giscus 硬性要求），同时开启 Discussions

### 2026-12-02 — 首次上线

- 从零搭 Astro 静态站：首页（搜索 + 标签筛选）、详情页、关于、404
- 建 `src/config/site.ts` 与 `src/config/netdisks.ts` 两层配置
- `downloads` 支持网盘 key + 提取码一键复制
- 接入 GitHub（`YinWaSai/wasai-games`）与 Cloudflare Pages，绑定 `wasai.dpdns.org`
- 加 `.nvmrc` 锁 Node 22
