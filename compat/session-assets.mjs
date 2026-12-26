export function createSessionAssets({
  el, svgDomIcon, createDraftClipboard, active, fiber, conversationApi, findStepNavigator, loadHistory, indexSessionAssets, loadedImages,
}) {
  const style = el('style', '', `
    #agy-assets-toggle { -webkit-app-region:no-drag; width:auto; gap:4px; padding:0 7px; font-size:12px }
    #agy-assets-toggle[aria-expanded=true] { color:var(--link); background:var(--secondary) }
    #agy-assets, #agy-asset-preview { display:flex; flex-direction:column; background:var(--card); color:var(--foreground);
      font-size:13px; line-height:1.5; min-height:0; overflow:hidden; -webkit-app-region:no-drag; box-sizing:border-box }
    #agy-assets { width:min(378px,38%); min-width:310px; flex:none; padding:14px 15px 0; border-left:1px solid var(--border);
      background:color-mix(in srgb,var(--card) 75%,var(--muted)); position:relative; z-index:4 }
    #agy-assets.overlay { position:absolute; right:0; inset-block:0; min-width:0; width:min(378px,100%); box-shadow:-6px 0 20px #0001 }
    :is(#agy-assets,#agy-asset-preview) :is(header,footer,nav,.heading,.bar) { display:flex; align-items:center; gap:6px; flex:none }
    :is(#agy-assets,#agy-asset-preview) button { display:flex; align-items:center; justify-content:center; gap:6px; cursor:pointer;
      min-height:28px; min-width:0; padding:4px 6px; border-radius:7px; text-align:left; font-size:inherit }
    :is(#agy-assets,#agy-asset-preview) button:focus-visible { outline:2px solid var(--link); outline-offset:-2px }
    :is(#agy-assets,#agy-asset-preview) button:hover { background:var(--secondary) }
    :is(#agy-assets,#agy-asset-preview) svg { flex:none }
    :is(#agy-assets,#agy-asset-preview) :is(.right,time) { margin-left:auto; flex:none }
    :is(#agy-assets,#agy-asset-preview) .muted, #agy-assets time { color:var(--muted-foreground); font-size:12px }
    :is(#agy-assets,#agy-asset-preview) .clip { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0 }
    #agy-assets header { margin-bottom:12px }
    #agy-assets header strong { font-size:16px; font-weight:600 }
    #agy-assets .count { background:var(--muted); color:var(--muted-foreground); font-size:11px; font-weight:500;
      font-variant-numeric:tabular-nums; padding:1px 6px; border-radius:6px }
    #agy-assets input { display:block; width:100%; min-height:32px; border-radius:8px; padding:5px 9px; margin-bottom:10px;
      background:var(--background); border:1px solid var(--border); color:inherit; outline-color:var(--link); font-size:13px }
    #agy-assets [hidden] { display:none }
    #agy-assets nav { background:var(--muted); border-radius:10px; padding:3px; gap:2px }
    #agy-assets nav button { flex:1; color:var(--muted-foreground); white-space:nowrap; padding:5px 2px }
    #agy-assets nav [aria-pressed=true] { background:var(--card); color:var(--link); font-weight:600; box-shadow:0 1px 4px #0002 }
    #agy-assets .shelf { overflow:auto; overscroll-behavior:contain; padding:3px 3px 20px; margin:0 -3px; scrollbar-width:thin }
    #agy-assets section { padding:11px 0 }
    #agy-assets section+section { border-top:1px solid var(--border) }
    #agy-assets .heading { margin-bottom:5px }
    #agy-assets .heading button:first-child { font-weight:600; font-size:14px; padding-left:0 }
    #agy-assets .row { justify-content:flex-start; width:100%; gap:9px; min-height:32px }
    #agy-assets .row[aria-current=true], #agy-assets .card-item[aria-current=true] { background:color-mix(in srgb,var(--link) 10%,var(--card)); color:var(--link) }
    #agy-assets .number { color:var(--muted-foreground); font-size:11px; font-variant-numeric:tabular-nums; min-width:17px; text-align:center }
    #agy-assets .row img { width:34px; height:26px; object-fit:cover; border-radius:5px }
    #agy-assets .row[data-kind=brain] svg { color:var(--link) }
    #agy-assets [data-kind=html] svg { color:light-dark(#cb632c,#f6a36c) }
    #agy-assets .grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:9px; padding:2px 1px }
    #agy-assets .grid.photos { grid-template-columns:repeat(4,minmax(0,1fr)); gap:7px }
    #agy-assets .card-item { display:block; border-radius:10px; overflow:hidden; border:1px solid var(--border); padding:0; background:var(--card) }
    #agy-assets .card-item:hover { box-shadow:0 0 0 2px var(--border) }
    #agy-assets .card-item :is(img,canvas) { display:block; width:100%; aspect-ratio:1.25; object-fit:cover; font-size:11px }
    #agy-assets .row canvas { width:34px; height:26px; object-fit:contain }
    #agy-assets .empty-group { padding:5px 0 5px 22px; color:var(--muted-foreground); font-size:12px }
    #agy-assets .album-card { min-width:0; border-radius:10px; border:1px solid var(--border); background:var(--card); overflow:hidden }
    #agy-assets .album-card .card-item { width:100%; border:none; border-radius:0; background:var(--muted) }
    #agy-assets .album-card :is(img,canvas) { object-fit:contain }
    #agy-assets .album-card footer { font-size:11px; gap:1px; padding:3px 6px; color:var(--muted-foreground); flex-wrap:wrap }
    #agy-assets .album-card footer button { color:var(--link); padding:2px }
    #agy-assets .filters { margin:8px 0 12px }
    #agy-assets .filters button { font-size:12px }
    #agy-assets .caption { display:flex; align-items:center; padding:7px; gap:5px; font-size:12px; border-top:1px solid var(--border) }
    #agy-assets .thumb { display:grid; place-items:center; width:100%; aspect-ratio:1.9; overflow:hidden; position:relative;
      background:var(--muted); color:var(--muted-foreground); font-size:12px }
    #agy-assets .thumb iframe { width:500%; height:500%; transform-origin:0 0; transform:scale(.2); position:absolute; inset:0;
      pointer-events:none; border:0; max-width:none; background:var(--card) }
    #agy-assets .round { position:relative; border-left:1px solid var(--border); margin:17px 0 12px 6px; padding-left:14px }
    #agy-assets .round:before { content:''; position:absolute; left:-4px; top:5px; border-radius:50%; background:var(--link); width:7px; height:7px }
    #agy-assets .round .row { align-items:flex-start; padding-left:3px }
    #agy-assets .round .row[data-kind=inputs] .clip { white-space:pre-wrap; overflow-wrap:anywhere; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:4 }
    #agy-assets .round strong, #agy-assets .round .turn-title { font-weight:600 }
    #agy-assets .round .turn-title { padding:0 3px; min-height:22px; color:var(--link) }
    #agy-assets .notice { text-align:center; padding:14px 4px; color:var(--muted-foreground); font-size:12px }
    #agy-asset-preview { position:absolute; inset:0; z-index:3; padding:16px; gap:12px; background:var(--background) }
    #agy-asset-preview.wide { z-index:5 }
    #agy-asset-preview header { font-weight:500; flex-wrap:wrap }
    #agy-asset-preview :is(header,footer) button { white-space:nowrap }
    #agy-asset-preview .media { flex:1; overflow:auto; overscroll-behavior:contain; background:var(--card);
      border:1px solid var(--border); border-radius:10px; display:grid; place-items:center; grid-template:minmax(0,1fr) / minmax(0,1fr) }
    #agy-asset-preview iframe { width:100%; height:100%; border:none }
    #agy-asset-preview img { max-width:100%; max-height:100%; cursor:zoom-in; object-fit:contain }
    #agy-asset-preview img.zoom { max-width:none; max-height:none; place-self:start; cursor:zoom-out }
    #agy-asset-preview .media > pre { place-self:start stretch; padding:18px; white-space:pre-wrap; overflow-wrap:anywhere; font-family:inherit; font-size:14px; line-height:1.8; user-select:text }
    #agy-asset-preview .markdown { align-self:start; width:100%; max-width:880px; min-width:0; box-sizing:border-box;
      padding:clamp(16px,3vw,38px); font-size:14px; line-height:1.75; user-select:text; overflow-wrap:anywhere }
    #agy-asset-preview .markdown :is(h1,h2,h3,h4,h5,h6) { margin:1.4em 0 .55em; font-weight:650; line-height:1.35 }
    #agy-asset-preview .markdown h1 { font-size:1.75em }
    #agy-asset-preview .markdown h2 { font-size:1.45em; border-bottom:1px solid var(--border); padding-bottom:.4em }
    #agy-asset-preview .markdown h3 { font-size:1.22em }
    #agy-asset-preview .markdown > :first-child { margin-top:0 }
    #agy-asset-preview .markdown :is(p,ul,ol,pre,blockquote,table,details,hr) { margin:0 0 1em }
    #agy-asset-preview .markdown :is(ul,ol) { padding-left:1.55em; list-style:revert }
    #agy-asset-preview .markdown li :is(ul,ol,p) { margin:0 }
    #agy-asset-preview .markdown blockquote { padding-left:1em; border-left:3px solid var(--border); color:var(--muted-foreground) }
    #agy-asset-preview .markdown code { font: .91em/1.6 ui-monospace,monospace; padding:.14em .33em; background:var(--muted); border-radius:4px }
    #agy-asset-preview .markdown pre { padding:14px; background:var(--muted); border-radius:9px; white-space:pre; overflow-x:auto }
    #agy-asset-preview .markdown pre code { padding:0 }
    #agy-asset-preview .markdown table { display:block; overflow-x:auto; border-collapse:collapse; max-width:100%; font-size:13px; font-variant-numeric:tabular-nums }
    #agy-asset-preview .markdown :is(th,td) { padding:7px 11px; border:1px solid var(--border); vertical-align:top; min-width:4em }
    #agy-asset-preview .markdown th { background:var(--muted); font-weight:600 }
    #agy-asset-preview .markdown :is(th,td)[align=right] { text-align:right }
    #agy-asset-preview .markdown details { padding:10px 14px; border-radius:8px; border:1px solid var(--border) }
    #agy-asset-preview .markdown summary { cursor:pointer; font-weight:500 }
    #agy-asset-preview .markdown details[open] summary { margin-bottom:.8em }
    #agy-asset-preview footer { flex-wrap:wrap; font-size:12px }
    #agy-asset-preview .action { color:var(--link); border:1px solid var(--border); padding:6px 10px }
  `);
  const paths = {
    panel: 'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1 M14 3v18',
    clipboard: 'M9 5H5v17h14V5h-4 M9 3h6v4H9z M9 12h6 M9 16h4',
    search: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0 M16 16l6 6',
    refresh: 'M21 4v6h-6 M20 9a9 9 0 1 0 .5 5',
    close: 'M6 6l12 12M6 18 18 6',
    types: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    turns: 'M4 3v15h5M4 8h5M13 6h8v4h-8zM13 16h8v4h-8z',
    recent: 'M3 4v6h6 M3 10a9 9 0 1 1 1 7 M12 7v5l3 2',
    html: 'M8 6l-6 6 6 6M16 6l6 6-6 6M14 3l-4 18',
    brain: 'M5 2h9l5 5v15H5z M14 2v6h5 M8 12h8M8 16h6',
    images: 'M3 3h18v18H3zM3 17l5-5 4 4 4-5 5 6M11 8a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    down: 'M6 9l6 6 6-6', next: 'M9 6l6 6-6 6', previous: 'M15 6l-6 6 6 6',
    expand: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
  };
  function icon(name, size = 15) {
    const svg = svgDomIcon(paths[name], size);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', 1.75);
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    return svg;
  }

  function button(label, action, cls = '', symbol) {
    const b = el('button', cls, label);
    b.type = 'button';
    b.onclick = action;
    if (symbol) b.prepend(icon(symbol));
    return b;
  }
  function tool(name, action, label = t[name]) {
    const b = button('', action, 'muted', name);
    b.title = label;
    b.setAttribute('aria-label', label);
    return b;
  }
  const trigger = button('', () => toggle(!opened));
  trigger.id = 'agy-assets-toggle';
  trigger.dataset.testid = 'agy-session-assets';
  const rail = el('aside');
  rail.id = 'agy-assets';
  const shelf = el('div', 'shelf');
  const tabs = el('nav');
  const count = el('span', 'count');
  const search = el('input');
  search.type = 'search';
  search.hidden = true;
  search.oninput = () => { shelf.scrollTop = 0; render(); };
  const preview = el('div');
  preview.id = 'agy-asset-preview';
  const folded = new Set();
  const expanded = new Set();
  const labels = { html: 'HTML', brain: 'Brain' };
  const limits = { inputs: 4, html: 2, brain: 4, images: 4 };
  let clipboard, t, gallery, viewport, session, view, host, opened = false, timer;
  let model, selection, tab = 'types', ticket = 0, loading = false, warnings = [];
  let length, fallback, older, folder, markdownRoot, filter = 'all';
  const folderEntries = new Map();
  const resize = new ResizeObserver(layout);
  const thumbs = new IntersectionObserver(changes => {
    for (const change of changes) {
      if (!change.isIntersecting) continue;
      thumbs.unobserve(change.target);
      void showFile(change.target, change.target.asset, true);
    }
  }, { root: shelf });

  function layout() {
    const overlay = host === view || host.clientWidth < 735;
    rail.classList.toggle('overlay', overlay);
    preview.style.right = preview.classList.contains('wide') || overlay ? '0' : rail.offsetWidth + 'px';
    if (overlay && preview.isConnected) preview.style.zIndex = '5';
    else preview.style.removeProperty('z-index');
  }

  function brainDirectory() {
    let home, segments;
    for (let f = fiber(viewport); f && !(home && segments); f = f.return) {
      for (let d = f.dependencies?.firstContext; d; d = d.next) {
        home ??= d.memoizedValue?.homeDirUri;
        segments ??= d.memoizedValue?.appDataDirPathSegments;
      }
    }
    if (home?.scheme === 'file' && Array.isArray(segments) && /^[\w-]+$/.test(session)) {
      return [home, ...segments, 'brain', session].join('/');
    }
  }

  function stepCount() {
    for (let f = fiber(viewport); f; f = f.return) {
      const p = f.memoizedProps;
      if (p?.conversationId === session && p.trajectorySlice) return p.trajectorySlice.totalStepsLength;
    }
  }

  async function refresh() {
    if (loading || !opened || !active()) return;
    const seq = ++ticket;
    loading = true;
    length = stepCount();
    folder = brainDirectory();
    folderEntries.clear();
    const api = conversationApi();
    if (!model) shelf.replaceChildren(el('p', 'notice', t.reading));
    const [history, dir] = await Promise.allSettled([
      loadHistory(), folder && api?.readDir?.({ uri: folder }),
    ]);
    if (seq !== ticket) return;
    loading = false;
    if (!active()) return;
    const { steps = [], images = [] } = history.value || {};
    const entries = dir.value?.entries;
    warnings = [];
    fallback = !history.value;
    if (!history.value) warnings.push(t.noHistory);
    if (!entries) warnings.push(t.noFiles);
    if (entries) folderEntries.set(folder, Promise.resolve(entries));
    model = indexSessionAssets({ session, steps, images, entries: entries || [], directory: folder, attachmentLabel: t.attachment });
    syncImages(true);
  }

  function syncImages(initial = false) {
    if (!opened || !model) return;
    const data = loadedImages();
    older = data.older;
    const history = model.images.filter(item => !item.img);
    const keys = new Set(history.map(item => item.key));
    const extra = data.items.filter(({ img, role }) => !keys.has(role + new URL(img.src, location.href).pathname))
      .map(({ img, role }, i) => ({ img, role, name: gallery[role] + ' ' + (i + 1), kind: 'images' }));
    if (!initial && !fallback && !extra.length && history.length === model.images.length) return;
    model.images = [...history, ...extra];
    model.recent = [...model.recent.filter(item => !item.img), ...extra];
    model.unlinked = [...model.unlinked.filter(item => !item.img), ...extra];
    render();
  }

  function clearDocument() {
    markdownRoot?.unmount();
    markdownRoot = null;
  }

  function closePreview() {
    clearDocument();
    preview.remove();
    preview.replaceChildren();
    preview.classList.remove('wide');
    selection = null;
    shelf.querySelector('[aria-current=true]')?.removeAttribute('aria-current');
  }

  function jump(item) {
    if (!active()) return;
    if (item.img && viewport.contains(item.img)) {
      toggle(false);
      item.img.scrollIntoView({ block: 'center', inline: 'nearest' });
      item.img.animate([{ outline: '3px solid var(--link)' }, { outline: '3px solid transparent' }], 1600);
      return;
    }
    const navigate = findStepNavigator();
    if (!navigate) {
      const status = el('div', 'notice', t.noJump);
      shelf.prepend(status);
      setTimeout(() => status.remove(), 3000);
      return;
    }
    closePreview();
    if (rail.classList.contains('overlay')) toggle(false);
    else highlight(item);
    navigate(item);
  }

  function highlight(item) {
    selection = item;
    for (const b of shelf.querySelectorAll('button[data-step]')) {
      b.setAttribute('aria-current', String(b.asset.kind === item.kind && b.asset.step === item.step &&
        b.asset.uri === item.uri && b.asset.name === item.name));
    }
  }

  function previewStyle(fragment) {
    const classes = new Set();
    for (const node of fragment.querySelectorAll('[class]')) {
      for (const cls of node.classList) classes.add('.' + CSS.escape(cls));
    }
    const utilities = [];
    for (const sheet of document.styleSheets) {
      if (!sheet.href?.startsWith(location.origin + '/')) continue;
      const layer = Array.from(sheet.cssRules).find(rule => rule.name === 'utilities');
      if (!layer) continue;
      for (const rule of layer.cssRules) {
        if (classes.has(rule.selectorText)) utilities.push(rule.cssText);
      }
    }
    const css = utilities.join('\n');
    const keys = new Set(['--background', '--foreground', '--muted', '--muted-foreground', '--card', '--card-border',
      '--border', '--link', '--primary', '--secondary', '--radius', '--spacing']);
    for (const [, key] of css.matchAll(/var\((--[\w-]+)/g)) keys.add(key);
    const theme = getComputedStyle(rail);
    const vars = Array.from(keys, key => key + ':' + theme.getPropertyValue(key)).join(';');
    return ':root{' + vars + '}body{font:14px/1.55 system-ui;color:var(--foreground);overflow-wrap:anywhere}' +
      'img,svg{max-width:100%}*{box-sizing:border-box}' + css;
  }

  function fileFrame(source, item, small) {
    const frame = el('iframe');
    frame.title = item.name;
    frame.setAttribute('sandbox', '');
    frame.referrerPolicy = 'no-referrer';
    if (small) frame.tabIndex = -1;
    const csp = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'";
    const template = el('template');
    template.innerHTML = source;
    const fragment = template.content;
    fragment.querySelectorAll('script,meta,base,iframe,object,embed,link,frame,template,foreignObject').forEach(n => n.remove());
    for (const node of fragment.querySelectorAll('a,area')) {
      node.removeAttribute('href');
      node.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
    }
    frame.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="' + csp + '">' +
      '<style>' + previewStyle(fragment) + '</style>' +
      template.innerHTML;
    return frame;
  }

  async function nestedFile(item, id) {
    let parent = folder;
    const parts = item.path.split('/');
    for (const [i, name] of parts.entries()) {
      if (id !== session || !active() || !opened) throw new Error('Conversation changed');
      if (!folderEntries.has(parent)) {
        folderEntries.set(parent, conversationApi().readDir({ uri: parent }).then(result => result.entries));
      }
      const entries = await folderEntries.get(parent);
      const type = i === parts.length - 1 ? 1 : 2;
      const entry = entries.find(e => e.fileType === type &&
        (e.uri === parent + '/' + name || e.uri === parent + '/' + encodeURIComponent(name)));
      if (!entry) throw new Error('File missing');
      parent = entry.uri;
    }
    return parent;
  }

  function renderDocument(target, item, source) {
    // boundary: only enable raw Markdown extensions with the host's sanitizer present.
    const plugins = ['react-markdown', 'remark-gfm', 'rehype-raw', 'rehype-sanitize'].map(key => window[key]?.default);
    if (!/\.(md|markdown)$/i.test(item.name) || !plugins.every(Boolean)) {
      target.replaceChildren(el('pre', '', source));
      return;
    }
    const [Markdown, gfm, raw, sanitize] = plugins;
    const article = el('article', 'markdown');
    target.replaceChildren(article);
    markdownRoot = window.ReactDOM.createRoot(article);
    markdownRoot.render(window.React.createElement(Markdown, {
      remarkPlugins: [gfm], rehypePlugins: [raw, sanitize],
      allowedElements: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'em', 'strong', 'del', 'blockquote',
        'ul', 'ol', 'li', 'pre', 'code', 'kbd', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'details', 'summary',
        'span', 'div', 'sup', 'sub', 'b', 'i', 's', 'ins', 'dl', 'dt', 'dd'],
      unwrapDisallowed: true,
    }, source));
  }

  async function showFile(target, item, small = false) {
    const id = session;
    try {
      const uri = item.nested ? await nestedFile(item, id) : item.uri;
      if (!target.isConnected || session !== id || !active()) return;
      const { content, truncated } = await conversationApi().readFile({ uri });
      if (!target.isConnected || session !== id || !active()) return;
      if (truncated || content.length > 4 * 1024 * 1024) throw new Error('Preview too large');
      const source = new TextDecoder().decode(content);
      if (item.kind === 'html') target.replaceChildren(fileFrame(source, item, small));
      else renderDocument(target, item, source);
    } catch {
      if (target.isConnected && session === id) target.textContent = t.unavailable;
    }
  }

  function image(item) {
    if (item.img) {
      if (!item.img.naturalWidth) return el('span', 'muted', gallery.unavailable);
      const canvas = el('canvas');
      const scale = Math.min(1, 360 / Math.max(item.img.naturalWidth, item.img.naturalHeight));
      canvas.width = Math.max(1, Math.round(item.img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(item.img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(item.img, 0, 0, canvas.width, canvas.height);
      return canvas;
    }
    const img = el('img');
    img.alt = gallery.unavailable;
    img.loading = 'lazy';
    img.src = item.src;
    return img;
  }

  function quote(item, message, control) {
    if (!active()) return;
    const input = Array.from(view.querySelectorAll('[contenteditable=true]')).find(node => !viewport.contains(node));
    const editor = input?.__lexicalEditor;
    const reference = '[' + item.name.replace(/[[\]\\]/g, '\\$&') + '](<' + item.uri.replaceAll('>', '%3E') + '>)';
    const root = editor?.getEditorState()._nodeMap.get('root');
    if (root?.selectEnd && !editor.isComposing() && editor.isEditable()) {
      const prefix = input.textContent ? '\n' : '';
      editor.update(() => root.selectEnd().insertRawText(prefix + reference + ' '));
      closePreview();
      if (rail.classList.contains('overlay')) toggle(false);
      input.focus();
    } else {
      message.textContent = t.noEditor;
      control.textContent = t.copy;
      control.onclick = async () => {
        try {
          await navigator.clipboard.writeText(reference);
          message.textContent = t.copied;
        } catch { message.textContent = t.failed; }
      };
    }
  }

  function open(item) {
    if (!active()) return;
    if (item.kind === 'inputs') return jump(item);
    if (item.img) {
      if (viewport.contains(item.img)) {
        toggle(false);
        item.img.click();
      }
      return;
    }
    clearDocument();
    highlight(item);
    const header = el('header');
    const title = el('span', 'clip', item.name);
    title.title = item.name;
    header.append(button(t.back, closePreview, 'muted', 'previous'), title, el('span', 'right'));
    if (item.kind === 'html') header.append(el('span', 'muted', t.static));
    header.append(tool('expand', () => { preview.classList.toggle('wide'); layout(); }));
    const media = el('div', 'media');
    const bar = el('footer');
    preview.replaceChildren(header, media, bar);
    host.append(preview);
    layout();
    if (item.kind === 'images') {
      const img = image(item);
      img.dataset.testid = 'gallery-preview';
      img.onclick = () => img.classList.toggle('zoom');
      media.append(img);
      const pics = visibleImages();
      const pos = pics.indexOf(item);
      if (pics.length > 1) {
        bar.append(tool('previous', () => open(pics[(pos + pics.length - 1) % pics.length])),
          el('span', 'muted', (pos + 1) + ' / ' + pics.length), tool('next', () => open(pics[(pos + 1) % pics.length])));
      }
    } else if (item.missing) {
      media.textContent = t.unavailable;
    } else {
      media.textContent = t.reading;
      void showFile(media, item);
    }
    const message = el('span', 'muted');
    const add = button(t.quote, () => quote(item, message, add), 'action');
    bar.append(message, el('span', 'right'));
    if (item.step != null) bar.append(button(gallery.jump, () => jump(item)));
    if (!item.missing) bar.append(add);
  }

  function row(item, card = false) {
    const b = button('', () => open(item), card ? 'card-item' : 'row');
    b.asset = item;
    b.dataset.kind = item.kind;
    b.dataset.step = item.step ?? '';
    const label = item.name + (item.attachments?.length ? ' · ' + item.attachments.join('、') : '');
    b.title = item.path || label;
    b.setAttribute('aria-label', label);
    if (item.kind === 'images') {
      b.append(image(item));
      b.disabled = !!item.img && !item.img.naturalWidth;
      b.title = gallery[item.role] + ' · ' + item.name;
      if (card) return b;
    }
    const name = el('span', 'clip', label);
    if (item.nested) name.textContent = item.path.split('/').slice(-2).join('/');
    if (item.kind === 'html' && card) {
      const thumb = el('span', 'thumb', 'HTML');
      thumb.asset = item;
      if (item.missing) thumb.textContent = t.unavailable;
      else thumbs.observe(thumb);
      const caption = el('span', 'caption');
      caption.append(icon('html'), name);
      b.append(thumb, caption);
      return b;
    }
    if (item.kind === 'inputs') b.append(el('span', 'number', String(item.round).padStart(2, '0')));
    else if (item.kind !== 'images') b.append(icon(item.kind, 16));
    b.append(name);
    if (item.time && (tab === 'recent' || item.kind === 'brain')) {
      const date = new Date(item.time);
      const stamp = el('time', '', date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }));
      stamp.title = date.toLocaleString();
      b.append(stamp);
    }
    return b;
  }

  function category(kind, list) {
    const section = el('section');
    const head = el('div', 'heading');
    const hidden = folded.has(kind);
    const full = expanded.has(kind);
    const toggleSet = set => {
      if (set.has(kind)) set.delete(kind);
      else set.add(kind);
      render();
    };
    const label = button(labels[kind] || t[kind], () => toggleSet(folded), '', hidden ? 'next' : 'down');
    label.setAttribute('aria-expanded', String(!hidden));
    label.append(el('span', 'count', list.length));
    head.append(label);
    section.append(head);
    if ((kind === 'images' && list.length) || list.length > limits[kind]) {
      const more = button(kind === 'images' ? t.allPhotos : full ? t.less : t.more, kind === 'images' ? () => {
        filter = 'all';
        tab = 'photos';
        shelf.scrollTop = 0;
        render();
      } : () => toggleSet(expanded), 'muted right');
      more.append(icon('next', 13));
      head.append(more);
    }
    if (hidden) return section;
    if (!list.length) {
      section.append(el('div', 'empty-group', t.emptyGroup[kind]));
      return section;
    }
    const cards = kind === 'images' || kind === 'html';
    const body = el('div', cards ? 'grid' + (kind === 'images' ? ' photos' : '') : '');
    const items = full ? list : ['inputs', 'images'].includes(kind) ? list.slice(-limits[kind]) : list.slice(0, limits[kind]);
    body.append(...items.map(item => row(item, cards)));
    section.append(body);
    return section;
  }

  function round({ input, items }) {
    const group = el('div', 'round');
    group.append(input ? button(t.turn.replace('{n}', input.round), () => jump(input), 'turn-title') : el('strong', '', t.unlinked));
    if (input) group.append(row(input));
    group.append(...items.map(item => row(item)));
    return group;
  }

  function visibleImages() {
    const query = search.value.trim().toLowerCase();
    return model.images.filter(item => (tab !== 'photos' || filter === 'all' || item.role === filter) &&
      (!query || item.name.toLowerCase().includes(query)));
  }

  function album() {
    const group = el('div');
    group.id = 'agy-gallery';
    group.append(button(t.returnToAssets, () => { tab = 'types'; render(); }, 'muted', 'previous'));
    const filters = el('nav', 'filters');
    filters.setAttribute('aria-label', t.photos);
    for (const key of ['all', 'user', 'agent']) {
      const total = model.images.filter(item => key === 'all' || item.role === key).length;
      const b = button(gallery[key] + ' ' + total, () => { filter = key; render(); });
      b.dataset.filter = key;
      b.setAttribute('aria-pressed', String(filter === key));
      filters.append(b);
    }
    const photos = el('div', 'grid');
    for (const item of visibleImages()) {
      const tile = el('figure', 'album-card');
      const footer = el('footer', '', gallery[item.role]);
      footer.append(button(gallery.jump, () => jump(item), 'right'));
      tile.append(row(item, true), footer);
      photos.append(tile);
    }
    group.append(filters, photos.childElementCount ? photos : el('p', 'notice', gallery.empty));
    return group;
  }

  function selectTab(key) {
    closePreview();
    tab = key;
    const drafts = tab === 'clipboard';
    tabs.hidden = tab === 'photos';
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
    shelf.hidden = drafts;
    search.hidden = true;
    search.value = '';
    for (const control of rail.querySelectorAll('header .asset-only')) control.hidden = drafts;
    if (clipboard) clipboard.show(drafts);
    shelf.scrollTop = 0;
    render();
  }

  function render() {
    if (!model) return;
    thumbs.disconnect();
    count.textContent = model.recent.length;
    if (tab === 'clipboard') return;
    const query = search.value.trim().toLowerCase();
    const matches = ({ path, name, attachments = [] }) =>
      !query || [path || name, ...attachments].some(value => value.toLowerCase().includes(query));
    const nodes = [];
    tabs.hidden = tab === 'photos';
    if (tab === 'photos') {
      nodes.push(album());
    } else if (tab === 'types') {
      for (const kind of Object.keys(limits)) {
        const list = model[kind].filter(matches);
        if (list.length || !query) nodes.push(category(kind, list));
      }
    } else if (tab === 'turns') {
      for (const turn of model.turns) {
        if (matches(turn.input) || turn.items.some(matches)) nodes.push(round(turn));
      }
      const loose = model.unlinked.filter(matches);
      if (loose.length) nodes.push(round({ items: loose }));
    } else {
      nodes.push(...model.recent.filter(matches).map(item => row(item)));
    }
    if (!nodes.length && !warnings.length) nodes.push(el('p', 'notice', query ? t.noHits : t.empty));
    shelf.replaceChildren(...warnings.map(msg => el('p', 'notice', msg)), ...nodes);
    if (fallback && older) {
      const more = button(gallery.older, () => {
        if (active() && viewport.contains(older)) older.click();
      });
      more.disabled = older.getAttribute('aria-disabled') === 'true';
      more.dataset.action = 'older';
      shelf.append(more);
    }
    if (selection) highlight(selection);
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
  }

  function toggleSearch() {
    search.hidden = !search.hidden;
    if (search.hidden) {
      search.value = '';
      render();
    } else search.focus();
  }
  function escape(event) {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (preview.isConnected) closePreview();
    else if (!search.hidden) toggleSearch();
    else toggle(false);
    event.stopPropagation();
  }
  rail.onkeydown = preview.onkeydown = escape;

  function unmount() {
    ticket++;
    clearInterval(timer);
    resize.disconnect();
    thumbs.disconnect();
    loading = false;
    closePreview();
    rail.remove();
    clipboard?.show(false);
    model = null;
    folderEntries.clear();
    older = null;
    filter = 'all';
    if (tab === 'photos') tab = 'types';
    count.textContent = '';
    search.hidden = true;
    search.value = '';
    folded.clear();
    expanded.clear();
    shelf.replaceChildren();
    shelf.scrollTop = 0;
  }

  function toggle(value) {
    opened = value;
    trigger.setAttribute('aria-expanded', String(opened));
    if (!opened) return unmount();
    host.append(rail);
    resize.observe(host);
    layout();
    if (tab === 'clipboard') selectTab(tab);
    void refresh();
    timer = setInterval(() => {
      if (active() && !loading && stepCount() !== length) void refresh();
    }, 3000);
  }

  function dispose() {
    unmount();
    clipboard?.dispose();
    clipboard = null;
    tab = 'types';
    trigger.remove();
    style.remove();
    viewport = view = host = null;
  }

  function sync(anchor, next, id, text) {
    if (viewport !== next || session !== id || gallery.title !== text.title) {
      viewport = next;
      view = viewport.closest('[data-testid=conversation-view]');
      host = view.closest('[data-testid=overview-panel-host]') || view;
      session = id;
      gallery = text;
      t = text.assets;
      trigger.className = anchor?.className || '';
      trigger.title = t.title;
      trigger.setAttribute('aria-label', t.title);
      trigger.replaceChildren(icon('panel', 17), el('span', '', t.label));
      rail.setAttribute('aria-label', t.title);
      const header = el('header');
      const tools = el('div', 'bar asset-only');
      tools.append(tool('search', toggleSearch), tool('refresh', refresh));
      count.className = 'count asset-only';
      header.append(el('strong', '', t.title), count, el('span', 'right'), tools, tool('close', () => toggle(false), gallery.close));
      clipboard = createDraftClipboard?.({
        el, button, icon, view, session, active, fiber, t: t.drafts,
        open: () => {
          if (opened) selectTab('clipboard');
          else { tab = 'clipboard'; toggle(true); }
        },
        inserted: () => { if (rail.classList.contains('overlay')) toggle(false); },
      });
      search.placeholder = t.search;
      search.setAttribute('aria-label', t.search);
      const keys = ['types', 'turns', 'recent'];
      if (clipboard) keys.push('clipboard');
      tabs.replaceChildren(...keys.map(key => {
        const b = button(t[key], () => selectTab(key), '', key);
        b.dataset.tab = key;
        return b;
      }));
      shelf.hidden = false;
      rail.replaceChildren(header, search, tabs, shelf);
      if (clipboard) rail.append(clipboard.pane);
      document.head.append(style);
      toggle(opened);
    }
    clipboard?.sync();
    if (!anchor) trigger.remove();
    else if (trigger.nextElementSibling !== anchor) anchor.before(trigger);
  }

  return { dispose, sync, syncImages };
}
