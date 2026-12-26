export function createSessionGallery({ currentChatId, el, svgDomIcon }) {
  const uploads = '[data-testid="user-message-media-scroll"]';
  const cards = '[data-testid="agent-response"] [data-testid="media-card-frame"]';
  const images = uploads + ' button img:not([data-testid="user-message-video-preview"]), ' + cards + ' img';
  const history = '[data-testid="load-older-messages-button"]';
  const icon = 'M160-120q-40 0-40-40v-640q0-40 40-40h640q40 0 40 40v640q0 40-40 40H160Zm32-72h576v-576H192v576Zm58-72 162-216 108 144 68-90 122 162H250Zm358-268a70 70 0 1 0 0-140 70 70 0 0 0 0 140Z';
  const style = el('style', '', `
    #agy-gallery-toggle { -webkit-app-region:no-drag; width:auto; gap:4px; padding:0 7px; font-size:12px; font-variant-numeric:tabular-nums }
    #agy-gallery-toggle[aria-expanded=true] { background:var(--secondary); color:var(--link) }
    #agy-gallery { position:fixed; inset:44px 12px auto auto; margin:0; padding:14px; width:min(360px,calc(100vw - 24px)); max-height:calc(100vh - 56px);
      color:var(--foreground); background:var(--card); border:1px solid var(--border); border-radius:16px; box-shadow:0 12px 36px #0002; font-size:13px }
    #agy-gallery:popover-open { display:flex; flex-direction:column; gap:12px }
    #agy-gallery header, #agy-gallery footer, #agy-gallery nav { display:flex; align-items:center; justify-content:space-between; gap:4px }
    #agy-gallery header { font-weight:600; font-size:15px }
    #agy-gallery button { cursor:pointer; border-radius:8px; padding:5px 7px; font-size:12px }
    #agy-gallery button:focus-visible { outline:2px solid var(--link); outline-offset:-2px }
    #agy-gallery button:hover { background:var(--secondary) }
    #agy-gallery nav { padding:3px; border-radius:10px; background:var(--muted) }
    #agy-gallery nav button { flex:1; white-space:nowrap; padding:5px 2px }
    #agy-gallery nav button[aria-pressed=true] { background:var(--card); box-shadow:0 1px 4px #0002; font-weight:600; color:var(--link) }
    #agy-gallery section { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; overflow:auto; overscroll-behavior:contain; max-height:60vh }
    #agy-gallery section p { grid-column:1/-1; text-align:center; padding:32px 0; color:var(--muted-foreground) }
    #agy-gallery figure { margin:0; padding:3px; border:1px solid var(--border); border-radius:12px }
    #agy-gallery figure > button { display:grid; place-items:center; width:100%; aspect-ratio:4/3; background:var(--muted); padding:0; overflow:hidden }
    #agy-gallery.viewing { width:min(960px,calc(100vw - 24px)) }
    #agy-gallery.viewing :is(nav,section,footer), #agy-gallery:not(.viewing) .agy-gallery-viewer { display:none }
    #agy-gallery .agy-gallery-viewer { overflow:auto; overscroll-behavior:contain }
    #agy-gallery .agy-gallery-viewer button { color:var(--link); display:block; position:sticky; top:0; left:0; background:var(--card) }
    #agy-gallery .agy-gallery-viewer img { display:block; margin:auto; max-width:100%; max-height:calc(100vh - 180px); cursor:zoom-in }
    #agy-gallery .agy-gallery-viewer img.zoomed { max-width:none; max-height:none; cursor:zoom-out }
    #agy-gallery figure img { min-height:0; max-height:118px }
    #agy-gallery figure img, #agy-gallery canvas { width:100%; height:100%; object-fit:contain }
    #agy-gallery footer { font-size:11px; color:var(--muted-foreground); padding-left:5px }
    #agy-gallery footer button { color:var(--link) }
    #agy-gallery > footer[hidden] { display:none }
    #agy-gallery > footer { flex-wrap:wrap; border-top:1px solid var(--border); padding-top:8px }
  `);
  const trigger = el('button');
  trigger.id = 'agy-gallery-toggle';
  trigger.type = 'button';
  trigger.dataset.testid = 'agy-session-gallery';
  const count = el('span');
  trigger.append(svgDomIcon(icon, 18), count);
  const panel = el('div');
  panel.id = 'agy-gallery';
  panel.popover = 'auto';
  panel.setAttribute('role', 'dialog');
  trigger.popoverTargetElement = panel;
  const header = el('header');
  const filters = el('nav');
  const grid = el('section');
  const more = el('footer');
  panel.append(header, filters, grid, more);
  let viewport, session, t, frame;
  let entries = [];
  let filter = 'all';

  let historical = [];
  let request = 0;
  let loading = false;
  let complete = false;
  const viewer = el('div');
  viewer.className = 'agy-gallery-viewer';
  panel.append(viewer);

  function fiber(node) {
    return node?.[Object.keys(node).find(key => key.startsWith('__reactFiber$'))];
  }

  function conversationApi() {
    for (let f = fiber(viewport); f; f = f.return) {
      for (let dep = f.dependencies?.firstContext; dep; dep = dep.next) {
        const api = dep.memoizedValue;
        if (api?.getCascadeTrajectory && api.resolveArtifactUrl) return api;
      }
    }
  }

  function findStepNavigator() {
    const turn = viewport.closest('[data-testid="conversation-view"]').querySelector('[data-testid="conversation-navigator-turn"]');
    for (let f = fiber(turn); f; f = f.return) {
      const p = f.memoizedProps;
      if (p?.conversationId === session && p.navigateTo) return p.navigateTo;
    }
  }

  function readImages(api, steps) {
    const results = new Map();
    function add(uri, role, step) {
      if (!uri?.includes('/brain/' + session + '/')) return;
      const src = api.resolveArtifactUrl(uri)?.getState();
      if (!src) return;
      const url = new URL(src, location.origin);
      if (url.origin !== location.origin || !url.pathname.startsWith('/static/artifacts/' + session + '/')) return;
      const key = role + url.pathname;
      if (!results.has(key)) results.set(key, { role, src, step, key });
    }
    steps.forEach(({ step }, index) => {
      if (step.case !== 'userInput' && step.case !== 'plannerResponse') return;
      const role = step.case === 'userInput' ? 'user' : 'agent';
      for (const item of step.value.media || []) {
        if (item.mimeType.startsWith('image/')) add(item.uri, role, index);
      }
      if (role === 'agent') {
        const text = step.value.modifiedResponse || step.value.response;
        for (const match of text.matchAll(/!\[[^\]\n]*\]\(<?([^>\n]+?\.(?:png|jpe?g|webp|gif|avif))>?(?:\s+"[^"]*")?\)/gi)) {
          add(match[1], role, index);
        }
      }
    });
    return [...results.values()];
  }

  async function loadHistory() {
    if (loading) return;
    const api = conversationApi();
    if (!api) return;
    const seq = ++request;
    loading = true;
    try {
      const { trajectory } = await api.getCascadeTrajectory({ cascadeId: session });
      if (seq !== request || !active() || trajectory?.cascadeId !== session) return;
      historical = readImages(api, trajectory.steps);
      complete = true;
    } catch {
      if (seq === request) complete = false;
    } finally {
      if (seq === request && active()) {
        loading = false;
        collect();
      }
    }
  }

  function showLarge(entry) {
    if (!active()) return;
    const img = el('img');
    img.dataset.testid = 'gallery-preview';
    img.alt = t.unavailable;
    img.src = entry.src;
    const back = button(t.back, closeLarge);
    img.onclick = () => img.classList.toggle('zoomed');
    viewer.replaceChildren(back, img);
    panel.classList.add('viewing');
    back.focus();
  }

  function closeLarge() {
    viewer.replaceChildren();
    panel.classList.remove('viewing');
  }

  function button(label, action) {
    const node = el('button', '', label);
    node.type = 'button';
    node.onclick = action;
    return node;
  }

  function active() {
    return session === currentChatId() && viewport?.isConnected &&
      viewport.closest('[data-testid="conversation-view"]')?.dataset.cascadeId === session;
  }

  function visit(img, jump) {
    panel.hidePopover();
    if (!active() || !viewport.contains(img)) return;
    if (!jump) return img.click();
    img.scrollIntoView({ block: 'center', inline: 'nearest' });
    img.animate([{ outline: '3px solid var(--link)' }, { outline: '3px solid transparent' }], 1600);
  }

  function card(entry, index, navigateTo) {
    const { img, role, src } = entry;
    const tile = el('figure');
    const preview = button('', () => src ? showLarge(entry) : visit(img, false));
    preview.setAttribute('aria-label', t.preview + ' · ' + t[role] + ' ' + (index + 1));
    if (src) {
      const thumb = el('img');
      thumb.alt = t.unavailable;
      thumb.src = src;
      preview.append(thumb);
    } else if (img.naturalWidth) {
      const canvas = el('canvas');
      const scale = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      preview.append(canvas);
    } else {
      preview.textContent = t.unavailable;
      preview.disabled = true;
    }
    const actions = el('footer', '', t[role]);
    if (img) actions.append(button(t.jump, () => visit(img, true)));
    else if (navigateTo) actions.append(button(t.jump, () => {
      if (!active()) return;
      panel.hidePopover();
      navigateTo(entry.step);
    }));
    tile.append(preview, actions);
    return tile;
  }

  function render() {
    const visible = entries.filter(item => filter === 'all' || item.role === filter);
    const userCount = entries.filter(item => item.role === 'user').length;
    const totals = { all: entries.length, user: userCount, agent: entries.length - userCount };
    for (const tab of filters.children) {
      const key = tab.dataset.filter;
      tab.textContent = t[key] + ' ' + totals[key];
      tab.setAttribute('aria-pressed', String(key === filter));
    }
    const navigateTo = findStepNavigator();
    const cards = visible.map((entry, index) => card(entry, index, navigateTo));
    grid.replaceChildren(...(cards.length ? cards : [el('p', '', loading ? t.loading : t.empty)]));
    const older = !complete && !loading && viewport.querySelector(history);
    more.hidden = !older;
    more.replaceChildren();
    if (older) {
      const load = button(t.older, () => {
        if (active() && viewport.contains(older)) older.click();
      });
      load.disabled = older.getAttribute('aria-disabled') === 'true';
      more.append(el('span', '', t.loaded), load);
    }
  }

  function collect() {
    if (!active()) return;
    const byKey = new Map(historical.map(item => [item.key, { ...item }]));
    entries = [...byKey.values()];
    for (const img of viewport.querySelectorAll(images)) {
      const role = img.closest(uploads) ? 'user' : 'agent';
      const match = byKey.get(role + new URL(img.src, location.href).pathname);
      if (match) match.img = img;
      else entries.push({ img, role });
    }
    count.textContent = !complete && viewport.querySelector(history) ? t.label : String(entries.length);
    trigger.setAttribute('aria-label', count.textContent === t.label ? t.title : t.title + ' ' + count.textContent);
    if (panel.matches(':popover-open')) render();
  }

  function queue() {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; collect(); });
  }

  const observer = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'attributes' && r.target.matches('img, ' + history)) return queue();
      for (const n of [...r.addedNodes, ...r.removedNodes]) {
        if (n.nodeType === 1 && (n.matches('img, ' + history) || n.querySelector('img, ' + history))) return queue();
      }
    }
  });
  const onLoad = e => {
    if (e.target.matches(images) && panel.matches(':popover-open')) queue();
  };
  panel.onbeforetoggle = e => {
    const open = e.newState === 'open';
    trigger.setAttribute('aria-expanded', String(open));
    if (open && !active()) return e.preventDefault();
    if (open) {
      filter = 'all';
      grid.scrollTop = 0;
      void loadHistory();
      render();
    } else {
      closeLarge();
      grid.replaceChildren();
    }
  };

  function dispose() {
    observer.disconnect();
    viewport?.removeEventListener('load', onLoad, true);
    cancelAnimationFrame(frame);
    frame = 0;
    request++;
    historical = [];
    complete = false;
    loading = false;
    viewport = null;
    entries = [];
    if (panel.matches(':popover-open')) panel.hidePopover();
    trigger.remove();
    panel.remove();
    style.remove();
    grid.replaceChildren();
    more.replaceChildren();
  }

  function sync(anchor, text) {
    const id = currentChatId();
    const root = id && Array.from(document.querySelectorAll('[data-testid="conversation-view"]'))
      .find(view => view.dataset.cascadeId === id);
    const next = root?.querySelector('[data-testid="autoscroll-viewport"]');
    if (!next) {
      if (viewport) dispose();
      return;
    }
    if (next !== viewport || id !== session || t.title !== text.title) {
      dispose();
      viewport = next;
      session = id;
      t = text;
      trigger.className = anchor.className;
      trigger.title = t.title;
      panel.setAttribute('aria-label', t.title);
      const close = button('×', () => panel.hidePopover());
      close.setAttribute('aria-label', t.close);
      header.replaceChildren(el('span', '', t.title), close);
      filters.replaceChildren(...['all', 'user', 'agent'].map(key => {
        const tab = button('', () => { filter = key; render(); grid.scrollTop = 0; });
        tab.dataset.filter = key;
        return tab;
      }));
      document.head.append(style);
      document.body.append(panel);
      observer.observe(viewport, { subtree: true, childList: true, attributeFilter: ['src', 'aria-disabled'] });
      viewport.addEventListener('load', onLoad, true);
      collect();
    }
    if (trigger.nextElementSibling !== anchor) anchor.before(trigger);
  }

  return { sync, dispose };
}
