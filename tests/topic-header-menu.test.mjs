import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const widgetSrc = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');
const createI18n = require('../compat/i18n.cjs');
const api = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });

// board seq=43 copy contract, quoted verbatim from the approved brief section 3
const TOPIC_MENU_COPY = [
  ['topicMenuMore', '分组操作', 'Topic actions'],
  ['topicMenuPin', '置顶分组', 'Pin topic'],
  ['topicMenuUnpin', '取消置顶', 'Unpin topic'],
  ['topicPinnedBadge', '置顶', 'Pinned'],
  ['topicMenuComplete', '完成分组', 'Complete topic'],
  ['topicMenuEdit', '编辑分组', 'Rename topic'],
  ['topicMenuUngroup', '取消分组', 'Ungroup topic'],
  ['topicToastPinned', '已置顶该话题分组', 'Topic pinned'],
  ['topicToastUnpinned', '已取消置顶', 'Topic unpinned'],
  ['topicToastCompleted', '已完成该话题分组', 'Topic completed'],
  ['topicToastRenamed', '已重命名话题', 'Topic renamed'],
  ['topicToastUngrouped', '已取消分组（会话已保留）', 'Topic ungrouped (chats kept)'],
];

const HR = 3600_000;
const T0 = 1_700_000_000_000;
const NOW = T0 + 10 * HR;

const need = name => {
  assert.equal(typeof api[name], 'function', `${name} is not on the __unitTestOnly export surface (compat/sidebar-widget.cjs:2245)`);
  return api[name];
};

const flat = text => text.replace(/\s+/g, '');
const countOf = needle => widgetSrc.split(needle).length - 1;
const jsonKeys = value => Object.keys(value || {}).sort();
const shape = items => items.map(it => `${it.type}:${it._agyTopicKey || it.id}${it.cascadeId ? `/${it.cascadeId}` : ''}`);
const position = items => Object.fromEntries(items.map((it, i) => [it._agyTopicKey || it.cascadeId || it.id, i]));

// a rule is addressed by a selector fragment, and walking back to the previous `}` recovers the whole
// selector list even when it is split over lines, which is how this stylesheet is written
const cssRules = fragment => {
  const rules = [];
  let at = 0;
  while ((at = widgetSrc.indexOf(fragment, at)) !== -1) {
    const open = widgetSrc.indexOf('{', at);
    const close = widgetSrc.indexOf('}', open);
    if (open === -1 || close === -1) break;
    const from = Math.max(widgetSrc.lastIndexOf('}', at) + 1, open - 600);
    rules.push({
      selector: widgetSrc.slice(from, open).replace(/\s+/g, ' ').trim(),
      body: widgetSrc.slice(open + 1, close),
    });
    at = close;
  }
  return rules;
};

const ruleWith = (fragment, predicate) => {
  const seen = cssRules(fragment);
  const hits = seen.filter(predicate);
  assert.notEqual(hits.length, 0, `no rule for "${fragment}" satisfies the assertion; seen: ${seen.map(r => r.selector).join(' | ') || 'nothing'}`);
  return hits;
};

const fnBody = name => {
  const at = widgetSrc.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `compat/sidebar-widget.cjs declares no function named ${name}`);
  const open = widgetSrc.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < widgetSrc.length; i += 1) {
    if (widgetSrc[i] === '{') depth += 1;
    else if (widgetSrc[i] === '}' && (depth -= 1) === 0) return widgetSrc.slice(open + 1, i);
  }
  return assert.fail(`unbalanced braces while reading ${name}`);
};

// a pseudo element is only visible if the engine that drops color-mix still has a plain value for the
// same property, so the fallback has to be written before the mix and never after it
const FALLBACK_DECL = 'background-color:var(--border';
const MIX_DECL = flat('background-color: color-mix(in srgb, currentColor 16%, transparent)');

const declsFor = (pseudo, depth) => {
  const rules = [
    ...ruleWith('"agy-nested-d"', r => r.selector.includes(`::${pseudo}`)),
    ...ruleWith(`"agy-nested-${depth}:"`, r => r.selector.includes(`::${pseudo}`)),
  ];
  const out = [];
  for (const rule of rules) out.push(...rule.body.split(';').map(flat).filter(Boolean));
  return out;
};

const assertFallbackOrder = (decls, label) => {
  const fallback = decls.findIndex(d => d.startsWith(FALLBACK_DECL));
  const mix = decls.findIndex(d => d.startsWith(MIX_DECL));
  assert.notEqual(fallback, -1, `${label} has no var(--border) background-color, seen ${decls.join(' ')}`);
  assert.notEqual(mix, -1, `${label} has no 16% currentColor mix, seen ${decls.join(' ')}`);
  assert.ok(fallback < mix, `${label} must keep the plain value before color-mix`);
};

const INBOX_PREFS = {
  enabled: true,
  enabledAtMs: T0,
  autoRetireHours: 24,
  settled: {},
  followUp: {},
  snoozed: {},
};

