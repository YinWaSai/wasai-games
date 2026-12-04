/** Non-secret settings shared by the static site and its small statistics service. */
export const ANALYTICS = {
  timezone: 'Asia/Shanghai',
  maxEventBytes: 2048,
  endpoint: '/api/events',
  storageKey: 'wasai-anonymous-visitor',
  additionalProductionHosts: ['wasai-games.pages.dev'],
  github: {
    owner: 'YinWaSai',
    name: 'wasai-games',
    categoryId: 'DIC_kwDOWD65E84DMeVx',
  },
};
