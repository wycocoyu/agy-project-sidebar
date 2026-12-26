import assert from 'node:assert/strict';
import { CdpConnection, discoverTargets } from '../compat/runtime-ui.mjs';
import { platformPaths } from '../compat/platform.mjs';
import { createSessionAssets } from '../compat/session-assets.mjs';
import { indexSessionAssets } from '../compat/asset-index.mjs';
import i18n from '../compat/i18n.cjs';

async function verify(create, index, labels) {
  const shell = document.createElement('div');
  shell.hidden = true;
  const root = shell.attachShadow({ mode: 'closed' });
  const el = (name, className = '', text = '') => Object.assign(document.createElement(name), { className, textContent: text });
  const view = el('div');
  view.dataset.testid = 'conversation-view';
  const anchor = el('button');
  view.append(anchor);
  root.append(view);
  document.body.append(shell);
  const context = { homeDirUri: { scheme: 'file', toString: () => 'file:///fixture' }, appDataDirPathSegments: ['agy'] };
  const markdown = [
    '### Summary', '', '**Test** and `code`', '', '<!-- hidden -->', '',
    '| Name | Size |', '| ---- | ---: |', '| A | 42 |', '',
    '<details><summary>Evidence</summary>', '', '~~~json', '{}', '~~~', '', '</details>', '',
    '<script>throw Error("blocked")</script><img src="invalid" onerror="alert(1)">',
  ].join('\n');
  const api = {
    readDir: async ({ uri }) => ({ entries: [{ uri: uri + '/test.md', fileType: 1 }] }),
    readFile: async () => ({ content: new TextEncoder().encode(markdown) }),
  };
  const assets = create({
    el, svgDomIcon: () => el('span'), active: () => true, indexSessionAssets: index,
    fiber: () => ({ dependencies: { firstContext: { memoizedValue: context } } }),
    conversationApi: () => api, loadHistory: async () => ({ steps: [], images: [] }),
    loadedImages: () => ({ items: [] }),
  });
  try {
    assets.sync(anchor, view, 'sample', labels);
    root.querySelector('#agy-assets-toggle').click();
    await new Promise(resolve => setTimeout(resolve, 0));
    root.querySelector('[data-kind=brain]').click();
    const media = root.querySelector('.media');
    for (let n = 0; n < 80 && !media.querySelector('h3'); n++) await new Promise(resolve => setTimeout(resolve, 20));
    const missing = ['h3', 'strong', 'p code', 'table tbody td', 'details summary', 'pre code']
      .filter(selector => !media.querySelector(selector));
    return { missing, unsafe: !!media.querySelector('script,img,[onerror]'), rawComment: media.textContent.includes('hidden') };
  } finally {
    assets.dispose();
    shell.remove();
  }
}

const [target] = await discoverTargets(platformPaths().profile);
assert.ok(target, 'Start Antigravity with the sidebar enabled');
const connection = await new CdpConnection(target.webSocketDebuggerUrl).open();
try {
  const response = await connection.command('Runtime.evaluate', {
    expression: '(' + verify + ')(' + createSessionAssets + ',' + indexSessionAssets + ',' + JSON.stringify(i18n().gallery) + ')',
    awaitPromise: true, returnByValue: true,
  });
  assert.ifError(response.exceptionDetails);
  assert.deepEqual(response.result.value, { missing: [], unsafe: false, rawComment: false });
  console.log('PASS: native Brain Markdown preview and sanitization');
} finally {
  connection.close();
}
