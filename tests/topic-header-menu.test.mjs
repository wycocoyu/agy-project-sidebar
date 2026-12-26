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

// renderCustomHeaderElement emits the req-header branch first and returns, then the top-header branch
// recomputes its own indent, so the second padLeft declaration is the seam between the two
const reqHeaderRender = () => {
  const body = fnBody('renderCustomHeaderElement');
  const first = body.indexOf('const padLeft =');
  assert.notEqual(first, -1, 'renderCustomHeaderElement computes no indent for the topic header');
  const second = body.indexOf('const padLeft =', first + 1);
  assert.notEqual(second, -1, 'renderCustomHeaderElement lost its top-header branch, so the cut below is meaningless');
  return body.slice(first, second);
};

// a pseudo element is only visible if the engine that drops color-mix still has a plain value for the
// same property, so the fallback has to be written before the mix and never after it. The hairline is
// painted three ways: the spine as a background fill, the elbow as a left and a bottom border.
const HAIRLINE_MIX = '20%';
const BG_FALLBACK = 'background-color:var(--border';
const BG_MIX = flat(`background-color: color-mix(in srgb, currentColor ${HAIRLINE_MIX}, transparent)`);
const SIDE_FALLBACK = flat('border-left: 1px solid var(--border, rgba(127,127,127,0.2))');
const SIDE_MIX = flat(`border-left-color: color-mix(in srgb, currentColor ${HAIRLINE_MIX}, transparent)`);
const FOOT_FALLBACK = flat('border-bottom: 1px solid var(--border, rgba(127,127,127,0.2))');
const FOOT_MIX = flat(`border-bottom-color: color-mix(in srgb, currentColor ${HAIRLINE_MIX}, transparent)`);

const declsOf = body => body.split(';').map(flat).filter(Boolean);

// the stylesheet splits one visual element over a shared rule and a per-depth rule, the way a browser
// cascade merges them, so a geometry claim has to read the union and never a single block in isolation
const declsFor = (pseudo, depth) => {
  const rules = ruleWith(`"agy-nested-${depth}:"`, r => r.selector.includes(`::${pseudo}`));
  const out = [];
  for (const rule of rules) out.push(...declsOf(rule.body));
  return out;
};

