/**
 * /manage 访问控制 —— HTTP Basic Auth
 *
 * 放在 functions/manage/ 下，只对 /manage 及其子路径生效，
 * 不会影响普通页面的请求（普通页面仍然由静态资源直接返回，不消耗函数额度）。
 *
 * 凭据来自 Cloudflare Pages 的环境变量：
 *   MANAGE_USER   用户名
 *   MANAGE_PASS   密码
 *
 * 安全策略：凭据没配置时**拒绝访问**（fail closed），不会退化成公开可读。
 */

const REALM = 'WaSai Admin';

function unauthorized() {
  return new Response('需要登录才能访问站长后台。', {
    status: 401,
    headers: {
      'WWW-Authenticate': `Basic realm="${REALM}", charset="UTF-8"`,
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

function notConfigured() {
  return new Response(
    '站长后台尚未配置访问凭据。\n\n请在 Cloudflare Pages → 项目 → 设置 → 变量和机密 中，' +
      '新增 MANAGE_USER 和 MANAGE_PASS 两个变量（Production 环境），然后重新部署。',
    {
      status: 503,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    }
  );
}

/** 解析 Authorization: Basic xxx，按 UTF-8 解码 */
function parseBasic(header) {
  if (!header || !header.toLowerCase().startsWith('basic ')) return null;
  const encoded = header.slice(6).trim();
  let binary;
  try {
    binary = atob(encoded);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  const text = new TextDecoder().decode(bytes);
  const sep = text.indexOf(':');
  if (sep < 0) return null;
  return { user: text.slice(0, sep), pass: text.slice(sep + 1) };
}

/** 常数时间比较，避免通过响应时间猜密码 */
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function onRequest(context) {
  const { request, env, next } = context;
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname).replace(/\/{2,}/g, '/');
  } catch {
    return new Response('Invalid path', { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }

  if (pathname !== '/manage' && !pathname.startsWith('/manage/')) {
    return next();
  }

  const expectedUser = env.MANAGE_USER;
  const expectedPass = env.MANAGE_PASS;

  if (!expectedUser || !expectedPass) {
    return notConfigured();
  }

  const creds = parseBasic(request.headers.get('Authorization'));
  if (!creds || !safeEqual(creds.user, expectedUser) || !safeEqual(creds.pass, expectedPass)) {
    return unauthorized();
  }

  const response = await next();
  const out = new Response(response.body, response);
  out.headers.set('Cache-Control', 'no-store');
  out.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return out;
}
