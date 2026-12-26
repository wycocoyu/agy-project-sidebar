import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { buildSidebarSnapshot } from '../sidecars/panel/collector.mjs';
import {
  DEFAULT_PREFERENCES,
  normalizePreferences,
  PreferencesStore,
} from '../compat/preferences.mjs';

const require = createRequire(import.meta.url);
const widgetSrc = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');
const createI18n = require('../compat/i18n.cjs');
const api = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });

const HR = 3_600_000;
const T0 = 1_700_000_000_000;
const NOW = T0 + 10 * HR;

const need = name => {
  assert.equal(typeof api[name], 'function', `${name} is not on the __unitTestOnly export surface, so the behaviour it owns cannot be asserted`);
  return api[name];
};

const countOf = needle => widgetSrc.split(needle).length - 1;

// rows are compared as sorted-key JSON so a renamed or newly invented field on any node shows up as a
// diff instead of hiding behind a field-by-field whitelist
const project = items => items.map(it => JSON.stringify(Object.fromEntries(Object.keys(it).sort().map(k => [k, it[k]]))));

const INBOX_PREFS = { enabled: true, enabledAtMs: T0, autoRetireHours: 24, settled: {}, followUp: {} };

const idleConv = (id, hoursAgo, extra = {}) => ({
  id,
  title: `1225 | 分析 | ${id}`,
  statusGroup: 'idle',
  isUnread: false,
  updatedAtMs: NOW - hoursAgo * HR,
  projectKey: 'p1',
  ...extra,
});

const THREE = [
  idleConv('n1', 1, { isUnread: true }),
  idleConv('n2', 2),
  idleConv('n3', 3),
];
const THREE_OVERRIDES = {
  n1: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  n2: { key: 'TOPIC:BETA', label: 'BETA' },
};

const inboxEntriesOf = (convs, overrides) => {
  const scoped = api.assignRequirements(convs, { topicOverrides: overrides, explicitTopicsOnly: true });
  const groupCtxById = new Map();
  for (const cluster of api.buildReqClusters(scoped, 'last_updated').clusters) {
    if (cluster.highestStatus === 'idle') continue;
    for (const id of cluster.heldDoneIds) groupCtxById.set(id, { heldDone: true });
  }
  return api.partitionInboxBuckets(scoped, INBOX_PREFS, NOW, groupCtxById).inboxEntries;
};

const buildSection = (entries, extra = {}) => api.buildInboxSectionItems(entries, {
  t: createI18n('zh-CN'),
  collapsedSet: new Set(),
  expandedReadIdleGroups: new Set(),
  expandedLimits: {},
  ...extra,
});

const HEADER3 = '{"_agyDepth":0,"_agyIconName":"inbox","_agyInboxKind":"inbox","_agyKind":"top-header","_agySettleableIds":["n1","n2","n3"],"_agyToggleKey":"col:inbox","_agyUnread":1,"_agyUnreadIds":["n1"],"count":3,"id":"header-inbox","isCollapsed":false,"label":"收件箱","type":"header"}';
const ROW = id => `{"cascadeId":"${id}","groupId":"inbox","id":"${id}","isIndented":true,"type":"row"}`;

// captured from `git archive a822e41` (clean room, no .git) through the same pipeline, not from this branch
const BASELINE_FLAT = [HEADER3, ROW('n1'), ROW('n2'), ROW('n3')];
const BASELINE_GROUPED = [
  HEADER3,
  '{"_agyBlocked":0,"_agyDepth":1,"_agyHeldDone":0,"_agyKind":"req-header","_agyLatestMs":1700032400000,"_agyRunning":0,"_agyToggleKey":"col:inbox/req:TOPIC:alpha","_agyTopicKey":"TOPIC:alpha","_agyTotal":1,"_agyUnread":1,"_agyUnreadIds":["n1"],"count":1,"id":"header-agy-req:inbox/req:TOPIC:alpha","isCollapsed":false,"label":"ALPHA","type":"header"}',
  '{"cascadeId":"n1","groupId":"agy-nested-d1:inbox/req:TOPIC:alpha::pos=only","id":"n1","isIndented":true,"type":"row"}',
  '{"_agyBlocked":0,"_agyDepth":1,"_agyHeldDone":0,"_agyKind":"req-header","_agyLatestMs":1700028800000,"_agyRunning":0,"_agyToggleKey":"col:inbox/req:TOPIC:beta","_agyTopicKey":"TOPIC:beta","_agyTotal":1,"_agyUnread":0,"_agyUnreadIds":[],"count":1,"id":"header-agy-req:inbox/req:TOPIC:beta","isCollapsed":false,"label":"BETA","type":"header"}',
  '{"cascadeId":"n2","groupId":"agy-nested-d1:inbox/req:TOPIC:beta::pos=only","id":"n2","isIndented":true,"type":"row"}',
  '{"_agyDepth":1,"_agyKind":"ungrouped-header","_agyToggleKey":"col:inbox/ungrouped","_agyUnread":0,"_agyUnreadIds":[],"count":1,"id":"header-agy-ungrouped:inbox","isCollapsed":false,"label":"未分组","type":"header"}',
  ROW('n3'),
];

const EXPAND_ROW = '{"_agyIndentPx":0,"groupId":"agy-inbox-compact:expand","id":"show-more-agy-inbox-compact:expand","isIndented":false,"label":"▸ 展开其余 2 条","type":"show-more"}';
const COLLAPSE_ROW = '{"_agyIndentPx":0,"groupId":"agy-inbox-compact:collapse","id":"show-more-agy-inbox-compact:collapse","isIndented":false,"label":"▾ 收起，仅保留最新 1 条","type":"show-more"}';

test('inboxCompactLatest is a strict boolean that falls back raw then base then default', () => {
  assert.equal(DEFAULT_PREFERENCES.inboxCompactLatest, false);
  assert.equal(normalizePreferences({}).inboxCompactLatest, false);
  assert.equal(normalizePreferences({ inboxCompactLatest: true }).inboxCompactLatest, true);
  assert.equal(normalizePreferences({ inboxCompactLatest: false }).inboxCompactLatest, false);

  // only a real boolean counts: 1 / "true" / "yes" / null must not switch the layout on by accident
  for (const dirty of [1, 0, 'true', 'yes', '', null, undefined, {}, [], NaN]) {
    assert.equal(normalizePreferences({ inboxCompactLatest: dirty }).inboxCompactLatest, false, `${String(dirty)} must not read as on`);
  }

  // a persisted boolean outranks a one-off dirty patch: that is the inboxEnabled / explicitTopicsOnly
  // convention this field was made to match, so it is the design, not a hole (board #102.2)
  const persistedOn = { ...DEFAULT_PREFERENCES, inboxCompactLatest: true };
  for (const dirty of [1, 'yes', null, undefined, {}]) {
    assert.equal(normalizePreferences({ inboxCompactLatest: dirty }, persistedOn).inboxCompactLatest, true, `${String(dirty)} must not clobber a persisted true`);
  }
  assert.equal(normalizePreferences({ inboxCompactLatest: false }, persistedOn).inboxCompactLatest, false);
});