const assertFallbackOrder = (decls, label, fallbackDecl, mixDecl) => {
  const fallback = decls.findIndex(d => d.startsWith(fallbackDecl));
  const mix = decls.findIndex(d => d.startsWith(mixDecl));
  assert.notEqual(fallback, -1, `${label} has no ${fallbackDecl} declaration, seen ${decls.join(' ')}`);
  assert.notEqual(mix, -1, `${label} has no ${HAIRLINE_MIX} currentColor mix, seen ${decls.join(' ')}`);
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

// the position marker is part of the groupId contract, so group membership is enumerated as literal
// ids rather than a prefix match: a row that lost its marker, or invented a sixth form, is not a member
const POS_SUFFIXES = ['', '::pos=first', '::pos=mid', '::pos=last', '::pos=only'];
const nestedIdsOf = base => POS_SUFFIXES.map(suffix => `${base}${suffix}`);
const rowsOfGroup = (items, base) => items.filter(it => nestedIdsOf(base).includes(it.groupId));
const posMarksOf = (items, base) => rowsOfGroup(items, base).map(it => it.groupId.slice(base.length));
const splitMark = groupId => {
  const cut = groupId.indexOf('::pos=');
  return cut === -1 ? [groupId, ''] : [groupId.slice(0, cut), groupId.slice(cut)];
};
const assertMarkersLegal = items => {
  const nested = items.filter(it => String(it.groupId || '').startsWith('agy-nested-'));
  assert.ok(nested.length > 0, 'no nested row was emitted, so this sweep proves nothing');
  for (const it of nested) {
    const [base, mark] = splitMark(it.groupId);
    assert.equal(POS_SUFFIXES.includes(mark), true, `${it.groupId} carries an undefined position marker`);
    assert.match(base, /^agy-nested-d[123]:/, `${it.groupId} lost the depth prefix the CSS selects on`);
    assert.equal(base.includes('req:'), true, `${it.groupId} lost the req: segment the row lookups match on`);
    assert.equal(base.includes('::pos='), false, `${it.groupId} is marked twice`);
  }
  return nested;
};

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
const ALPHA_NESTED = 'agy-nested-d1:inbox/req:TOPIC:alpha';

// a third ALPHA member that is plain read idle turns the cluster into head / middle / tail, which is
// the only shape where a bare (unmarked) nested row is legal
const TRIO_CONVS = [...INBOX_CONVS, { id: 'a3', title: 'read alpha member', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 + 7 * HR, projectKey: 'p1' }];
const TRIO_OVERRIDES = { ...INBOX_OVERRIDES, a3: { key: 'TOPIC:ALPHA', label: 'ALPHA' } };

// three running members of one topic nested two levels deep, so the marker contract is not proven only
// at the d1 depth the inbox happens to sit at
const DEEP_CONVS = [
  { id: 'r1', title: 'running one', statusGroup: 'in_progress', isUnread: false, updatedAtMs: NOW - HR, projectKey: 'p1' },
  { id: 'r2', title: 'running two', statusGroup: 'in_progress', isUnread: false, updatedAtMs: NOW - 2 * HR, projectKey: 'p1' },
  { id: 'r3', title: 'running three', statusGroup: 'in_progress', isUnread: true, updatedAtMs: NOW - 3 * HR, projectKey: 'p1' },
];
const DEEP_OVERRIDES = {
  r1: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  r2: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  r3: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
};

const inboxGrouped = (pinnedTopics, convs = INBOX_CONVS, overrides = INBOX_OVERRIDES, expandedReadIdleGroups = new Set(), collapsedSet = new Set()) => {
  const scoped = api.assignRequirements(convs, { topicOverrides: overrides, explicitTopicsOnly: true });
  const groupCtxById = new Map();
  for (const cluster of api.buildReqClusters(scoped, 'last_updated').clusters) {
    if (cluster.highestStatus === 'idle') continue;
    for (const id of cluster.heldDoneIds) groupCtxById.set(id, { heldDone: true });
  }
  const { inboxEntries } = api.partitionInboxBuckets(scoped, INBOX_PREFS_WITH_FOLLOW_UP, NOW, groupCtxById);
  return api.buildInboxSectionItems(inboxEntries, {
    t: { inboxTitle: 'Inbox', showMore: 'Show more' },
    collapsedSet,
    expandedReadIdleGroups,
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

  // data ownership is the one pinTopicGroup invariant no seam can observe, so it stays a source check
  assert.equal(fnBody('pinTopicGroup').includes('topicOverrides'), false, 'pinning a topic may never rewrite the topic table');

  // #167 裁定 1-2: only the click proves the button is wired. `deps.pinTopicGroup` is the injection seam,
  // so the pin row is asserted as behaviour instead of as a regex over the function body.
  const zh = createI18n('zh-CN');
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
  const makeActions = (item, prefs, pinTopicGroup) => need('makeHeaderActions')(item, 'bg-sidebar', { t: zh, prefs, pinTopicGroup });
  const headerItem = topicKey => ({ id: `req:${topicKey}`, _agyKind: 'req-header', _agyTopicKey: topicKey, label: 'GAMMA' });
  const pinButtonOf = (topicKey, pinnedTopics, onPin) => {
    const hits = headerButtons(makeActions(headerItem(topicKey), { pinnedTopics }, onPin))
      .filter(p => p['data-testid'] === 'agy-topic-pin-btn');
    assert.equal(hits.length, 1, `a topic header must carry exactly one pin button, got ${hits.length}`);
    return hits[0];
  };

  const pinCalls = [];
  const unpinned = pinButtonOf('TOPIC:GAMMA', [], key => pinCalls.push(key));
  assert.equal(unpinned['data-pinned'], 'false');
  assert.equal(unpinned.title, zh.topicMenuPin, 'the resting state has to offer 置顶分组, from the live copy table');
  unpinned.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(pinCalls, ['TOPIC:GAMMA'], 'the pin button must call the pin action with its own topic key');

  const stickyCalls = [];
  const sticky = pinButtonOf('TOPIC:GAMMA', ['TOPIC:GAMMA'], key => stickyCalls.push(key));
  assert.equal(sticky['data-pinned'], 'true');
  assert.equal(sticky.title, zh.topicMenuUnpin, 'a pinned group has to offer the reverse action on the same button');
  sticky.onClick({ preventDefault() {}, stopPropagation() {} });
  assert.deepEqual(stickyCalls, ['TOPIC:GAMMA'], 'the same control toggles, it is never a second pinned-only button');

  const pendingCalls = [];
  assert.deepEqual(headerButtons(makeActions(headerItem(api.PENDING_TOPIC_KEY), { pinnedTopics: [] }, () => pendingCalls.push('pending'))), [], 'the pending bucket has no stable key, so it may offer no topic action at all');
  assert.deepEqual(pendingCalls, []);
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

test('a pinned topic is lifted into the global pinned section and disappears from its own section', () => {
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

  // board #140 route 1: the global pinned section now owns a pinned cluster, so the old claim that an
  // idle pin may never leave its own section is inverted on purpose. What survives is the other half of
  // the contract: the cluster moves whole, it is never duplicated, and a running cluster keeps its place.
  const pinnedGamma = layout(['status', 'topic'], { pinnedTopics: ['TOPIC:gamma'] });
  assert.deepEqual(shape(pinnedGamma), [
    'header:header-agy:pinned-topics',
    'header:TOPIC:gamma',
    'row:p-gamma/p-gamma',
    'header:header-status-in-progress',
    'header:TOPIC:alpha',
    'row:p-run/p-run',
    'header:header-inbox',
    'header:TOPIC:beta',
    'row:p-beta/p-beta',
  ], 'the pinned idle cluster leaves the inbox segment instead of being sorted inside it');

  const pos = position(pinnedGamma);
  assert.ok(pos['header-agy:pinned-topics'] < pos['header-status-in-progress'], 'the pinned section sits above every status section');
  assert.equal(pinnedGamma.filter(it => it._agyTopicKey === 'TOPIC:gamma').length, 1, 'the cluster is emitted once, never in the pinned section and the inbox both');
  assert.ok(pinnedGamma.some(it => it.cascadeId === 'p-run') && pinnedGamma.some(it => it._agyTopicKey === 'TOPIC:beta'), 'pinning one topic may not hide the clusters that stay behind');

  const gammaHeader = pinnedGamma.find(it => it._agyTopicKey === 'TOPIC:gamma');
  const section = pinnedGamma[0];
  assert.equal(section.id, 'header-agy:pinned-topics');
  assert.equal(section._agyKind, 'top-header');
  assert.equal(section._agyIconName, 'push_pin', 'the section needs its own glyph or it reads as another status bucket');
  assert.equal(section._agyToggleKey, 'col:pinned-topics');
  assert.equal(section.count, 1, 'the section badge counts pinned clusters, not conversations');
  assert.equal(section.isCollapsed, false);
  assert.equal(gammaHeader._agyFoldKey, undefined, 'a single conversation needs no history button');

  // #167 裁定 3: every topic in the shared fixture holds exactly one conversation, so the assertion above
  // cannot tell clusters from conversations. A pinned cluster of two must still badge as 1.
  const twoInGamma = layout(['status', 'topic'], {
    pinnedTopics: ['TOPIC:gamma'],
    topicOverrides: { ...LAYOUT_OVERRIDES, 'p-beta': { key: 'TOPIC:GAMMA', label: 'GAMMA' } },
  });
  const pairSection = twoInGamma.find(it => it.id === 'header-agy:pinned-topics');
  assert.ok(pairSection, 'a pinned cluster of two still owns the pinned section');
  assert.deepEqual(twoInGamma.filter(it => it.type === 'row').map(it => it.id), ['p-beta', 'p-run']);
  assert.equal(twoInGamma.filter(it => it._agyTopicKey === 'TOPIC:gamma').length, 1, 'the borrowed row joins the cluster instead of starting a second one');
  assert.equal(pairSection.count, 1, 'the badge counts the pinned cluster, never the conversations inside it');

  const rows = pinnedGamma.filter(it => it.cascadeId === 'p-gamma');
  assert.deepEqual(rows.map(it => it.groupId), ['agy-nested-d1:pinned-topics/req:TOPIC:gamma::pos=only']);
  const closed = layout(['status', 'topic'], {
    pinnedTopics: ['TOPIC:gamma'],
    collapsedKeys: [gammaHeader._agyToggleKey],
  });
  assert.equal(closed.some(it => it.cascadeId === 'p-gamma'), false);

  const folded = layout(['status', 'topic'], {
    pinnedTopics: ['TOPIC:gamma'],
    collapsedKeys: ['col:pinned-topics'],
  });
  assert.deepEqual(shape(folded), [
    'header:header-agy:pinned-topics',
    'header:header-status-in-progress',
    'header:TOPIC:alpha',
    'row:p-run/p-run',
    'header:header-inbox',
    'header:TOPIC:beta',
    'row:p-beta/p-beta',
  ], 'collapsing the section hides the whole pinned cluster and nothing else');

  const pinnedRunning = layout(['status', 'topic'], { pinnedTopics: ['TOPIC:alpha'] });
  assert.deepEqual(shape(pinnedRunning).slice(0, 3), [
    'header:header-agy:pinned-topics',
    'header:TOPIC:alpha',
    'row:p-run/p-run',
  ], 'a cluster with live work is never folded away behind its pinned header');
  assert.equal(pinnedRunning.some(it => it.id === 'header-status-in-progress'), false, 'once its only cluster is pinned the empty In Progress section must not be left behind');

  assert.deepEqual(
    layout(['topic'], { pinnedTopics: ['TOPIC:gamma'] }).filter(it => it._agyKind === 'req-header').map(it => it._agyTopicKey),
    ['TOPIC:gamma', 'TOPIC:alpha', 'TOPIC:beta'],
    'the requirement-only layout honours the pin in place and grows no global section',
  );
  assert.equal(layout(['topic'], { pinnedTopics: ['TOPIC:gamma'] }).some(it => it.id === 'header-agy:pinned-topics'), false);
  assert.equal(
    layout(['status', 'topic'], { pinnedTopics: ['TOPIC:gamma'], isHistory: true }).some(it => it.id === 'header-agy:pinned-topics'),
    false, 'the History view keeps pinned topics where they sort',
  );
  assert.equal(layout(['status', 'topic'], { pinnedTopics: ['TOPIC:nope'] }).some(it => it.id === 'header-agy:pinned-topics'), false, 'a stale pinned key may not invent an empty section');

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
    'header:header-agy-ungrouped:inbox',
    'row:free/free',
  ]);

  assert.deepEqual(
    items.filter(it => it._agyKind === 'req-header').map(it => it._agyTopicKey),
    ['TOPIC:alpha', 'TOPIC:beta', 'TOPIC:gamma'],
    'a cluster straddling two ranks must not be emitted twice',
  );
  assert.equal(new Set(items.map(it => it.cascadeId || it.id)).size, items.length, 'no row id may appear twice');
  assert.deepEqual(
    rowsOfGroup(items, ALPHA_NESTED).map(it => it.cascadeId),
    ['a1', 'a2'],
    'the unread rank has to carry the follow-up member with it',
  );
  assert.deepEqual(
    posMarksOf(items, ALPHA_NESTED),
    ['::pos=first', '::pos=last'],
    'a two member cluster is one head and one tail, never two middles that both draw a hanging spine',
  );
  assert.deepEqual(items.filter(it => it.cascadeId === 'free').map(it => it.groupId), ['inbox'], 'a topic-less row stays flat in the inbox bucket');

  const pinned = inboxGrouped(['TOPIC:gamma']);
  const pos = position(pinned);
  assert.ok(pos['TOPIC:gamma'] < pos['TOPIC:beta'], 'within the read rank the pinned topic leads');
  assert.ok(pos['TOPIC:alpha'] < pos['TOPIC:gamma'], 'a pinned rank 2 topic may never be lifted above an unread cluster');
  assert.deepEqual(
    rowsOfGroup(pinned, ALPHA_NESTED).map(it => it.cascadeId),
    ['a1', 'a2'],
    'pinning another topic may not renumber the members of this one',
  );
  assert.deepEqual(posMarksOf(pinned, ALPHA_NESTED), ['::pos=first', '::pos=last']);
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

test('topic child rows keep the d1/d2/d3 prefixes and gain a 38/52/66 indent ladder', () => {
  const ladder = {};
  for (const depth of ['d1', 'd2', 'd3']) {
    const token = `"agy-nested-${depth}:"`;
    assert.equal(widgetSrc.includes(token), true, `${token} is the groupId prefix existing tests and rows depend on`);
    const paddings = ruleWith(token, r => !r.selector.includes(':has(.agy-topic-row-pin)') && /padding-left\s*:\s*\d+px/.test(r.body))
      .map(r => Number(r.body.match(/padding-left\s*:\s*(\d+)px/)[1]));
    const unique = [...new Set(paddings)];
    assert.equal(unique.length, 1, `${depth} declares competing paddings: ${unique.join('/')}`);
    ladder[depth] = unique[0];
  }
  assert.deepEqual(ladder, { d1: 38, d2: 52, d3: 66 }, 'the indent has to grow 14px per depth from 38px for a clear step past standalone rows');
  const [pinned] = ruleWith('"agy-nested-d1:"', r => r.selector.includes(':has(.agy-topic-row-pin)'));
  const [pin] = ruleWith('.agy-topic-row-pin', r => r.selector === '.agy-topic-row-pin');
  const px = (rule, name) => parseFloat(declsOf(rule.body).find(d => d.startsWith(name + ':')).split(':')[1]);
  assert.equal(px(pinned, 'padding-left') + px(pin, 'width') + px(pin, 'margin-right'), ladder.d1);
  assert.ok(cssRules('.agy-topic-row-pin').every(r => !declsOf(r.body).includes('position:absolute')), 'keep the pin in the row flex layout and inside its hit area');
});

// the two rules that paint a spine must both exclude the rows that terminate their own branch, or the
// last child keeps a vertical line hanging below it
const SPINE_NOT = [
  ':not([data-sidebar-section-id$="::pos=last"])',
  ':not([data-sidebar-section-id$="::pos=only"])',
];

test('the curved hairline spine is omitted on clean d1 indentation and kept for deep d2/d3 trees', () => {
  const d1Pseudo = cssRules('"agy-nested-d1:"').filter(r => /::(before|after)/.test(r.selector));
  assert.equal(d1Pseudo.length, 0, 'd1 two-layer views rely on crisp indentation without vertical tree rails');

  for (const depth of ['d2', 'd3']) {
    const rail = declsFor('before', depth);
    for (const needle of ['content:""', 'position:absolute', 'width:1px', 'top:0', 'bottom:0', 'pointer-events:none']) {
      assert.equal(rail.includes(needle), true, `${depth}::before must declare ${needle} once its rules cascade, or the hairline is not drawn there`);
    }
    assertFallbackOrder(rail, `${depth}::before`, BG_FALLBACK, BG_MIX);
    assert.equal(rail.includes('width:1.5px'), false, `${depth}::before still carries the retired 1.5px rail beside the new one`);
  }

  const painters = ruleWith('"agy-nested-d2:"', r => r.selector.includes('::before') && /content:\s*""/.test(r.body));
  assert.equal(painters.length, 1, `exactly one rule may paint the deep spine, seen: ${painters.map(p => p.selector).join(' | ')}`);
  for (const needle of SPINE_NOT) {
    assert.ok(painters[0].selector.includes(needle), `${needle} is missing, so the spine of the last row overshoots it as a dead tail: ${painters[0].selector}`);
  }

  const lifts = ruleWith('"agy-nested-d2:"', r => r.selector.includes('::before') && /top:\s*2px/.test(r.body));
  assert.notEqual(lifts.length, 0, 'the head row draws its spine flush with the row edge, touching the header above it');
  for (const rule of lifts) {
    assert.ok(rule.selector.includes('[data-sidebar-section-id$="::pos=first"]'), `${rule.selector} lifts a spine that is not the head of its group`);
    for (const needle of SPINE_NOT) {
      assert.ok(rule.selector.includes(needle), `${needle} is missing from ${rule.selector}, so a lift could reach a terminating row`);
    }
  }
});

test('deep d2/d3 nested rows end in a 7px curved elbow that stops at the row centre', () => {
  const elbows = ruleWith('"agy-nested-d2:"', r => r.selector.includes('::after') && /border-bottom-left-radius/.test(r.body));
  assert.equal(elbows.length, 1, `one rule must own the deep elbow, seen: ${elbows.map(r => r.selector).join(' | ')}`);
  const after = declsOf(elbows[0].body);
  for (const needle of ['content:""', 'position:absolute', 'top:0', 'height:50%', 'width:11px', 'box-sizing:border-box', 'background:transparent', 'pointer-events:none', 'border-bottom-left-radius:7px']) {
    assert.equal(after.includes(needle), true, `the elbow must declare ${needle}, seen ${after.join(' ')}`);
  }
  assertFallbackOrder(after, 'elbow border-left', SIDE_FALLBACK, SIDE_MIX);
  assertFallbackOrder(after, 'elbow border-bottom', FOOT_FALLBACK, FOOT_MIX);
  assert.equal(after.includes('height:1.5px'), false, 'the retired thick tick must not survive beside the curved elbow');
  assert.equal(after.includes('top:50%'), false, 'an elbow anchored on the centre line overshoots the joint it is meant to draw');

  for (const depth of ['d2', 'd3']) {
    const merged = declsFor('after', depth);
    for (const needle of ['border-bottom-left-radius:7px', 'width:11px', 'pointer-events:none', 'height:50%']) {
      assert.equal(merged.includes(needle), true, `${depth}::after loses ${needle} once its rules cascade`);
    }
    assert.equal(merged.includes('width:8px'), false, `${depth}::after still carries the retired 8px branch tick`);
  }

  const lifts = {};
  for (const mark of ['::pos=first', '::pos=only']) {
    const hits = ruleWith('"agy-nested-d2:"', r => r.selector.includes(`${mark}"]::after`) && /height:\s*calc\(50%\s*-\s*\d+px\)/.test(r.body));
    assert.equal(hits.length, 1, `no elbow lift rule for ${mark}`);
    assert.ok(declsOf(hits[0].body).includes('top:2px'), `the ${mark} elbow must start 2px below the row edge`);
    lifts[mark] = Number(hits[0].body.match(/height:\s*calc\(50%\s*-\s*(\d+)px\)/)[1]);
  }
  assert.deepEqual(lifts, { '::pos=first': 2, '::pos=only': 2 }, 'a head and a single child have to drop their joint by the same offset');
});

test('deep d2/d3 hairlines sit under the chevron at 39/53 and no retired geometry survives', () => {
  const offsets = {};
  for (const depth of ['d2', 'd3']) {
    const rules = ruleWith(`"agy-nested-${depth}:"`, r => /::(before|after)/.test(r.selector) && /(?:^|[;\s])left:\s*\d+px/.test(r.body));
    assert.equal(rules.length, 2, `${depth} must place both a spine and an elbow, seen ${rules.map(r => r.selector).join(' | ')}`);
    const lefts = [...new Set(rules.map(r => Number(r.body.match(/(?:^|[;\s])left:\s*(\d+)px/)[1])))];
    assert.equal(lefts.length, 1, `${depth} draws its spine and its elbow on different vertical lines: ${lefts.join('/')}`);
    offsets[depth] = lefts[0];
  }
  assert.deepEqual(offsets, { d2: 39, d3: 53 }, 'the deep connector sits directly under the d2/d3 chevron centre (32/46 + 7px)');

  const nestedRules = [
    ...cssRules('"agy-nested-d1:"'),
    ...cssRules('"agy-nested-d2:"'),
    ...cssRules('"agy-nested-d3:"'),
  ];
  assert.ok(nestedRules.length >= 9, `the gate only sees ${nestedRules.length} nested rules, so a stray block is outside its reach`);
  for (const rule of nestedRules) {
    for (const decl of declsOf(rule.body)) {
      assert.equal(['left:11px', 'left:13px', 'left:27px', 'left:41px'].includes(decl), false, `${rule.selector} still carries the retired ${decl} offset`);
      assert.equal(/^(width:1\.5px|width:8px|height:1\.5px|top:50%)$/.test(decl), false, `${rule.selector} still carries the retired ${decl}`);
    }
  }
});

test('nested child rows are marked first, mid, last and only on top of the depth prefix', () => {
  const items = inboxGrouped([], INBOX_CONVS, INBOX_OVERRIDES, new Set(), new Set(['exp:inbox/req:TOPIC:beta']));
  assert.deepEqual(posMarksOf(items, ALPHA_NESTED), ['::pos=first', '::pos=last']);
  assert.deepEqual(
    posMarksOf(items, 'agy-nested-d1:inbox/req:TOPIC:beta'),
    ['::pos=only'],
    'a single child has to terminate its own elbow instead of drawing a head splice',
  );
  assert.deepEqual(items.filter(it => it.cascadeId === 'free').map(it => it.groupId), ['inbox'], 'a flat inbox row is not a nested child and carries no marker');
  assertMarkersLegal(items);

  const trioCollapsed = inboxGrouped([], TRIO_CONVS, TRIO_OVERRIDES);
  assert.deepEqual(
    rowsOfGroup(trioCollapsed, ALPHA_NESTED).map(it => it.cascadeId),
    ['a1', 'a3', 'a2'],
    'a read-but-unsettled member inside an inbox topic stays visible (up to 3) in recency order instead of folding on read',
  );
  assert.deepEqual(
    posMarksOf(trioCollapsed, ALPHA_NESTED),
    ['::pos=first', '', '::pos=last'],
    'the middle child is the only row that may keep a bare group id',
  );
  assertMarkersLegal(trioCollapsed);

  // 4th read-but-unsettled member overflows behind the inline header archived chip
  const quadConvs = [
    ...TRIO_CONVS,
    { id: 'a4', title: 'read alpha 2', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 + 6.5 * HR, projectKey: 'p1' },
    { id: 'a5', title: 'read alpha 3', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 + 6.2 * HR, projectKey: 'p1' },
    { id: 'a6', title: 'read alpha 4 overflow', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 + 6.1 * HR, projectKey: 'p1' },
  ];
  const quadOverrides = {
    ...TRIO_OVERRIDES,
    a4: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
    a5: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
    a6: { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  };
  const quadFolded = inboxGrouped([], quadConvs, quadOverrides);
  const alphaHdr = quadFolded.find(it => it.id === 'header-agy-req:inbox/req:TOPIC:alpha');
  assert.equal(alphaHdr._agyFoldKey, 'inbox/req:TOPIC:alpha', 'overflowing 4th read member exposes an inline fold chip on the topic header');
  assert.equal(alphaHdr._agyFoldCount, 1);
  assert.equal(quadFolded.some(it => it.type === 'show-more' && it.groupId === 'agy-fold:inbox/req:TOPIC:alpha'), false);
  assertMarkersLegal(quadFolded);

  const quadExpanded = inboxGrouped([], quadConvs, quadOverrides, new Set(['inbox/req:TOPIC:alpha']));
  assert.equal(rowsOfGroup(quadExpanded, ALPHA_NESTED).length, 6, 'expanding the inline header fold reveals the overflow member too');
  assertMarkersLegal(quadExpanded);

  const deep = api.buildVirtualItemsForDims(DEEP_CONVS, ['project', 'status', 'topic'], {
    inbox: INBOX_PREFS, nowMs: NOW, topicOverrides: DEEP_OVERRIDES, explicitTopicsOnly: true,
    collapsedKeys: [], groupIdleAtMs: {}, t: {},
  });
  const deepBase = 'agy-nested-d2:proj:p1/status:in_progress/req:TOPIC:alpha';
  assert.deepEqual(rowsOfGroup(deep, deepBase).map(it => it.cascadeId), ['r1', 'r2', 'r3']);
  assert.deepEqual(
    posMarksOf(deep, deepBase),
    ['::pos=first', '', '::pos=last'],
    'the marker is what stops a d2 spine from running past the end of its group',
  );
  assertMarkersLegal(deep);
});

test('a frameless topic header keeps no permanent fill, no inset frame and no tag icon', () => {
  const blocks = ruleWith('.agy-native-req-btn', r => flat(r.selector) === '.agy-native-req-btn');
  assert.equal(blocks.length, 1, `the bare .agy-native-req-btn rule is declared ${blocks.length} times`);
  const decls = declsOf(blocks[0].body);
  for (const decl of decls) {
    assert.equal(/^background/.test(decl), false, `a permanent fill puts the box back into the sidebar: ${decl}`);
    assert.equal(/box-shadow/.test(decl), false, `an inset border puts the frame back into the sidebar: ${decl}`);
  }
  assert.equal(decls.includes('transition:background-color120msease'), true, `the hover tint has to be eased, seen ${decls.join(' ')}`);
  assert.ok(widgetSrc.includes('hover:bg-muted'), 'the hover background has to stay on the button class');

  assert.equal(countOf('ICON_PATHS.sell'), 0, 'no render site may name the tag icon any more (board #83)');
  const req = reqHeaderRender();
  assert.equal(req.includes('sell'), false, `the topic header still references the tag icon: ${(req.match(/.*sell.*/) || [''])[0].trim()}`);
  assert.ok(req.includes('agy-req-chev'), 'the chevron is the glyph the frameless header keeps');
  assert.ok(req.includes('agy-topic-pinned-badge'), 'the pinned pill is the badge the frameless header keeps');

  // board #83: sell is a live constant for top-header, reached only through _agyIconName, so the same
  // gate that bans it from the topic header has to keep the whole chain that draws it there
  assert.equal(countOf(`sell: 'M856-390`), 1, 'the sell key must stay declared in ICON_PATHS');
  assert.equal(countOf(`iconName = isFallback ? 'folder' : 'sell'`), 1, 'the bucket that selects the sell icon must stay wired');
  assert.equal(countOf('ICON_PATHS[item._agyIconName]'), 1, 'top-header must keep resolving its icon dynamically');
});

test('an idle topic header shows a plain count and keeps the relative age in the tooltip only', () => {
  const req = reqHeaderRender();
  assert.equal(req.includes('${ageText}'), false, 'the right slot may never render an age · count label such as "now · 4"');
  const idle = flat(req.slice(req.indexOf('const ageText')));
  assert.ok(/title:idleTip,\},String\(item\._agyTotal\),\)/.test(idle), `the idle slot must render the bare total, seen ${idle.slice(0, 240)}`);
  assert.ok(idle.includes('constidleTip=[ageText,'), 'the tooltip has to keep the age the label lost');

  assert.ok(req.includes('`${item._agyRunning}/${item._agyTotal}`'), 'a partly running group still has to read running/total');
  assert.ok(flat(req).includes("h('span',{className:'agy-native-unread',title:'Unread'}),h('span',null,String(item._agyTotal))"), 'the unread dot may not leave with the age text');
  assert.equal((req.match(/agy-header-right-meta/g) || []).length, 3, 'running, unread and idle each own exactly one meta slot');
});

test('the menu button fades into the count slot instead of stacking beside it', () => {
  const actions = ruleWith('.agy-group-header-actions', r => flat(r.selector) === '.agy-group-header-actions');
  assert.equal(actions.length, 1, 'the action cluster is declared more than once');
  const idleDecls = declsOf(actions[0].body);
  for (const needle of ['opacity:0', 'pointer-events:none', 'transition:opacity120msease']) {
    assert.equal(idleDecls.includes(needle), true, `an unhovered header must hide the button without reserving its clicks: ${idleDecls.join(' ')}`);
  }
  const shown = ruleWith('.agy-group-header-actions', r => /:hover/.test(r.selector) && /opacity:\s*1/.test(r.body));
  assert.notEqual(shown.length, 0, 'nothing ever reveals the ··· button');
  assert.equal(declsOf(shown[0].body).includes('pointer-events:auto'), true, 'a revealed button that cannot be clicked is decoration');

  const meta = ruleWith('.agy-header-right-meta', r => flat(r.selector) === '.agy-header-right-meta');
  assert.equal(meta.length, 1, 'the meta transition is declared more than once');
  assert.equal(declsOf(meta[0].body).includes('transition:opacity120msease'), true, 'the count has to fade out, not vanish between frames');

  const dimmed = ruleWith('.agy-header-right-meta', r => /:hover/.test(r.selector) && /opacity:\s*0/.test(r.body));
  assert.notEqual(dimmed.length, 0, 'a hovered header never clears the count, so it overlaps the ··· button');
  for (const rule of dimmed) {
    assert.ok(rule.selector.includes(':has(.agy-group-header-actions)'), 'a header with no action button must keep its count visible on hover');
  }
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

test('visual declutter keeps pinned pill out of pinned-topics, held copy in tooltips only, and fold rows understated', () => {
  const req = reqHeaderRender();
  assert.ok(req.includes("includes('pinned-topics/')"), 'pinned-topics headers must suppress the duplicate Pinned pill');
  assert.ok(req.includes('!inPinnedSection'), 'agy-topic-pinned-badge must stay gated by !inPinnedSection');
  assert.equal(req.includes('agy-header-held'), false, 'running topic headers must keep heldNote in tooltip instead of inline green text');
  assert.ok(req.includes("title: heldNote || 'Working'"), 'running topic headers must expose heldNote via hover title tooltip');

  const heldBody = fnBody('syncTopicHeldBadges');
  assert.equal(heldBody.includes("el('span', 'agy-topic-held'"), false, 'finished child rows must not render inline green held badges');
  assert.ok(heldBody.includes('t.topicHeldDone'), 'held tooltip copy stays wired to i18n');

  const foldCss = ruleWith('.agy-fold-label', r => flat(r.selector) === '.agy-fold-label');
  assert.equal(foldCss.length, 1, 'fold rows must have a dedicated understated label style');
  assert.ok(declsOf(foldCss[0].body).includes('font-size:11.5px'), 'fold rows must render smaller than 14px conversation titles');

  assert.ok(req.includes('agy-header-fold-btn'), 'topic member fold chip must render inline beside the topic title');
  assert.ok(req.includes('toggleReadIdleFold(item._agyFoldKey)'), 'clicking the inline header fold chip toggles read-idle fold');
  const chipCss = ruleWith('.agy-header-fold-btn', r => flat(r.selector) === '.agy-header-fold-btn');
  assert.equal(chipCss.length, 1, 'inline header fold chip must declare its own compact style');

  const inboxBlueCss = ruleWith('data-agy-top-header="col:inbox"', r => r.selector.includes('.truncate'));
  assert.equal(inboxBlueCss.length, 1, 'Inbox top-header title must declare its blue accent rule');
  assert.ok(declsOf(inboxBlueCss[0].body).includes('color:var(--primary,#2563eb)'), 'Inbox title must use semantic blue accent');

  const inProgPurpleCss = ruleWith('status:in_progress', r => r.selector.includes('.truncate'));
  assert.equal(inProgPurpleCss.length, 1, 'In Progress top-header title must declare its purple accent rule');
  assert.ok(declsOf(inProgPurpleCss[0].body).includes('color:#7c3aed'), 'In Progress title must use violet-purple accent');
});

test('Antigravity 2.43.1 Redux store supplies live summaries and blue-dot unread parity so unread rows are never folded', () => {
  const reduxState = {
    trajectorySummaries: {
      summaries: {
        'c-blue': {
          summary: '飞书SuperAgent常驻主线程',
          status: 1,
          notFullyIdle: false,
          lastModifiedTime: { seconds: 1798204106n, nanos: 0 },
          annotations: { lastUserViewTime: { seconds: 1798204000n, nanos: 0 } },
        },
        'c-read': {
          summary: '已看过的会话',
          status: 1,
          notFullyIdle: false,
          lastModifiedTime: { seconds: 1798204106n, nanos: 0 },
          annotations: { lastUserViewTime: { seconds: 1798204171n, nanos: 0 } },
        },
        'c-marked': {
          summary: '手动标未读',
          status: 1,
          notFullyIdle: false,
          lastModifiedTime: { seconds: 1798204106n, nanos: 0 },
          annotations: { markedAsUnread: true, lastUserViewTime: { seconds: 1798204200n, nanos: 0 } },
        },
      },
      pendingAnnotations: {
        'c-read': { markedAsUnread: true },
      },
    },
    conversation: {
      localLastViewedTimes: { 'c-blue': 1798204050.5 },
    },
    sidebarProjects: {
      projects: [{ id: 'p-ht', name: 'ht-workspace' }],
    },
  };
  const fakeFiber = {
    dependencies: { firstContext: { memoizedValue: { store: { getState: () => reduxState } }, next: null } },
    return: null,
  };
  const live = api.readLiveE3cState(fakeFiber);
  assert.equal(live.summaries.length, 3);
  assert.equal(live.projectsById.get('p-ht')?.name, 'ht-workspace');
  assert.equal(live.localLastViewedTimes['c-blue'], 1798204050.5);

  const blueRes = api.computeLiveUnread(reduxState.trajectorySummaries.summaries['c-blue'], {
    id: 'c-blue',
    localLastViewedSec: live.localLastViewedTimes['c-blue'],
  });
  assert.equal(blueRes.isUnread, true, 'modSec > max(annViewSec, localReduxViewSec) must be unread (blue dot)');

  const viewedLocally = api.computeLiveUnread(reduxState.trajectorySummaries.summaries['c-blue'], {
    id: 'c-blue',
    localLastViewedSec: 1798204110,
  });
  assert.equal(viewedLocally.isUnread, false, 'local Redux view timestamp newer than modSec clears unread');

  const pendingMarked = api.computeLiveUnread(reduxState.trajectorySummaries.summaries['c-read'], {
    id: 'c-read',
    pendingAnn: live.pendingAnnotations['c-read'],
  });
  assert.equal(pendingMarked.isUnread, true, 'optimistic pendingAnnotations.markedAsUnread must take effect immediately');

  const runningNotUnread = api.computeLiveUnread({
    ...reduxState.trajectorySummaries.summaries['c-blue'],
    notFullyIdle: true,
  }, { id: 'c-blue' });
  assert.equal(runningNotUnread.isUnread, false, 'notFullyIdle matches native $fd and never shows an idle blue dot');
});

test('pinned and active topics retain the latest, unread and active chats until selection moves', () => {
  const chats = [
    { id: 'run', statusGroup: 'in_progress', updatedAtMs: NOW - 20_000 },
    { id: 'blocked', statusGroup: 'blocked', updatedAtMs: NOW - 40_000 },
    { id: 'newest', updatedAtMs: NOW - 10_000 },
    { id: 'blue', isUnread: true, updatedAtMs: NOW - 30_000 },
    { id: 'pending', updatedAtMs: NOW - 50_000 },
    { id: 'settled', updatedAtMs: NOW - 70_000 },
    { id: 'old', updatedAtMs: NOW - 36 * HR },
  ].map(c => ({ title: c.id, projectKey: 'p1', statusGroup: 'idle', ...c }));
  const outMeta = new Map();
  const render = (pinned, activeChatId) => api.buildVirtualItemsForDims(chats, ['status', 'topic'], {
    inbox: { ...INBOX_PREFS, settled: { settled: { atMs: NOW - 5_000, updatedMs: NOW - 70_000 } } },
    nowMs: NOW,
    topicOverrides: Object.fromEntries(chats.map(c => [c.id, { key: 'TOPIC:super', label: 'Super' }])),
    pinnedTopics: pinned ? ['TOPIC:super'] : [],
    activeChatId,
    explicitTopicsOnly: true,
    outMetaById: outMeta,
    t: createI18n('zh-CN'),
  });
  const visible = items => items.filter(it => it.type === 'row').map(it => it.id).sort();
  const items = render(true);
  assert.deepEqual(visible(items), ['blocked', 'blue', 'newest', 'run']);
  assert.equal(items.find(it => it._agyTopicKey === 'TOPIC:super')._agyFoldLabel, '另 3 条 ▸');
  assert.equal(outMeta.get('pending')?.heldBucket, 'inbox');
  assert.equal(outMeta.get('settled')?.heldBucket, 'idle');

  chats.find(c => c.id === 'old').markedAsUnread = true;
  assert.deepEqual(visible(render(false)), ['blocked', 'blue', 'newest', 'old', 'run']);
  chats.find(c => c.id === 'blue').isUnread = false;
  assert.deepEqual(visible(render(false, 'blue')), ['blocked', 'blue', 'newest', 'old', 'run']);
  assert.deepEqual(visible(render(false, 'run')), ['blocked', 'newest', 'old', 'run']);

  // Hover controls seam: syncRowInboxControls derives effectiveBucket from heldBucket for topic_held rows
  const syncBody = fnBody('syncRowInboxControls');
  assert.ok(syncBody.includes('meta?.isTopicHeld ? meta.heldBucket : meta?.bucket'), 'topic_held rows must render settle/followUp hover buttons via heldBucket');
});

test('Codex fusion declutter gates expanded topic right-meta, adds collapsible ungrouped header on mix, and wires compactSingleLine', () => {
  const req = reqHeaderRender();
  assert.ok(req.includes('if (item.isCollapsed)'), 'expanded topic headers suppress redundant right-side 3/20 and total counters');
  assert.ok(fnBody('renderCustomHeaderElement').includes("item._agyKind === 'ungrouped-header'"), 'ungrouped subheader renders through its own dedicated branch');
  assert.ok(widgetSrc.includes('MENU_COMPACT_SINGLE_LINE_ID'), 'Display Options exposes the native single-line compact toggle');
  assert.ok(fnBody('syncInboxDisplayMenu').includes('[data-testid="customize-archived-only"], [data-testid="view-option-archived"]'), 'Display Options injection matches both Antigravity 2.43.1 customize-archived-only and legacy view-option-archived anchors');
  assert.ok(fnBody('uMcWrapper').includes("setting: 'off'"), 'compactSingleLine delegates cleanly to native subtitleContext off mode');

  // Mixed topics + standalone in both In Progress and Inbox emit collapsible ungrouped headers
  const mixed = [
    { id: 'r-t', title: '运行话题', statusGroup: 'in_progress', isUnread: false, updatedAtMs: NOW - 10_000, projectKey: 'p1' },
    { id: 'r-s', title: '运行独立', statusGroup: 'in_progress', isUnread: false, updatedAtMs: NOW - 20_000, projectKey: 'p1' },
    { id: 'i-t', title: '收件箱话题', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 30_000, projectKey: 'p1' },
    { id: 'i-s', title: '收件箱独立', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 40_000, projectKey: 'p1' },
  ];
  const ov = {
    'r-t': { key: 'TOPIC:backend', label: '后端' },
    'i-t': { key: 'TOPIC:ov', label: 'PC 和 OV' },
  };
  const openItems = api.buildVirtualItemsForDims(mixed, ['status', 'topic'], {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: ov,
    explicitTopicsOnly: true,
    t: createI18n('zh-CN'),
  });
  assert.ok(openItems.some(it => it.id === 'header-agy-ungrouped:status:in_progress' && it._agyKind === 'ungrouped-header'));
  assert.ok(openItems.some(it => it.id === 'header-agy-ungrouped:inbox' && it._agyKind === 'ungrouped-header'));

  // Collapsing ungrouped hides standalone rows; resolveRevealPlan penetrates it
  const collapsedItems = api.buildVirtualItemsForDims(mixed, ['status', 'topic'], {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: ov,
    explicitTopicsOnly: true,
    collapsedKeys: ['col:inbox/ungrouped', 'col:status:in_progress/ungrouped'],
    t: createI18n('zh-CN'),
  });
  assert.equal(collapsedItems.some(it => it.cascadeId === 'i-s'), false);
  assert.equal(collapsedItems.some(it => it.cascadeId === 'r-s'), false);

  const reveal = api.resolveRevealPlan(mixed, ['status', 'topic'], 'i-s', {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: ov,
    explicitTopicsOnly: true,
    collapsedKeys: ['col:inbox/ungrouped'],
    t: createI18n('zh-CN'),
  });
  assert.equal(reveal.found, true);
  assert.deepEqual(reveal.toggleOps, [{ toggleKey: 'col:inbox/ungrouped', action: 'delete' }]);

  // Pure standalone inbox (no topics) emits no redundant ungrouped shell
  const soloInbox = api.buildVirtualItemsForDims([mixed[3]], ['status', 'topic'], {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: {},
    explicitTopicsOnly: true,
    t: createI18n('zh-CN'),
  });
  assert.equal(soloInbox.some(it => it._agyKind === 'ungrouped-header'), false);
});

test('topic-inner pin ranks above unread/idle below running, stays unfolded in smart-fold, and wires native/DOM menus', () => {
  const toggleTopicPinnedConversation = need('toggleTopicPinnedConversation');
  const removeTopicPinnedConversations = need('removeTopicPinnedConversations');
  assert.deepEqual(toggleTopicPinnedConversation([], 'c1'), { next: ['c1'], pinned: true, changed: true });
  assert.deepEqual(toggleTopicPinnedConversation(['c1'], 'c1'), { next: [], pinned: false, changed: true });
  assert.deepEqual(toggleTopicPinnedConversation(['c1'], 'c2'), { next: ['c2', 'c1'], pinned: true, changed: true });
  assert.deepEqual(toggleTopicPinnedConversation(['c1'], '  '), { next: ['c1'], pinned: false, changed: false });
  assert.deepEqual(removeTopicPinnedConversations(['c2', 'c1', 'c3'], ['c1']), { next: ['c2', 'c3'], changed: true });
  assert.deepEqual(removeTopicPinnedConversations(['c2'], ['c9']), { next: ['c2'], changed: false });

  // Inside a pinned idle topic (17-row scenario): running stays top, topic-pinned rows stay unfolded above unread & latest
  const convs = [
    { id: 'old-pin-2', title: '旧锚点2', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 48 * HR, projectKey: 'p1' },
    { id: 'old-pin-1', title: '旧锚点1', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 72 * HR, projectKey: 'p1' },
    { id: 'unread-1', title: '蓝点会话', statusGroup: 'idle', isUnread: true, updatedAtMs: NOW - 5 * HR, projectKey: 'p1' },
    { id: 'latest-1', title: '最近会话', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 1 * HR, projectKey: 'p1' },
    { id: 'hist-1', title: '已读历史1', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 20 * HR, projectKey: 'p1' },
    { id: 'hist-2', title: '已读历史2', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 30 * HR, projectKey: 'p1' },
  ];
  const ov = Object.fromEntries(convs.map(c => [c.id, { key: 'TOPIC:kefu', label: '客服' }]));
  const items = api.buildVirtualItemsForDims(convs, ['status', 'topic'], {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: ov,
    pinnedTopics: ['TOPIC:kefu'],
    topicPinnedIds: ['old-pin-1', 'old-pin-2'],
    explicitTopicsOnly: true,
    t: createI18n('zh-CN'),
  });
  const kefuRows = items.filter(it => it.type === 'row' && String(it.groupId).startsWith('agy-nested-d1:pinned-topics/req:TOPIC:kefu'));
  assert.deepEqual(
    kefuRows.map(it => it.cascadeId),
    ['old-pin-1', 'old-pin-2', 'unread-1', 'latest-1'],
    'topic-pinned rows stay at the top in pin order and are never folded behind smart-fold',
  );
  const kefuHdr = items.find(it => it.id === 'header-agy-req:pinned-topics/req:TOPIC:kefu');
  assert.equal(kefuHdr._agyFoldCount, 2, 'only hist-1 and hist-2 are folded');
  assert.equal(kefuHdr._agyFoldLabel, '另 2 条 ▸');

  // Running row still outranks topic-pinned rows
  const withRun = [
    ...convs,
    { id: 'run-1', title: '运行中', statusGroup: 'in_progress', isUnread: false, updatedAtMs: NOW - 2 * HR, projectKey: 'p1' },
  ];
  const ovRun = { ...ov, 'run-1': { key: 'TOPIC:kefu', label: '客服' } };
  const runItems = api.buildVirtualItemsForDims(withRun, ['status', 'topic'], {
    inbox: INBOX_PREFS,
    nowMs: NOW,
    topicOverrides: ovRun,
    pinnedTopics: ['TOPIC:kefu'],
    topicPinnedIds: ['old-pin-1'],
    explicitTopicsOnly: true,
    t: createI18n('zh-CN'),
  });
  const runRows = runItems.filter(it => it.type === 'row' && String(it.groupId).startsWith('agy-nested-d1:pinned-topics/req:TOPIC:kefu'));
  assert.equal(runRows[0].cascadeId, 'run-1', 'running row stays above topic-pinned rows');
  assert.equal(runRows[1].cascadeId, 'old-pin-1', 'topic-pinned row sits right below running row');

  // Compact Inbox preview carries pinned: true when any member is topic-pinned
  const inboxPreview = api.buildVirtualItemsForDims(
    [
      { id: 'in-pin', title: '话题内置顶收件箱', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 4 * HR, projectKey: 'p1' },
      { id: 'in-new', title: '话题最新收件箱', statusGroup: 'idle', isUnread: false, updatedAtMs: NOW - 1 * HR, projectKey: 'p1' },
    ],
    ['status', 'topic'],
    {
      inbox: { ...INBOX_PREFS, compactSingleLine: true, followUp: { 'in-new': NOW } },
      nowMs: NOW,
      topicOverrides: {
        'in-pin': { key: 'TOPIC:alpha', label: 'Alpha' },
        'in-new': { key: 'TOPIC:alpha', label: 'Alpha' },
      },
      topicPinnedIds: ['in-pin'],
      explicitTopicsOnly: true,
      t: createI18n('zh-CN'),
    },
  );
  const previewRow = inboxPreview.find(it => it.type === 'row' && it._agyPreview);
  assert.ok(previewRow && previewRow._agyPreview.pinned === true, 'compact inbox preview exposes pinned indicator');
  assert.equal(previewRow._agyPreview.followUp, true, 'a bookmark on the latest chat can coexist with a pin on another member');

  // Menu spec and native injection flip between Pin in topic / Unpin from topic and hide on standalone
  const zh = createI18n('zh-CN');
  const pinSpec = api.buildTopicMenuItems({ topics: [], inTopic: true, isPinnedInTopic: false });
  assert.equal(pinSpec.showPinInTopic, true);
  assert.equal(pinSpec.isPinnedInTopic, false);
  const unpinSpec = api.buildTopicMenuItems({ topics: [], inTopic: true, isPinnedInTopic: true });
  assert.equal(unpinSpec.isPinnedInTopic, true);
  assert.equal(api.buildTopicMenuItems({ topics: [], inTopic: false }).showPinInTopic, false);

  const handlers = new Map();
  let toggledId = null;
  const nativeMenu = api.injectTopicActions([{ id: 'mark-read', label: 'Mark Read' }], {
    convId: 'old-pin-1',
    spec: unpinSpec,
    labels: zh,
    topics: [],
    handlers,
    onTogglePinInTopic: id => { toggledId = id; },
  });
  const pinItem = nativeMenu.find(x => x.id === api.NATIVE_CTX_PIN_IN_TOPIC_ID);
  assert.ok(pinItem && pinItem.label === zh.ctxUnpinInTopic);
  handlers.get(api.NATIVE_CTX_PIN_IN_TOPIC_ID)();
  assert.equal(toggledId, 'old-pin-1');
});
