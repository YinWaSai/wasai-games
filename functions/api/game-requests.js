import { jsonResponse } from '../_lib/analytics.js';
import { createGameRequest, ensureGameRequestsSchema, readRequestBody, RequestValidationError, validateGameRequest } from '../_lib/game-requests.js';

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') {
    const response = jsonResponse({ error: 'method-not-allowed', message: '请通过求游戏表单提交。' }, 405);
    response.headers.set('Allow', 'POST');
    return response;
  }
  if (request.headers.get('Origin') !== new URL(request.url).origin) {
    return jsonResponse({ error: 'origin-not-allowed', message: '请从本站页面提交。' }, 403);
  }
  if ((request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() !== 'application/json') {
    return jsonResponse({ error: 'unsupported-content-type', message: '提交格式不正确，请刷新页面后重试。' }, 415);
  }
  let input;
  try {
    input = validateGameRequest(await readRequestBody(request));
  } catch (error) {
    if (error instanceof RangeError) return jsonResponse({ error: 'body-too-large', message: '提交内容过长，请精简后重试。' }, 413);
    return jsonResponse({ error: 'invalid-request', message: error instanceof RequestValidationError ? error.message : '提交内容格式不正确，请重新填写。',
      ...(error instanceof RequestValidationError && error.field ? { field: error.field } : {}) }, 400);
  }
  if (!env.ANALYTICS_DB || !env.MANAGE_PASS) {
    return jsonResponse({ error: 'requests-not-configured', message: '求游戏服务暂不可用，请稍后重试。' }, 503);
  }
  try {
    await ensureGameRequestsSchema(env.ANALYTICS_DB);
    const result = await createGameRequest(env.ANALYTICS_DB, input, request, env.MANAGE_PASS);
    const response = jsonResponse(result.body, result.status);
    if (result.status === 429) response.headers.set('Retry-After', '3600');
    return response;
  } catch {
    return jsonResponse({ error: 'requests-unavailable', message: '本次提交未能确认，请保留填写内容并稍后重试。' }, 503);
  }
}