test('PreferencesStore persists inboxCompactLatest and a dirty file on disk reads back as off', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-compact-'));
  const prefsPath = join(dir, 'preferences.json');
  try {
    const store = new PreferencesStore(prefsPath);
    assert.equal((await store.get()).inboxCompactLatest, false);
    assert.equal((await store.set({ inboxCompactLatest: true })).inboxCompactLatest, true);
    assert.equal(JSON.parse(readFileSync(prefsPath, 'utf8')).inboxCompactLatest, true);
    assert.equal((await store.get()).inboxCompactLatest, true);
    assert.equal((await store.set({ inboxCompactLatest: false })).inboxCompactLatest, false);

    writeFileSync(prefsPath, JSON.stringify({ inboxCompactLatest: 'yes' }));
    assert.equal((await store.get()).inboxCompactLatest, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('compact off, false or dirty renders the inbox byte-identical to the a822e41 baseline', () => {
  const entries = inboxEntriesOf(THREE, THREE_OVERRIDES);
  assert.deepEqual(entries.map(e => e.conv.id), ['n1', 'n2', 'n3'], 'the inbox must be newest-first for the compact head to mean anything');

  for (const off of [{}, { inboxCompactLatest: false }, { inboxCompactLatest: 'yes' }, { inboxCompactLatest: 1 }, { inboxCompactLatest: null }]) {
    assert.deepEqual(project(buildSection(entries, off)), BASELINE_FLAT, `inboxCompactLatest:${String(off.inboxCompactLatest)} must not touch the layout`);
    assert.deepEqual(
      project(buildSection(entries, { ...off, groupInboxByTopic: true })),
      BASELINE_GROUPED,
      'topic grouping must keep the baseline shape too',
    );
  }
});

test('compact on keeps only the newest entry and one expand row naming the hidden count', () => {
  const entries = inboxEntriesOf(THREE, THREE_OVERRIDES);
  assert.deepEqual(
    project(buildSection(entries, { inboxCompactLatest: true })),
    [HEADER3, ROW('n1'), EXPAND_ROW],
  );

  // en must render the en copy, and the dictionary already carries the arrow: a second one is a bug
  const en = buildSection(entries, { t: createI18n('en'), inboxCompactLatest: true });
  assert.equal(en[en.length - 1].label, '▸ Show 2 more');
  assert.equal(en[en.length - 1].label.includes('▸ ▸'), false);
});

test('compact on with a single inbox entry emits no toggle row at all', () => {
  const entries = inboxEntriesOf([idleConv('solo', 1)], {});
  const items = buildSection(entries, { inboxCompactLatest: true });
  assert.equal(items.length, 2, `one entry must not grow a fold row: ${project(items).join(' ')}`);
  assert.equal(items.every(it => it.type !== 'show-more'), true);
});

test('compact on keeps the full settleable set and the real header count so settle-all still clears everything', () => {
  const entries = inboxEntriesOf(THREE, THREE_OVERRIDES);
  const items = buildSection(entries, { inboxCompactLatest: true });
  const header = items[0];
  assert.deepEqual(header._agySettleableIds, ['n1', 'n2', 'n3'], 'a collapsed inbox must not shrink settle-all to the one visible row');
  assert.deepEqual(header._agyUnreadIds, ['n1']);
  assert.equal(header.count, 3, 'the header badge keeps the true inbox size, the fold row spells out what is hidden');
});

test('compact on with a topic-member head keeps the group header and exactly one ::pos=only child', () => {
  const items = buildSection(inboxEntriesOf(THREE, THREE_OVERRIDES), {
    inboxCompactLatest: true,
    groupInboxByTopic: true,
  });
  const topicHeaders = items.filter(it => it._agyKind === 'req-header');
  assert.equal(topicHeaders.length, 1, `only the head entry's topic may be grouped: ${project(items).join(' ')}`);
  assert.equal(topicHeaders[0]._agyTopicKey, 'TOPIC:alpha');
  const children = items.filter(it => String(it.groupId || '').startsWith('agy-nested-'));
  assert.equal(children.length, 1, 'the group must not spill its other members back into the collapsed view');
  assert.equal(children[0].groupId, 'agy-nested-d1:inbox/req:TOPIC:alpha::pos=only');
  assert.equal(children[0].cascadeId, 'n1');
  assert.equal(items[items.length - 1].type, 'show-more');
  assert.equal(items[items.length - 1].groupId, 'agy-inbox-compact:expand');
});

test('expanding returns every entry and swaps the fold row for the collapse row', () => {
  const entries = inboxEntriesOf(THREE, THREE_OVERRIDES);
  const expanded = buildSection(entries, { inboxCompactLatest: true, inboxCompactExpanded: true });
  assert.deepEqual(project(expanded), [...BASELINE_FLAT, COLLAPSE_ROW]);

  // a hand-collapsed inbox has no rows to fold, so the compact state must not invent any
  const collapsedInbox = buildSection(entries, {
    inboxCompactLatest: true,
    collapsedSet: new Set(['col:inbox']),
  });
  assert.deepEqual(project(collapsedInbox), [
    '{"_agyDepth":0,"_agyIconName":"inbox","_agyInboxKind":"inbox","_agyKind":"top-header","_agySettleableIds":["n1","n2","n3"],"_agyToggleKey":"col:inbox","_agyUnread":1,"_agyUnreadIds":["n1"],"count":3,"id":"header-inbox","isCollapsed":true,"label":"收件箱","type":"header"}',
  ]);
});

test('toggleInboxCompactExpand writes the temporary state and reports whether anything really changed', () => {
  const toggle = need('toggleInboxCompactExpand');

  const s = { expandedInboxCompact: false };
  assert.equal(toggle(s, true), true, 'the first expand must report a change or the refresh is skipped');
  assert.equal(s.expandedInboxCompact, true);
  assert.equal(toggle(s, true), false, 'expanding an already expanded inbox changes nothing');
  assert.equal(toggle(s, false), true, 'the collapse row must be able to fold it back');
  assert.equal(s.expandedInboxCompact, false);
  assert.equal(toggle(s, false), false, 'and must say so when it is already folded');

  const fresh = { expandedInboxCompact: false };
  assert.equal(toggle(fresh), true, 'the default argument expands a collapsed inbox');
  assert.equal(fresh.expandedInboxCompact, true);
  assert.equal(toggle(fresh), true, 'the default is a flip, so a bare call always reports a change');
  assert.equal(fresh.expandedInboxCompact, false, 'which is why both click sites pass the target explicitly instead');

  // every read site compares with === true, so a truthy non boolean must not be stored verbatim
  const dirty = { expandedInboxCompact: undefined };
  assert.equal(toggle(dirty, 'yes'), true);
  assert.equal(dirty.expandedInboxCompact, true, 'the stored flag has to stay a real boolean');

  // the second arg defaults to a flip, so an explicit undefined is the same as omitting it
  const viaUndefined = { expandedInboxCompact: true };
  assert.equal(toggle(viaUndefined, undefined), true);
  assert.equal(viaUndefined.expandedInboxCompact, false, 'undefined collapses an expanded inbox, it never means expand');

  const stored = { expandedInboxCompact: 1 };
  assert.equal(toggle(stored, true), true, 'a stray non boolean is not already expanded for this field');
  assert.equal(stored.expandedInboxCompact, true, 'and it is normalised on the way through');
});

test('the two fold rows never coexist, so a repeat click on the same row cannot happen', () => {
  const entries = inboxEntriesOf(THREE, THREE_OVERRIDES);
  const foldIds = items => items.filter(it => String(it.groupId || '').startsWith('agy-inbox-compact:')).map(it => it.groupId);

  assert.deepEqual(foldIds(buildSection(entries, { inboxCompactLatest: true })), ['agy-inbox-compact:expand']);
  assert.deepEqual(foldIds(buildSection(entries, { inboxCompactLatest: true, inboxCompactExpanded: true })), ['agy-inbox-compact:collapse']);
  assert.deepEqual(foldIds(buildSection(entries, {})), [], 'a compact-off inbox must offer neither row');
});

// the header action buttons are React-shaped plain objects here, so the tree is walked instead of rendered
const headerButtons = element => {
  const found = [];
  const walk = node => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'button') found.push(node.props);
    [].concat(node.props?.children || []).filter(Boolean).forEach(walk);
  };
  walk(element);
  return found;
};

const ACTION_T = {
  markGroupRead: '全部标为已读',
  settleReadInbox: '收起已读',
  inboxCompactToggle: '精简模式：仅保留最新 1 条',
  topicMenuMore: '话题操作',
};

const actionsFor = (item, compact) => {
  const makeHeaderActions = need('makeHeaderActions');
  const root = makeHeaderActions(item, 'bg-sidebar', { t: ACTION_T, prefs: { inboxCompactLatest: compact } });
  return headerButtons(root);
};

const iconPathOf = props => {
  const svg = [].concat(props.children || []).find(node => node && node.type === 'svg');
  const path = [].concat(svg?.props?.children || []).find(node => node && node.type === 'path');
  return path?.props?.d || '';
};

const compactToggleOf = props => {
  const hits = props.filter(p => p['data-testid'] === 'agy-inbox-compact-toggle');
  assert.equal(hits.length, 1, `the inbox header must carry exactly one compact toggle, got ${hits.length}`);
  return hits[0];
};

test('compact on keeps the show-more pagination honest past forty entries', () => {
  const many = Array.from({ length: 45 }, (_, i) => idleConv(`m${i}`, (i + 1) * 0.2));
  const entries = inboxEntriesOf(many, {});
  assert.equal(entries.length, 45);

  const collapsed = buildSection(entries, { inboxCompactLatest: true });
  assert.equal(collapsed.filter(it => it.type === 'row').length, 1, 'a collapsed inbox shows one row no matter how big it is');
  assert.equal(collapsed.some(it => it.groupId === 'agy-inbox-compact:expand'), true);
  assert.equal(collapsed.find(it => it.type === 'show-more').label, '▸ 展开其余 44 条');
  assert.equal(collapsed.some(it => String(it.groupId || '').startsWith('agy-page:')), false, 'no page row while 44 of 45 are hidden');

  const expanded = buildSection(entries, { inboxCompactLatest: true, inboxCompactExpanded: true });
  assert.equal(expanded.filter(it => it.type === 'row').length, 40, 'the first page stays 40 rows after expanding');
  const tail = expanded.filter(it => it.type === 'show-more').map(it => it.groupId);
  assert.deepEqual(tail, ['agy-page:inbox:list', 'agy-inbox-compact:collapse'], 'the page row and the collapse row must coexist');
});

test('resolveRevealPlan reaches a compacted-away entry without ever reporting not-in-list', () => {
  const entries = inboxEntriesOf(THREE, THREE_OVERRIDES);
  const head = entries[0];
  const hidden = entries[2];
  const shared = {
    inbox: { ...INBOX_PREFS, inboxCompactLatest: true },
    nowMs: NOW,
    topicOverrides: THREE_OVERRIDES,
    explicitTopicsOnly: true,
    collapsedKeys: [],
    groupIdleAtMs: {},
    inboxCompactExpanded: false,
  };

  const onHead = api.resolveRevealPlan(THREE, ['status', 'topic'], head.conv.id, shared);
  assert.equal(onHead.found, true);
  assert.equal(onHead.inboxCompactExpand, false, 'a visible head entry must not force the inbox open');

  const onHidden = api.resolveRevealPlan(THREE, ['status', 'topic'], hidden.conv.id, shared);
  assert.equal(onHidden.found, true, `a compacted-away row must still be locatable, got ${onHidden.reason}`);
  assert.notEqual(onHidden.reason, 'not-in-list');
  assert.equal(onHidden.inboxCompactExpand, true, 'the reveal patch has to carry the expansion or the next render folds it back');

  const offWhenDisabled = api.resolveRevealPlan(THREE, ['status', 'topic'], hidden.conv.id, {
    ...shared,
    inbox: INBOX_PREFS,
  });
  assert.equal(offWhenDisabled.found, true);
  assert.equal(offWhenDisabled.inboxCompactExpand, false, 'a compact-off inbox has nothing to expand');
});

test('resolveRevealPlan raises the inbox page limit for a compacted entry beyond the first page', () => {
  const many = Array.from({ length: 45 }, (_, i) => idleConv(`m${i}`, (i + 1) * 0.2));
  const target = `m${43}`;
  const plan = api.resolveRevealPlan(many, ['status'], target, {
    inbox: { ...INBOX_PREFS, inboxCompactLatest: true },
    nowMs: NOW,
    topicOverrides: {},
    explicitTopicsOnly: true,
    collapsedKeys: [],
    groupIdleAtMs: {},
  });
  assert.equal(plan.found, true, `deep compacted row ${target} must be locatable, got ${plan.reason}`);
  assert.equal(plan.inboxCompactExpand, true);
  assert.ok(plan.limitPatches['inbox:list'] >= 44, `the page limit must be raised to reach ${target}, saw ${plan.limitPatches['inbox:list']}`);
});

test('the compact pref reaches the renderer through the inbox prefs object only when strictly true', () => {
  const viaInbox = api.buildVirtualItemsForDims(THREE, ['status'], {
    inbox: { ...INBOX_PREFS, inboxCompactLatest: true },
    inboxCompactExpanded: true,
    nowMs: NOW,
    topicOverrides: {},
    explicitTopicsOnly: true,
    collapsedKeys: [],
    groupIdleAtMs: {},
    t: {},
  });
  assert.equal(viaInbox.some(it => it.groupId === 'agy-inbox-compact:collapse'), true, 'expanded state must still offer the collapse row');
  assert.equal(viaInbox.filter(it => it.type === 'row' && String(it.groupId) === 'inbox').length, 3);

  for (const dirty of [undefined, false, 'yes', 1]) {
    const items = api.buildVirtualItemsForDims(THREE, ['status'], {
      inbox: { ...INBOX_PREFS, inboxCompactLatest: dirty },
      nowMs: NOW,
      topicOverrides: {},
      explicitTopicsOnly: true,
      collapsedKeys: [],
      groupIdleAtMs: {},
      t: {},
    });
    assert.equal(items.some(it => String(it.groupId || '').startsWith('agy-inbox-compact:')), false, `inboxCompactLatest:${String(dirty)} must not fold the inbox`);
  }
});

test('both dictionaries ship the three compact keys in the same slot with {n} only on expand', () => {
  const zh = createI18n('zh-CN');
  const en = createI18n('en');
  const keys = ['inboxCompactToggle', 'inboxCompactExpand', 'inboxCompactCollapse'];
  assert.deepEqual(Object.keys(zh).filter(k => k.startsWith('inboxCompact')), keys, 'the zh dictionary must publish all three keys');
  assert.deepEqual(Object.keys(en).filter(k => k.startsWith('inboxCompact')), keys, 'the en dictionary must publish the same keys in the same order');
  for (const key of keys) {
    assert.equal(Object.keys(zh).indexOf(key), Object.keys(en).indexOf(key), `${key} must sit in the same slot in both dictionaries`);
    assert.equal(typeof zh[key], 'string');
    assert.equal(typeof en[key], 'string');
  }
  assert.equal(zh.inboxCompactExpand.includes('{n}'), true);
  assert.equal(en.inboxCompactExpand.includes('{n}'), true);
  assert.equal(zh.inboxCompactToggle.includes('{n}'), false);
  assert.equal(zh.inboxCompactCollapse.includes('{n}'), false);
  assert.equal(en.inboxCompactToggle.includes('{n}'), false);
  assert.equal(en.inboxCompactCollapse.includes('{n}'), false);
  assert.equal(zh.inboxCompactToggle, '精简模式：仅保留最新 1 条');
  assert.equal(zh.inboxCompactExpand, '▸ 展开其余 {n} 条');
  assert.equal(zh.inboxCompactCollapse, '▾ 收起，仅保留最新 1 条');
  assert.equal(en.inboxCompactExpand, '▸ Show {n} more');
});

test('the inbox header button mirrors the compact switch and disappears when there is nothing to fold', () => {
  const entries = inboxEntriesOf(THREE, THREE_OVERRIDES);
  const header = buildSection(entries, { inboxCompactLatest: true })[0];
  assert.equal(header._agyKind, 'top-header', 'the fold row is owned by the inbox header, so the button has to hang off the same node');

  const on = compactToggleOf(actionsFor(header, true));
  assert.equal(on['data-agy-active'], '1', 'a compact inbox must show the button as pressed');
  assert.equal(on.title, ACTION_T.inboxCompactToggle, 'the title must come from the dictionary key, not a hardcoded string');
  assert.equal(on['aria-label'], ACTION_T.inboxCompactToggle);
  assert.equal(on['data-agy-group-id'], header.id, 'the button must name the header it folds so a per-group state cannot leak');

  const off = compactToggleOf(actionsFor(header, false));
  assert.equal(off['data-agy-active'], '0', 'with the switch off the same header must read as unpressed');
  assert.notEqual(off['data-agy-active'], on['data-agy-active'], 'the two states must be distinguishable without a re-render');

  for (const dirty of ['yes', 1, {}, [], 'false']) {
    assert.equal(compactToggleOf(actionsFor(header, dirty))['data-agy-active'], '0', `${JSON.stringify(dirty)} is truthy but not true, and the switch is strict`);
  }

  assert.equal(on.className.includes('agy-inbox-compact-toggle-btn'), true, 'the stylesheet needs this hook to press the button');
  assert.equal(on.className.includes('bg-sidebar'), true, 'the button must inherit the surface class or it floats on one of the two surfaces');
  assert.equal(typeof on.onClick, 'function');
  const actions = actionsFor(header, true);
  const settleable = actions.find(p => p['data-testid'] === 'agy-inbox-settle-read');
  assert.equal(settleable.title, '收起已读 · 2');
  assert.ok(!actions.some(p => p['data-testid'] === 'agy-inbox-settle-all'));
  assert.ok(iconPathOf(on), 'the toggle must render a glyph, an empty path draws a blank button');
  assert.notEqual(iconPathOf(on), iconPathOf(settleable), 'the toggle needs its own glyph or the two buttons are indistinguishable');
});

test('a one-entry inbox gets no toggle when compact is off and still gets one when it is on', () => {
  const solo = buildSection(inboxEntriesOf([idleConv('solo', 1)], {}), {})[0];
  assert.equal(solo.count, 1);
  assert.equal(actionsFor(solo, false).some(p => p['data-testid'] === 'agy-inbox-compact-toggle'), false, 'an unfolded header must not offer a button that changes nothing');

  const soloOn = actionsFor(solo, true);
  assert.equal(compactToggleOf(soloOn)['data-agy-active'], '1', 'with compact on this button is the only way back out of the mode, so it has to stay');
});

test('a topic moves as one unit while inbox counts, actions and row controls target only pending chats', () => {
  const topic = { key: 'TOPIC:support', label: 'Support' };
  const chats = Array.from({ length: 20 }, (_, i) => idleConv('m' + i, i ? 48 + i : 1));
  const opts = {
    inbox: { ...INBOX_PREFS, compactSingleLine: true },
    groupIdleAtMs: { [topic.key]: NOW - 1000 },
    topicOverrides: Object.fromEntries(chats.map(c => [c.id, topic])),
    nowMs: NOW, explicitTopicsOnly: true, outMetaById: new Map(),
  };
  const render = extra => api.buildVirtualItemsForDims(chats, ['status', 'topic'], { ...opts, ...extra });
  const check = (items, path, count) => {
    const groups = items.filter(i => i._agyTopicKey === topic.key || i._agyPreview?.topicKey === topic.key);
    assert.equal(groups.length, 1);
    const [group] = groups;
    assert.equal(group.id, 'header-agy-req:' + path + '/req:' + topic.key);
    assert.equal(group._agyTotal, 20);
    assert.equal(items.find(i => i.id === 'header-inbox').count, count);
    return group;
  };
  const items = render();
  const header = check(items, 'inbox', 1);
  assert.equal(header._agyFoldCount, 19);
  assert.deepEqual(items.filter(i => i.type === 'row').map(i => i.id), ['m0']);
  assert.deepEqual(items.find(i => i.id === 'header-inbox')._agySettleableIds, ['m0']);
  assert.equal(opts.outMetaById.get('m1').bucket, 'idle');
  const expanded = render({ expandedReadIdleKeys: [header._agyFoldKey] });
  assert.deepEqual(expanded.filter(i => i.type === 'row').map(i => i.id), chats.map(c => c.id));

  chats[3].isUnread = true;
  const signals = render({ topicPinnedIds: ['m4'], activeChatId: 'm5' });
  check(signals, 'inbox', 1);
  assert.deepEqual(signals.filter(i => i.type === 'row').map(i => i.id).sort(), ['m0', 'm3', 'm4', 'm5']);
  assert.deepEqual(signals.find(i => i.id === 'header-inbox')._agyUnreadIds, []);

  chats[1].statusGroup = 'in_progress';
  check(render(), 'status:in_progress', 0);
  chats[2].statusGroup = 'blocked';
  check(render(), 'status:blocked', 0);
  check(render({ pinnedTopics: [topic.key] }), 'pinned-topics', 0);
  chats[1].statusGroup = chats[2].statusGroup = 'idle';
  check(render(), 'inbox', 1);
  const settled = { m0: { updatedMs: chats[0].updatedAtMs, atMs: NOW } };
  const idle = render({ inbox: { ...opts.inbox, settled }, activeChatId: 'm5' });
  check(idle, 'status:idle', 0);
  assert.ok(idle.some(i => i.cascadeId === 'm5'));
  check(render({ inbox: { ...opts.inbox, settled, followUp: { m2: NOW } } }), 'inbox', 1);
});

test('one topic keeps its placement and expansion through project and status changes', () => {
  const topic = { key: 'TOPIC:one', label: 'One' };
  const chats = ['blocked', 'in_progress', 'idle'].map((statusGroup, i) =>
    idleConv('c' + i, i ? 48 : 1, { statusGroup, projectKey: 'p' + i, repoName: 'r' + i, envKind: i ? 'cloud' : 'local' }));
  const opts = {
    inbox: { ...INBOX_PREFS, compactSingleLine: true }, nowMs: NOW, explicitTopicsOnly: true,
    topicOverrides: Object.fromEntries(chats.map(c => [c.id, topic])),
  };
  const render = (dims, extra = {}) => api.buildVirtualItemsForDims(chats, dims, { ...opts, ...extra });
  for (const dim of ['project', 'repo', 'location']) {
    const items = render([dim, 'status', 'topic']);
    const groups = items.filter(i => i._agyTopicKey === topic.key);
    assert.equal(groups.length, 1);
    assert.equal(groups[0]._agyTotal, 3);
    assert.match(groups[0].id, /status:blocked/);
  }
  const dims = ['status', 'topic'];
  const show = { collapsedKeys: ['exp:topic:TOPIC:one'] };
  const running = render(dims, show).find(i => i._agyTopicKey === topic.key);
  chats.forEach(c => { c.statusGroup = 'idle'; });
  const inbox = render(dims, { ...show, expandedReadIdleKeys: [running._agyFoldKey] });
  assert.equal(inbox.filter(i => i.type === 'row').length, 3);
  const hide = { collapsedKeys: ['col:topic:TOPIC:one'] };
  assert.equal(render(dims, hide).filter(i => i.type === 'row').length, 0);
  const plan = api.resolveRevealPlan(chats, dims, 'c2', { ...opts, ...hide });
  assert.equal(plan.found, true);
  const idle = render(dims, { ...show, nowMs: NOW + 25 * HR, expandedReadIdleKeys: plan.readIdleKeys });
  assert.equal(idle.find(i => i.id === 'header-inbox').count, 0);
  assert.equal(idle.filter(i => i.type === 'row').length, 3);
});

test('reveal finds folded topic history behind inbox collapse, compact mode and paging', () => {
  const rows = Array.from({ length: 42 }, (_, i) => idleConv('recent' + i, (i + 1) / 100));
  rows.push(idleConv('older', 60));
  const topic = { key: 'TOPIC:later', label: 'Later' };
  const opts = {
    inbox: { ...INBOX_PREFS, inboxCompactLatest: true, compactSingleLine: true },
    topicOverrides: { recent41: topic, older: topic }, nowMs: NOW,
    explicitTopicsOnly: true, collapsedKeys: ['col:inbox'],
  };
  const plan = api.resolveRevealPlan(rows, ['status', 'topic'], 'older', opts);
  assert.equal(plan.found, true);
  assert.equal(plan.inboxCompactExpand, true);
  assert.ok(plan.limitPatches['inbox:list'] >= 42);
  assert.deepEqual(plan.toggleOps, [{ toggleKey: 'col:inbox', action: 'delete' }]);
  assert.ok(plan.readIdleKeys.includes('inbox/req:TOPIC:later'));
  assert.equal(plan.items.filter(i => i._agyTopicKey === topic.key).length, 1);
  assert.equal(plan.items.filter(i => i.id === 'older').length, 1);
});

test('removing a topic from inbox preserves unread state, other topics and memberships, and restores bookmarks on undo', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-topic-inbox-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new PreferencesStore(join(dir, 'prefs.json'));
  const widget = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
  const topic = THREE_OVERRIDES.n1;
  const convs = [idleConv('a', 1, { markedAsUnread: true }), idleConv('b', 3), idleConv('old', 48), idleConv('other', 1)];
  const before = await store.set({
    topicOverrides: { a: topic, b: topic, old: topic, other: THREE_OVERRIDES.n2 },
    inboxFollowUp: { b: NOW, other: NOW },
    inboxSettled: { a: { atMs: T0, updatedMs: T0 } },
  });
  const { state } = widget;
  state.prefs = before;
  state.convById = new Map(convs.map(c => [c.id, c]));
  const opts = {
    inbox: { ...INBOX_PREFS, followUp: before.inboxFollowUp, settled: before.inboxSettled },
    nowMs: NOW, explicitTopicsOnly: true, topicOverrides: before.topicOverrides,
    outScopedById: state.scopedById, outMetaById: state.inboxMetaById,
  };
  const items = widget.buildVirtualItemsForDims(convs, ['status', 'topic'], opts);
  const key = items.find(it => it.label === topic.label)._agyTopicKey;
  const members = widget.collectTopicMembers(key);
  const action = widget.buildTopicHeaderMenuActions({ members }).find(a => a.id === 'remove-inbox');
  assert.deepEqual(action.ids, ['a', 'b']);
  const plan = widget.buildInboxSettlePlan(action.ids, { clearFollowUp: true });
  const after = await store.patchInboxState(plan.delta);
  assert.deepEqual(after.inboxFollowUp, { other: NOW });
  assert.deepEqual(after.topicOverrides, before.topicOverrides);
  assert.equal(after.inboxSettled.a.settledMarkedUnread, true);
  const inbox = { ...opts.inbox, settled: after.inboxSettled, followUp: after.inboxFollowUp };
  const result = widget.buildVirtualItemsForDims(convs, ['status', 'topic'], { ...opts, inbox });
  assert.equal(result.find(it => it.id === 'header-inbox').count, 1);
  assert.equal(state.inboxMetaById.get('other').bucket, 'inbox');
  assert.deepEqual(result.find(it => it._agyTopicKey === key)._agyUnreadIds, ['a']);
  assert.deepEqual(await store.patchInboxState(plan.undoDelta), before);
});

