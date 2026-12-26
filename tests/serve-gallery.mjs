import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const image = readFileSync(new URL('../docs/assets/architecture-zh.png', import.meta.url));
const routes = new Map([
  ['/tests/session-gallery.html', ['text/html', readFileSync(new URL('session-gallery.html', import.meta.url))]],
  ['/compat/session-gallery.mjs', ['text/javascript', readFileSync(new URL('../compat/session-gallery.mjs', import.meta.url))]],
  ['/static/artifacts/b/.user_uploaded/photo.png', ['image/png', image]],
  ['/static/artifacts/b/reply.png', ['image/png', image]],
]);

const server = createServer((request, response) => {
  const route = routes.get(request.url);
  if (!route) return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': route[0] });
  response.end(route[1]);
});
server.listen(0, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${server.address().port}/tests/session-gallery.html`);
});
