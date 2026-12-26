import test from 'node:test';
import assert from 'node:assert/strict';
import { indexSessionAssets } from '../compat/asset-index.mjs';

const directory = 'file:///home/user/.gemini/antigravity/brain/abc';
const uri = name => directory + '/' + name;
const step = (kind, value) => ({ step: { case: kind, value } });
const user = userResponse => step('userInput', { userResponse });
const reply = response => step('plannerResponse', { response });
function index(steps, names, images = []) {
  const entries = names.map(name => ({ uri: uri(name), fileType: 1 }));
  entries.push({ uri: uri('folder.md'), fileType: 2 });
  entries.push({ uri: directory + 'd/foreign.md', fileType: 1 });
  return indexSessionAssets({ session: 'abc', directory, entries, steps, images, attachmentLabel: 'Attachment' });
}

test('assets relate visible user turns to original step offsets, local files and images', () => {
  const steps = [
    step('systemMessage', { text: 'internal' }), user('Plan'),
    step('codeAction', { actionResult: { result: { value: { absoluteUri: uri('plan.md') } } } }),
    reply('![photo](' + uri('photo.png') + ')'),
    step('userInput', { media: [{ mimeType: 'application/pdf', displayName: 'brief.pdf' }] }),
    reply('<agent-embed src="' + uri('page%20one.html') + '">'),
  ];
  steps[5].metadata = { createdAt: { seconds: 50n } };
  const model = index(steps, ['page%20one.html', 'plan.md', 'extra.md', 'photo.png', 'plan.md.metadata.json'],
    [{ step: 3, role: 'agent', src: '/static/artifacts/abc/photo.png' }]);
  assert.deepEqual(model.inputs.map(x => [x.name, x.step]), [['Plan', 1], ['Attachment', 4]]);
  assert.deepEqual(model.turns[0].input.attachments, ['brief.pdf']);
  assert.deepEqual(model.turns[0].items.map(x => x.name), ['page one.html']);
  assert.equal(model.recent[0].time, 50000);
  assert.equal(model.recent.length, 6);
  assert.deepEqual(model.turns[1].items.map(x => x.name), ['plan.md', 'photo.png']);
  assert.deepEqual(model.unlinked.map(x => x.name), ['extra.md']);
});

test('unreferenced folders are omitted, repeated embeds share the latest message, missing ones are inert', () => {
  const model = index([
    user('a'), reply('<agent-embed src="report.html">'),
    user('b'), reply('<agent-embed src="' + uri('report.html') + '"> <agent-embed src="missing.html">'),
    reply('<agent-embed src="' + uri('..%2Fsecret.html') + '"> <agent-embed src="https://example.org/report.html">'),
    reply(uri('report.html') + '.old'),
  ], ['report.html', '.system_generated/hidden.md', '%2e%2e%2fescape.txt', 'logs.jsonl', 'internal.md.resolved', 'sub/a.html']);
  assert.equal(model.html.length, 2);
  assert.equal(model.html[0].step, 3);
  assert.equal(model.html[0].round, 2);
  assert.equal(model.html[1].missing, true);
  assert.equal(model.html[1].uri, undefined);
  assert.deepEqual(model.brain, []);
  assert.deepEqual(model.turns[1].items, []);
});

test('explicit links to nested Brain outputs keep distinct paths and exclude foreign or hidden locations', () => {
  const links = ['scratch/a/notes.md', 'scratch/b/notes.md', 'scratch/a/notes.md',
    'scratch/../x.md', 'scratch/%2e%2e/x.md', 'scratch/%252f/x.md', '.system_generated/private.md'];
  const response = links.map(relative => '[doc](' + uri(relative) + '#L2)').join(' ') +
    ' <agent-embed src="' + uri('scratch/a/page.html') + '"> [other](file:///other/brain/abc/scratch/info.md)';
  const model = index([user('find'), reply(response)], []);
  assert.deepEqual(model.brain.map(x => x.path), ['scratch/a/notes.md', 'scratch/b/notes.md']);
  assert.deepEqual(model.html.map(x => x.path), ['scratch/a/page.html']);
  assert.equal(model.turns[0].items.length, 3);
});