test('the compact toggle stays on the inbox and topic shortcuts have no ellipsis', () => {
  const grouped = buildSection(inboxEntriesOf(THREE, THREE_OVERRIDES), {
    inboxCompactLatest: true,
    groupInboxByTopic: true,
  });
  const topicHeader = grouped.find(it => it._agyKind === 'req-header');
  assert.ok(topicHeader, 'the grouped inbox must still emit a topic header');
  const topicProps = actionsFor(topicHeader, true);
  assert.equal(topicProps.some(p => p['data-testid'] === 'agy-topic-header-menu-btn'), false);
  assert.equal(topicProps.find(p => p['data-testid'] === 'agy-topic-pin-btn')['data-agy-topic-key'], topicHeader._agyTopicKey);
  assert.ok(!topicProps.some(p => p['data-testid'] === 'agy-inbox-compact-toggle'), 'a grouped topic header must not grow its own toggle: the fold is owned by the inbox header, one button per inbox');
  assert.ok(topicProps.some(p => p['data-testid'] === 'agy-group-mark-read'), 'the topic header keeps its own mark-read button');

  const foreign = actionsFor({ id: 'project-p1', label: 'P1', _agyKind: 'top-header', count: 5 }, true);
  assert.equal(foreign.length, 0, 'a project header is not an inbox and must grow no compact button');
});