const LAYOUT_CONVS = [
  { id: 'p-run', title: '1220 | 功能 | ALPHA work', statusGroup: 'in_progress', isUnread: false, updatedAtMs: NOW - 1000, projectKey: 'p1' },
  { id: 'p-beta', title: '1219 | 优化 | BETA idle', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 2 * HR, projectKey: 'p1' },
  { id: 'p-gamma', title: '1201 | 文档 | GAMMA idle', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 3 * HR, projectKey: 'p1' },
];
const LAYOUT_OVERRIDES = {
  'p-run': { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  'p-beta': { key: 'TOPIC:BETA', label: 'BETA' },
  'p-gamma': { key: 'TOPIC:GAMMA', label: 'GAMMA' },
};

const layout = (dims, extra = {}) => api.buildVirtualItemsForDims(LAYOUT_CONVS, dims, {
  inbox: INBOX_PREFS,
  nowMs: NOW,
  topicOverrides: LAYOUT_OVERRIDES,
  explicitTopicsOnly: true,
  collapsedKeys: [],
  groupIdleAtMs: {},
  t: {},
  ...extra,
});

// a1 is the unread member of ALPHA and a2 the follow-up member of the same topic, so the cluster
// straddles two inbox rank segments and has to be emitted whole in its earliest one
const INBOX_CONVS = [
  { id: 'a1', title: 'unread alpha member', statusGroup: 'idle', isUnread: true, updatedAtMs: NOW - 30 * 60_000, projectKey: 'p1' },
  { id: 'a2', title: 'follow-up alpha member', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 - 96 * HR, projectKey: 'p1' },
  { id: 'b1', title: 'beta read newer', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 + 6 * HR, projectKey: 'p1' },
  { id: 'g1', title: 'gamma read older', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 + 5 * HR, projectKey: 'p1' },
  { id: 'free', title: 'plain inbox row', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 + 4 * HR, projectKey: 'p1' },
];
const INBOX_OVERRIDES = {
  a1: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  a2: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  b1: { key: 'TOPIC:BETA', label: 'BETA' },
  g1: { key: 'TOPIC:GAMMA', label: 'GAMMA' },
};
const INBOX_PREFS_WITH_FOLLOW_UP = { ...INBOX_PREFS, followUp: { a2: T0 - 96 * HR } };

const inboxGrouped = pinnedTopics => {
  const scoped = api.assignRequirements(INBOX_CONVS, { topicOverrides: INBOX_OVERRIDES, explicitTopicsOnly: true });
  const groupCtxById = new Map();
  for (const cluster of api.buildReqClusters(scoped, 'last_updated').clusters) {
    if (cluster.highestStatus === 'idle') continue;
    for (const id of cluster.heldDoneIds) groupCtxById.set(id, { heldDone: true });
  }
  const { inboxEntries } = api.partitionInboxBuckets(scoped, INBOX_PREFS_WITH_FOLLOW_UP, NOW, groupCtxById);
  return api.buildInboxSectionItems(inboxEntries, {
    t: { inboxTitle: 'Inbox', showMore: 'Show more' },
    collapsedSet: new Set(),
    expandedReadIdleGroups: new Set(),
    expandedLimits: {},
    groupInboxByTopic: true,
    pinnedTopics,
  });
};

test('the topic header menu is exactly the four approved actions with a separator in slot three', () => {
  const buildTopicHeaderMenuActions = need('buildTopicHeaderMenuActions');
  const en = createI18n('en');
  const zh = createI18n('zh-CN');
  const actions = buildTopicHeaderMenuActions({ t: en, pinned: false });

  assert.deepEqual(actions.map(a => a.id), ['pin', 'complete', 'separator', 'edit', 'ungroup']);
  assert.deepEqual(actions.map(a => Boolean(a.separator)), [false, false, true, false, false]);
  assert.deepEqual(
    actions.filter(a => !a.separator).map(a => a.testid),
    ['agy-topic-act-pin', 'agy-topic-act-complete', 'agy-topic-act-edit', 'agy-topic-act-ungroup'],
  );
  assert.deepEqual(actions.filter(a => a.danger).map(a => a.id), ['ungroup'], 'only the destructive action may read as danger');
  assert.equal(actions[2].testid, undefined, 'a separator must never be rendered as a button');
  assert.deepEqual(actions.filter(a => !a.separator).map(a => a.label), ['Pin topic', 'Complete topic', 'Rename topic', 'Ungroup topic']);

  const pinnedActions = buildTopicHeaderMenuActions({ t: en, pinned: true });
  assert.equal(pinnedActions[0].id, 'pin', 'the pin slot keeps its id when it flips to unpin');
  assert.equal(pinnedActions[0].label, 'Unpin topic');
  assert.deepEqual(pinnedActions.slice(1).map(a => a.id), ['complete', 'separator', 'edit', 'ungroup']);

  assert.deepEqual(
    buildTopicHeaderMenuActions({ t: zh, pinned: false }).filter(a => !a.separator).map(a => a.label),
    ['置顶分组', '完成分组', '编辑分组', '取消分组'],
  );
  assert.equal(buildTopicHeaderMenuActions({ t: zh, pinned: true })[0].label, '取消置顶');
  assert.deepEqual(
    buildTopicHeaderMenuActions().filter(a => !a.separator).map(a => a.label),
    ['Pin topic', 'Complete topic', 'Rename topic', 'Ungroup topic'],
  );

  for (const action of actions.concat(pinnedActions)) {
    const haystack = `${action.id} ${action.testid || ''} ${action.label || ''}`;
    for (const banned of ['稍后提醒', '提醒', '新建会话', '新建草稿', 'Remind', 'Snooze', 'New conversation', 'New draft']) {
      assert.equal(haystack.includes(banned), false, `the approved menu must never offer ${banned}`);
    }
  }
});

test('the pending group is offered neither pin, rename nor ungroup and both triggers are wired', () => {
  const { PENDING_TOPIC_KEY } = api;
  const isPendingTopicKey = need('isPendingTopicKey');
  const togglePinnedTopic = need('togglePinnedTopic');
  const planTopicRename = need('planTopicRename');
  const planTopicUngroup = need('planTopicUngroup');
  assert.equal(isPendingTopicKey(PENDING_TOPIC_KEY), true);

  assert.deepEqual(togglePinnedTopic(['TOPIC:alpha'], PENDING_TOPIC_KEY), { next: ['TOPIC:alpha'], pinned: false, changed: false });
  assert.equal(planTopicRename({
    topicKey: PENDING_TOPIC_KEY, currentLabel: '待命名', newName: 'RELEASE',
    members: [{ id: 'c1' }], topics: [], pinnedTopics: [],
  }), null, 'the pending bucket has no stable key to pin or rename');
  assert.equal(planTopicUngroup({
    topicKey: PENDING_TOPIC_KEY, members: [{ id: 'c1', override: { key: 'TOPIC:x', label: 'x' } }],
  }), null);

  assert.ok(countOf('TOPIC_HEADER_MENU_BTN_TESTID') >= 2, 'agy-topic-header-menu-btn is declared but never rendered, so the ··· button does not exist');
  assert.ok(countOf('toggleTopicHeaderMenu(') >= 2, 'toggleTopicHeaderMenu has no caller, so nothing can open the popover');
  assert.ok(widgetSrc.includes('onContextMenu'), 'a right click on a topic header must open the same menu');
  assert.ok(fnBody('openTopicHeaderMenu').includes('isPendingTopicKey'), 'the popover may never open for the pending bucket');
});

test('pinning a topic is an idempotent front insert and unpinning leaves the survivors in place', () => {
  const togglePinnedTopic = need('togglePinnedTopic');
  assert.deepEqual(togglePinnedTopic([], 'TOPIC:alpha'), { next: ['TOPIC:alpha'], pinned: true, changed: true });
  assert.deepEqual(togglePinnedTopic(['TOPIC:alpha'], 'TOPIC:alpha'), { next: [], pinned: false, changed: true });
  assert.deepEqual(jsonKeys(togglePinnedTopic([], 'x')), ['changed', 'next', 'pinned']);

  let pinned = [];
  for (const key of ['TOPIC:a', 'TOPIC:b', 'TOPIC:c']) pinned = togglePinnedTopic(pinned, key).next;
  assert.deepEqual(pinned, ['TOPIC:c', 'TOPIC:b', 'TOPIC:a']);
  assert.deepEqual(togglePinnedTopic(pinned, 'TOPIC:b').next, ['TOPIC:c', 'TOPIC:a'], 'unpin may not shuffle the survivors');
  assert.deepEqual(togglePinnedTopic(pinned, 'TOPIC:zz').next, ['TOPIC:zz', 'TOPIC:c', 'TOPIC:b', 'TOPIC:a'], 'an unknown key may never drop a pinned one');
  assert.deepEqual(togglePinnedTopic(['TOPIC:a', 'TOPIC:a'], 'TOPIC:a').next, [], 'a duplicated stored key is cleared in one click');

  assert.deepEqual(togglePinnedTopic([' ', '', 5, null, undefined, 'ok'], 'TOPIC:x'), { next: ['TOPIC:x', 'ok'], pinned: true, changed: true });
  assert.deepEqual(togglePinnedTopic(['TOPIC:a'], '  '), { next: ['TOPIC:a'], pinned: false, changed: false });
  assert.deepEqual(togglePinnedTopic(['TOPIC:a'], null), { next: ['TOPIC:a'], pinned: false, changed: false });
  assert.deepEqual(togglePinnedTopic(undefined, 'TOPIC:a').next, ['TOPIC:a']);

  const body = fnBody('pinTopicGroup');
  assert.ok(/updatePrefs\(\{\s*pinnedTopics:\s*res\.next\s*\}\)/.test(body), 'pin must persist exactly { pinnedTopics }');
  assert.ok(/if\s*\(\s*!res\.changed\s*\)\s*return/.test(body), 'a no-op toggle may not write the preferences store');
  assert.ok(/updatePrefs\(\{\s*pinnedTopics:\s*prev\s*\}\)/.test(body), 'the undo has to restore the captured array');
  assert.ok(/\[\.\.\.state\.prefs\.pinnedTopics\]/.test(body), 'the captured array must be a copy, not an alias of live state');
  assert.equal(body.includes('topicOverrides'), false, 'pinning a topic may never rewrite the topic table');
});

test('orderByPinnedTopics is a stable partition that never invents, drops or aliases an item', () => {
  const orderByPinnedTopics = need('orderByPinnedTopics');
  const items = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'd' }];

  assert.deepEqual(orderByPinnedTopics(items, []).map(i => i.key), ['a', 'b', 'c', 'd']);
  assert.notEqual(orderByPinnedTopics(items, []), items, 'the caller must never receive the input array back by reference');
  assert.deepEqual(orderByPinnedTopics(items, ['c']).map(i => i.key), ['c', 'a', 'b', 'd']);
  assert.deepEqual(orderByPinnedTopics(items, ['d', 'c']).map(i => i.key), ['c', 'd', 'a', 'b'], 'pinned items keep their order in the laid out list');
  assert.equal(orderByPinnedTopics(items, ['b']).length, items.length);
  assert.deepEqual(orderByPinnedTopics(undefined, ['x']), []);
  assert.deepEqual(orderByPinnedTopics(items, null).map(i => i.key), ['a', 'b', 'c', 'd']);
  assert.deepEqual(orderByPinnedTopics(items, new Set(['b'])).map(i => i.key), ['b', 'a', 'c', 'd']);
  assert.deepEqual(orderByPinnedTopics([{}, { reqKey: 'r' }], ['r']).map(i => i.reqKey ?? 'keyless'), ['r', 'keyless'], 'an item without a readable key is never promoted');
  assert.deepEqual(orderByPinnedTopics([{ topicKey: 't' }, { reqKey: 'r' }], ['t']).map(i => i.topicKey || i.reqKey), ['t', 'r']);
  assert.deepEqual(orderByPinnedTopics([{ key: 'k' }], ['k'], () => 'k').map(i => i.key), ['k']);
  assert.ok(fnBody('buildInboxTopicGroupedItems').includes('k => k'), 'the inbox segment holds plain keys and must pass the identity keyOf');
});

