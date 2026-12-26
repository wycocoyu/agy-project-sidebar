export function createMermaidRenderer({
  currentChatId,
  el,
  svgDomIcon,
  renderMermaid,
  debounceMs = 260,
}) {
  const STYLE_ID = 'agy-mermaid-renderer-style';
  const LIGHTBOX_ID = 'agy-mermaid-lightbox';
  const RESPONSE_SEL = '[data-testid="agent-response"]';
  const MERMAID_HEAD_RE = /^\s*(?:%%[^\n]*\n\s*)*(?:flowchart|graph|sequenceDiagram|classDiagram|stateDiagram|erDiagram|gantt|pie|gitGraph|mindmap|timeline|journey|quadrantChart|sankey|xychart|block-beta|packet-beta|architecture-beta|kanban|radar-beta)\b/;
  const TOKEN_KEYS = [
    '--agy-mm-node',
    '--agy-mm-decision',
    '--agy-mm-cluster',
    '--agy-mm-border',
    '--agy-mm-text',
    '--agy-mm-line',
    '--agy-mm-label-bg',
    '--agy-mm-label-border',
  ];

  const ICONS = {
    more: 'M5 12h.01M12 12h.01M19 12h.01',
    expand: 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7',
    code: 'M8 6l-6 6 6 6M16 6l6 6-6 6',
    diagram: 'M3 5h6v5H3zM15 5h6v5h-6zM9 15h6v5H9zM6 10v2h12v-2M12 12v3',
    copy: 'M9 9h11v11H9zM5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
    image: 'M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 16l5-5 4 4 3-3 6 6M9 9a1.5 1.5 0 1 1 0-.01',
    download: 'M12 3v12M7 10l5 5 5-5M5 20h14',
    close: 'M6 6l12 12M6 18L18 6',
    zoomIn: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.35-4.35M11 8v6M8 11h6',
    zoomOut: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.35-4.35M8 11h6',
  };

  const CSS_TEXT = `
    .agy-mermaid-block {
      --agy-mm-node: light-dark(#f3f3f3, #262626);
      --agy-mm-decision: light-dark(#f9f9f9, #1d1d1d);
      --agy-mm-cluster: light-dark(#fafafa, #1c1c1c);
      --agy-mm-border: light-dark(#dcdcdc, #3f3f3f);
      --agy-mm-text: var(--foreground, light-dark(#262626, #ececec));
      --agy-mm-line: light-dark(#8a8a8a, #8e8e8e);
      --agy-mm-label-bg: light-dark(#fcfcfc, #222222);
      --agy-mm-label-border: light-dark(#dcdcdc, #444444);
      position: relative;
      margin: 14px 0 18px;
      width: 100%;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }
    .agy-mermaid-stage {
      width: 100%;
      overflow-x: auto;
      display: block;
      padding: 6px 4px 2px;
      box-sizing: border-box;
    }
    .agy-mermaid-stage svg.agy-mm-svg {
      display: block;
      margin: 0 auto;
      max-width: 100%;
      height: auto;
    }
    .agy-mermaid-actions {
      position: relative;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .agy-mermaid-pill {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      min-width: 30px;
      height: 28px;
      padding: 0 9px;
      border-radius: 999px;
      border: 1px solid var(--border, light-dark(#e0e0e0, #3a3a3a));
      background: var(--card, light-dark(#ffffff, #1e1e1e));
      color: var(--muted-foreground, light-dark(#5c5c5c, #b0b0b0));
      font-size: 12px;
      line-height: 1;
      cursor: pointer;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
      transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
    }
    .agy-mermaid-pill:hover {
      background: var(--secondary, light-dark(#f3f3f3, #2c2c2c));
      color: var(--foreground, light-dark(#1a1a1a, #f5f5f5));
    }
    .agy-mermaid-pill[data-icon-only="true"] {
      padding: 0;
      width: 30px;
    }
    .agy-mermaid-menu {
      position: absolute;
      bottom: calc(100% + 6px);
      left: 50%;
      transform: translateX(-50%);
      min-width: 148px;
      padding: 4px;
      border-radius: 10px;
      border: 1px solid var(--border, light-dark(#e0e0e0, #3a3a3a));
      background: var(--card, light-dark(#ffffff, #1f1f1f));
      color: var(--foreground, light-dark(#1a1a1a, #f3f3f3));
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
      z-index: 30;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .agy-mermaid-menu[hidden] { display: none; }
    .agy-mermaid-menu button {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 7px 10px;
      border: 0;
      border-radius: 7px;
      background: transparent;
      color: inherit;
      font-size: 12.5px;
      text-align: left;
      white-space: nowrap;
      cursor: pointer;
    }
    .agy-mermaid-menu button:hover {
      background: var(--secondary, light-dark(#f3f3f3, #2c2c2c));
    }
    .agy-mermaid-toast {
      position: absolute;
      top: -28px;
      left: 50%;
      transform: translateX(-50%);
      padding: 3px 9px;
      border-radius: 999px;
      background: var(--foreground, #222);
      color: var(--background, #fff);
      font-size: 11px;
      white-space: nowrap;
      pointer-events: none;
    }
    .agy-mermaid-block[hidden],
    .agy-mermaid-source-bar[hidden] {
      display: none !important;
    }
    .agy-mermaid-source-bar {
      display: flex;
      justify-content: flex-end;
      margin: 6px 0 4px;
    }
    #${LIGHTBOX_ID} {
      position: fixed;
      inset: 0;
      z-index: 2147483000;
      background: rgba(0, 0, 0, 0.52);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      box-sizing: border-box;
    }
    #${LIGHTBOX_ID} .agy-mm-modal {
      width: min(1160px, 94vw);
      height: min(860px, 90vh);
      border-radius: 14px;
      border: 1px solid var(--border, light-dark(#e0e0e0, #3a3a3a));
      background: var(--background, light-dark(#ffffff, #171717));
      color: var(--foreground, light-dark(#1a1a1a, #f3f3f3));
      display: flex;
      flex-direction: column;
      overflow: hidden;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.28);
    }
    #${LIGHTBOX_ID} header {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 6px;
      padding: 10px 14px;
      border-bottom: 1px solid var(--border, light-dark(#e6e6e6, #2f2f2f));
    }
    #${LIGHTBOX_ID} .agy-mm-canvas {
      flex: 1;
      overflow: auto;
      display: grid;
      place-items: center;
      padding: 24px;
    }
    #${LIGHTBOX_ID} .agy-mm-zoom-wrap {
      transform-origin: center center;
      transition: transform 100ms ease;
    }
    #${LIGHTBOX_ID} .agy-mm-zoom-wrap svg {
      max-width: none;
      height: auto;
      display: block;
    }
  `;

  let viewport = null;
  let session = null;
  let enabled = true;
  let copy = null;
  let scanFrame = 0;
  let styleEl = null;
  let lightboxEl = null;
  let openMenu = null;
  let docListenersAttached = false;
  const records = new Map();

  function icon(name, size = 14) {
    const svg = svgDomIcon(ICONS[name], size);
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', name === 'more' ? '2.6' : '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    return svg;
  }

  function ensureStyle() {
    if (styleEl && styleEl.isConnected) return;
    styleEl = document.getElementById(STYLE_ID);
    if (!styleEl) {
      styleEl = el('style', '', CSS_TEXT);
      styleEl.id = STYLE_ID;
      document.head.append(styleEl);
    }
  }

  function closeOpenMenu() {
    if (openMenu) {
      openMenu.hidden = true;
      openMenu = null;
    }
  }

  function closeLightbox() {
    if (lightboxEl) {
      lightboxEl.remove();
      lightboxEl = null;
    }
  }

  const onDocPointerDown = e => {
    if (openMenu && !openMenu.parentElement?.contains(e.target)) closeOpenMenu();
  };

  const onDocKeyDown = e => {
    if (e.key === 'Escape') {
      closeOpenMenu();
      closeLightbox();
    }
  };

  function ensureDocListeners() {
    if (docListenersAttached) return;
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onDocKeyDown, true);
    docListenersAttached = true;
  }

  function removeDocListeners() {
    if (!docListenersAttached) return;
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
    docListenersAttached = false;
  }

  function active() {
    return Boolean(
      enabled &&
      session &&
      session === currentChatId() &&
      viewport?.isConnected &&
      viewport.closest('[data-testid="conversation-view"]')?.dataset.cascadeId === session,
    );
  }

  function isMermaidCodeElement(codeEl, preEl) {
    if (!codeEl && !preEl) return false;
    const cls = `${codeEl?.className || ''} ${preEl?.className || ''}`;
    if (/\b(?:language|lang)-mermaid\b/i.test(cls)) return true;
    const dataLang = codeEl?.getAttribute?.('data-language') || preEl?.getAttribute?.('data-language') || '';
    if (dataLang.trim().toLowerCase() === 'mermaid') return true;
    const wrapper = preEl?.parentElement;
    if (wrapper && wrapper !== viewport && !wrapper.matches(RESPONSE_SEL)) {
      const headerLabels = wrapper.querySelectorAll('span, div, p');
      for (let i = 0; i < Math.min(headerLabels.length, 6); i += 1) {
        const node = headerLabels[i];
        if (preEl.contains(node)) continue;
        if (node.childElementCount === 0 && node.textContent.trim().toLowerCase() === 'mermaid') return true;
      }
    }
    return false;
  }

  function resolveBlockHost(preEl) {
    const parent = preEl.parentElement;
    if (!parent || parent === viewport || parent.matches(RESPONSE_SEL)) return preEl;
    if (parent.querySelectorAll('pre').length === 1 && parent.children.length <= 3) {
      const hasHeader = Array.from(parent.children).some(child => child !== preEl && child.textContent.trim().toLowerCase().includes('mermaid'));
      if (hasHeader) return parent;
    }
    return preEl;
  }

  function extractSource(preEl, codeEl) {
    const raw = (codeEl || preEl).textContent || '';
    return raw.replace(/\r\n/g, '\n').trim();
  }

  function findMermaidBlocks() {
    if (!viewport) return [];
    const found = [];
    const seenHosts = new Set();
    const pres = viewport.querySelectorAll(`${RESPONSE_SEL} pre`);
    for (const preEl of pres) {
      if (preEl.closest('[contenteditable], textarea, input, .agy-mermaid-block')) continue;
      const codeEl = preEl.querySelector('code');
      if (!isMermaidCodeElement(codeEl, preEl)) continue;
      const hostEl = resolveBlockHost(preEl);
      if (seenHosts.has(hostEl)) continue;
      const nativeScope = hostEl.parentElement && !hostEl.parentElement.matches(RESPONSE_SEL) && hostEl.parentElement !== viewport
        ? hostEl.parentElement
        : hostEl;
      if (nativeScope.querySelector('svg.mermaid:not(.agy-mm-svg), [data-mermaid-rendered="native"]')) continue;
      const source = extractSource(preEl, codeEl);
      if (!source || !MERMAID_HEAD_RE.test(source)) continue;
      seenHosts.add(hostEl);
      found.push({ hostEl, preEl, source });
    }
    return found;
  }

  function parseSvgElement(svgText) {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const svg = doc.documentElement;
    if (!svg || svg.tagName.toLowerCase() !== 'svg') return null;
    // Strip any script or event-handler attributes at trust boundary
    for (const bad of svg.querySelectorAll('script, foreignObject')) bad.remove();
    return document.importNode(svg, true);
  }

  function showToast(actionsEl, message) {
    actionsEl.querySelector('.agy-mermaid-toast')?.remove();
    const toast = el('span', 'agy-mermaid-toast', message);
    actionsEl.append(toast);
    setTimeout(() => toast.remove(), 1400);
  }

  async function svgToPngBlob(svgEl, blockEl) {
    const clone = svgEl.cloneNode(true);
    const computed = getComputedStyle(blockEl);
    for (const key of TOKEN_KEYS) {
      const val = computed.getPropertyValue(key).trim();
      if (val) clone.style.setProperty(key, val);
    }
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim() || '#ffffff';
    const vb = svgEl.viewBox?.baseVal;
    const width = Math.ceil(vb?.width || Number(svgEl.getAttribute('width')) || svgEl.getBoundingClientRect().width || 640);
    const height = Math.ceil(vb?.height || Number(svgEl.getAttribute('height')) || svgEl.getBoundingClientRect().height || 360);
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    const serialized = new XMLSerializer().serializeToString(clone);
    const url = URL.createObjectURL(new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' }));
    try {
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = url;
      });
      const scale = 2;
      const pad = 24;
      const canvas = document.createElement('canvas');
      canvas.width = (width + pad * 2) * scale;
      canvas.height = (height + pad * 2) * scale;
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width + pad * 2, height + pad * 2);
      ctx.drawImage(img, pad, pad, width, height);
      return await new Promise((resolve, reject) => {
        canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function openLightbox(svgEl, blockEl) {
    closeLightbox();
    closeOpenMenu();
    let zoom = 1;
    const overlay = el('div', '');
    overlay.id = LIGHTBOX_ID;
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    const modal = el('div', 'agy-mm-modal');
    const header = el('header', '');
    const canvas = el('div', 'agy-mm-canvas');
    const wrap = el('div', 'agy-mm-zoom-wrap');
    const computed = getComputedStyle(blockEl);
    for (const key of TOKEN_KEYS) {
      const val = computed.getPropertyValue(key).trim();
      if (val) wrap.style.setProperty(key, val);
    }
    const clone = svgEl.cloneNode(true);
    wrap.append(clone);
    canvas.append(wrap);

    const applyZoom = next => {
      zoom = Math.max(0.4, Math.min(3, Math.round(next * 100) / 100));
      wrap.style.transform = `scale(${zoom})`;
      resetBtn.textContent = `${Math.round(zoom * 100)}%`;
    };

    const zoomOutBtn = el('button', 'agy-mermaid-pill', '');
    zoomOutBtn.type = 'button';
    zoomOutBtn.dataset.action = 'zoom-out';
    zoomOutBtn.setAttribute('aria-label', copy.zoomOut);
    zoomOutBtn.title = copy.zoomOut;
    zoomOutBtn.append(icon('zoomOut'));
    zoomOutBtn.onclick = () => applyZoom(zoom - 0.2);

    const resetBtn = el('button', 'agy-mermaid-pill', '100%');
    resetBtn.type = 'button';
    resetBtn.dataset.action = 'zoom-reset';
    resetBtn.setAttribute('aria-label', copy.zoomReset);
    resetBtn.title = copy.zoomReset;
    resetBtn.onclick = () => applyZoom(1);

    const zoomInBtn = el('button', 'agy-mermaid-pill', '');
    zoomInBtn.type = 'button';
    zoomInBtn.dataset.action = 'zoom-in';
    zoomInBtn.setAttribute('aria-label', copy.zoomIn);
    zoomInBtn.title = copy.zoomIn;
    zoomInBtn.append(icon('zoomIn'));
    zoomInBtn.onclick = () => applyZoom(zoom + 0.2);

    const closeBtn = el('button', 'agy-mermaid-pill', '');
    closeBtn.type = 'button';
    closeBtn.dataset.action = 'close';
    closeBtn.dataset.iconOnly = 'true';
    closeBtn.setAttribute('aria-label', copy.close);
    closeBtn.title = copy.close;
    closeBtn.append(icon('close'));
    closeBtn.onclick = closeLightbox;

    header.append(zoomOutBtn, resetBtn, zoomInBtn, closeBtn);
    modal.append(header, canvas);
    overlay.append(modal);
    overlay.addEventListener('click', e => {
      if (e.target === overlay) closeLightbox();
    });
    canvas.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      applyZoom(zoom + (e.deltaY < 0 ? 0.15 : -0.15));
    }, { passive: false });
    document.body.append(overlay);
    lightboxEl = overlay;
  }

  function applyVisibility(rec) {
    if (!rec.cardEl) return;
    const showingSource = rec.showingSource === true;
    rec.hostEl.hidden = !showingSource;
    rec.cardEl.hidden = showingSource;
    if (rec.sourceBarEl) rec.sourceBarEl.hidden = !showingSource;
  }

  function mountDiagram(rec, svgText) {
    const svgEl = parseSvgElement(svgText);
    if (!svgEl) return;
    if (!rec.cardEl) {
      rec.cardEl = el('div', 'agy-mermaid-block');
      rec.cardEl.dataset.agyMermaid = 'true';
      rec.stageEl = el('div', 'agy-mermaid-stage');
      rec.actionsEl = el('div', 'agy-mermaid-actions');

      const moreBtn = el('button', 'agy-mermaid-pill', '');
      moreBtn.type = 'button';
      moreBtn.dataset.iconOnly = 'true';
      moreBtn.dataset.action = 'options';
      moreBtn.setAttribute('aria-label', copy.options);
      moreBtn.title = copy.options;
      moreBtn.append(icon('more'));

      const menu = el('div', 'agy-mermaid-menu');
      menu.hidden = true;
      menu.setAttribute('role', 'menu');

      const addMenuItem = (action, iconName, label, handler) => {
        const btn = el('button', '', '');
        btn.type = 'button';
        btn.dataset.action = action;
        btn.setAttribute('role', 'menuitem');
        btn.append(icon(iconName, 14), el('span', '', label));
        btn.onclick = async () => {
          closeOpenMenu();
          await handler();
        };
        menu.append(btn);
      };

      addMenuItem('show-source', 'code', copy.showSource, () => {
        rec.showingSource = true;
        applyVisibility(rec);
      });

      addMenuItem('copy-code', 'copy', copy.copyCode, async () => {
        await navigator.clipboard?.writeText?.(rec.source);
        showToast(rec.actionsEl, copy.copied);
      });

      addMenuItem('copy-image', 'image', copy.copyImage, async () => {
        const currentSvg = rec.stageEl.querySelector('svg');
        if (!currentSvg) return;
        const blob = await svgToPngBlob(currentSvg, rec.cardEl);
        if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          showToast(rec.actionsEl, copy.copied);
        }
      });

      addMenuItem('download-png', 'download', copy.downloadPng, async () => {
        const currentSvg = rec.stageEl.querySelector('svg');
        if (!currentSvg) return;
        const blob = await svgToPngBlob(currentSvg, rec.cardEl);
        const url = URL.createObjectURL(blob);
        const a = el('a', '');
        a.href = url;
        a.download = `mermaid-${rec.hash || 'diagram'}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      });

      moreBtn.onclick = e => {
        e.stopPropagation();
        const willOpen = menu.hidden;
        closeOpenMenu();
        menu.hidden = !willOpen;
        if (willOpen) openMenu = menu;
      };

      const expandBtn = el('button', 'agy-mermaid-pill', '');
      expandBtn.type = 'button';
      expandBtn.dataset.iconOnly = 'true';
      expandBtn.dataset.action = 'expand';
      expandBtn.setAttribute('aria-label', copy.expand);
      expandBtn.title = copy.expand;
      expandBtn.append(icon('expand'));
      expandBtn.onclick = () => {
        const currentSvg = rec.stageEl.querySelector('svg');
        if (currentSvg) openLightbox(currentSvg, rec.cardEl);
      };

      rec.actionsEl.append(moreBtn, expandBtn, menu);
      rec.cardEl.append(rec.stageEl, rec.actionsEl);

      rec.sourceBarEl = el('div', 'agy-mermaid-source-bar');
      rec.sourceBarEl.dataset.agyMermaid = 'true';
      rec.sourceBarEl.hidden = true;
      const showDiagramBtn = el('button', 'agy-mermaid-pill', '');
      showDiagramBtn.type = 'button';
      showDiagramBtn.dataset.action = 'show-diagram';
      showDiagramBtn.append(icon('diagram', 13), el('span', '', copy.showDiagram));
      showDiagramBtn.onclick = () => {
        rec.showingSource = false;
        applyVisibility(rec);
      };
      rec.sourceBarEl.append(showDiagramBtn);

      rec.hostEl.before(rec.cardEl);
      rec.hostEl.before(rec.sourceBarEl);
    }
    rec.stageEl.replaceChildren(svgEl);
    applyVisibility(rec);
  }

  async function renderRecord(rec, expectedSource, expectedSeq) {
    if (!active() || !rec.hostEl.isConnected || rec.source !== expectedSource) return;
    if (typeof renderMermaid !== 'function') return;
    const result = await renderMermaid(expectedSource);
    if (!active() || !rec.hostEl.isConnected || rec.seq !== expectedSeq) return;
    if (result?.ok && result.svg) {
      rec.renderedSource = expectedSource;
      rec.hash = result.hash || '';
      mountDiagram(rec, result.svg);
    }
  }

  function scheduleRender(rec, source) {
    rec.source = source;
    if (rec.renderedSource === source && rec.cardEl?.isConnected) return;
    clearTimeout(rec.timer);
    rec.seq += 1;
    const expectedSeq = rec.seq;
    const run = () => { void renderRecord(rec, source, expectedSeq); };
    if (debounceMs <= 0) {
      run();
    } else {
      rec.timer = setTimeout(run, debounceMs);
    }
  }

  function cleanupRecord(hostEl, rec) {
    clearTimeout(rec.timer);
    rec.cardEl?.remove();
    rec.sourceBarEl?.remove();
    if (hostEl.isConnected) hostEl.hidden = false;
    records.delete(hostEl);
  }

  function clearAll() {
    closeOpenMenu();
    closeLightbox();
    for (const [hostEl, rec] of [...records.entries()]) {
      cleanupRecord(hostEl, rec);
    }
  }

  function scan() {
    if (!active()) return;
    ensureStyle();
    ensureDocListeners();
    const blocks = findMermaidBlocks();
    const liveHosts = new Set(blocks.map(b => b.hostEl));
    for (const [hostEl, rec] of [...records.entries()]) {
      if (!liveHosts.has(hostEl) || !hostEl.isConnected) {
        cleanupRecord(hostEl, rec);
      }
    }
    for (const { hostEl, source } of blocks) {
      let rec = records.get(hostEl);
      if (!rec) {
        rec = { hostEl, source: '', renderedSource: '', hash: '', seq: 0, timer: 0, showingSource: false, cardEl: null, stageEl: null, actionsEl: null, sourceBarEl: null };
        records.set(hostEl, rec);
      }
      scheduleRender(rec, source);
    }
  }

  function queueScan() {
    if (!active() || scanFrame) return;
    scanFrame = requestAnimationFrame(() => {
      scanFrame = 0;
      scan();
    });
  }

  const observer = new MutationObserver(mutations => {
    for (const m of mutations) {
      if (m.target?.closest?.('.agy-mermaid-block, .agy-mermaid-source-bar')) continue;
      queueScan();
      return;
    }
  });

  function dispose() {
    observer.disconnect();
    cancelAnimationFrame(scanFrame);
    scanFrame = 0;
    clearAll();
    removeDocListeners();
    styleEl?.remove();
    styleEl = null;
    viewport = null;
    session = null;
  }

  function sync(text, isEnabled = true) {
    copy = text;
    enabled = isEnabled !== false;
    if (!enabled) {
      observer.disconnect();
      clearAll();
      return;
    }
    const id = currentChatId();
    const root = id && Array.from(document.querySelectorAll('[data-testid="conversation-view"]'))
      .find(view => view.dataset.cascadeId === id);
    const next = root?.querySelector('[data-testid="autoscroll-viewport"]');
    if (!next) {
      if (viewport) dispose();
      return;
    }
    if (next !== viewport || id !== session) {
      observer.disconnect();
      clearAll();
      viewport = next;
      session = id;
      observer.observe(viewport, { subtree: true, childList: true, characterData: true });
    }
    scan();
  }

  return { sync, dispose, scan };
}