test('the compact toggle button and both fold group ids are wired at their click and reveal sites', () => {
  for (const key of ['inboxCompactToggle', 'inboxCompactExpand', 'inboxCompactCollapse']) {
    assert.ok(countOf(`t.${key}`) >= 1, `t.${key} must be consumed literally or the dead-copy gate in context-menu-topic drops it`);
  }
  assert.ok(countOf("'agy-inbox-compact:expand'") >= 2, 'the expand group id must be emitted and handled');
  assert.ok(countOf("'agy-inbox-compact:collapse'") >= 2, 'the collapse group id must be emitted and handled');

  // the click and reveal sites are not reachable cold, so this is the one wiring left scanned: both have to
  // drive the shared toggle, and it must stay the only writer of the temporary state
  assert.equal(countOf('state.expandedInboxCompact = '), 1, 'every write must route through toggleInboxCompactExpand or the three entry points drift apart');
  assert.ok(/toggleInboxCompactExpand\(state, groupId === 'agy-inbox-compact:expand'\)/.test(widgetSrc), 'the fold click must drive the shared entry point');
  assert.ok(/if \(plan\.inboxCompactExpand === true\) toggleInboxCompactExpand\(state, true\)/.test(widgetSrc), 'a reveal onto a hidden row must expand it through the same entry point');
  assert.equal(widgetSrc.includes('expandedInboxCompact: prefs'), false, 'a temporary state must not leak into the persisted preferences');
});

