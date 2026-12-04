# 本地批量导入试点

本站仍为纯静态 Astro。采集、账号授权、转存与分享仅在本机执行，不添加 Pages Function。

当前 `pilot-10.json` 固定为 10 款人工整理的试点内容。`id` 对应来源文章，`slug` 稳定不随版本改变；`bodyMarkdown` 是整理后的正文，不直接使用采集 HTML。

## 使用

```powershell
npm run import -- collect
npm run import -- prepare
npm run import -- transfer
npm run import -- status
npm run import -- publish
npm run test:import
npm run build
```

`collect` 提取公开详情及下载中转页，缓存至 `.local/imports/pilot-10/`。`prepare` 准备压缩图片和下架草稿，仍只写本地暂存区。人工检查 `.local/imports/pilot-10/contact-sheet.jpg`、原创文案、游戏/版本与实际分享文件是否匹配后再发布。

`transfer` 依次核对来源分享、转存、仅分享本次转存生成的文件、核对自己分享的名称与大小。使用夸克官网提供的 quarkclouddrive Skill，先按照该 Skill 的安装和授权说明配置。默认入口为用户目录下 `.codex/skills/quarkclouddrive/scripts/quark-drive.cjs`，也可通过 `QUARK_CLI_PATH` 指定官方入口。每次开始账号操作前，按 Skill 的要求完成安装自检。

会话参数保存在本地 `.local/imports/quark-session.json`，格式为 `{ "sessionId": "Unix秒时间戳-6位随机字母数字", "sessionInput": "本次用户原始指令" }`。此文件只存会话信息，账号授权由官方工具管理。绝不复制账号凭据到本站源码、公开文件、Markdown 或 GitHub。

`publish` 只接受已转存、已生成独立分享并验证通过的条目，生成 `src/content/games/<slug>.md` 及 `public/<slug>/` 图片。它不会推送 Git，也不会替你触发线上部署；每批仍须更新 `AGENTS.md` 变更记录并通过构建。

## 恢复与边界

- 状态与请求缓存均在 Git 忽略的 `.local/`。保留 `state.json` 可避免重复转存和重复分享；不要随意删除状态后重跑。
- 云端写操作前先落盘 `pending` 标志，成功后记录结果；中断、超时或结果不明时停止。需要先在夸克核对实际结果，再补录返回的本次转存文件及分享信息；不要盲目清除 `pending` 后重试。
- `saveas` 只使用官方结果中的本次目标文件列表，绝不拿来源文件 ID 或保存父目录来分享。
- 不会覆盖已经手工修改的文件，也不修改已有 14 款条目；首次遇同名文件会停止。不要用导入覆盖方式恢复用户已下架内容。
- 新旧下载候选同时存在时保留证据，默认选择新版明确卡片；验证失败后停止，需核对候选及版本后再继续。
- 源站文件编号、网盘提取码、解压密码分别保存，不能混用。没有依据的字段留空。
- 公开页面遇登录、付费、验证码或验证页即停止，不绕过限制。普通请求限速并缓存，最多短重试一次。
- 图片只用正文内确认的资源；默认准备 1 张封面和最多 3 张截图，不下载游戏本体或执行归档中的程序。
- 这是固定十款试点，不是整站自动发布器。扩展前需增加清单发现、人工覆盖映射、分页搜索与容量计划。
