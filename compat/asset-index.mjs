export function indexSessionAssets({ session, steps, images, directory, entries, attachmentLabel }) {
  const files = new Map();
  const inputs = [];
  const turns = [];
  const clock = metadata => Number(metadata?.createdAt?.seconds || 0) * 1000;
  const local = directory?.endsWith('/brain/' + session) ? directory + '/' : '';
  const path = local.replace(/^file:\/\//, '');
  // boundary: AGY can return literal percent signs in local file names.
  function decode(value) {
    try { return decodeURIComponent(value); } catch (error) {
      if (error instanceof URIError) return value;
      throw error;
    }
  }
  const isName = name => /^[^./\\\0][^/\\\0]*\.(?:html?|md|markdown|txt)$/i.test(name);
  for (const { uri, fileType } of entries) {
    if (fileType !== 1 || !local || !uri.startsWith(local)) continue;
    const name = decode(uri.slice(local.length));
    if (!isName(name)) continue;
    files.set(name, { kind: /\.html?$/i.test(name) ? 'html' : 'brain', name, uri, path: name });
  }
  const byStep = new Map();
  images.forEach(image => {
    const name = decode(new URL(image.src, 'http://localhost').pathname.split('/').pop());
    const item = { ...image, kind: 'images', name, time: clock(steps[image.step].metadata) };
    if (!byStep.has(image.step)) byStep.set(image.step, []);
    byStep.get(image.step).push(item);
  });
  const pictures = [];
  let current;
  steps.forEach(({ step, metadata }, index) => {
    const value = step.value;
    const time = clock(metadata);
    if (step.case === 'userInput') {
      const attachments = (value.media || []).filter(m => !m.mimeType.startsWith('image/'))
        .map(m => m.displayName || m.mimeType || attachmentLabel);
      const name = value.userResponse?.trim() || value.query?.trim() || attachmentLabel;
      current = { kind: 'inputs', name, attachments, step: index, time, round: inputs.length + 1 };
      inputs.push(current);
      turns.push({ input: current, items: [] });
    }
    for (const item of byStep.get(index) || []) {
      item.round = current?.round;
      pictures.push(item);
    }
    const mark = file => Object.assign(file, { step: index, time, round: current?.round });
    if (!local) return;
    if (step.case === 'codeAction') {
      const uri = value.actionResult?.result?.value?.absoluteUri;
      if (uri?.startsWith(local)) {
        const file = files.get(decode(uri.slice(local.length)));
        if (file) mark(file);
      }
    }
    if (step.case !== 'plannerResponse') return;
    const text = value.modifiedResponse || value.response || '';
    for (const [, href] of text.matchAll(/(?:\]\(<?|<agent-embed\b[^>]*?\bsrc=["'])([^"'<>\n]*?\.(?:md|markdown|txt|html?))(?=[#)>"'])/gi)) {
      const relative = href.startsWith(local) ? href.slice(local.length) : href.startsWith(path) ? href.slice(path.length) : '';
      const parts = relative.split('/');
      if (parts.length < 2 || parts.length > 12) continue;
      const decoded = parts.map(decode);
      if (decoded.some(part => !part || part.startsWith('.') || /[%/\\\0?#]/.test(part))) continue;
      const full = decoded.join('/');
      const name = decoded.at(-1);
      const kind = /\.html?$/i.test(name) ? 'html' : 'brain';
      if (!files.has(full)) files.set(full, { kind, name, path: full, uri: local + relative, nested: true });
      mark(files.get(full));
    }
    for (const [, src] of text.matchAll(/<agent-embed\b[^>]*?\bsrc=["']([^"']+\.html?)["']/gi)) {
      const relative = src.startsWith(local) ? src.slice(local.length) : src.startsWith(path) ? src.slice(path.length) : src;
      const name = decode(relative);
      if (!isName(name)) continue;
      if (!files.has(name)) files.set(name, { kind: 'html', name, missing: true });
      mark(files.get(name));
    }
    if (!text.includes(path)) return;
    for (const file of files.values()) {
      if (file.missing || file.nested) continue;
      if ([file.uri, path + file.path].some(uri => {
        const start = text.indexOf(uri);
        return start >= 0 && !/[\w./-]/.test(text.charAt(start + uri.length));
      })) mark(file);
    }
  });
  const others = [...files.values(), ...pictures];
  for (const item of others) {
    if (item.round) turns[item.round - 1].items.push(item);
  }
  const recent = [...inputs, ...others].sort((a, b) => (b.step ?? -1) - (a.step ?? -1));
  return { inputs, html: recent.filter(x => x.kind === 'html'), brain: recent.filter(x => x.kind === 'brain'),
    images: pictures, recent, turns: turns.reverse(), unlinked: others.filter(x => !x.round) };
}
