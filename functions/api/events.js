import { isBot, jsonResponse, readEventBody, recordEvent, validateEvent } from '../_lib/analytics.js';

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') {
    const response = jsonResponse({ error: 'method-not-allowed' }, 405);
    response.headers.set('Allow', 'POST');
    return response;
  }
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    return jsonResponse({ error: 'origin-not-allowed' }, 403);
  }
  const contentType = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json' && contentType !== 'text/plain') {
    return jsonResponse({ error: 'unsupported-content-type' }, 415);
  }
  if (isBot(request)) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  if (!env.ANALYTICS_DB || !env.MANAGE_PASS) return jsonResponse({ error: 'analytics-not-configured' }, 503);
  let event;
  try {
    event = validateEvent(await readEventBody(request));
  } catch (error) {
    return jsonResponse({ error: error instanceof RangeError ? 'body-too-large' : 'invalid-event' }, error instanceof RangeError ? 413 : 400);
  }
  if (!event) return jsonResponse({ error: 'invalid-event' }, 400);
  if (env.ANALYTICS_RATE_LIMITER) {
    const clientIp = request.headers.get('CF-Connecting-IP');
    if (clientIp) {
      try {
        const { success } = await env.ANALYTICS_RATE_LIMITER.limit({ key: clientIp });
        if (!success) return jsonResponse({ error: 'rate-limited' }, 429);
      } catch {
        return jsonResponse({ error: 'analytics-unavailable' }, 503);
      }
    }
  }
  try {
    await recordEvent(env.ANALYTICS_DB, event, env.MANAGE_PASS);
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return jsonResponse({ error: 'analytics-unavailable' }, 503);
  }
}
