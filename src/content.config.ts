import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

/**
 * 一个下载渠道的写法（三种都支持）：
 *
 *   # 1. 用配置好的网盘（推荐）
 *   downloads:
 *     - disk: baidu          # src/config/netdisks.ts 里的 key
 *       url: 'https://pan.baidu.com/s/xxxx'
 *       code: 'abcd'         # 提取码，会渲染成可点击复制的按钮
 *       label: '游戏本体'     # 按钮主文案，不填就用网盘名
 *       size: '2.3 GB'
 *
 *   # 2. 直接写渠道名，不走网盘表
 *   downloads:
 *     - name: '官网直链'
 *       url: 'https://example.com/download'
 */
const downloadSchema = z.object({
  disk: z.string().optional(),
  name: z.string().optional(),
  url: z.string().url(),
  code: z.string().optional(),
  label: z.string().optional(),
  size: z.string().optional(),
});

const games = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/games' }),
  schema: z.object({
    title: z.string(),
    summary: z.string(),
    tags: z.array(z.string()).nullish().transform((v) => v ?? []),
    platforms: z.array(z.string()).nullish().transform((v) => v ?? []),
    license: z.string().default(''),
    size: z.string().default(''),
    version: z.string().default(''),
    updated: z.coerce.date().optional(),
    featured: z.boolean().default(false),
    /** 下架：文件保留但不生成页面、不进首页、不进 sitemap */
    draft: z.boolean().default(false),
    /** 自定义封面图地址，留空则用标题哈希生成的渐变色块 */
    cover: z.string().optional(),
    /** 卡片上显示的额外角标，比如「已汉化」「免安装」 */
    badge: z.string().optional(),
    /** 整包共用的解压密码，填写后会在「获取方式」下方渲染成点击复制的按钮 */
    unzipPassword: z.string().optional(),
    downloads: z
      .array(downloadSchema)
      .nullish()
      .transform((v) => v ?? []),
  }),
});

export const collections = { games };
