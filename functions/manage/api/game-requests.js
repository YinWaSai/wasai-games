import { jsonResponse } from '../../_lib/analytics.js';
import { ensureGameRequestsSchema, listGameRequests, readRequestBody, RequestValidationError, updateGameRequest, validateRequestList, validateRequestUpdate } from '../../_lib/game-requests.js';

/** Credentials and no-store headers are enforced by /manage/_middleware.js. */
export async function onRequest({ request, env }) {
  if (request.method !== 'GET' && request.method !== 'PATCH') {
    const response = jsonResponse({ error: 'method-not-allowed', message: '不支持该请求方式。' }, 405);
    response.headers.set('Allow', 'GET, PATCH');
    return response;
  }
  if (request.method === 'PATCH') {
    if (request.headers.get('Origin') !== new URL(request.url).origin) {
      return jsonResponse({ error: 'origin-not-allowed', message: '请从本站后台操作。' }, 403);
    }
    if ((request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase() !== 'application/json') {
      return jsonResponse({ error: 'unsupported-content-type', message: '请求格式不正确，请刷新后重试。' }, 415);
    }
  }
  let input;
  try {
    input = request.method === 'GET' ? validateRequestList(new URL(request.url)) : validateRequestUpdate(await readRequestBody(request));
  } catch (error) {
    return jsonResponse({ error: error instanceof RangeError ? 'body-too-large' : 'invalid-request',
      message: error instanceof RequestValidationError ? error.message : '请求内容无效，请刷新后重试。' }, error instanceof RangeError ? 413 : 400);
  }
  if (!env.ANALYTICS_DB) return jsonResponse({ error: 'requests-not-configured', message: '求游戏服务尚未连接，请稍后重试。' }, 503);
  try {
    await ensureGameRequestsSchema(env.ANALYTICS_DB);
    if (request.method === 'GET') return jsonResponse(await listGameRequests(env.ANALYTICS_DB, input));
    const item = await updateGameRequest(env.ANALYTICS_DB, input);
    return item ? jsonResponse({ item }) : jsonResponse({ error: 'request-not-found', message: '该需求不存在，请刷新列表。' }, 404);
  } catch {
    return jsonResponse({ error: 'requests-unavailable', message: '暂时无法读取或更新需求，请稍后重试。' }, 503);
  }
}