test('a pinned topic moves to the head of its own section and never crosses a section border', () => {
  const unpinned = layout(['status', 'topic']);
  assert.deepEqual(shape(unpinned), [
    'header:header-status-in-progress',
    'header:TOPIC:alpha',
    'row:p-run/p-run',
    'header:header-inbox',
    'header:TOPIC:beta',
    'row:p-beta/p-beta',
    'header:TOPIC:gamma',
    'row:p-gamma/p-gamma',
  ]);

  const pinnedGamma = layout(['status', 'topic'], { pinnedTopics: ['TOPIC:gamma'] });
  assert.deepEqual(shape(pinnedGamma), [
    'header:header-status-in-progress',
    'header:TOPIC:alpha',
    'row:p-run/p-run',
    'header:header-inbox',
    'header:TOPIC:gamma',
    'row:p-gamma/p-gamma',
    'header:TOPIC:beta',
    'row:p-beta/p-beta',
  ], 'pinning an Idle topic may not lift it into the In Progress section');
  const pos = position(pinnedGamma);
  assert.ok(pos['TOPIC:alpha'] < pos['TOPIC:gamma'], 'the running cluster keeps its place above a pinned idle topic');
  assert.ok(pos['header-inbox'] < pos['TOPIC:gamma'], 'the pinned topic stays inside the idle half of the list');

  assert.deepEqual(
    layout(['topic'], { pinnedTopics: ['TOPIC:gamma'] }).filter(it => it._agyKind === 'req-header').map(it => it._agyTopicKey),
    ['TOPIC:gamma', 'TOPIC:alpha', 'TOPIC:beta'],
    'the requirement-only layout honours the pin too',
  );

  const statusCalls = fnBody('buildStatusRequirementItems').match(/orderByPinnedTopics\([^)]*\)/g) || [];
  assert.notEqual(statusCalls.length, 0, 'the status buckets no longer partition by pin at all');
  for (const call of statusCalls) {
    assert.ok(/buckets\[|buckets\./.test(call), `${call} sorts something wider than one status bucket`);
  }
});

