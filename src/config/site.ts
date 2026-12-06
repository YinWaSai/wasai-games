import { ANALYTICS } from './analytics.js';

const BACK_TO_LIBRARY = '返回游戏库';

/**
 * 站点全局配置
 * 改这里就能改全站文案、导航、主题，不用动组件代码。
 */
export const SITE = {
  /** 站点地址，必须和最终域名一致，影响 canonical / sitemap / og 标签 */
  url: 'https://wasai.dpdns.org',

  /** 站名 */
  name: '哇噻游戏库',
  /** 首页 title 用的一句话定位 */
  tagline: '发现下一款想玩的游戏',
  /** 顶栏缩写 */
  shortName: 'wasai.games',
  /** 顶栏 logo 字母 */
  brandLetter: 'W',
  lang: 'zh-CN',

  /** 默认描述，页面没单独指定时使用 */
  description: 'PC 游戏、社区移植与实用工具的资源索引，挑一款喜欢的，直达获取方式。',

  /** 作者名，用于 about 页与结构化数据 */
  author: '哇噻',
  /** 联系邮箱，留空则不显示 */
  email: 'yif12138@gmail.com',

  /** 游戏详情与求游戏页面共用的返回入口文案 */
  backToLibrary: BACK_TO_LIBRARY,

  /** 求游戏：入口、表单与回复承诺集中维护 */
  gameRequests: {
    href: '/request/',
    label: '求游戏',
    prompt: '没找到想玩的游戏？',
    promptText: '告诉我们你的心愿，提交后 2 小时内回复。',
    title: '下一款想玩的，交给我们找',
    description: '填下游戏名称和联系方式，我们会在提交后 2 小时内与你联系。',
    promise: '提交后 2 小时内回复',
    promiseNote: '回复会告知查找进展或获取建议。',
    privacy: '联系方式仅供站长回复本次请求，不会公开展示。后台刷新请求列表时，会清理已回复超过 90 天的记录；待回复请求保留至处理完成。请确保账号可被搜索、邮箱能正常收信。',
    gameLabel: '想玩的游戏',
    gamePlaceholder: '填写游戏中文名或英文名',
    gameHint: '尽量填写完整名称，有版本或平台要求可写在补充说明里。',
    contactTypeLabel: '联系方式',
    contactLabel: '联系账号',
    contactHints: {
      qq: { placeholder: '填写你的 QQ 号', hint: '5–12 位 QQ 号，请允许通过 QQ 号查找你。', invalid: '请填写有效的 QQ 号（5–12 位数字）。' },
      wechat: { placeholder: '填写你的微信号', hint: '填写微信号，非微信昵称；请开启通过微信号找到你。', invalid: '请填写有效的微信号（6–20 位，以字母开头，可含数字、下划线或短横线）。' },
      email: { placeholder: 'you@example.com', hint: '请填写常用邮箱，并留意收件箱及垃圾邮件。', invalid: '请填写有效的邮箱地址。' },
    },
    notesLabel: '补充说明',
    optional: '选填',
    notesPlaceholder: '例如：想要的版本、游玩平台、语言或其他要求',
    submit: '提交心愿',
    submitting: '正在提交…',
    successTitle: '心愿已收到',
    successText: '我们会通过你留下的联系方式，在以下时间前回复，请留意消息。',
    deadlineLabel: '回复截止 · 北京时间',
    receiptLabel: '请求编号',
    another: '再求一款游戏',
    back: BACK_TO_LIBRARY,
    noScript: '提交表单需要启用 JavaScript，也可以通过页脚邮箱联系站长。',
    networkError: '暂时无法确认提交结果，请保留当前填写内容，稍后点击重试。',
    unavailable: '暂时无法提交，请稍后重试，或通过页脚邮箱联系站长。',
    invalidGame: '请填写想玩的游戏名称。',
  },

  /** QQ 交流群：首页与页脚共用入口，群信息和文案统一在这里维护 */
  community: {
    enabled: true,
    label: '加入交流群',
    title: '加入 QQ 交流群',
    description: '聊游戏、交流游玩心得，也欢迎反馈失效链接。',
    name: '哇噻游戏库',
    groupNumber: '1136710393',
    url: 'https://qm.qq.com/q/i5XdzqcpRC',
    qrImage: '/community/qq-group.jpg',
    qrAlt: '哇噻游戏库 QQ 群二维码，群号 1136710393',
    scanHint: '使用手机 QQ 扫码，或点击下方按钮加入',
    numberLabel: 'QQ群号',
    copyLabel: '复制群号',
    copiedLabel: '群号已复制',
    copyError: '复制失败，请长按或选中群号手动复制',
    joinLabel: '立即加入 QQ 群',
    closeLabel: '关闭弹窗',
  },

  /** GitHub 仓库，维护页的「编辑」「新建」按钮靠它拼链接 */
  repo: {
    owner: ANALYTICS.github.owner,
    name: ANALYTICS.github.name,
    branch: 'main',
  },

  /** 评论：giscus，评论存在 GitHub Discussions 里 */
  comments: {
    enabled: true,
    /** 仓库的 node_id，换仓库时用 gh api repos/OWNER/REPO --jq .node_id 获取 */
    repoId: 'R_kgDOWD65Ew',
    /** 讨论分类名与分类 node_id */
    category: 'Announcements',
    categoryId: ANALYTICS.github.categoryId,
    /** 讨论与页面的对应方式：pathname | url | title | og:title */
    mapping: 'pathname' as 'pathname' | 'url' | 'title' | 'og:title',
    /** 是否开启表情回应 */
    reactions: true,
    /** 评论框位置：top | bottom */
    inputPosition: 'top' as 'top' | 'bottom',
  },

  /** 首页大标题 */
  hero: {
    title: '愿热爱',
    accent: '不被辜负',
    text: '游戏资源，永久免费。让热爱尽兴，让快乐延续。',
    action: '逛逛游戏库',
  },

  /** 顶部导航 */
  nav: [
    { href: '/', label: '首页' },
    { href: '/#all', label: '游戏库' },
    { href: '/request/', label: '求游戏' },
    { href: '/about/', label: '关于' },
  ],

  /** 首页检索区：常用标签数量与展开文案 */
  library: {
    searchLabel: '搜索游戏',
    searchPlaceholder: '搜索游戏名、标签…',
    tagsLabel: '按游戏标签筛选',
    previewTagCount: 8,
    expandTags: '全部标签',
    collapseTags: '收起标签',
  },

  /** 首页区块标题 */
  sections: {
    featured: '精选推荐',
    featuredNote: '编辑挑了这几个',
    all: '游戏库',
  },

  /** 页脚 */
  footer: {
    /** 版权行后缀，留空则只显示「© 年份 站名」 */
    copyright: '',
    links: [
      { href: '/about/', label: '关于本站' },
      { href: '/request/', label: '求游戏' },
      { href: '/manage/', label: '站长后台' },
    ],
  },

  /** 主题：auto 跟随系统，dark 强制深色，light 强制浅色 */
  theme: {
    default: 'auto' as 'auto' | 'dark' | 'light',
  },

  /** 首页每张卡片最多显示几个标签 */
  tagsPerCard: 3,
};

export type SiteConfig = typeof SITE;