test('a not_fully_idle snapshot row leaves the inbox for the active bucket end to end', () => {
  const rawProjects = [
    { id: 'p1', name: 'solo', projectResources: { resources: [{ gitFolder: { folderUri: 'file:///tmp/ws/solo' } }] } },
  ];
  const mkRow = (id, status, notFullyIdle, hour) => ({
    conversation_id: id,
    title: `1225 | 分析 | ${id}`,
    status,
    not_fully_idle: notFullyIdle,
    project_id: 'p1',
    workspace_uris: '[]',
    last_modified_time: `2026-11-15 ${String(hour).padStart(2, '0')}:00:00+00:00`,
  });
  const snap = buildSidebarSnapshot({
    rawProjects,
    rows: [
      mkRow('parked', 'CASCADE_RUN_STATUS_IDLE', 1, 10),
      mkRow('finished', 'CASCADE_RUN_STATUS_IDLE', 0, 9),
    ],
  });
  const byId = Object.fromEntries(snap.conversations.map(c => [c.id, c]));

  // the invariant the panel counts on: a row may never claim idle and running at once
  for (const c of snap.conversations) {
    assert.equal(c.statusGroup === 'idle' && c.status === 'running', false, `${c.id} is idle in statusGroup but running in status`);
  }
  assert.equal(byId.parked.statusGroup, 'in_progress');
  assert.equal(byId.finished.statusGroup, 'idle');

  // widget side: the parked row must not be handed to the inbox partitioner as an inbox entry
  const entries = inboxEntriesOf(snap.conversations.map(c => ({ ...c, updatedAtMs: NOW - HR, projectKey: 'p1' })), {});
  assert.deepEqual(entries.map(e => e.conv.id), ['finished'], 'a conversation parked on a background worker belongs to Running, not to the Inbox');
});

test('getStatusGroup keeps blocked ahead of every fallback and does not grow a dead notFullyIdle branch', () => {
  const getStatusGroup = need('getStatusGroup');
  assert.equal(getStatusGroup({ statusGroup: 'blocked' }), 'blocked');
  assert.equal(getStatusGroup({ statusGroup: 'blocked', status: 'idle' }), 'blocked');
  assert.equal(getStatusGroup({ statusGroup: 'in_progress' }), 'in_progress');
  assert.equal(getStatusGroup({ statusGroup: 'idle' }), 'idle');
  assert.equal(getStatusGroup({ status: 'running' }), 'in_progress', 'the legacy status field still serves rows with no statusGroup');
  assert.equal(getStatusGroup({}), 'idle');

  // board #102.3: the collector already promotes not_fully_idle to in_progress at the source, so an
  // explicit idle here is unreachable. Pinning the absence keeps a dead branch from coming back as fact.
  assert.equal(getStatusGroup({ statusGroup: 'idle', notFullyIdle: true }), 'idle');
});

test('nativeStatusGroupFromGroupId reads only the three native status buckets', () => {
  const fromGroupId = need('nativeStatusGroupFromGroupId');
  assert.equal(fromGroupId('status-blocked'), 'blocked', 'the live native signal must be able to raise a blocked row ahead of SQLite');
  assert.equal(fromGroupId('status-in-progress'), 'in_progress');
  assert.equal(fromGroupId('status-idle'), 'idle');
  for (const other of ['inbox', 'agy-page:inbox:list', 'agy-nested-d1:inbox/req:TOPIC:alpha::pos=only', 'project-p1', 'status-', '', null, undefined]) {
    assert.equal(fromGroupId(other), '', `${String(other)} is not a status bucket and must not move the state`);
  }
  assert.ok(countOf('nativeStatusGroupFromGroupId(') >= 2, 'the mapper must be consumed by buildLiveConversations, not only declared for the test');
});

test('resolveLiveStatusGroup demotes a stale SQLite flag but never a background-parked row', () => {
  const resolveLiveStatusGroup = need('resolveLiveStatusGroup');
  const parked = { statusGroup: 'in_progress', status: 'running', notFullyIdle: true };

  // 1. the reverse half of the report: SQLite still carries not_fully_idle=1 for a session that has
  //    already finished, and the fresher native row lists it Idle, so it must not be pinned in Running
  assert.equal(resolveLiveStatusGroup(parked, 'idle'), 'idle', 'a stale not_fully_idle flag must lose to a live native Idle row');

  // 2. the anti-override boundary: real background work outranks the native bucket
  assert.equal(resolveLiveStatusGroup({ ...parked, backgroundTaskCount: 1 }, 'idle'), 'in_progress', 'a running background task must not be pressed back to Idle');
  assert.equal(resolveLiveStatusGroup({ ...parked, hasRunningSubagents: true }, 'idle'), 'in_progress', 'a live subagent must not be pressed back to Idle');

  // 3. a3455fc on its own: with no native row the snapshot promotion stands
  assert.equal(resolveLiveStatusGroup(parked, undefined), 'in_progress', 'a conversation with no native row keeps the snapshot state');
  assert.equal(resolveLiveStatusGroup(parked, ''), 'in_progress', 'an unmapped group id is not a status signal');

  // promotions and untouched bases
  assert.equal(resolveLiveStatusGroup({ statusGroup: 'idle', status: 'idle' }, 'in_progress'), 'in_progress', 'the live native row is fresher than an idle snapshot');
  assert.equal(resolveLiveStatusGroup({ statusGroup: 'idle', status: 'idle' }, 'blocked'), 'blocked', 'a native Blocked row must win too');
  assert.equal(resolveLiveStatusGroup({ statusGroup: 'blocked', status: 'idle', notFullyIdle: true }, 'idle'), 'blocked', 'an explicit WAITING row is never pressed down');
  assert.equal(resolveLiveStatusGroup({ statusGroup: 'idle', status: 'idle' }, 'idle'), 'idle');
  assert.equal(resolveLiveStatusGroup({}, 'nope'), 'idle', 'an unknown native bucket must not invent an active row');
});

test('the live path never emits the idle statusGroup with a running status', () => {
  assert.ok(/status: statusGroup === 'idle' \? 'idle' : 'running'/.test(widgetSrc), 'the fallback row has to keep status in step with the promoted statusGroup');
  assert.equal(countOf("statusGroup === 'idle' ? c.status : 'running'"), 0, 'the old form kept an idle group with a running status');
});

