export function createSessionGallery({ currentChatId, el, svgDomIcon, createDraftClipboard }, createSessionAssets, indexSessionAssets) {
  const uploads = '[data-testid="user-message-media-scroll"]';
  const cards = '[data-testid="agent-response"] [data-testid="media-card-frame"]';
  const images = uploads + ' button img:not([data-testid="user-message-video-preview"]), ' + cards + ' img';
  const history = '[data-testid="load-older-messages-button"]';
  const extraPanes = new Map();
  const routeIds = () => currentChatId()?.split(/[^\w-]+/) || [];
  let viewport, session, t, frame, request = 0;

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

  let pendingJump;

  function findStepNavigator() {
    let navigator;
    for (let f = fiber(viewport); f; f = f.return) {
      const p = f.memoizedProps;
      const nav = p?.value;
      if (nav?.jumpTo && nav.getViewport?.() === viewport) navigator = nav;
      if (p?.conversationId !== session || !p.navigateTo) continue;
      return item => {
        pendingJump?.abort();
        const index = navigator?.turns.findIndex(turn => turn.startStepIndex === item.step) ?? -1;
        if (index < 0 || !navigator.jumpTo(index)) p.navigateTo(item.step);
        if (item.kind === 'inputs' && p.sections) alignTurn(p.sections, item.step);
      };
    }
  }

  function alignTurn(registry, step) {
    const controller = new AbortController();
    pendingJump = controller;
    const { signal } = controller;
    const stop = () => controller.abort();
    for (const type of ['wheel', 'pointerdown', 'touchstart', 'keydown']) {
      viewport.addEventListener(type, stop, { signal, passive: true });
    }
    const deadline = performance.now() + 5000;
    let stableSince, highlighted;
    function settle(now) {
      if (signal.aborted || !active() || now > deadline) return stop();
      for (const [key, section] of registry.sections) {
        if (section.startStepIndex !== step || registry.pendingDetach.has(key) || !viewport.contains(section.element)) continue;
        const node = section.element;
        const box = node.getBoundingClientRect();
        if (!box.height) continue;
        const offset = box.top - viewport.getBoundingClientRect().top - 16;
        const target = Math.max(0, Math.min(viewport.scrollTop + offset, viewport.scrollHeight - viewport.clientHeight));
        if (Math.abs(viewport.scrollTop - target) > 1) {
          viewport.scrollTo({ top: target, behavior: 'instant' });
          stableSince = now;
        }
        if (highlighted !== node) {
          highlighted = node;
          stableSince = now;
          const input = node.querySelector('[data-testid="user-input-step"]') || node;
          if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
            input.animate([{ backgroundColor: 'color-mix(in srgb, var(--link) 16%, transparent)' },
              { backgroundColor: 'transparent' }], { duration: 1400 });
          }
        }
        if (now - stableSince > 550) return stop();
        break;
      }
      requestAnimationFrame(settle);
    }
    requestAnimationFrame(settle);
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
      if (!results.has(key)) results.set(key, { role, src, step, key, uri });
    }
    steps.forEach(({ step }, index) => {
      if (step.case !== 'userInput' && step.case !== 'plannerResponse') return;
      const role = step.case === 'userInput' ? 'user' : 'agent';
      for (const item of step.value.media || []) {
        if (item.mimeType.startsWith('image/')) add(item.uri, role, index);
      }
      if (role === 'agent') {
        const text = step.value.modifiedResponse || step.value.response;
        for (const match of (text || '').matchAll(/!\[[^\]\n]*\]\(<?([^>\n]+?\.(?:png|jpe?g|webp|gif|avif))>?(?:\s+"[^"]*")?\)/gi)) {
          add(match[1], role, index);
        }
      }
    });
    return [...results.values()];
  }

  async function loadHistory() {
    const api = conversationApi();
    const seq = ++request;
    if (api) {
      const { trajectory } = await api.getCascadeTrajectory({ cascadeId: session });
      if (seq === request && active() && trajectory?.cascadeId === session) {
        return { steps: trajectory.steps, images: readImages(api, trajectory.steps) };
      }
    }
  }

  function active() {
    return session === routeIds()[0] && viewport?.isConnected &&
      viewport.closest('[data-testid="conversation-view"]')?.dataset.cascadeId === session;
  }

  function loadedImages() {
    const items = Array.from(viewport.querySelectorAll(images), img => ({
      img, role: img.closest(uploads) ? 'user' : 'agent',
    }));
    return { items, older: viewport.querySelector(history) };
  }

  function queue() {
    if (!frame) frame = requestAnimationFrame(() => {
      frame = 0;
      if (active()) assets.syncImages();
    });
  }

  const observer = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'attributes' && r.target.matches('img, ' + history)) return queue();
      for (const n of [...r.addedNodes, ...r.removedNodes]) {
        if (n.nodeType === 1 && (n.matches('img, ' + history) || n.querySelector('img, ' + history))) return queue();
      }
    }
  });
  const onLoad = e => { if (e.target.matches(images)) queue(); };
  const assets = createSessionAssets({
    el, svgDomIcon, createDraftClipboard, active, fiber, conversationApi, findStepNavigator, loadHistory, loadedImages, indexSessionAssets,
  });

  function detach() {
    pendingJump?.abort();
    assets.dispose();
    observer.disconnect();
    viewport?.removeEventListener('load', onLoad, true);
    cancelAnimationFrame(frame);
    frame = 0;
    request++;
    viewport = null;
  }

  function dispose() {
    detach();
    for (const pane of extraPanes.values()) pane.dispose();
    extraPanes.clear();
  }

  function sync(anchor, text) {
    const [id, ...others] = routeIds();
    const views = Array.from(document.querySelectorAll('[data-testid="conversation-view"]'));
    for (const [key, pane] of extraPanes) {
      if (!others.includes(key)) {
        pane.dispose();
        extraPanes.delete(key);
      }
    }
    for (const key of others) {
      const view = views.find(v => v.dataset.cascadeId === key);
      if (!view) continue;
      if (!extraPanes.has(key)) {
        extraPanes.set(key, createSessionGallery({
          el, svgDomIcon, createDraftClipboard, currentChatId: () => routeIds().includes(key) ? key : null,
        }, createSessionAssets, indexSessionAssets));
      }
      const toolbar = view.closest('[class~="group/pane"]')?.querySelector('[data-testid="titlebar-more-actions"]');
      extraPanes.get(key).sync(toolbar && toolbar !== anchor ? toolbar : null, text);
    }
    const root = id && views.find(view => view.dataset.cascadeId === id);
    const next = root?.querySelector('[data-testid="autoscroll-viewport"]');
    if (!next) {
      if (viewport) detach();
      return;
    }
    if (next !== viewport || id !== session || t.title !== text.title) {
      detach();
      viewport = next;
      session = id;
      t = text;
      observer.observe(viewport, { subtree: true, childList: true, attributeFilter: ['src', 'aria-disabled'] });
      viewport.addEventListener('load', onLoad, true);
    }
    assets.sync(anchor, viewport, session, t);
  }

  return { sync, dispose };
}
