# 本地批量导入

本站仍为纯静态 Astro。采集、账号授权、转存与分享仅在本机执行，不添加 Pages Function。

默认仍使用已完成的 `pilot-10.json` 十款试点。新批次通过 `--manifest` 指定仓库内的 JSON 清单，通过 `--batch` 指定独立的本地任务目录。`id` 对应来源文章，`slug` 稳定不随版本改变；`bodyMarkdown` 是整理后的正文，不直接使用采集 HTML。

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

上面的命令继续操作原十款试点。新批次的每个阶段都带上同一对参数，例如：

```powershell
npm run import -- collect --manifest scripts/import/hot-20.json --batch hot-20
npm run import -- prepare --manifest scripts/import/hot-20.json --batch hot-20
npm run import -- status --manifest scripts/import/hot-20.json --batch hot-20
npm run import -- transfer --manifest scripts/import/hot-20.json --batch hot-20
npm run import -- publish --manifest scripts/import/hot-20.json --batch hot-20
```

清单须是非空数组，条目至少包含唯一的 `id`、唯一的英文 `slug` 和 `title`；正文准备仍按原清单填写 `summary`、`tags`、`platforms`、`bodyMarkdown`，需要指定图片时填写 `imageIndexes`。批次名只用小写字母、数字与短横线，例如 `hot-20`。自定义清单必须配独立的 `--batch`，不能占用原 `pilot-10` 的状态目录。

`collect` 提取公开详情及下载中转页。所有缓存、草稿、图片、状态、锁和账号操作日志均在 `.local/imports/<batch>/`；默认仍为 `.local/imports/pilot-10/`。`prepare` 准备压缩图片和下架草稿，仍只写本地暂存区。人工检查该批次的图片、原创文案、游戏/版本与实际分享文件是否匹配后再发布。

`transfer` 依次核对来源分享、转存、仅分享本次转存生成的文件、核对自己分享的名称与大小。使用夸克官网提供的 quarkclouddrive Skill，先按照该 Skill 的安装和授权说明配置。默认入口为用户目录下 `.codex/skills/quarkclouddrive/scripts/quark-drive.cjs`，也可通过 `QUARK_CLI_PATH` 指定官方入口。每次开始账号操作前，按 Skill 的要求完成安装自检。

新批次的会话参数保存在 `.local/imports/<batch>/quark-session.json`；原十款试点兼容原路径 `.local/imports/quark-session.json`。格式为 `{ "sessionId": "Unix秒时间戳-6位随机字母数字", "sessionInput": "本次用户原始指令" }`。此文件只存会话信息，账号授权由官方工具管理。绝不复制账号凭据到本站源码、公开文件、Markdown 或 GitHub。

`publish` 只接受已转存、已生成独立分享并验证通过的条目，生成 `src/content/games/<slug>.md` 及 `public/<slug>/` 图片。它不会推送 Git，也不会替你触发线上部署；每批仍须更新 `AGENTS.md` 变更记录并通过构建。

## 恢复与边界

- 状态与请求缓存均在 Git 忽略的 `.local/`。保留 `state.json` 可避免重复转存和重复分享；不要随意删除状态后重跑。
- 云端写操作前先落盘 `pending` 标志，成功后记录结果；中断、超时或结果不明时停止。需要先在夸克核对实际结果，再补录返回的本次转存文件及分享信息；不要盲目清除 `pending` 后重试。
- `saveas` 只使用官方结果中的本次目标文件列表，绝不拿来源文件 ID 或保存父目录来分享。
- 每个批次绑定清单路径及其 `id`/`slug` 映射，不能复用旧批次目录切换游戏。正文等编辑字段可修订后重新准备，但更换来源文章或目标 slug 必须新建经过核对的批次。
- 采集、准备、转存或发布之前，先检查整批目标：没有本批次发布记录的同名条目或图片目录会阻断；已发布条目被手工修改或删除也会阻断。不会覆盖已有条目，不要用导入覆盖方式恢复用户已下架内容。
- 新旧下载候选同时存在时保留证据，默认选择新版明确卡片；验证失败后停止，需核对候选及版本后再继续。
- 源站文件编号、网盘提取码、解压密码分别保存，不能混用。没有依据的字段留空。
- 公开页面遇登录、付费、验证码或验证页即停止，不绕过限制。普通请求限速并缓存，最多短重试一次。
- 图片只用正文内确认的资源；默认准备 1 张封面和最多 3 张截图，不下载游戏本体或执行归档中的程序。
- 只处理本次人工确认的清单，不会把全站发现结果直接转存或发布。新增批次仍需先核对游戏、版本、图片和正文，并评估账号容量。