const clusterFixture = activeStatus => {
  const convs = [];
  const overrides = {};
  const push = (id, sg, topic) => {
    convs.push({
      id,
      title: `1225 | 分析 | ${id}`,
      statusGroup: sg,
      status: sg === 'in_progress' ? 'running' : 'idle',
      isUnread: false,
      updatedAtMs: NOW - HR,
      projectKey: 'p1',
    });
    if (topic) overrides[id] = { key: topic, label: topic.slice(6) };
  };
  for (let g = 0; g < 3; g++) {
    for (let i = 0; i < 14; i++) push(`g${g}idle${i}`, 'idle', `TOPIC:T${g}`);
    push(`g${g}active`, activeStatus, `TOPIC:T${g}`);
  }
  push('solo-active', activeStatus);
  push('solo-idle-a', 'idle');
  push('solo-idle-b', 'idle');
  return { convs, overrides };
};

const bucketCounts = (convs, overrides) => Object.fromEntries(
  api.buildVirtualItemsForDims(convs, ['status', 'topic'], {
    nowMs: NOW,
    topicOverrides: overrides,
    explicitTopicsOnly: true,
    collapsedKeys: [],
    groupIdleAtMs: {},
    t: {},
  })
    .filter(it => it._agyKind === 'top-header')
    .map(it => [it.id, it.count]),
);

test('the In Progress header counts the running rows inside a topic group, not the whole group', () => {
  const { convs, overrides } = clusterFixture('in_progress');
  const counts = bucketCounts(convs, overrides);
  assert.equal(counts['header-status-in-progress'], 4, `three groups of 15 with one running row each plus one standalone must read 4, got ${counts['header-status-in-progress']}`);
  assert.equal(counts['header-status-idle'], 2, 'the group members parked behind a running row must not be re-counted into Idle');

  // the group headers keep their own totals: 15 rows is a true statement about the group, it is only
  // wrong when it is summed into the top bar
  const sections = api.buildVirtualItemsForDims(convs, ['status', 'topic'], {
    nowMs: NOW,
    topicOverrides: overrides,
    explicitTopicsOnly: true,
    collapsedKeys: [],
    groupIdleAtMs: {},
    t: {},
  });
  const groups = sections.filter(it => it._agyKind === 'req-header');
  assert.equal(groups.length, 3);
  for (const g of groups) {
    assert.equal(g.count, 15, `${g.id} keeps its full membership in its own header`);
    assert.equal(g._agyRunning, 1);
    assert.equal(g._agyBlocked, 0);
  }
});

test('the Blocked header counts blocked rows the same way the In Progress one does', () => {
  const { convs, overrides } = clusterFixture('blocked');
  const counts = bucketCounts(convs, overrides);
  assert.equal(counts['header-status-blocked'], 4, `got ${counts['header-status-blocked']}`);
  assert.equal(counts['header-status-in-progress'], undefined, 'a WAITING row must not also be counted as running');
});

test('an all idle workspace keeps its full Idle count so the fix cannot shrink it', () => {
  const { convs, overrides } = clusterFixture('idle');
  const counts = bucketCounts(convs, overrides);
  assert.equal(counts['header-status-idle'], 48, `the reverse control must stay whole: got ${counts['header-status-idle']}`);
  assert.equal(counts['header-status-in-progress'], undefined);
  assert.equal(counts['header-status-blocked'], undefined);
});

// Wave 5 D3: a live conversation in the standalone tail may never sit behind a collapsed 独立会话
// header, while an all-idle tail keeps its historical collapsed default.
const ZH = createI18n('zh-CN');

const tailConv = (id, statusGroup, hoursAgo, extra = {}) => ({
  id,
  title: `1225 | 分析 | ${id}`,
  statusGroup,
  isUnread: false,
  updatedAtMs: NOW - hoursAgo * HR,
  projectKey: 'p1',
  ...extra,
});

const TAIL = () => [
  tailConv('r1', 'in_progress', 1),
  tailConv('i1', 'idle', 2),
  tailConv('i2', 'idle', 3),
  tailConv('i3', 'idle', 4),
];

const tailOpts = extra => ({
  t: ZH,
  collapsedSet: new Set(),
  expandedReadIdleGroups: new Set(),
  expandedLimits: {},
  nowMs: NOW,
  sortBy: 'last_updated',
  ...extra,
});

const GOLD = obj => project([obj])[0];

const STANDALONE_HEADER = (count, running, unread, unreadIds, blocked = 0) => GOLD({
  type: 'header',
  id: 'header-agy:req:INBOX',
  label: ZH.standalone,
  count,
  isCollapsed: running + blocked === 0,
  _agyKind: 'top-header',
  _agyIconName: 'folder',
  _agyDepth: 0,
  _agyToggleKey: running + blocked === 0 ? 'exp:req:INBOX' : 'col:req:INBOX',
  _agyRunning: running,
  ...(blocked ? { _agyBlocked: blocked } : {}),
  _agyUnread: unread,
  _agyUnreadIds: unreadIds,
});

const foldRow = (hidden, expanded) => GOLD({
  type: 'show-more',
  id: 'show-more-agy-fold:req:INBOX',
  groupId: 'agy-fold:req:INBOX',
  isIndented: true,
  label: (expanded ? ZH.collapseReadIdle : ZH.expandReadIdle).replace('{n}', String(hidden)),
  _agyIndentPx: 18,
});

const tailRow = (id, pos) => GOLD({
  type: 'row',
  id,
  cascadeId: id,
  isIndented: true,
  groupId: `agy-nested-d1:req:INBOX${pos ? `::pos=${pos}` : ''}`,
});

test('a running standalone row opens the 独立会话 header and only the read-idle tail gets folded', () => {
  const items = api.buildVirtualItemsForDims(TAIL(), ['topic'], tailOpts());
  assert.deepEqual(project(items), [
    STANDALONE_HEADER(4, 1, 0, []),
    tailRow('r1', 'only'),
    foldRow(3, false),
  ], 'the live row has to be on screen with the read-idle tail behind one fold row');

  const fold = items[items.length - 1];
  assert.equal(fold.label.includes('{n}'), false, 'the {n} placeholder must be substituted');
  assert.equal(fold.label.includes('3'), true, 'and it must state how many rows are hidden');
});

test('a blocked standalone row counts as live for the default too', () => {
  const items = api.buildVirtualItemsForDims(
    [tailConv('b1', 'blocked', 1), tailConv('i1', 'idle', 2)],
    ['topic'],
    tailOpts(),
  );
  assert.deepEqual(project(items), [
    STANDALONE_HEADER(2, 0, 0, [], 1),
    tailRow('b1', 'only'),
    foldRow(1, false),
  ]);
});

test('an expanded tail returns every row with legal first/last markers and the collapse copy', () => {
  const items = api.buildVirtualItemsForDims(TAIL(), ['topic'], tailOpts({
    expandedReadIdleGroups: new Set(['req:INBOX']),
  }));
  assert.deepEqual(project(items), [
    STANDALONE_HEADER(4, 1, 0, []),
    tailRow('r1', 'first'),
    tailRow('i1', ''),
    tailRow('i2', ''),
    tailRow('i3', 'last'),
    foldRow(3, true),
  ], 'markers are numbered over the whole visible tail, not over the folded part alone');
});

test('the current chat row is never folded away even when it is read and idle', () => {
  const items = api.buildVirtualItemsForDims(TAIL(), ['topic'], tailOpts({ activeChatId: 'i2' }));
  assert.deepEqual(project(items), [
    STANDALONE_HEADER(4, 1, 0, []),
    tailRow('r1', 'first'),
    tailRow('i2', 'last'),
    foldRow(2, false),
  ]);
});

test('an all-idle standalone tail keeps the historical collapsed default', () => {
  assert.deepEqual(
    project(api.buildVirtualItemsForDims([tailConv('i1', 'idle', 2), tailConv('i2', 'idle', 3)], ['topic'], tailOpts())),
    [STANDALONE_HEADER(2, 0, 0, [])],
    'no rows and no fold row may leak out of a collapsed tail',
  );

  // an unread idle row is still not a live run, so it must not force the header open either
  assert.deepEqual(
    project(api.buildVirtualItemsForDims([tailConv('i1', 'idle', 2, { isUnread: true }), tailConv('i2', 'idle', 3)], ['topic'], tailOpts())),
    [STANDALONE_HEADER(2, 0, 1, ['i1'])],
  );
});

test('resolveRevealPlan reaches a folded-away row without reporting not-in-list', () => {
  const convs = TAIL();
  const plan = api.resolveRevealPlan(convs, ['topic'], 'i3', tailOpts());
  assert.equal(plan.found, true, `a folded row is still in the list: ${JSON.stringify(plan.reason)}`);
  assert.deepEqual(plan.readIdleKeys, ['req:INBOX']);
  assert.deepEqual(plan.toggleOps, [], 'the header is already open, so reveal only lifts the tail fold');
  assert.equal(plan.items.some(it => it.id === 'i3' && it.type === 'row'), true);
  assert.equal(plan.items[plan.items.length - 1].label.includes('收起'), true);

  // the plan is the fix: feeding it back as an expanded key must be idempotent
  const again = api.buildVirtualItemsForDims(convs, ['topic'], tailOpts({ expandedReadIdleGroups: new Set(plan.readIdleKeys) }));
  assert.deepEqual(project(again), project(plan.items));
});

