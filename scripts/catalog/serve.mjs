import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const file = resolve('.local/catalog/pc-games.html');
// Only the selection page is served, never the repository or local account files.
await readFile(file);
const server = http.createServer(async (request, response) => {
  if (request.url !== '/' && request.url !== '/pc-games.html') {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const content = await readFile(file);
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    response.end(request.method === 'HEAD' ? undefined : content);
  } catch {
    response.writeHead(500).end('Local selection page is unavailable');
  }
});
server.listen(4322, '127.0.0.1', () => console.log('Local PC selection page: http://127.0.0.1:4322/pc-games.html'));
