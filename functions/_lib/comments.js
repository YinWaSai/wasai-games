import { ANALYTICS } from '../../src/config/analytics.js';

const MAX_REQUESTS = 40;
const CONCURRENCY = 4;

function unavailable(error) {
  return { available: false, recent: [], error };
}

function recentComment(comment, discussion) {
  const title = String(discussion.title || '');
  const normalized = title.startsWith('/') ? title : `/${title}`;
  const path = /^\/game\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(normalized) ? normalized : '';
  // Consumers render this excerpt as text, never HTML.
  return {
    body: String(comment.body ?? '').replace(/\s+/g, ' ').trim().slice(0, 600),
    url: comment.html_url,
    author: comment.user?.login || '已删除的用户',
    createdAt: comment.created_at,
    title,
    path,
  };
}

/** Read public Giscus comments without storing or requesting a GitHub credential. */
export async function getComments(_env = {}, options = {}) {
  const config = { ...ANALYTICS.github, ...options };
  const base = `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.name)}`;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const key = new Request(`https://wasai-comments-cache.invalid/v2/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.name)}/${encodeURIComponent(config.categoryId)}`);
  try {
    if (cache) {
      const cached = await cache.match(key);
      if (cached) return await cached.json();
    }
  } catch {
    // A cache outage must not prevent a fresh public read.
  }

  const deadline = Date.now() + 20_000;
  let requests = 0;
  async function list(path) {
    const all = [];
    let page = 1;
    do {
      requests += 1;
      const remaining = deadline - Date.now();
      if (requests > MAX_REQUESTS || remaining < 100) throw new Error('limit');
      const url = `${base}${path}?per_page=100&page=${page}`;
      const response = await fetch(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'wasai-games-admin',
        },
        signal: AbortSignal.timeout(Math.min(8_000, remaining)),
      });
      if (!response.ok) throw new Error('github');
      const records = await response.json();
      if (!Array.isArray(records)) throw new Error('github');
      all.push(...records);
      const next = (response.headers.get('Link') || '').match(/<([^>]+)>;\s*rel="next"/);
      if (!next) break;
      // Follow only the next numeric page of this exact public collection.
      const nextUrl = new URL(next[1]);
      const expectedUrl = new URL(url);
      if (nextUrl.origin !== expectedUrl.origin || nextUrl.pathname !== expectedUrl.pathname ||
          Number(nextUrl.searchParams.get('page')) !== page + 1) throw new Error('github');
      page += 1;
    } while (true);
    return all;
  }

  try {
    const discussions = (await list('/discussions')).filter((item) => item.category?.node_id === config.categoryId);
    const discussionIds = new Set();
    const commentIds = new Set();
    let total = 0;
    let recent = [];
    for (const discussion of discussions) {
      if (!Number.isInteger(discussion.number) || discussionIds.has(discussion.id)) throw new Error('changed');
      discussionIds.add(discussion.id);
      if (!Number.isInteger(discussion.comments) || discussion.comments < 0) throw new Error('changed');
    }
    const withComments = discussions.filter((discussion) => discussion.comments > 0);
    for (let offset = 0; offset < withComments.length; offset += CONCURRENCY) {
      const batch = withComments.slice(offset, offset + CONCURRENCY);
      // Finish this small batch before starting another, including when one read fails.
      // This caps concurrent requests while the shared request budget also covers pagination.
      const results = await Promise.allSettled(batch.map((discussion) => list(`/discussions/${discussion.number}/comments`)));
      for (let index = 0; index < batch.length; index += 1) {
        const result = results[index];
        if (result.status !== 'fulfilled') throw result.reason;
        const comments = result.value;
        const discussion = batch[index];
        const children = new Map();
        const topLevel = [];
        for (const comment of comments) {
          if (!Number.isInteger(comment.id) || commentIds.has(comment.id)) throw new Error('changed');
          commentIds.add(comment.id);
          if (comment.parent_id == null) topLevel.push(comment);
          else children.set(comment.parent_id, (children.get(comment.parent_id) || 0) + 1);
          recent.push(recentComment(comment, discussion));
        }
        // Verify each discussion separately so replies cannot match a different batch's parent.
        for (const comment of topLevel) {
          if ((children.get(comment.id) || 0) !== comment.child_comment_count) throw new Error('changed');
          children.delete(comment.id);
        }
        if (children.size || ![comments.length, topLevel.length].includes(discussion.comments)) throw new Error('changed');
        total += comments.length;
      }
      recent = recent.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
    }

    const result = { available: true, total, discussionCount: discussions.length, recent };
    if (cache) {
      try {
        await cache.put(key, new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=300' },
        }));
      } catch {
        // Fresh data remains usable if the edge cache is unavailable.
      }
    }
    return result;
  } catch {
    return unavailable('评论数据暂时无法读取，请稍后刷新。');
  }
}