test('the history view opens on a live row but keeps every standalone row visible', () => {
  const items = api.buildVirtualItemsForDims(TAIL(), ['topic'], tailOpts({ isHistory: true }));
  assert.deepEqual(project(items), [
    STANDALONE_HEADER(4, 1, 0, []),
    tailRow('r1', 'first'),
    tailRow('i1', ''),
    tailRow('i2', ''),
    tailRow('i3', 'last'),
  ], 'nothing is hidden in the history view, so no fold row may be offered');
  assert.equal(items.some(it => it.type === 'show-more'), false);
});

test('the topic plus status view opens the standalone header without folding its rows', () => {
  const items = api.buildVirtualItemsForDims(TAIL(), ['topic', 'status'], tailOpts());
  const header = items.find(it => it.id === 'header-agy:req:INBOX');
  assert.equal(header._agyToggleKey, 'col:req:INBOX');
  assert.equal(header.isCollapsed, false);
  assert.equal(header._agyRunning, 1);
  assert.deepEqual(items.filter(it => it.type === 'row').map(it => it.id), ['r1', 'i1', 'i2', 'i3']);
  assert.deepEqual(items.filter(it => it.groupId === 'agy-fold:req:INBOX').map(it => it.id), [], 'the fold belongs to the flat tail, a nested dimension bucket renders its own rows');
});

// Wave 5 K: the pinned section and the live standalone tail only meet in a non-pure topic view
// (compat/sidebar-widget.cjs skips the section entirely when the topic dimension stands alone), so
// this is the one fixture where a pin decision and a live-tail decision have to hold at once.
const PIN_OVERRIDES = {
  p1: { key: 'TOPIC:pin', label: 'PIN' },
  p2: { key: 'TOPIC:pin', label: 'PIN' },
};

const PIN_TAIL = () => [
  tailConv('p1', 'idle', 5),
  tailConv('p2', 'idle', 6),
  tailConv('r1', 'in_progress', 1),
  tailConv('i1', 'idle', 2),
  tailConv('i2', 'idle', 3),
];

const pinTailOpts = extra => tailOpts({
  topicOverrides: PIN_OVERRIDES,
  explicitTopicsOnly: true,
  pinnedTopics: ['TOPIC:pin'],
  inbox: INBOX_PREFS,
  readIdleCutoffMs: NOW - 72 * HR,
  ...extra,
});

test('a pinned topic shows its latest chat and expands independently of the live standalone tail', () => {
  const render = extra => api.buildVirtualItemsForDims(PIN_TAIL(), ['topic', 'status'], pinTailOpts(extra));
  const items = render();
  const header = items.find(it => it._agyTopicKey === 'TOPIC:pin');
  assert.equal(header.isCollapsed, false);
  assert.equal(header._agyFoldLabel, '另 1 条 ▸');
  assert.deepEqual(items.filter(it => it.type === 'row').map(it => it.id), ['p1', 'i1', 'i2', 'r1']);

  const expanded = render({ expandedReadIdleGroups: new Set([header._agyFoldKey]) });
  assert.equal(expanded.find(it => it._agyTopicKey === 'TOPIC:pin')._agyFoldLabel, '收纳');
  assert.deepEqual(expanded.filter(it => it.type === 'row').map(it => it.id), ['p1', 'p2', 'i1', 'i2', 'r1']);

  assert.deepEqual(
    api.buildVirtualItemsForDims(PIN_TAIL(), ['topic'], pinTailOpts()).filter(it => it.id === 'header-agy:pinned-topics').map(it => it.id),
    [],
    'a topic-only view keeps the section away, so the pin list cannot be exercised there by accident',
  );
});

test('revealing a tucked away chat opens the pinned section, topic and history', () => {
  const key = 'pinned-topics/req:TOPIC:pin';
  const plan = api.resolveRevealPlan(PIN_TAIL(), ['topic', 'status'], 'p2', pinTailOpts({
    collapsedSet: new Set(['col:pinned-topics', 'col:' + key]),
  }));
  assert.equal(plan.found, true);
  assert.deepEqual(plan.toggleOps, [
    { toggleKey: 'col:pinned-topics', action: 'delete' },
    { toggleKey: 'col:' + key, action: 'delete' },
  ]);
  assert.deepEqual(plan.readIdleKeys, [key]);
  assert.deepEqual(plan.items.filter(it => it.type === 'row').map(it => it.id), ['p1', 'p2', 'i1', 'i2', 'r1']);

  const control = api.resolveRevealPlan(PIN_TAIL(), ['topic', 'status'], 'p2', pinTailOpts({
    pinnedTopics: [],
    collapsedSet: new Set(['col:pinned-topics']),
  }));
  assert.deepEqual(control.toggleOps, [], 'with nothing pinned a stray section key may not generate an op for a header that is never rendered');
});

test('Inbox topic groups retain up to 3 read-but-unsettled members alongside unread and fold 4th+ behind inline archived chip', () => {
  const convs = [
    { id: 'u1', title: '1224 | 设计 | 长任务机制与goal差异', statusGroup: 'idle', isUnread: true, updatedAtMs: NOW - 10 * 60_000, projectKey: 'p1' },
    { id: 'u2', title: '1224 | 分析 | AGY Swarm 机制与开源复刻', statusGroup: 'idle', isUnread: true, updatedAtMs: NOW - 20 * 60_000, projectKey: 'p1' },
    { id: 'r-old', title: '1223 | 配置 | Swarm 沿用主会话模型', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 2 * 3600_000, projectKey: 'p1' },
    { id: 'pc-1', title: '1225 | 调试 | PC1', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 30 * 60_000, projectKey: 'p1' },
    { id: 'pc-2', title: '1225 | 调试 | PC2', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 2 * 3600_000, projectKey: 'p1' },
    { id: 'pc-3', title: '1225 | 调试 | PC3', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 3 * 3600_000, projectKey: 'p1' },
    { id: 'pc-4', title: '1225 | 调试 | PC4', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 4 * 3600_000, projectKey: 'p1' },
    { id: 'pc-5', title: '1225 | 调试 | PC5', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 5 * 3600_000, projectKey: 'p1' },
  ];
  const overrides = {
    u1: { key: 'TOPIC:AGY 长任务机制', label: 'AGY 长任务机制' },
    u2: { key: 'TOPIC:AGY 长任务机制', label: 'AGY 长任务机制' },
    'r-old': { key: 'TOPIC:AGY 长任务机制', label: 'AGY 长任务机制' },
    'pc-1': { key: 'TOPIC:PC 和 OV', label: 'PC 和 OV' },
    'pc-2': { key: 'TOPIC:PC 和 OV', label: 'PC 和 OV' },
    'pc-3': { key: 'TOPIC:PC 和 OV', label: 'PC 和 OV' },
    'pc-4': { key: 'TOPIC:PC 和 OV', label: 'PC 和 OV' },
    'pc-5': { key: 'TOPIC:PC 和 OV', label: 'PC 和 OV' },
  };
  const zh = createI18n('zh-CN');
  const items = api.buildVirtualItemsForDims(convs, ['status', 'topic'], {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: overrides,
    explicitTopicsOnly: true,
    t: zh,
  });

  // Topic 1 (2 unread + 1 unsettled read): all 3 stay visible because reading does not auto-fold an unsettled chat
  const longRunHdr = items.find(it => it.id === 'header-agy-req:inbox/req:TOPIC:agy 长任务机制');
  const longRunRows = items.filter(it => it.type === 'row' && String(it.groupId).startsWith('agy-nested-d1:inbox/req:TOPIC:agy 长任务机制'));
  assert.deepEqual(longRunRows.map(it => it.cascadeId), ['u1', 'u2', 'r-old']);
  assert.equal(longRunHdr._agyFoldKey, undefined);

  // Topic 2 (5 unsettled read): stays expanded, shows newest 3 (pc-1..3) and folds 4th/5th behind inline '另 2 条 ▸'
  const pcHdr = items.find(it => it.id === 'header-agy-req:inbox/req:TOPIC:pc 和 ov');
  assert.equal(pcHdr.isCollapsed, false);
  assert.equal(pcHdr._agyToggleKey, 'col:inbox/req:TOPIC:pc 和 ov');
  assert.equal(pcHdr._agyFoldLabel, '另 2 条 ▸');
  const pcRows = items.filter(it => it.type === 'row' && String(it.groupId).startsWith('agy-nested-d1:inbox/req:TOPIC:pc 和 ov'));
  assert.deepEqual(pcRows.map(it => it.cascadeId), ['pc-1', 'pc-2', 'pc-3']);

  // Expanding pc member fold reveals all 5 with inline '收起 ⌄' label
  const expanded = api.buildVirtualItemsForDims(convs, ['status', 'topic'], {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: overrides,
    explicitTopicsOnly: true,
    expandedReadIdleKeys: ['inbox/req:TOPIC:pc 和 ov'],
    t: zh,
  });
  const pcRowsExp = expanded.filter(it => it.type === 'row' && String(it.groupId).startsWith('agy-nested-d1:inbox/req:TOPIC:pc 和 ov'));
  assert.deepEqual(pcRowsExp.map(it => it.cascadeId), ['pc-1', 'pc-2', 'pc-3', 'pc-4', 'pc-5']);
  assert.equal(expanded.find(it => it.id === 'header-agy-req:inbox/req:TOPIC:pc 和 ov')._agyFoldLabel, '收起 ⌄');

  // resolveRevealPlan penetrates the 4th+ archived member fold to locate pc-5
  const plan = api.resolveRevealPlan(convs, ['status', 'topic'], 'pc-5', {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: overrides,
    explicitTopicsOnly: true,
    t: zh,
  });
  assert.equal(plan.found, true);
  assert.ok(plan.readIdleKeys.includes('inbox/req:TOPIC:pc 和 ov'));
});

