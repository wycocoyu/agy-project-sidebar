import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createMermaidEngine } from '../compat/mermaid-engine.mjs';

const engine = createMermaidEngine();
const staticRoutes = new Map([
  ['/tests/mermaid-renderer.html', ['text/html; charset=utf-8', 'mermaid-renderer.html']],
  ['/compat/mermaid-renderer.mjs', ['text/javascript; charset=utf-8', '../compat/mermaid-renderer.mjs']],
]);

const server = createServer(async (request, response) => {
  if (request.method === 'POST' && request.url === '/api/render-mermaid') {
    let body = '';
    for await (const chunk of request) body += chunk;
    const { source } = JSON.parse(body || '{}');
    const result = await engine.render(source);
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(result));
    return;
  }
  const route = staticRoutes.get(request.url);
  if (!route) return response.writeHead(404).end();
  response.writeHead(200, { 'Content-Type': route[0] });
  response.end(readFileSync(new URL(route[1], import.meta.url)));
});

server.listen(0, '127.0.0.1', () => {
  console.log(`http://127.0.0.1:${server.address().port}/tests/mermaid-renderer.html`);
});
