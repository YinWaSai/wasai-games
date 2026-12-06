/** Shared non-secret limits and routes for visitor game requests. */
export const REQUESTS = {
  endpoint: '/api/game-requests',
  adminEndpoint: '/manage/api/game-requests',
  maxBytes: 8192,
  replyHours: 2,
  repliedRetentionDays: 90,
  pageSize: 20,
  hourlyLimit: 3,
  maxGameLength: 120,
  maxNotesLength: 1000,
  contactTypes: [
    { value: 'qq', label: 'QQ' },
    { value: 'wechat', label: '微信' },
    { value: 'email', label: '邮箱' },
  ],
};