test('one topic cluster is emitted whole in its earliest inbox rank segment', () => {
  const items = inboxGrouped([]);
  assert.deepEqual(shape(items), [
    'header:header-inbox',
    'header:TOPIC:alpha',
    'row:a1/a1',
    'row:a2/a2',
    'header:TOPIC:beta',
    'row:b1/b1',
    'header:TOPIC:gamma',
    'row:g1/g1',
    'row:free/free',
  ]);

  assert.deepEqual(
    items.filter(it => it._agyKind === 'req-header').map(it => it._agyTopicKey),
    ['TOPIC:alpha', 'TOPIC:beta', 'TOPIC:gamma'],
    'a cluster straddling two ranks must not be emitted twice',
  );
  assert.equal(new Set(items.map(it => it.cascadeId || it.id)).size, items.length, 'no row id may appear twice');
  assert.deepEqual(
    items.filter(it => it.groupId === 'agy-nested-d1:inbox/req:TOPIC:alpha').map(it => it.cascadeId),
    ['a1', 'a2'],
    'the unread rank has to carry the follow-up member with it',
  );
  assert.deepEqual(items.filter(it => it.cascadeId === 'free').map(it => it.groupId), ['inbox'], 'a topic-less row stays flat in the inbox bucket');

  const pinned = inboxGrouped(['TOPIC:gamma']);
  const pos = position(pinned);
  assert.ok(pos['TOPIC:gamma'] < pos['TOPIC:beta'], 'within the read rank the pinned topic leads');
  assert.ok(pos['TOPIC:alpha'] < pos['TOPIC:gamma'], 'a pinned rank 2 topic may never be lifted above an unread cluster');
  assert.deepEqual(
    pinned.filter(it => it.groupId === 'agy-nested-d1:inbox/req:TOPIC:alpha').map(it => it.cascadeId),
    ['a1', 'a2'],
  );
  const plain = position(inboxGrouped([]));
  assert.ok(plain['TOPIC:beta'] < plain['TOPIC:gamma'], 'without a pin the inbox order is untouched');
});

