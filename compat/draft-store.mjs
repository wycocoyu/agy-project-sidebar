import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const image = /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/]+=*$/i;

function validDraft(row) {
  return typeof row?.text === 'string' && Array.isArray(row.files) &&
    (row.text.trim() || row.files.length) && row.files.every(file =>
      typeof file?.name === 'string' && (file.data !== undefined
        ? typeof file.data === 'string' && image.test(file.data)
        : typeof file.uri === 'string' && file.uri.startsWith('file:///')));
}

export function createDraftStore(dataDir) {
  let writer = Promise.resolve();
  async function access(scope, revision, rows) {
    if (typeof scope !== 'string' || !/^[\w-]{1,128}$/.test(scope)) throw Error('Invalid draft scope');
    const directory = join(dataDir, 'drafts');
    const path = join(directory, 'list-' + scope + '.json');
    let current;
    try {
      current = JSON.parse(await readFile(path, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      current = { revision: 0, rows: [] };
    }
    if (revision === undefined) return current;
    if (revision !== current.revision) return { conflict: true };
    if (!Array.isArray(rows) || !rows.every(validDraft)) throw Error('Invalid draft list');
    const next = { revision: revision + 1, rows };
    const json = JSON.stringify(next);
    if (Buffer.byteLength(json) > 16 * 1024 * 1024) return { tooLarge: true };
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temp = path + '.' + randomUUID();
    try {
      await writeFile(temp, json, { mode: 0o600, flag: 'wx' });
      await rename(temp, path);
    } finally {
      await rm(temp, { force: true });
    }
    return { revision: next.revision };
  }
  return (...args) => {
    const result = writer.then(() => access(...args));
    writer = result.then(() => undefined, () => undefined);
    return result;
  };
}