test('compact topics link to the latest chat, keep hidden signals and open the entire group in one step', () => {
  const convs = [
    idleConv('old', 4, { isUnread: true }), idleConv('new', 1), idleConv('later', 2),
    idleConv('other', 3), idleConv('solo', 5),
  ];
  const topic = { key: 'TOPIC:pc', label: 'PC' };
  const dims = ['status', 'topic'];
  const opts = {
    inbox: { ...INBOX_PREFS, compactSingleLine: true, followUp: { later: NOW } },
    collapsedKeys: ['exp:inbox/req:TOPIC:pc'],
    nowMs: NOW,
    explicitTopicsOnly: true,
    topicOverrides: { old: topic, new: topic, later: topic, other: { key: 'TOPIC:ov', label: 'OV' } },
  };
  const items = api.buildVirtualItemsForDims(convs, dims, opts);
  assert.deepEqual(items.filter(it => it.type === 'row').map(it => it.cascadeId), ['new', 'other', 'solo']);
  const preview = items.find(it => it.cascadeId === 'new')._agyPreview;
  assert.equal(preview.label, 'PC');
  assert.equal(preview.topicKey, topic.key);
  const renaming = api.buildVirtualItemsForDims(convs, dims, { ...opts, renamingToggleKey: preview.toggleKey });
  assert.ok(renaming.some(it => it._agyTopicKey === topic.key && !it.isCollapsed));
  assert.equal(renaming.filter(it => it._agyPreview).length, 1);
  assert.equal(preview.unread, true);
  assert.equal(preview.followUp, true);
  const plan = api.resolveRevealPlan(convs, dims, 'old', opts);
  assert.equal(plan.found, true);
  assert.deepEqual(plan.toggleOps, [{ toggleKey: preview.toggleKey, action: 'add' }]);
  const opened = api.buildVirtualItemsForDims(convs, dims, { ...opts, collapsedKeys: [preview.toggleKey] });
  assert.deepEqual(opened.filter(it => it.type === 'row').map(it => it.cascadeId), ['old', 'new', 'later', 'other', 'solo']);
  assert.equal(opened.filter(it => it._agyPreview).length, 1);
});

test('a topic crossing the inbox page boundary opens fully, without taking a second slot', () => {
  const convs = Array.from({ length: 44 }, (_, i) => idleConv('m' + i, (i + 1) / 60));
  const opts = {
    inbox: { ...INBOX_PREFS, compactSingleLine: true }, nowMs: NOW, explicitTopicsOnly: true,
    topicOverrides: Object.fromEntries(convs.map(c => [c.id, { key: 'TOPIC:pc', label: 'PC' }])),
  };
  const dims = ['status', 'topic'];
  const items = api.buildVirtualItemsForDims(convs, dims, opts);
  const rows = items.filter(it => it.type === 'row');
  assert.equal(rows.length, 1);
  assert.equal(rows[0]._agyPreview.count, 44);
  assert.equal(items.some(it => it.type === 'show-more'), false);
  const opened = api.buildVirtualItemsForDims(convs, dims, { ...opts, collapsedKeys: [rows[0]._agyPreview.toggleKey] });
  assert.deepEqual(opened.filter(it => it.type === 'row').map(it => it.cascadeId), convs.map(c => c.id));
});

test('Proposal A keeps unread standalone above read topics, caps read topics at 3, and penetrates cap + overflow fold on reveal', () => {
  const convs = [
    { id: 'u-free', title: '普通未读会话', statusGroup: 'idle', isUnread: true, updatedAtMs: NOW - 5 * 60_000, projectKey: 'p1' },
    { id: 't-u', title: '未读话题成员', statusGroup: 'idle', isUnread: true, updatedAtMs: NOW - 8 * 60_000, projectKey: 'p1' },
    { id: 'r1', title: '已读话题1', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 1 * 3600_000, projectKey: 'p1' },
    { id: 'r2', title: '已读话题2', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 2 * 3600_000, projectKey: 'p1' },
    { id: 'r3', title: '已读话题3', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 3 * 3600_000, projectKey: 'p1' },
    { id: 'r4', title: '已读话题4', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 4 * 3600_000, projectKey: 'p1' },
    { id: 'r5-1', title: '已读话题5-1', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 5 * 3600_000, projectKey: 'p1' },
    { id: 'r5-2', title: '已读话题5-2', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 6 * 3600_000, projectKey: 'p1' },
    { id: 'r5-3', title: '已读话题5-3', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 7 * 3600_000, projectKey: 'p1' },
    { id: 'r5-4', title: '已读话题5-4', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 8 * 3600_000, projectKey: 'p1' },
    { id: 's-read', title: '普通已读会话', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 30 * 60_000, projectKey: 'p1' },
  ];
  const overrides = {
    't-u': { key: 'TOPIC:live', label: 'Live' },
    r1: { key: 'TOPIC:t1', label: 'T1' },
    r2: { key: 'TOPIC:t2', label: 'T2' },
    r3: { key: 'TOPIC:t3', label: 'T3' },
    r4: { key: 'TOPIC:t4', label: 'T4' },
    'r5-1': { key: 'TOPIC:t5', label: 'T5' },
    'r5-2': { key: 'TOPIC:t5', label: 'T5' },
    'r5-3': { key: 'TOPIC:t5', label: 'T5' },
    'r5-4': { key: 'TOPIC:t5', label: 'T5' },
  };
  const zh = createI18n('zh-CN');
  const items = api.buildVirtualItemsForDims(convs, ['status', 'topic'], {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: overrides,
    explicitTopicsOnly: true,
    t: zh,
  });

  const idxOf = pred => items.findIndex(pred);
  assert.ok(idxOf(it => it.cascadeId === 'u-free') < idxOf(it => it._agyTopicKey === 'TOPIC:t1'), 'unread standalone stays above all read topics');
  assert.ok(idxOf(it => it._agyTopicKey === 'TOPIC:live') < idxOf(it => it._agyTopicKey === 'TOPIC:t1'), 'unread topic stays above all read topics');
  assert.equal(items.some(it => it.cascadeId === 't-u'), true, 'unread topic expands automatically');

  const readHeaders = items.filter(it => it._agyKind === 'req-header' && it._agyTopicKey !== 'TOPIC:live');
  assert.deepEqual(readHeaders.map(it => it._agyTopicKey), ['TOPIC:t1', 'TOPIC:t2', 'TOPIC:t3'], 'read topics cap at 3 headers');
  const capFold = items.find(it => it.groupId === 'agy-fold:inbox:read-topics');
  assert.ok(capFold && capFold.label === '+2 个已读话题' && capFold._agyIndentPx === 8);
  const ungroupedIdx = idxOf(it => it.id === 'header-agy-ungrouped:inbox');
  assert.ok(ungroupedIdx >= 0 && ungroupedIdx < idxOf(it => it.cascadeId === 's-read'), 'read standalone sits under an explicit ungrouped header below the capped read-topic block');

  // Reveal penetrates read-topics cap + 4th-member overflow fold in one pass
  const plan = api.resolveRevealPlan(convs, ['status', 'topic'], 'r5-4', {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: overrides,
    explicitTopicsOnly: true,
    t: zh,
  });
  assert.equal(plan.found, true);
  assert.ok(plan.readIdleKeys.includes('inbox:read-topics'));
  assert.ok(plan.readIdleKeys.includes('inbox/req:TOPIC:t5'));
});
