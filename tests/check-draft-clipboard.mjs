import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { CdpConnection, discoverTargets } from '../compat/runtime-ui.mjs';
import { platformPaths } from '../compat/platform.mjs';
import { createDraftClipboard } from '../compat/draft-clipboard.mjs';
import i18n from '../compat/i18n.cjs';

async function verify(create, t, prefix) {
  const source = document.querySelector('[data-testid="agent-input-box"] [contenteditable=true]')?.__lexicalEditor;
  if (!source || !window.__agyProjectSidebarHost?.drafts) throw Error('Open an AGY conversation with the clipboard plugin installed');
  const check = (pass, label) => { if (!pass) throw Error(label); };
  const wait = async (test, label) => {
    for (let n = 0; n < 100; n++) {
      if (test()) return;
      await new Promise(r => setTimeout(r, 25));
    }
    throw Error(label);
  };
  // Exercise the host's Lexical engine without modifying the user's editor or firing a send.
  const editor = new source.constructor(source.getEditorState().clone(null), null, source._nodes, source._config,
    e => { throw e; }, source._onWarn, source._htmlConversions, true, source._createEditorArgs);
  editor._headless = true;
  const root = () => editor.getEditorState()._nodeMap.get('root');
  const text = () => editor.getEditorState().read(() => root().getTextContent());
  editor.update(() => root().clear().selectEnd().insertRawText('original'));
  await wait(() => text() === 'original', 'isolated editor');
  const el = (tag, className = '', textContent = '') => Object.assign(document.createElement(tag), { className, textContent });
  const shell = el('div');
  shell.hidden = true;
  const view = el('div');
  shell.attachShadow({ mode: 'closed' }).append(view);
  document.body.append(shell);
  const find = s => view.querySelector(s);
  const buttons = label => [...view.querySelectorAll('button')].filter(b => b.textContent === label);
  const click = label => buttons(label)[0].click();
  const rows = () => [...view.querySelectorAll('.draft-row')];
  const box = el('div'), input = el('div'), add = el('button');
  box.dataset.testid = 'agent-input-box';
  add.dataset.testid = 'add-context-button';
  input.contentEditable = 'true';
  input.__lexicalEditor = editor;
  box.append(add, input);
  view.append(box);
  const media = [];
  const host = {
    draftCount: key => window.__agyProjectSidebarHost.draftCount(prefix + key),
    drafts: (key, ...args) => window.__agyProjectSidebarHost.drafts(prefix + key, ...args),
  };
  let ui;
  async function mount(session) {
    ui?.dispose();
    ui = create({
      el, view, t, session, host, active: () => true, icon: () => el('span'),
      button: (label, onclick, css) => Object.assign(el('button', css, label), { onclick }),
      fiber: () => ({ memoizedProps: { handleMediaPaste: item => media.push(item.getAsFile()) } }),
      open: () => ui.show(true), inserted: () => {},
    });
    view.append(ui.pane);
    ui.sync();
    find('#agy-draft-toggle').click();
    await wait(() => !buttons(t.capture)[0].disabled, 'load');
  }
  try {
    await mount('a');
    click(t.capture);
    await wait(() => rows().length === 1, 'save composer');
    check(text() === 'original', 'capture must preserve the original');
    const area = find('textarea');
    area.value = 'second';
    area.dispatchEvent(new Event('input'));
    const canvas = el('canvas');
    canvas.width = canvas.height = 180;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(180, 180);
    pixels.data.forEach((_, i) => { pixels.data[i] = (i * i >> 6) % 255; });
    ctx.putImageData(pixels, 0, 0);
    const blob = await new Promise(r => canvas.toBlob(r));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'capture.png', { type: 'image/png' }));
    area.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
    await wait(() => find('.draft-box img'), 'paste');
    click(t.save);
    await wait(() => rows().length === 2, 'save with image');
    check(find('#agy-draft-toggle span:last-child').textContent === '2', 'counter');
    click(t.edit);
    area.value = 'first';
    click(t.update);
    await wait(() => rows()[0].textContent.includes('first'), 'edit');
    const transfer = new DataTransfer();
    rows()[1].querySelector('[draggable]').dispatchEvent(new DragEvent('dragstart', { dataTransfer: transfer }));
    rows()[0].dispatchEvent(new DragEvent('drop', { dataTransfer: transfer }));
    await wait(() => rows()[0].textContent.includes('second'), 'drag order');
    await mount('b');
    check(!rows().length, 'isolate conversations');
    click(t.shared);
    await wait(() => !buttons(t.capture)[0].disabled, 'shared scope');
    click(t.capture);
    await wait(() => rows().length === 1, 'shared save');
    await mount('a');
    check(rows().length === 2, 'reload');
    await find('.draft-row img').decode();
    find('.draft-pane > button.primary').click();
    await wait(() => text() === 'original\nsecond\n\nfirst', 'ordered append');
    check(media.length === 1 && media[0].size === blob.size && media[0].type === 'image/png', 'image passed to composer');
    click(t.remove);
    click(t.confirm);
    await wait(() => rows().length === 1, 'delete');
    click(t.insert);
    await wait(() => text().endsWith('first\nfirst'), 'single append');
    click(t.shared);
    await wait(() => rows()[0]?.textContent.includes('original'), 'shared access');
    check(rows().length === 1, 'shared count');
    return { ok: true, imageBytes: blob.size };
  } finally {
    ui?.dispose();
    shell.remove();
  }
}

const paths = platformPaths();
const [target] = await discoverTargets(paths.profile);
assert.ok(target, 'Start Antigravity with the sidebar enabled');
const connection = await new CdpConnection(target.webSocketDebuggerUrl, { timeout: 20000 }).open();
const prefix = 'test-' + randomUUID() + '-';
try {
  const response = await connection.command('Runtime.evaluate', {
    expression: '(' + verify + ')(' + createDraftClipboard + ',' + JSON.stringify(i18n().gallery.assets.drafts) + ',' + JSON.stringify(prefix) + ')',
    awaitPromise: true, returnByValue: true,
  });
  assert.ifError(response.exceptionDetails);
  assert.equal(response.result.value.ok, true);
  console.log('PASS: local drafts, shared scope, paste, edit, drag, reload, delete, single and bulk Lexical insertion', response.result.value);
} finally {
  connection.close();
  for (const key of ['a', 'b', 'shared']) await rm(join(paths.data, 'drafts', 'list-' + prefix + key + '.json'), { force: true });
}
