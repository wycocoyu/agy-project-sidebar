import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const api = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
const widgetMount = require('../compat/sidebar-widget.cjs');

const getStoredDims = api.getStoredDims;
const getEffectiveDimsFromState = api.getEffectiveDimsFromState;
const shouldUseCustomGrouping = api.shouldUseCustomGrouping;

// a selector-aware tree so the test proves the real selector string, not a stubbed lookup
const mkNode = (attrs = {}, children = []) => {
  const node = {
    attrs,
    children: [],
    parentNode: null,
    get parentElement() { return this.parentNode; },
    getAttribute: k => (k in node.attrs ? node.attrs[k] : null),
  };
  for (const c of children) {
    c.parentNode = node;
    node.children.push(c);
  }
  return node;
};

const fakeRoot = tops => ({
  querySelectorAll(selector) {
    const want = selector.split(',').map(part => /data-testid="([^"]+)"/.exec(part)?.[1]).filter(Boolean);
    const out = [];
    const walk = node => {
      if (want.includes(node.getAttribute('data-testid'))) out.push(node);
      for (const c of node.children) walk(c);
    };
    for (const t of tops) walk(t);
    return out;
  },
});

test('collectGroupByTriggerWraps resolves both the legacy span shape and the 2.43.1 row shape', () => {
  const legacySpan = mkNode({ 'data-testid': 'group-by-submenu-trigger' });
  const legacyWrap = mkNode({ class: 'flex items-center justify-between' }, [legacySpan]);

  assert.deepEqual(api.collectGroupByTriggerWraps(fakeRoot([legacyWrap])), [legacyWrap],
    'on the older menu the testid sits on the inner span, so the wrap is its parent');

  const newRow = mkNode({ 'data-testid': 'customize-group-by' });
  assert.deepEqual(api.collectGroupByTriggerWraps(fakeRoot([newRow])), [newRow],
    'AGY 2.43.1 puts the testid on the row container itself, which is the wrap');

  const nestedSpan = mkNode({ 'data-testid': 'group-by-submenu-trigger' });
  const bothRow = mkNode({ 'data-testid': 'customize-group-by' }, [nestedSpan]);
  assert.deepEqual(api.collectGroupByTriggerWraps(fakeRoot([bothRow])), [bothRow],
    'a wrap matching both clauses must be returned once, not twice');

  const secondRow = mkNode({ 'data-testid': 'customize-group-by' });
  assert.deepEqual(api.collectGroupByTriggerWraps(fakeRoot([legacyWrap, newRow, secondRow])), [legacyWrap, newRow, secondRow],
    'document order is preserved, the label sync visits every trigger');

  assert.deepEqual(api.collectGroupByTriggerWraps(fakeRoot([mkNode({ 'data-testid': 'group-by-submenu-trigger' })])), [],
    'an orphan trigger without a parent yields no wrap');
  assert.deepEqual(api.collectGroupByTriggerWraps(fakeRoot([mkNode({ 'data-testid': 'customize-group-by-other' })])), [],
    'a near-miss testid must not be treated as the group-by row');
  assert.deepEqual(api.collectGroupByTriggerWraps(null), []);
  assert.deepEqual(api.collectGroupByTriggerWraps({}), []);
});

test('a stored empty dimension list is indistinguishable from no stored value on the read side', () => {
  for (const dirty of [[], undefined, null, 'status', {}]) {
    assert.equal(getStoredDims({ groupByDimensions: dirty }), null,
      `${JSON.stringify(dirty)} must never be read back as a dimension list`);
  }
  assert.deepEqual(getStoredDims({ groupByDimensions: ['status'] }), ['status']);
  assert.deepEqual(getStoredDims({ groupByDimensions: ['requirement', 'requirement'] }), ['topic'],
    'the legacy alias is folded before the emptiness test');

  let cells = 0;
  for (const detected of ['status', 'project', 'repo', 'location', 'topic', 'none', null, undefined, 'bogus']) {
    for (const inboxEnabled of [true, false]) {
      cells += 1;
      const asEmpty = { groupByDimensions: [], inboxEnabled };
      const asCleared = { groupByDimensions: null, inboxEnabled };
      const tag = `detected=${String(detected)} inbox=${inboxEnabled}`;
      assert.deepEqual(getEffectiveDimsFromState(asEmpty, detected), getEffectiveDimsFromState(asCleared, detected),
        `stored [] and stored null must resolve to the same dims (${tag})`);
      assert.equal(shouldUseCustomGrouping({ prefs: asEmpty, detectedNativeDim: detected }),
        shouldUseCustomGrouping({ prefs: asCleared, detectedNativeDim: detected }),
        `and the same custom-grouping decision (${tag})`);
    }
  }
  assert.equal(cells, 18);
});

class FakeEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.prevented = false;
    this.stopped = false;
    this.stoppedImmediate = false;
    Object.assign(this, init);
  }
  preventDefault() { this.prevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stoppedImmediate = true; }
}

// the widget asks for `span.ml-auto`, `#agy-group-by-option-topic` and `[data-testid^="..."]`
// through one selector grammar, so the shim resolves tag, class, id and attribute clauses
const matches = (node, selector) => selector.split(',').map(part => part.trim()).some(part => {
  const idMatch = /^#([\w-]+)$/.exec(part);
  if (idMatch) return String(node.id ?? '') === idMatch[1];
  const rest = part.replace(/\[[^\]]*\]/g, '');
  const tag = /^[a-zA-Z][\w-]*/.exec(rest)?.[0] ?? '';
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  const classes = [...rest.matchAll(/\.([\w-]+)/g)].map(m => m[1]);
  if (classes.length) {
    const own = String(node.className ?? '').split(/\s+/);
    if (!classes.every(c => own.includes(c))) return false;
  }
  const attrs = [...part.matchAll(/\[([a-z-]+)([~^|$*]?=)"([^"]*)"\]/g)];
  if (!attrs.length && !tag && !classes.length) return false;
  return attrs.every(m => {
    const value = String(node.getAttribute(m[1]) ?? node[m[1]] ?? '');
    return m[2] === '^=' ? value.startsWith(m[3]) : value === m[3];
  });
});

const makeDom = () => {
  const created = [];
  const mk = (tag, attrs = {}) => {
    const node = {
      tagName: String(tag).toUpperCase(),
      children: [],
      parentNode: null,
      get parentElement() { return this.parentNode; },
      get previousSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return i > 0 ? this.parentNode.children[i - 1] : null;
      },
      attrs: { ...attrs },
      style: {},
      id: attrs.id || '',
      className: attrs.class || '',
      textContent: attrs.text || '',
      listeners: new Map(),
      clicked: [],
      classList: {
        _set: new Set((attrs.class || '').split(' ').filter(Boolean)),
        add(...n) { n.forEach(x => this._set.add(x)); },
        remove(...n) { n.forEach(x => this._set.delete(x)); },
        contains: c => false,
        toggle() {},
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
        if (k === 'id') this.id = String(v);
        if (k === 'role') this.role = String(v);
        if (k === 'data-testid') this.testId = String(v);
      },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
      insertBefore(c, ref) {
        c.parentNode = this;
        const at = ref ? this.children.indexOf(ref) : -1;
        this.children.splice(at < 0 ? this.children.length : at, 0, c);
        return c;
      },
      remove() {
        if (!this.parentNode) return;
        const i = this.parentNode.children.indexOf(this);
        if (i >= 0) this.parentNode.children.splice(i, 1);
        this.parentNode = null;
      },
      addEventListener(type, fn) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type).add(fn);
      },
      removeEventListener() {},
      contains(other) { return other === this || this.children.some(c => c.contains?.(other)); },
      closest(selector) {
        let cur = this;
        while (cur) {
          if (matches(cur, selector)) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelectorAll(selector) {
        const out = [];
        const walk = n => { for (const c of n.children) { if (matches(c, selector)) out.push(c); walk(c); } };
        walk(this);
        return out;
      },
      querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
      getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 120, bottom: 30, width: 120, height: 30 }),
      scrollIntoView() {},
      focus() {},
      blur() {},
      click() {
        this.clicked.push(this.dim || this.id || 'anon');
        if (this.dim && this.parentNode) {
          for (const sib of this.parentNode.children) {
            if (sib.dim) sib.setAttribute('aria-checked', sib === this ? 'true' : 'false');
          }
        }
      },
      get nextSibling() {
        if (!this.parentNode) return null;
        const i = this.parentNode.children.indexOf(this);
        return this.parentNode.children[i + 1] ?? null;
      },
      get firstChild() { return this.children[0] ?? null; },
    };
    created.push(node);
    return node;
  };
  return mk;
};

