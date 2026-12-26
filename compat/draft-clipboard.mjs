export function createDraftClipboard({ el, button, icon, view, session, active, fiber, t, open, inserted, host = window.__agyProjectSidebarHost }) {
  const style = el('style', '', `
    #agy-draft-toggle { position:relative;display:flex;align-items:center;justify-content:center;flex:none;
      color:var(--secondary-foreground);width:28px;height:28px;border-radius:50%;cursor:pointer }
    #agy-draft-toggle:hover,#agy-draft-toggle[aria-expanded=true] { background:var(--secondary);color:var(--link) }
    #agy-draft-toggle span:not(:empty) { position:absolute;right:-3px;top:-2px;font-size:10px;line-height:14px;min-width:14px;
      background:var(--link);color:var(--background);border-radius:9px;padding:0 3px }
    #agy-assets:has(.draft-pane) nav:first-of-type button { font-size:12px;gap:4px }
    #agy-assets:has(.draft-pane) nav:first-of-type button:last-child { flex:1.32 }
    #agy-assets .draft-pane { display:flex;flex:1;min-height:0;flex-direction:column;padding:10px 0;gap:9px }
    #agy-assets .draft-pane[hidden],#agy-assets .asset-only[hidden] { display:none }
    #agy-assets .draft-pane button { font-size:12px }
    #agy-assets .draft-pane button:disabled { opacity:.48;cursor:default }
    #agy-assets .draft-pane button[aria-pressed=true] { color:var(--link);background:color-mix(in srgb,var(--link) 9%,transparent);font-weight:600 }
    #agy-assets .draft-pane .primary { padding-inline:12px;background:var(--link);color:var(--background);font-weight:500 }
    #agy-assets .draft-pane .primary:hover { filter:brightness(1.1) }
    #agy-assets .draft-box,#agy-assets .draft-row { border:1px solid var(--border);border-radius:11px;background:var(--card);padding:8px }
    #agy-assets .draft-box:focus-within { border-color:var(--link) }
    #agy-assets .draft-box textarea { display:block;width:100%;padding:4px;resize:vertical;min-height:52px;max-height:20vh;
      outline:none;line-height:1.5;color:inherit;font:inherit;background:transparent;user-select:text }
    #agy-assets .draft-files { display:flex;gap:5px;flex-wrap:wrap }
    #agy-assets .draft-files > * { margin:4px 0;padding:3px 5px;border-radius:6px;background:var(--muted);max-width:100%;overflow:hidden }
    #agy-assets .draft-files img { width:58px;height:44px;object-fit:contain;border-radius:4px }
    #agy-assets .draft-list { overflow:auto;flex:1;min-height:0;overscroll-behavior:contain }
    #agy-assets .draft-row { margin:0 0 8px }
    #agy-assets .draft-row .body { white-space:pre-wrap;overflow-wrap:anywhere;max-height:160px;overflow:auto;user-select:text;padding:3px 5px }
    #agy-assets .draft-row [draggable] { cursor:grab;padding:3px 6px;letter-spacing:1px }
    #agy-assets .draft-row footer { margin-top:4px }
    #agy-assets .draft-row .insert { color:var(--link);font-weight:500 }
    #agy-assets .draft-row.over { border-color:var(--link) }
    #agy-assets .draft-status { color:var(--muted-foreground);font-size:12px;overflow-wrap:anywhere }
    #agy-assets .draft-status:empty { display:none }
  `);
  const pane = el('div', 'draft-pane');
  pane.hidden = true;
  const badge = el('span');
  const shortcut = button('', open);
  shortcut.id = 'agy-draft-toggle';
  shortcut.title = t.title;
  shortcut.append(icon('clipboard', 16), badge);
  document.head.append(style);

  const scopes = el('div', 'bar');
  const local = button(t.local, () => changeScope(session));
  const shared = button(t.shared, () => changeScope('shared'));
  const capture = button(t.capture, captureInput, 'right muted');
  scopes.append(local, shared, capture);
  const box = el('div', 'draft-box');
  const input = el('textarea');
  input.placeholder = t.placeholder;
  input.setAttribute('aria-label', t.placeholder);
  input.rows = 2;
  const selector = el('input');
  selector.type = 'file';
  selector.hidden = selector.multiple = true;
  const previews = el('div', 'draft-files');
  const bar = el('div', 'bar');
  const cancel = button(t.cancel, reset, 'muted');
  const save = button(t.save, saveDraft, 'primary');
  bar.append(button(t.attach, () => selector.click(), 'muted'), el('span', 'right'), cancel, save);
  box.append(input, selector, previews, bar);
  const status = el('div', 'draft-status');
  status.setAttribute('role', 'status');
  const list = el('div', 'draft-list');
  const insertAll = button(t.all, () => insert(rows), 'primary');
  pane.append(scopes, box, status, list, insertAll);

  let scope = session, revision, rows = [], files = [], editing = -1, drag = -1;
  let busy = false, disposed = false, request = 0;
  const current = () => !disposed && active();
  const composer = () => view.querySelector('[data-testid="agent-input-box"] [contenteditable=true]');
  const message = text => { status.textContent = text; };

  function sync() {
    const add = view.querySelector('[data-testid="add-context-button"]');
    if (add && shortcut.previousElementSibling !== add) add.after(shortcut);
  }

  function show(visible) {
    pane.hidden = !visible;
    shortcut.setAttribute('aria-expanded', String(visible));
    if (visible && !busy && editing < 0) void load();
  }

  function updateBadge(total) {
    badge.textContent = total || '';
    shortcut.setAttribute('aria-label', t.title + ' · ' + total);
  }

  async function load() {
    const ticket = ++request;
    const result = await host.drafts(scope);
    if (ticket !== request || !current()) return;
    if (result.offline) return message(t.failed);
    rows = result.rows;
    revision = result.revision;
    if (scope === session) updateBadge(rows.length);
    render();
  }

  function changeScope(next) {
    if (busy || scope === next) return;
    if (editing >= 0 || input.value || files.length) return message(t.finish);
    scope = next;
    rows = [];
    revision = undefined;
    message('');
    render();
    void load();
  }

  async function commit(next) {
    if (!current() || busy || revision === undefined) return false;
    request++;
    busy = pane.inert = true;
    message(t.saving);
    const result = await host.drafts(scope, revision, next);
    busy = pane.inert = false;
    if (!current()) return false;
    if (result.conflict) {
      editing = -1;
      updateForm();
      await load();
      message(t.conflict);
      return false;
    }
    if (result.offline || result.tooLarge) {
      message(result.tooLarge ? t.large : t.failed);
      return false;
    }
    revision = result.revision;
    rows = next;
    if (scope === session) updateBadge(rows.length);
    message(t.saved);
    render();
    return true;
  }

  function captureInput() {
    const state = composer()?.__lexicalEditor?.getEditorState();
    const text = state?.read(() => state._nodeMap.get('root').getTextContent());
    if (!text?.trim()) return message(t.emptyInput);
    if (revision !== undefined) void commit([...rows, { text, files: [] }]);
  }

  function updateForm(refreshFiles = true) {
    capture.disabled = revision === undefined || editing >= 0;
    cancel.hidden = editing < 0 && !input.value && !files.length;
    save.textContent = editing < 0 ? t.save : t.update;
    save.disabled = revision === undefined || (!input.value.trim() && !files.length);
    if (refreshFiles) renderFiles();
  }
  function renderFiles() {
    previews.replaceChildren(...files.map((file, i) => {
      const remove = button('', () => { files.splice(i, 1); updateForm(); });
      remove.title = t.remove + ' · ' + file.name;
      remove.append(thumbnail(file), icon('close', 12));
      return remove;
    }));
  }
  function reset() {
    editing = -1;
    input.value = '';
    files = [];
    updateForm();
  }
  async function saveDraft() {
    if (save.disabled) return;
    const next = rows.slice();
    next[editing < 0 ? next.length : editing] = { text: input.value, files };
    if (await commit(next)) {
      if (editing < 0) list.scrollTop = list.scrollHeight;
      reset();
      input.focus();
    }
  }

  function thumbnail(file) {
    if (!file.data) return el('span', 'clip', file.name);
    const image = el('img');
    image.src = file.data;
    image.alt = file.name;
    return image;
  }
  async function attach(selected) {
    if (!selected.length || busy) return;
    busy = pane.inert = true;
    try {
      const additions = [];
      for (const file of selected) {
        if (/^image\/(png|jpeg|gif|webp)$/.test(file.type)) {
          if (file.size > 8 * 1024 * 1024) return message(t.large);
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
          if (data.length + [...files, ...additions].reduce((n, f) => n + (f.data?.length || 0), 0) > 16 * 1024 * 1024) return message(t.large);
          additions.push({ name: file.name, data });
        } else {
          const path = window.electronNative?.getPathForFile(file);
          if (!path) return message(t.noPath);
          const uri = 'file:///' + path.replaceAll('\\', '/').replace(/^\//, '').split('/').map(encodeURIComponent).join('/');
          additions.push({ name: file.name, uri });
        }
      }
      files.push(...additions);
      message('');
      updateForm();
    } catch {
      message(t.failed);
    } finally {
      busy = pane.inert = false;
    }
  }
  selector.onchange = () => { void attach([...selector.files]); selector.value = ''; };
  input.oninput = () => updateForm(false);
  input.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) {
      event.preventDefault();
      void saveDraft();
    }
  };
  pane.onpaste = event => {
    if (!event.clipboardData.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    void attach([...event.clipboardData.files]);
  };
  pane.ondragover = event => { if (event.dataTransfer.types.includes('Files')) event.preventDefault(); };
  pane.ondrop = event => {
    if (!event.dataTransfer.files.length) return;
    event.preventDefault();
    event.stopPropagation();
    void attach([...event.dataTransfer.files]);
  };

  async function insert(items) {
    const node = composer();
    const editor = node?.__lexicalEditor;
    if (!current() || !editor?.isEditable() || editor.isComposing()) return message(t.noEditor);
    const images = items.flatMap(row => row.files.filter(file => file.data));
    let media;
    for (let f = fiber(node); f && !media; f = f.return) media = f.memoizedProps?.handleMediaPaste;
    if (images.length && !media) return message(t.noEditor);
    const text = items.map(row => [row.text, ...row.files.filter(f => f.uri).map(f => '<' + f.uri + '>')]
      .filter(Boolean).join('\n')).filter(Boolean).join('\n\n');
    busy = pane.inert = true;
    try {
      for (const file of images) {
        if (!current() || node !== composer()) return;
        const [meta, base64] = file.data.split(',');
        const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
        const transfer = new DataTransfer();
        await media(transfer.items.add(new File([bytes], file.name, { type: meta.slice(5, -7) })));
      }
      if (!current() || node !== composer()) return;
      if (text) {
        const root = editor.getEditorState()._nodeMap.get('root');
        editor.update(() => root.selectEnd().insertRawText((root.getTextContent() ? '\n' : '') + text));
      }
      inserted();
      node.focus();
      message(t.inserted);
    } catch {
      message(t.failed);
    } finally {
      busy = pane.inert = false;
    }
  }

  function render() {
    local.setAttribute('aria-pressed', String(scope === session));
    shared.setAttribute('aria-pressed', String(scope === 'shared'));
    updateForm();
    insertAll.hidden = rows.length < 2;
    insertAll.textContent = t.all + ' (' + rows.length + ')';
    list.replaceChildren();
    if (!rows.length) list.append(el('p', 'notice', revision === undefined ? t.loading : t.empty));
    rows.forEach((row, index) => {
      const card = el('article', 'draft-row');
      if (row.text) card.append(el('div', 'body', row.text));
      if (row.files.length) {
        const strip = el('div', 'draft-files');
        for (const file of row.files) {
          const tile = el('div');
          tile.title = file.name;
          tile.append(thumbnail(file));
          strip.append(tile);
        }
        card.append(strip);
      }
      const actions = el('footer');
      const handle = el('span', 'muted', '⠿ ' + String(index + 1).padStart(2, '0'));
      handle.title = t.drag;
      handle.draggable = true;
      handle.ondragstart = event => {
        if (editing >= 0) return event.preventDefault();
        drag = index;
        event.dataTransfer.setData('application/x-agy-draft', String(index));
      };
      handle.ondragend = () => { drag = -1; };
      card.ondragover = event => {
        if (drag < 0) return;
        event.preventDefault();
        card.classList.add('over');
      };
      card.ondragleave = () => card.classList.remove('over');
      card.ondrop = event => {
        if (drag < 0) return;
        event.preventDefault();
        card.classList.remove('over');
        const next = rows.slice();
        next.splice(index, 0, ...next.splice(drag, 1));
        drag = -1;
        void commit(next);
      };
      const edit = button(t.edit, () => {
        if (editing >= 0 || input.value || files.length) return message(t.finish);
        editing = index;
        input.value = row.text;
        files = row.files.slice();
        updateForm();
        input.focus();
      }, 'muted');
      const remove = button(t.remove, () => {
        if (editing >= 0) return message(t.finish);
        if (remove.textContent !== t.confirm) {
          remove.textContent = t.confirm;
          remove.onblur = () => { remove.textContent = t.remove; };
          return;
        }
        void commit(rows.filter(r => r !== row));
      }, 'muted');
      actions.append(handle, el('span', 'right'), edit, remove, button(t.insert, () => insert([row]), 'insert'));
      card.append(actions);
      list.append(card);
    });
  }

  render();
  void host.draftCount(session).then(result => {
    if (current() && !result.offline && !request) updateBadge(result.count);
  });
  return { pane, sync, show, dispose() { disposed = true; style.remove(); shortcut.remove(); pane.remove(); } };
}
