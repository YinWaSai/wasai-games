import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { SITE } from './src/config/site';
import rehypeLazyImages from './scripts/rehype-lazy-images.mjs';

export default defineConfig({
  site: SITE.url,
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/manage/'),
    }),
  ],
  build: {
    format: 'directory',
  },
  markdown: {
    rehypePlugins: [rehypeLazyImages],
  },
});