const DIMS_OFFERED = ['none', 'status', 'project', 'repo', 'location'];

const mountHarness = async (preferences) => {
  const mk = makeDom();
  const orig = {
    window: globalThis.window,
    document: globalThis.document,
    KeyboardEvent: globalThis.KeyboardEvent,
    MouseEvent: globalThis.MouseEvent,
    observer: globalThis.MutationObserver,
    raf: globalThis.requestAnimationFrame,
    interval: globalThis.setInterval,
    clear: globalThis.clearInterval,
    timeout: globalThis.setTimeout,
  };
  const timers = [];
  const patches = [];
  const store = { prefs: { ...preferences } };
  let moCallback = null;

  const body = mk('body');
  const wrap = mk('div', { 'data-testid': 'customize-group-by' });
  const valSpan = mk('span', { class: 'ml-auto' });
  valSpan.textContent = 'Status';
  wrap.appendChild(valSpan);

  const groupBox = mk('div', { role: 'group' });
  const radios = {};
  for (const dim of DIMS_OFFERED) {
    const radio = mk('div', { role: 'menuitemradio', tabindex: '-1' });
    radio.dim = dim;
    const inner = mk('span', { 'data-testid': `customize-group-by-option-${dim}` });
    radio.appendChild(inner);
    radio.setAttribute('aria-checked', dim === 'status' ? 'true' : 'false');
    radios[dim] = radio;
    groupBox.appendChild(radio);
  }

  const listEl = mk('div', { 'data-testid': 'conversation-list-sidebar' });
  listEl.__reactFiber$gb = {
    type: () => ({ $$typeof: Symbol.for('react.element'), type: 'div', props: {} }),
    memoizedProps: { surface: 'sidebar', items: [], subtitleContext: { setting: 'on', groupBy: 'status' } },
    return: null,
  };

  body.appendChild(wrap);
  body.appendChild(groupBox);
  body.appendChild(listEl);
  body.appendChild(mk('div', { class: 'agy-layout-vars', id: 'agy-layout-vars' }));

  const doc = {
    body,
    head: mk('head'),
    documentElement: mk('html'),
    createElement: tag => mk(tag),
    createElementNS: (_ns, tag) => mk(tag),
    getElementById: id => {
      const walk = n => {
        for (const c of n.children) {
          if (c.id === id) return c;
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(body);
    },
    querySelector: sel => body.querySelector(sel),
    querySelectorAll: sel => body.querySelectorAll(sel),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  };

  const win = {
    location: { pathname: '/c/conv-gb-1', href: 'http://127.0.0.1:63280/c/conv-gb-1' },
    innerWidth: 1200,
    innerHeight: 800,
    handlers: new Map(),
    addEventListener(type, fn) {
      if (!this.handlers.has(type)) this.handlers.set(type, new Set());
      this.handlers.get(type).add(fn);
    },
    removeEventListener(type, fn) { this.handlers.get(type)?.delete(fn); },
    emit(type, event) { for (const fn of this.handlers.get(type) || []) fn(event); },
    dispatchEvent() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: cb => { cb(); return 1; },
    __agyProjectSidebarHost: {
      getTree: async () => ({
        projects: [{ id: 'p1', name: 'Alpha' }],
        conversations: [{ id: 'conv-gb-1', title: '1225 | 调试 | gb case', statusGroup: 'idle', isUnread: false, updatedAtMs: Date.now(), projectKey: 'p1' }],
        preferences: { ...store.prefs },
      }),
      setPreferences: async patch => {
        patches.push({ ...patch });
        store.prefs = { ...store.prefs, ...patch };
        return { ...patch };
      },
      patchTopics: async () => ({}),
    },
  };
  win.window = win;
  win.top = win;

  globalThis.KeyboardEvent = FakeEvent;
  globalThis.MouseEvent = FakeEvent;
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.MutationObserver = class { constructor(cb) { moCallback = cb; } observe() {} disconnect() {} };
  globalThis.requestAnimationFrame = cb => { cb(); return 1; };
  globalThis.setInterval = () => 1;
  globalThis.clearInterval = () => {};
  globalThis.setTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };

  widgetMount({ updateConversationAnnotations: () => ({}) });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  for (let i = 0; i < 8 && !win.__agyProjectSidebarDiag?.(); i += 1) await tick();

  const clickRadio = async dim => {
    const radio = radios[dim] ?? groupBox.querySelector('#agy-group-by-option-topic');
    assert.ok(radio, `no radio is reachable for dimension ${dim}`);
    const evt = new FakeEvent('click', { target: radio });
    win.emit('click', evt);
    for (let i = 0; i < 4; i += 1) await tick();
    return evt;
  };

  return {
    win,
    doc,
    mk,
    wrap,
    valSpan,
    radios,
    groupBox,
    patches,
    store,
    clickRadio,
    tick,
    timers,
    sync: () => { moCallback?.(); },
    dispose() {
      win.__agyProjectSidebarDispose?.();
      globalThis.window = orig.window;
      globalThis.document = orig.document;
      globalThis.KeyboardEvent = orig.KeyboardEvent;
      globalThis.MouseEvent = orig.MouseEvent;
      globalThis.MutationObserver = orig.observer;
      globalThis.requestAnimationFrame = orig.raf;
      globalThis.setInterval = orig.interval;
      globalThis.clearInterval = orig.clear;
      globalThis.setTimeout = orig.timeout;
    },
  };
};

test('the 2.43.1 group-by row carries the requested label while custom grouping is active', async () => {
  const h = await mountHarness({
    groupByDimensions: ['status', 'project'],
    inboxEnabled: true,
    collapsedGroupKeys: [],
    topicOverrides: {},
    groupIdleAtMs: {},
    language: 'en',
  });

  try {
    assert.equal(h.wrap.getAttribute('data-agy-req-groupby'), 'true',
      'the row found through the 2.43.1 testid must be flagged as widget-managed');
    assert.equal(h.valSpan.getAttribute('data-agy-req-label'), 'Status + Project',
      'the value span must show the requested dimensions joined the way the menu shows them');

    // the topic option is injected next to the native ones, which is what keeps it clickable
    const topicItem = h.groupBox.querySelector('#agy-group-by-option-topic');
    assert.ok(topicItem, 'the Topic radio must exist inside the group');
    assert.equal(topicItem.getAttribute('role'), 'menuitemradio');
    assert.equal(topicItem.previousSibling, h.radios.project, 'the injected row sits right after Project so the native order is kept');
  } finally {
    h.dispose();
  }
});

test('unticking the last custom dimension writes null and clears the label override', async () => {
  const h = await mountHarness({
    groupByDimensions: ['status', 'project'],
    inboxEnabled: true,
    collapsedGroupKeys: [],
    topicOverrides: {},
    groupIdleAtMs: {},
    language: 'en',
  });

  try {
    assert.equal(h.valSpan.getAttribute('data-agy-req-label'), 'Status + Project');

    const first = await h.clickRadio('project');
    assert.deepEqual(h.patches.slice(-1), [{ groupByDimensions: null }],
      'collapsing to the native dimension must clear the list instead of writing a single dim');
    assert.equal(first.prevented, true, 'the native radio must not run its own handler twice');
    assert.equal(first.stoppedImmediate, true);
    assert.equal(h.wrap.getAttribute('data-agy-req-groupby') ?? null, null, 'the row is back under native control');
    assert.equal(h.valSpan.getAttribute('data-agy-req-label') ?? null, null);

    const second = await h.clickRadio('status');
    assert.deepEqual(h.patches.slice(-1), [{ groupByDimensions: null }],
      'unticking the final dimension must write null too, never an empty array');
    assert.deepEqual(h.radios.none.clicked, ['none'], 'the native None radio has to receive the synthetic click');
    assert.equal(second.prevented, true);

    const third = await h.clickRadio('none');
    assert.deepEqual(h.patches.slice(-1), [{ groupByDimensions: null }], 'an already-native None click stays a no-op write');
    assert.equal(third.stoppedImmediate, true, 'the interceptor owns the None row once it is the checked one');

    const fourth = await h.clickRadio('topic');
    assert.deepEqual(h.patches.slice(-1), [{ groupByDimensions: ['topic'] }],
      'and picking Topic again must restore custom grouping');
    assert.equal(h.wrap.getAttribute('data-agy-req-groupby'), 'true');
    assert.equal(h.valSpan.getAttribute('data-agy-req-label'), 'Topics');

    assert.equal(h.patches.length, 4, JSON.stringify(h.patches));
    for (const p of h.patches) {
      assert.equal(Array.isArray(p.groupByDimensions) && p.groupByDimensions.length === 0, false,
        `no write path may persist an empty list: ${JSON.stringify(p)}`);
    }
    assert.deepEqual(h.store.prefs.groupByDimensions, ['topic'], 'the disk ends on the restored choice, never on an empty list');
  } finally {
    h.dispose();
  }
});

test('a legacy empty list on disk behaves exactly like a cleared value in the live menu', async () => {
  const h = await mountHarness({
    groupByDimensions: [],
    inboxEnabled: true,
    collapsedGroupKeys: [],
    topicOverrides: {},
    groupIdleAtMs: {},
    language: 'en',
  });

  try {
    assert.equal(h.wrap.getAttribute('data-agy-req-groupby') ?? null, null,
      'a stored [] must not keep the widget claiming ownership of the row');
    assert.equal(h.valSpan.getAttribute('data-agy-req-label') ?? null, null);

    await h.clickRadio('status');
    assert.deepEqual(h.patches.slice(-1), [{ groupByDimensions: null }],
      'and the first untick from that state has to normalise it to null');
  } finally {
    h.dispose();
  }
});

test('AGY 2.43.1 direct-testid menuitemradio and wrapped span.ml-auto sync checkmarks, order badges and clicks', async () => {
  const directRadio = {
    getAttribute: k => (k === 'data-testid' ? 'customize-group-by-option-status' : null),
    querySelector: () => null,
  };
  assert.equal(api.getOptionDimFromRadio(directRadio), 'status');
  const legacyRadio = {
    getAttribute: () => null,
    querySelector: () => ({ getAttribute: k => (k === 'data-testid' ? 'group-by-option-project' : null) }),
  };
  assert.equal(api.getOptionDimFromRadio(legacyRadio), 'project');

  // Verify descendant CSS rule (not direct child >) so AGY 2.43.1 $M inner wrapper span matches
  const widgetSrc = readFileSync('compat/sidebar-widget.cjs', 'utf8');
  assert.match(widgetSrc, /\[data-agy-req-groupby="true"\]\s+span\.ml-auto\s*\{/);
  assert.match(widgetSrc, /\[data-agy-req-groupby="true"\]\s+span\.ml-auto::after\s*\{/);
  assert.equal(/\[data-agy-req-groupby="true"\]\s*>\s*span\.ml-auto/.test(widgetSrc), false);

  // Full mounted harness using AGY 2.43.1 exact DOM: testid directly on [role="menuitemradio"]
  const h = await mountHarness({
    groupByDimensions: ['status', 'topic'],
    inboxEnabled: true,
    collapsedGroupKeys: [],
    topicOverrides: {},
    groupIdleAtMs: {},
    language: 'zh-CN',
  });
  try {
    for (const [dim, radio] of Object.entries(h.radios)) {
      radio.setAttribute('data-testid', `customize-group-by-option-${dim}`);
      radio.children.length = 0;
    }
    h.sync();

    assert.equal(h.radios.status.getAttribute('data-agy-checked'), 'true', 'Status must show checked on 2.43.1 radio');
    assert.equal(h.radios.status.getAttribute('data-agy-order'), '1', 'Status must show order 1');
    const topicRadio = h.groupBox.querySelector('#agy-group-by-option-topic');
    assert.equal(topicRadio.getAttribute('data-agy-checked'), 'true', 'Topic must show checked');
    assert.equal(topicRadio.getAttribute('data-agy-order'), '2', 'Topic must show order 2');

    const res = await h.clickRadio('status');
    assert.equal(res.prevented, true);
    assert.equal(res.stoppedImmediate, true);
    assert.deepEqual(h.patches.slice(-1), [{ groupByDimensions: ['topic'] }]);
  } finally {
    h.dispose();
  }
});
