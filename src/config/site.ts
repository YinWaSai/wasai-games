import { ANALYTICS } from './analytics.js';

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
    title: '好游戏，',
    accent: '装了就能玩',
    text: 'PC 游戏、社区移植与实用工具，挑一款喜欢的，直达获取方式。',
    action: '逛逛游戏库',
  },

  /** 顶部导航 */
  nav: [
    { href: '/', label: '首页' },
    { href: '/#all', label: '全部资源' },
    { href: '/about/', label: '关于' },
  ],

  /** 首页区块标题 */
  sections: {
    featured: '精选推荐',
    featuredNote: '编辑挑了这几个',
    all: '全部资源',
  },

  /** 页脚 */
  footer: {
    /** 版权行后缀，留空则只显示「© 年份 站名」 */
    copyright: '',
    links: [
      { href: '/about/', label: '关于本站' },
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
