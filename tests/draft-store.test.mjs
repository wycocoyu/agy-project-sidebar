import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDraftStore } from '../compat/draft-store.mjs';

test('saved drafts survive restart, isolate scopes and reject stale writers without losing files', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'agy-drafts-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createDraftStore(dir);
  const rows = [{ text: 'one', files: [{ name: 'x.md', uri: 'file:///x.md' }] }];
  assert.deepEqual(await Promise.all([store('chat-a', 0, rows), store('chat-a', 0, [])]),
    [{ revision: 1 }, { conflict: true }]);
  const reopened = createDraftStore(dir);
  assert.deepEqual(await reopened('chat-a'), { revision: 1, rows });
  for (const scope of ['chat-b', 'shared']) assert.deepEqual((await reopened(scope)).rows, []);
  await assert.rejects(reopened('../outside', 0, rows), /Invalid draft scope/);
  await assert.rejects(reopened('chat-a', 1, [{ text: '', files: [{ name: 'bad', data: 'https://invalid' }] }]), /Invalid draft list/);
  assert.deepEqual(await reopened('chat-a'), { revision: 1, rows });
  const files = await readdir(join(dir, 'drafts'));
  assert.equal(files.length, 1);
  if (process.platform !== 'win32') assert.equal((await stat(join(dir, 'drafts', files[0]))).mode & 0o777, 0o600);
});