test('completing a topic group runs both effects behind one undo and spares the follow-up member', () => {
  const body = fnBody('completeTopicGroup');
  assert.ok(/if\s*\(\s*!members\.length\s*\)\s*return/.test(body), 'an empty group must not toast');
  assert.ok(/members\.filter\(\s*m => m\.isUnread\s*\)/.test(body), 'the unread half has to be taken from the members');
  assert.ok(/members\.filter\(\s*m => m\.inInbox && !m\.followUp\s*\)/.test(body), 'a follow-up member may never be settled by 完成分组');
  assert.equal((body.match(/undoSteps\.push\(/g) || []).length, 2, 'both effects have to land in the same undo list');
  assert.ok(/if\s*\(res\.ok\)\s*undoSteps\.push\(res\.undo\)/.test(body), 'a failed mark-read must not contribute an undo step');
  assert.ok(/for\s*\(let i = undoSteps\.length - 1; i >= 0; i -= 1\)/.test(body), 'one click has to reverse the steps in the order they were applied');
  assert.ok(/showUndoToast\(\s*t\.topicToastCompleted/.test(body), 'the toast copy comes from the dictionary');
  assert.ok(/buildInboxSettlePlan\(/.test(body), 'the settle half has to reuse the existing plan builder');
  assert.equal(body.includes('deleteConversation'), false, 'completing a group is not allowed to remove a conversation');
  assert.equal(body.includes('updatePrefs({ topicOverrides'), false, 'the completion may never rewrite the whole topic table');
});

test('renaming a topic writes a per-member delta, merges on a collision and keeps a reversible undo', () => {
  const planTopicRename = need('planTopicRename');
  const members = [
    { id: 'c1', override: { key: 'TOPIC:alpha', label: 'ALPHA' } },
    { id: 'c2', override: { key: 'TOPIC:alpha', label: 'ALPHA' } },
    { id: 'c3' },
  ];
  const base = { topicKey: 'TOPIC:alpha', currentLabel: 'ALPHA', members, topics: [], pinnedTopics: [] };

  assert.equal(planTopicRename({ ...base, newName: 'ALPHA' }), null, 'an unchanged name must produce zero patches');
  assert.equal(planTopicRename({ ...base, newName: '   ' }), null);
  assert.equal(planTopicRename({ ...base, newName: ' INBOX ' }), null, 'INBOX is the ungrouped sentinel, not a topic name');
  assert.equal(planTopicRename({ ...base, newName: 'RELEASE', members: [{ title: 'no id' }] }), null);
  assert.equal(planTopicRename({ ...base, topicKey: '', newName: 'RELEASE' }), null);

  const plan = planTopicRename({ ...base, newName: '  RELEASE  ' });
  assert.equal(plan.mergedKey, null);
  assert.equal(plan.label, 'RELEASE');
  assert.deepEqual(plan.remove, [], 'a rename keeps every member, nothing is removed');
  assert.deepEqual(jsonKeys(plan.updates), ['c1', 'c2', 'c3'], 'every member needs an explicit entry or the label reverts on the next read');
  for (const [id, entry] of Object.entries(plan.updates)) {
    assert.deepEqual(jsonKeys(entry), ['key', 'label'], `${id} must be written as { key, label } only`);
    assert.equal(entry.key, 'TOPIC:alpha');
    assert.equal(entry.label, 'RELEASE');
  }
  assert.deepEqual(plan.prevEntries, {
    c1: { key: 'TOPIC:alpha', label: 'ALPHA' },
    c2: { key: 'TOPIC:alpha', label: 'ALPHA' },
    c3: null,
  });
  assert.deepEqual(plan.undoPatch, {
    updates: { c1: { key: 'TOPIC:alpha', label: 'ALPHA' }, c2: { key: 'TOPIC:alpha', label: 'ALPHA' } },
    remove: ['c3'],
  }, 'undo restores the stored entries and un-creates the member that had none');
  assert.deepEqual(jsonKeys(plan.undoPatch), ['remove', 'updates']);
  assert.equal(JSON.stringify(plan).includes('topicOverrides'), false, 'the undo must be a delta, never a whole table');
  assert.equal(plan.pinnedChanged, false);
  assert.deepEqual(plan.nextPinned, []);

  const noMergePinned = planTopicRename({ ...base, newName: 'RELEASE', pinnedTopics: ['TOPIC:alpha', 'TOPIC:beta'] });
  assert.equal(noMergePinned.pinnedChanged, false, 'a plain rename never touches the pin list');
  assert.deepEqual(noMergePinned.nextPinned, ['TOPIC:alpha', 'TOPIC:beta'], 'a renamed topic keeps its own pin rank');

  const merged = planTopicRename({
    ...base,
    newName: 'beta',
    topics: [{ key: 'TOPIC:beta', label: 'BETA' }],
    pinnedTopics: ['TOPIC:alpha'],
  });
  assert.equal(merged.mergedKey, 'TOPIC:beta');
  // plan.label is what the user typed, the target copy is carried per member, and no render site
  // reads plan.label, so a merge must never let the typed name reach the stored entries
  assert.equal(merged.label, 'beta');
  for (const entry of Object.values(merged.updates)) {
    assert.equal(entry.key, 'TOPIC:beta');
    assert.equal(entry.label, 'BETA');
  }
  assert.equal(merged.pinnedChanged, true, 'the pin has to travel with the merged members');
  assert.deepEqual(merged.nextPinned, ['TOPIC:beta']);

  const midRank = planTopicRename({
    ...base,
    newName: 'beta',
    topics: [{ key: 'TOPIC:beta', label: 'BETA' }],
    pinnedTopics: ['TOPIC:zeta', 'TOPIC:alpha', 'TOPIC:gamma'],
  });
  assert.deepEqual(midRank.nextPinned, ['TOPIC:beta', 'TOPIC:zeta', 'TOPIC:gamma'], 'the surviving key is head-inserted like a fresh pin, never appended to the tail');

  const targetPinned = planTopicRename({
    ...base,
    newName: 'beta',
    topics: [{ key: 'TOPIC:beta', label: 'BETA' }],
    pinnedTopics: ['TOPIC:gamma', 'TOPIC:beta', 'TOPIC:alpha'],
  });
  assert.deepEqual(targetPinned.nextPinned, ['TOPIC:beta', 'TOPIC:gamma'], 'a merge may never store the surviving key twice');

  const survivorRankKept = planTopicRename({
    ...base,
    newName: 'beta',
    topics: [{ key: 'TOPIC:beta', label: 'BETA' }],
    pinnedTopics: ['TOPIC:zeta', 'TOPIC:beta', 'TOPIC:gamma'],
  });
  assert.equal(survivorRankKept.pinnedChanged, false, 'eating an unpinned topic is not a pin operation');
  assert.deepEqual(
    survivorRankKept.nextPinned,
    ['TOPIC:zeta', 'TOPIC:beta', 'TOPIC:gamma'],
    'the survivor keeps its own rank unless the eaten key was pinned (board #64: product semantics fork, change only with a ruling)',
  );

  const unpinnedMerge = planTopicRename({
    ...base,
    newName: 'beta',
    topics: [{ key: 'TOPIC:beta', label: 'BETA' }],
  });
  assert.equal(unpinnedMerge.pinnedChanged, false, 'a merge may never pin a topic the user never pinned');
  assert.deepEqual(unpinnedMerge.nextPinned, []);
  assert.deepEqual(jsonKeys(merged), ['label', 'mergedKey', 'nextPinned', 'pinnedChanged', 'prevEntries', 'remove', 'undoPatch', 'updates']);

  const selfHit = planTopicRename({ ...base, newName: 'ALPHA X', topics: [{ key: 'TOPIC:alpha', label: 'ALPHA' }] });
  assert.equal(selfHit.mergedKey, null, 'matching ones own key is a rename, not a merge');

  const commitBody = fnBody('commitTopicRenaming');
  assert.ok(/writeTopicPatch\(\{\s*updates:\s*plan\.updates,\s*remove:\s*plan\.remove\s*\}\)/.test(commitBody), 'the commit has to send the plan as a delta');
  assert.ok(/writeTopicPatch\(plan\.undoPatch\)/.test(commitBody), 'the toast undo replays the delta');
  assert.equal(commitBody.includes('updatePrefs({ topicOverrides'), false, 'a rename may never rewrite the whole topic table');
});

test('ungrouping dissolves the bucket without deleting a conversation and restores both tables in one click', () => {
  const planTopicUngroup = need('planTopicUngroup');

  const explicit = planTopicUngroup({
    topicKey: 'TOPIC:alpha',
    members: [{ id: 'c1', override: { key: 'TOPIC:alpha', label: 'ALPHA' } }, { id: 'c2' }],
    pinnedTopics: ['TOPIC:alpha', 'TOPIC:beta'],
    explicitTopicsOnly: true,
  });
  assert.deepEqual(jsonKeys(explicit), ['nextPinned', 'pinnedChanged', 'prevEntries', 'remove', 'undoPatch', 'updates']);
  assert.deepEqual(explicit.remove, ['c1'], 'an explicit override is dropped by key, not rewritten');
  assert.deepEqual(explicit.updates, {}, 'explicit-only mode needs no INBOX sentinel for a member that never had one');
  assert.deepEqual(explicit.undoPatch, { updates: { c1: { key: 'TOPIC:alpha', label: 'ALPHA' } }, remove: [] });
  assert.equal(explicit.pinnedChanged, true);
  assert.deepEqual(explicit.nextPinned, ['TOPIC:beta'], 'only the dissolved topic leaves the pin list');

  const titleDerived = planTopicUngroup({
    topicKey: 'TOPIC:alpha',
    members: [{ id: 'c1', override: { key: 'TOPIC:alpha', label: 'ALPHA' } }, { id: 'c2' }],
    pinnedTopics: [],
    explicitTopicsOnly: false,
  });
  assert.deepEqual(titleDerived.updates, { c2: { key: 'INBOX', label: '' } }, 'a title-derived member has to be pinned to INBOX or it regroups itself');
  assert.deepEqual(titleDerived.remove, ['c1']);
  assert.deepEqual(titleDerived.undoPatch, { updates: { c1: { key: 'TOPIC:alpha', label: 'ALPHA' } }, remove: ['c2'] });
  assert.deepEqual(titleDerived.prevEntries, { c1: { key: 'TOPIC:alpha', label: 'ALPHA' }, c2: null });

  assert.equal(planTopicUngroup({ topicKey: 'TOPIC:alpha', members: [{ id: 'c2' }], explicitTopicsOnly: true }), null, 'nothing to dissolve must not toast');
  assert.equal(planTopicUngroup({ topicKey: 'TOPIC:alpha', members: [], explicitTopicsOnly: false }), null);
  assert.equal(JSON.stringify(explicit).includes('topicOverrides'), false, 'the undo must be a delta, never a whole table');

  const applied = planTopicUngroup({
    topicKey: 'TOPIC:alpha',
    members: [{ id: 'a1', override: INBOX_OVERRIDES.a1 }, { id: 'a2', override: INBOX_OVERRIDES.a2 }],
    pinnedTopics: ['TOPIC:alpha'],
    explicitTopicsOnly: true,
  });
  const nextTable = { ...INBOX_OVERRIDES };
  for (const id of applied.remove) delete nextTable[id];
  for (const [id, entry] of Object.entries(applied.updates)) nextTable[id] = entry;

  const survivors = api.assignRequirements(INBOX_CONVS, { topicOverrides: nextTable, explicitTopicsOnly: true });
  assert.deepEqual(survivors.map(c => c.id), INBOX_CONVS.map(c => c.id), '取消分组 may never remove a conversation');
  assert.deepEqual(survivors.filter(c => c.reqKey === 'TOPIC:alpha').map(c => c.id), [], 'the bucket has to be gone from the next read');

  const restored = api.assignRequirements(INBOX_CONVS, {
    topicOverrides: { ...nextTable, ...applied.undoPatch.updates },
    explicitTopicsOnly: true,
  });
  assert.deepEqual(restored.filter(c => c.reqKey === 'TOPIC:alpha').map(c => c.id), ['a1', 'a2'], 'one undo restores the group');

  const body = fnBody('ungroupTopic');
  assert.ok(/writeTopicPatch\(\{\s*updates:\s*plan\.updates,\s*remove:\s*plan\.remove\s*\}\)/.test(body), 'the patch has to be the plan delta');
  assert.ok(/writeTopicPatch\(plan\.undoPatch\)/.test(body), 'the toast undo replays the delta');
  assert.equal(body.includes('updatePrefs({ topicOverrides'), false, 'ungroup may never rewrite the whole topic table');
  for (const banned of ['deleteConversation', 'removeConversation', 'archiveConversation', 'closeConversation']) {
    assert.equal(body.includes(banned), false, `ungroup must not ${banned}`);
  }
});

test('topic child rows keep the d1/d2/d3 prefixes and gain a 22/36/50 indent ladder', () => {
  const ladder = {};
  for (const depth of ['d1', 'd2', 'd3']) {
    const token = `"agy-nested-${depth}:"`;
    assert.equal(widgetSrc.includes(token), true, `${token} is the groupId prefix existing tests and rows depend on`);
    const paddings = ruleWith(token, r => /padding-left\s*:\s*\d+px/.test(r.body))
      .map(r => Number(r.body.match(/padding-left\s*:\s*(\d+)px/)[1]));
    const unique = [...new Set(paddings)];
    assert.equal(unique.length, 1, `${depth} declares competing paddings: ${unique.join('/')}`);
    ladder[depth] = unique[0];
  }
  assert.deepEqual(ladder, { d1: 22, d2: 36, d3: 50 }, 'the indent has to grow 14px per depth from 22px');
});

test('each topic depth draws a vertical rail and a branch tick that cannot steal clicks', () => {
  for (const depth of ['d1', 'd2', 'd3']) {
    const rail = declsFor('before', depth);
    assert.ok(rail.includes('content:""'), `${depth}::before has no content, so nothing is drawn at all`);
    assert.ok(rail.includes('position:absolute'), `${depth}::before has to be placed against the row box`);
    assert.ok(rail.includes('width:1.5px'), `${depth}::before is not the approved 1.5px rail`);
    assert.ok(rail.includes('top:0') && rail.includes('bottom:0'), `${depth}::before has to span the whole row height`);
    assert.ok(rail.includes('pointer-events:none'), `${depth}::before may never swallow a row click`);
    assertFallbackOrder(rail, `${depth}::before`);

    const tick = declsFor('after', depth);
    assert.ok(tick.includes('content:""'), `${depth}::after has no content, so nothing is drawn at all`);
    assert.ok(tick.includes('position:absolute'), `${depth}::after has to be placed against the row box`);
    assert.ok(tick.includes('width:8px'), `${depth}::after is not the approved 8px branch tick`);
    assert.ok(tick.includes('height:1.5px'), `${depth}::after has to be as thick as the rail`);
    assert.ok(tick.includes('top:50%'), `${depth}::after has to sit on the row centre line`);
    assert.ok(tick.includes('pointer-events:none'), `${depth}::after may never swallow a row click`);
    assertFallbackOrder(tick, `${depth}::after`);
  }

  const offsets = {};
  for (const depth of ['d1', 'd2', 'd3']) {
    const rules = ruleWith(`"agy-nested-${depth}:"`, r => /::(before|after)/.test(r.selector) && /left:\s*\d+px/.test(r.body));
    assert.notEqual(rules.length, 0, `${depth} gives its rail and tick no horizontal offset at all`);
    const lefts = [...new Set(rules.map(r => Number(r.body.match(/left:\s*(\d+)px/)[1])))];
    assert.equal(lefts.length, 1, `${depth} declares competing offsets: ${lefts.join('/')}`);
    offsets[depth] = lefts[0];
  }
  assert.deepEqual(offsets, { d1: 13, d2: 27, d3: 41 }, 'the indent ladder has to be tracked by a 14px offset step');
  assert.equal(new Set(Object.values(offsets)).size, 3, 'three depths drawn on one vertical line is the bug the merged rules cannot catch');

  ruleWith('.agy-native-req-btn', r => /background/.test(r.body) && /color-mix\(in srgb,\s*var\(--primary/.test(r.body));
});

test('every topic header menu key is consumed at a render site with a matching fallback', () => {
  const en = createI18n('en');
  for (const [key, , enText] of TOPIC_MENU_COPY) {
    assert.equal(widgetSrc.includes(`t.${key}`), true, `${key} is published but never read as t.${key}`);
    assert.equal(widgetSrc.includes(`t.${key} || '${enText}'`), true, `the fallback for ${key} must equal the en dictionary`);
  }

  for (const banned of ['topicMenuSnooze', 'topicMenuRemind', 'topicMenuNewConversation', 'topicMenuNewDraft']) {
    assert.equal(Object.prototype.hasOwnProperty.call(en, banned), false, `${banned} is not part of the approved four actions`);
  }
  assert.equal(flat(widgetSrc).includes('稍后提醒'), false, 'the retired snooze copy may not come back through this feature');

  assert.ok(countOf('TOPIC_HEADER_MENU_ID') >= 2, 'the popover id constant must be used at its render site');
  assert.ok(countOf('TOPIC_HEADER_MENU_BTN_TESTID') >= 2, 'the ··· button has to be rendered from the declared constant');
  assert.ok(countOf('agy-topic-pinned-badge') >= 2, 'the pinned badge needs both a CSS rule and a render site');
  assert.ok(countOf('agy-topic-rename-input') >= 1, 'the rename input has to be distinguishable from the pending input');
});
