import { getTraffic, jsonResponse, periodFor, TIMEZONE } from '../../_lib/analytics.js';
import { getComments } from '../../_lib/comments.js';

/** Every request is authenticated by functions/manage/_middleware.js before this handler. */
export async function onRequest({ request, env }) {
  if (request.method !== 'GET') {
    const response = jsonResponse({ error: 'method-not-allowed' }, 405);
    response.headers.set('Allow', 'GET');
    return response;
  }
  const daysText = new URL(request.url).searchParams.get('days') || '7';
  if (!['1', '7', '30', '90'].includes(daysText)) return jsonResponse({ error: 'invalid-period' }, 400);
  if (!env.ANALYTICS_DB) return jsonResponse({ error: 'analytics-not-configured', message: '统计服务尚未连接，请稍后重试。' }, 503);
  const period = periodFor(Number(daysText));
  try {
    const [result, comments] = await Promise.all([getTraffic(env.ANALYTICS_DB, period), getComments(env)]);
    return jsonResponse({ generatedAt: new Date().toISOString(), timezone: TIMEZONE, period, ...result, comments });
  } catch {
    return jsonResponse({ error: 'analytics-unavailable', message: '暂时无法读取统计，请稍后重试。' }, 503);
  }
}
