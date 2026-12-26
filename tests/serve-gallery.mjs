import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const image = '../docs/assets/architecture-zh.png';
const routes = new Map([
  ['/tests/session-gallery.html', ['text/html', 'session-gallery.html']],
  ['/tests/session-assets.html', ['text/html', 'session-assets.html']],
  ['/compat/draft-clipboard.mjs', ['text/javascript', '../compat/draft-clipboard.mjs']],
  ['/compat/session-gallery.mjs', ['text/javascript', '../compat/session-gallery.mjs']],
  ['/compat/session-assets.mjs', ['text/javascript', '../compat/session-assets.mjs']],
  ['/compat/asset-index.mjs', ['text/javascript', '../compat/asset-index.mjs']],
  ['/compat/i18n.cjs', ['text/javascript', '../compat/i18n.cjs']],
  ['/static/artifacts/b/.user_uploaded/photo.png', ['image/png', image]],
  ['/static/artifacts/b/reply.png', ['image/png', image]],
]);

const server = createServer((request, response) => {
  const route = routes.get(request.url);
  if (!route) return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': route[0] });
  response.end(readFileSync(new URL(route[1], import.meta.url)));
});
server.listen(0, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${server.address().port}/tests/session-gallery.html`);
});
