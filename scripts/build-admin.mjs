import { readFile, writeFile, mkdir, unlink, rmdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Keep the prebuilt admin page out of the public asset store. Encoded asset paths
// must never offer an alternative to the authenticated Pages Function.
const page = new URL('../dist/manage/index.html', import.meta.url);
const generated = new URL('../functions/_generated/', import.meta.url);
const html = await readFile(page, 'utf8');
await mkdir(generated, { recursive: true });
await writeFile(new URL('admin-html.js', generated), `export default ${JSON.stringify(html)};\n`, 'utf8');
await unlink(page);
await rmdir(fileURLToPath(new URL('../dist/manage/', import.meta.url)));
console.log('[admin] 后台页面已移至验证后的函数响应，不作为公开静态资源发布。');
