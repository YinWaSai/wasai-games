# 哇噻游戏库

> **好游戏，装了就能玩。**
>
> 少一点翻找，多一点开玩。哇噻游戏库是一个个人维护的中文游戏资源索引，把散落各处的 PC 游戏、社区移植与实用工具，整理成一份更容易找到、看懂和使用的清单。

<p align="center">
  <a href="https://wasai.dpdns.org">访问正式站点</a> ·
  <a href="https://wasai-games.pages.dev">Pages 镜像</a> ·
  <a href="https://github.com/YinWaSai/wasai-games/issues">提交建议</a>
</p>

## 这里有什么

- **100+ 个游戏与工具条目**：从热门大作到社区移植、独立作品，持续整理更新。
- **搜索和标签筛选**：按游戏名、类型或平台快速缩小范围，找到今晚想玩的那一款。
- **一页看懂关键信息**：平台、版本、容量、运行说明、内容特色和截图集中展示。
- **多种获取方式**：网盘分享或官方直链统一收纳，提取码支持点击复制。
- **清爽的浏览体验**：支持深色 / 浅色主题、移动端浏览和 GitHub Discussions 评论。
- **想玩什么，直接提**：求游戏表单必填联系方式，提交后 2 小时内回复；请求只供站长在受保护后台处理。

## 为什么做这个站

很多好游戏并不难找，难的是找到一份**信息完整、入口清楚、愿意持续维护**的清单。

哇噻游戏库希望把“这是什么、适合谁、需要什么配置、从哪里开始”放在同一个页面里。你可以先从首页推荐封面发现游戏，也可以直接搜索和筛选游戏库；看到感兴趣的条目后，再决定是否打开获取链接。

## 内容原则

本站只做信息整理和资源索引：

1. **不托管游戏文件**，页面展示的是网盘分享或官方渠道入口。
2. 尽量标注平台、版本、容量和运行提示，具体使用范围以相应软件的授权协议为准。
3. 链接失效、内容变化或不再适合收录时，会尽快更新或下架。
4. 如果发现链接失效、信息错误或有下架请求，欢迎通过站点邮箱联系：<yif12138@gmail.com>。

## 本地运行

需要 Node.js 22（版本见 `.nvmrc`）：

```bash
npm install
npm run dev       # http://localhost:4321
npm run audit:content  # 查看超过 90 天未复核的上架条目
```

提交改动前可运行 `npm test` 执行回归测试，再运行 `npm run build` 检查生产构建。

生产构建：

```bash
npm run build
npm run preview
```

## 添加一个条目

每个游戏对应 `src/content/games/` 下的一个 Markdown 文件，文件名就是页面 slug。可以直接复制已有条目，也可以运行：

```bash
npm run new
```

条目支持标题、简介、标签、平台、版本、封面、正文、下载链接和提取码等字段。站点使用 Zod schema 校验 frontmatter，构建时就能发现格式问题。

## 项目结构

```text
src/
├── config/          站点、热门顺序、网盘配置
├── content/games/   Markdown 游戏条目
├── components/      顶栏、页脚、卡片、评论
├── pages/           首页、详情页、关于页、站长后台
└── styles/          全站 CSS 与深浅色主题
functions/           Cloudflare Pages Functions（统计与后台）
public/              favicon、封面与正文图片
```

## 技术栈

- [Astro 5](https://astro.build/)：构建静态页面
- Markdown + Zod：维护内容与校验字段
- 原生 CSS：无 Tailwind，支持深浅色主题
- Cloudflare Pages：托管静态站点
- Cloudflare Pages Functions + D1：用于匿名统计、求游戏提交和受保护的站长后台，游戏内容页面仍静态生成
- Giscus：基于 GitHub Discussions 的评论

## 部署

推送到 `main` 后由 Cloudflare Pages 自动构建，构建命令为 `npm run build`，输出目录为 `dist`。

可选地，在 Cloudflare Pages 的 Functions bindings 中为 `/api/events` 添加 Rate Limiting binding，名称设为 `ANALYTICS_RATE_LIMITER`。可从每个 IP 每分钟 120 次开始观察和调整。函数使用 Cloudflare 提供的客户端地址限流，不会把 IP 写入 D1；生产与 Preview 环境都需添加 binding。未添加时，统计仍按现有逻辑运行。

如果你喜欢这个项目，欢迎访问网站、提交条目建议，或者在 GitHub 点一个 ⭐。

