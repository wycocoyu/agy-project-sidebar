import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const WIDGET = '../compat/sidebar-widget.cjs';
const api = require(WIDGET)({ __unitTestOnly: true });

const {
  buildVirtualItemsForDims,
  buildInboxSectionItems,
  partitionInboxBuckets,
  assignRequirements,
  buildReqClusters,
  buildTopicMenuItems,
  PENDING_TOPIC_KEY,
  TOPIC_MENU_LIMIT,
  resolveTopicSlug,
  findConversationMenuItems,
  injectTopicActions,
  serializeNativeMenu,
  normalizeNativeAccelerator,
  shouldIgnoreTopicNamingBlur,
  TOPIC_NAMING_BLUR_GRACE_MS,
  NATIVE_MENU_MAX_TOPICS,
} = api;

const HR = 3600_000;
const T0 = 1_700_000_000_000;
const NOW = T0 + 10 * HR;

const INBOX_PREFS = {
  enabled: true,
  enabledAtMs: T0,
  autoRetireHours: 24,
  settled: {},
  followUp: { 'i-follow': T0 - 96 * HR },
  snoozed: {},
};

// i-unread is held inside the running ALPHA group, so Inbox keeps exactly the follow-up row and the
// read row, one of which carries a topic and one of which does not.
const CONVS = [
  { id: 'c-run', title: '1220 | 功能 | ALPHA work', statusGroup: 'in_progress', isUnread: false, updatedAtMs: NOW - 1000, projectKey: 'p1' },
  { id: 'i-unread', title: '1220 | 功能 | ALPHA unread', statusGroup: 'idle', isUnread: true, updatedAtMs: NOW - 2 * HR, projectKey: 'p1' },
  { id: 'i-read', title: '1219 | 优化 | BETA read recent', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 + 5 * HR, projectKey: 'p1' },
  { id: 'i-follow', title: 'plain follow row', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 - 96 * HR, projectKey: 'p1' },
  { id: 'h-old', title: '1201 | 文档 | GAMMA history', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 - 2 * HR, projectKey: 'p1' },
  { id: 'h-old2', title: 'another plain old row', statusGroup: 'idle', isUnread: false, updatedAtMs: T0 - 3 * HR, projectKey: 'p2' },
];

const TOPIC_OVERRIDES = {
  'c-run': { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  'i-unread': { key: 'TOPIC:ALPHA', label: 'ALPHA' },
  'i-read': { key: 'TOPIC:BETA', label: 'BETA' },
  'h-old': { key: 'TOPIC:GAMMA', label: 'GAMMA' },
};

const layout = (dims, overrides, collapsedKeys = []) => buildVirtualItemsForDims(CONVS, dims, {
  inbox: INBOX_PREFS,
  nowMs: NOW,
  topicOverrides: overrides,
  explicitTopicsOnly: true,
  collapsedKeys,
  groupIdleAtMs: {},
});

const project = items => items.map(it => JSON.stringify(Object.fromEntries(Object.keys(it).sort().map(k => [k, it[k]]))));

// Captured from compat/sidebar-widget.cjs at HEAD 234885c, i.e. before the native-menu and Inbox
// grouping work started. Every layout without the Topic dimension has to stay byte-identical to this,
// otherwise the Side Panel and the other consumers of buildVirtualItemsForDims change shape for free.
// pureTopic is the one case that is allowed to move: the hairline tree rail selects a nested child's
// position out of its groupId, so the two ALPHA rows now end in ::pos=first / ::pos=last by design.
const INBOX_FLAT_GOLDEN = {
  statusNoOv: [
    '{"_agyDepth":0,"_agyIconName":"schedule","_agyKind":"top-header","_agyToggleKey":"col:status:in_progress","_agyUnread":0,"_agyUnreadIds":[],"count":1,"id":"header-status-in-progress","isCollapsed":false,"label":"In Progress","type":"header"}',
    '{"cascadeId":"c-run","groupId":"status-in-progress","id":"c-run","isIndented":true,"type":"row"}',
    '{"_agyDepth":0,"_agyIconName":"inbox","_agyInboxKind":"inbox","_agyKind":"top-header","_agySettleableIds":["i-unread","i-read"],"_agyToggleKey":"col:inbox","_agyUnread":1,"_agyUnreadIds":["i-unread"],"count":3,"id":"header-inbox","isCollapsed":false,"label":"Inbox","type":"header"}',
    '{"cascadeId":"i-unread","groupId":"inbox","id":"i-unread","isIndented":true,"type":"row"}',
    '{"cascadeId":"i-follow","groupId":"inbox","id":"i-follow","isIndented":true,"type":"row"}',
    '{"cascadeId":"i-read","groupId":"inbox","id":"i-read","isIndented":true,"type":"row"}',
    '{"_agyDepth":0,"_agyIconName":"check_circle","_agyKind":"top-header","_agyToggleKey":"col:status:idle","_agyUnread":0,"_agyUnreadIds":[],"count":2,"id":"header-status-idle","isCollapsed":false,"label":"Idle","type":"header"}',
    '{"cascadeId":"h-old","groupId":"status-idle","id":"h-old","isIndented":true,"type":"row"}',
    '{"cascadeId":"h-old2","groupId":"status-idle","id":"h-old2","isIndented":true,"type":"row"}',
  ],
  statusWithOv: [
    '{"_agyDepth":0,"_agyIconName":"schedule","_agyKind":"top-header","_agyToggleKey":"col:status:in_progress","_agyUnread":0,"_agyUnreadIds":[],"count":1,"id":"header-status-in-progress","isCollapsed":false,"label":"In Progress","type":"header"}',
    '{"cascadeId":"c-run","groupId":"status-in-progress","id":"c-run","isIndented":true,"type":"row"}',
    '{"_agyDepth":0,"_agyIconName":"inbox","_agyInboxKind":"inbox","_agyKind":"top-header","_agySettleableIds":["i-unread","i-read"],"_agyToggleKey":"col:inbox","_agyUnread":1,"_agyUnreadIds":["i-unread"],"count":3,"id":"header-inbox","isCollapsed":false,"label":"Inbox","type":"header"}',
    '{"cascadeId":"i-unread","groupId":"inbox","id":"i-unread","isIndented":true,"type":"row"}',
    '{"cascadeId":"i-follow","groupId":"inbox","id":"i-follow","isIndented":true,"type":"row"}',
    '{"cascadeId":"i-read","groupId":"inbox","id":"i-read","isIndented":true,"type":"row"}',
    '{"_agyDepth":0,"_agyIconName":"check_circle","_agyKind":"top-header","_agyToggleKey":"col:status:idle","_agyUnread":0,"_agyUnreadIds":[],"count":2,"id":"header-status-idle","isCollapsed":false,"label":"Idle","type":"header"}',
    '{"cascadeId":"h-old","groupId":"status-idle","id":"h-old","isIndented":true,"type":"row"}',
    '{"cascadeId":"h-old2","groupId":"status-idle","id":"h-old2","isIndented":true,"type":"row"}',
  ],
  statusCollapsed: [
    '{"_agyDepth":0,"_agyIconName":"schedule","_agyKind":"top-header","_agyToggleKey":"col:status:in_progress","_agyUnread":0,"_agyUnreadIds":[],"count":1,"id":"header-status-in-progress","isCollapsed":false,"label":"In Progress","type":"header"}',
    '{"cascadeId":"c-run","groupId":"status-in-progress","id":"c-run","isIndented":true,"type":"row"}',
    '{"_agyDepth":0,"_agyIconName":"inbox","_agyInboxKind":"inbox","_agyKind":"top-header","_agySettleableIds":["i-unread","i-read"],"_agyToggleKey":"col:inbox","_agyUnread":1,"_agyUnreadIds":["i-unread"],"count":3,"id":"header-inbox","isCollapsed":true,"label":"Inbox","type":"header"}',
    '{"_agyDepth":0,"_agyIconName":"check_circle","_agyKind":"top-header","_agyToggleKey":"col:status:idle","_agyUnread":0,"_agyUnreadIds":[],"count":2,"id":"header-status-idle","isCollapsed":false,"label":"Idle","type":"header"}',
    '{"cascadeId":"h-old","groupId":"status-idle","id":"h-old","isIndented":true,"type":"row"}',
    '{"cascadeId":"h-old2","groupId":"status-idle","id":"h-old2","isIndented":true,"type":"row"}',
  ],
  pureTopic: [
    '{"_agyBlocked":0,"_agyDepth":0,"_agyHeldDone":1,"_agyKind":"req-header","_agyLatestMs":1700035999000,"_agyRunning":1,"_agyToggleKey":"col:req:TOPIC:alpha","_agyTopicKey":"TOPIC:alpha","_agyTotal":2,"_agyUnread":1,"_agyUnreadIds":["i-unread"],"count":2,"id":"header-agy-req:req:TOPIC:alpha","isCollapsed":false,"label":"ALPHA","type":"header"}',
    '{"cascadeId":"c-run","groupId":"agy-nested-d1:req:TOPIC:alpha::pos=first","id":"c-run","isIndented":true,"type":"row"}',
    '{"cascadeId":"i-unread","groupId":"agy-nested-d1:req:TOPIC:alpha::pos=last","id":"i-unread","isIndented":true,"type":"row"}',
    '{"_agyBlocked":0,"_agyDepth":0,"_agyHeldDone":0,"_agyKind":"req-header","_agyLatestMs":1700018000000,"_agyRunning":0,"_agyToggleKey":"exp:req:TOPIC:beta","_agyTopicKey":"TOPIC:beta","_agyTotal":1,"_agyUnread":0,"_agyUnreadIds":[],"count":1,"id":"header-agy-req:req:TOPIC:beta","isCollapsed":true,"label":"BETA","type":"header"}',
    '{"_agyBlocked":0,"_agyDepth":0,"_agyHeldDone":0,"_agyKind":"req-header","_agyLatestMs":1699992800000,"_agyRunning":0,"_agyToggleKey":"exp:req:TOPIC:gamma","_agyTopicKey":"TOPIC:gamma","_agyTotal":1,"_agyUnread":0,"_agyUnreadIds":[],"count":1,"id":"header-agy-req:req:TOPIC:gamma","isCollapsed":true,"label":"GAMMA","type":"header"}',
    '{"_agyDepth":0,"_agyIconName":"folder","_agyKind":"top-header","_agyRunning":0,"_agyToggleKey":"exp:req:INBOX","_agyUnread":0,"_agyUnreadIds":[],"count":2,"id":"header-agy:req:INBOX","isCollapsed":true,"label":"Standalone","type":"header"}',
  ],
};

test('Inbox keeps its pre-change flat layout for every layout without the Topic dimension', () => {
  const cases = {
    statusNoOv: layout(['status'], {}),
    statusWithOv: layout(['status'], TOPIC_OVERRIDES),
    statusCollapsed: layout(['status'], TOPIC_OVERRIDES, ['col:inbox']),
    pureTopic: layout(['topic'], TOPIC_OVERRIDES),
  };
  for (const [name, items] of Object.entries(cases)) {
    assert.deepEqual(project(items), INBOX_FLAT_GOLDEN[name], `${name} drifted away from the HEAD 234885c layout`);
  }
});

test('buildInboxSectionItems groups only when asked, and the default is the flat shape', () => {
  const scoped = assignRequirements(CONVS, { topicOverrides: TOPIC_OVERRIDES, explicitTopicsOnly: true });
  // mirror the stickiness context buildVirtualItemsForDims feeds the partitioner, so a finished member
  // of a still-running topic group is not counted as an inbox entry here either
  const groupCtxById = new Map();
  for (const cluster of buildReqClusters(scoped, 'last_updated').clusters) {
    if (cluster.highestStatus === 'idle') continue;
    for (const id of cluster.heldDoneIds) groupCtxById.set(id, { heldDone: true });
  }
  const { inboxEntries } = partitionInboxBuckets(scoped, INBOX_PREFS, NOW, groupCtxById);
  assert.deepEqual(inboxEntries.map(e => e.conv.id), ['i-follow', 'i-read']);
  const opts = { t: { inboxTitle: 'Inbox', showMore: 'Show more' }, collapsedSet: new Set(), expandedReadIdleGroups: new Set(), expandedLimits: {} };

  const flat = buildInboxSectionItems(inboxEntries, opts);
  const explicitFlat = buildInboxSectionItems(inboxEntries, { ...opts, groupInboxByTopic: false });
  assert.deepEqual(project(explicitFlat), project(flat), 'groupInboxByTopic:false must equal the default');
  assert.deepEqual(
    project(flat),
    [
      '{"_agyDepth":0,"_agyIconName":"inbox","_agyInboxKind":"inbox","_agyKind":"top-header","_agySettleableIds":["i-read"],"_agyToggleKey":"col:inbox","_agyUnread":0,"_agyUnreadIds":[],"count":2,"id":"header-inbox","isCollapsed":false,"label":"Inbox","type":"header"}',
      '{"cascadeId":"i-follow","groupId":"inbox","id":"i-follow","isIndented":true,"type":"row"}',
      '{"cascadeId":"i-read","groupId":"inbox","id":"i-read","isIndented":true,"type":"row"}',
    ],
  );

  const nested = buildInboxSectionItems(inboxEntries, { ...opts, groupInboxByTopic: true });
  assert.deepEqual(project(nested.slice(0, 1)), project(flat.slice(0, 1)), 'the Inbox header itself must not change');
  assert.deepEqual(
    project(nested),
    [
      '{"_agyDepth":0,"_agyIconName":"inbox","_agyInboxKind":"inbox","_agyKind":"top-header","_agySettleableIds":["i-read"],"_agyToggleKey":"col:inbox","_agyUnread":0,"_agyUnreadIds":[],"count":2,"id":"header-inbox","isCollapsed":false,"label":"Inbox","type":"header"}',
      '{"cascadeId":"i-follow","groupId":"inbox","id":"i-follow","isIndented":true,"type":"row"}',
      '{"_agyBlocked":0,"_agyDepth":1,"_agyHeldDone":0,"_agyKind":"req-header","_agyLatestMs":1700018000000,"_agyRunning":0,"_agyToggleKey":"col:inbox/req:TOPIC:beta","_agyTopicKey":"TOPIC:beta","_agyTotal":1,"_agyUnread":0,"_agyUnreadIds":[],"count":1,"id":"header-agy-req:inbox/req:TOPIC:beta","isCollapsed":false,"label":"BETA","type":"header"}',
      '{"cascadeId":"i-read","groupId":"agy-nested-d1:inbox/req:TOPIC:beta::pos=only","id":"i-read","isIndented":true,"type":"row"}',
    ],
  );
});

test('Inbox topic groups nest one level, keep standalone rows flat, and never cross buckets', () => {
  const items = layout(['status', 'topic'], TOPIC_OVERRIDES);
  const inboxIdx = items.findIndex(x => x.id === 'header-inbox');
  const idleIdx = items.findIndex(x => x.id === 'header-status-idle');
  assert.ok(inboxIdx > 0 && idleIdx > inboxIdx);
  const inboxBlock = items.slice(inboxIdx, idleIdx);

  assert.equal(inboxBlock.find(x => x.id === 'header-inbox').count, 2);
  assert.deepEqual(inboxBlock.find(x => x.id === 'header-inbox')._agySettleableIds, ['i-read']);

  const followRow = inboxBlock.find(x => x.cascadeId === 'i-follow');
  assert.equal(followRow.groupId, 'inbox', 'a topic-less inbox row must stay flat with no extra wrapper');
  assert.equal(followRow.isIndented, true);
  assert.equal(inboxBlock.some(x => x.type === 'header' && x.label === 'Standalone'), false);

  const beta = inboxBlock.find(x => x.id === 'header-agy-req:inbox/req:TOPIC:beta');
  assert.equal(beta._agyKind, 'req-header');
  assert.equal(beta._agyDepth, 1, 'an inbox topic header has to sit one level below the Inbox header');
  assert.equal(beta._agyTopicKey, 'TOPIC:beta');
  assert.equal(beta._agyToggleKey, 'col:inbox/req:TOPIC:beta');
  assert.equal(beta.isCollapsed, false, 'an unsettled inbox topic stays expanded until settled');
  assert.equal(beta.count, 1);

  const readRow = inboxBlock.find(x => x.cascadeId === 'i-read');
  assert.equal(readRow.groupId, 'agy-nested-d1:inbox/req:TOPIC:beta::pos=only');

  // the legacy alias behaves like Topic, so the same nesting has to appear for ['status','requirement']
  assert.deepEqual(
    project(layout(['status', 'requirement'], TOPIC_OVERRIDES)),
    project(layout(['status', 'topic'], TOPIC_OVERRIDES)),
  );

  // topics outside Inbox keep their own buckets: no inbox row may join a status topic group and vice versa
  assert.equal(items.some(x => x.cascadeId === 'i-read' && x.groupId === 'inbox'), false);
  const rowIds = items.filter(x => x.type === 'row').map(x => x.cascadeId);
  assert.equal(new Set(rowIds).size, rowIds.length, `a conversation must appear exactly once: ${rowIds.join(',')}`);
});

test('An explicit inbox topic group still collapses, and the pending group refuses to', () => {
  const collapsed = layout(['status', 'topic'], TOPIC_OVERRIDES, ['col:inbox/req:TOPIC:beta']);
  const beta = collapsed.find(x => x.id === 'header-agy-req:inbox/req:TOPIC:beta');
  assert.equal(beta.isCollapsed, true, 'a user-collapsed inbox topic must stay collapsed');
  assert.equal(collapsed.some(x => x.cascadeId === 'i-read'), false, 'a collapsed group must not emit member rows');

  const pendingOverrides = { ...TOPIC_OVERRIDES, 'i-read': { key: PENDING_TOPIC_KEY, label: '…' } };
  const pendingKey = `col:inbox/req:${PENDING_TOPIC_KEY}`;
  for (const collapsedKeys of [[], [pendingKey]]) {
    const items = layout(['status', 'topic'], pendingOverrides, collapsedKeys);
    const ghosts = items.filter(x => x._agyKind === 'req-header' && x._agyTopicKey === PENDING_TOPIC_KEY);
    assert.equal(ghosts.length, 1, `the pending header must appear exactly once for ${JSON.stringify(collapsedKeys)}`);
    assert.equal(ghosts[0].id, `header-agy-req:inbox/req:${PENDING_TOPIC_KEY}`);
    assert.equal(ghosts[0].label, '…');
    assert.equal(ghosts[0]._agyDepth, 1);
    assert.equal(ghosts[0].isCollapsed, false, 'the pending topic header must stay expanded while naming');
    const member = items.find(x => x.cascadeId === 'i-read');
    assert.equal(member.groupId, `agy-nested-d1:inbox/req:${PENDING_TOPIC_KEY}::pos=only`, 'the named conversation must stay under the pending header');
  }

  // collapsing the whole Inbox still hides the pending group: the section, not the group, is closed
  const inboxShut = layout(['status', 'topic'], pendingOverrides, ['col:inbox']);
  assert.equal(inboxShut.find(x => x.id === 'header-inbox').isCollapsed, true);
  assert.equal(inboxShut.some(x => x._agyTopicKey === PENDING_TOPIC_KEY), false);
  assert.equal(inboxShut.filter(x => String(x.id).startsWith('header-agy-req:inbox/')).length, 0, 'a collapsed Inbox emits no topic group headers');
  assert.equal(inboxShut.filter(x => x.type === 'row' && ['i-read', 'i-follow'].includes(x.cascadeId)).length, 0, 'a collapsed Inbox emits no member rows');

  const betaShut = layout(['status', 'topic'], TOPIC_OVERRIDES, ['col:inbox']);
  assert.equal(betaShut.filter(x => String(x.id).startsWith('header-agy-req:inbox/')).length, 0);
  assert.equal(betaShut.find(x => x.id === 'header-inbox').count, 2, 'collapsing the section must not change what Inbox counts');
});

// =========================================================================
// The native row menu: pull the Host items out of the React fiber, inject the
// topic actions, serialise the payload for the main process, and hand the click
// back to the right closure.
// =========================================================================

const hostItem = (id, over = {}) => ({ id, label: `host ${id}`, type: 'item', onClick: () => `clicked:${id}`, ...over });

const hasFunction = value => {
  if (typeof value === 'function') return true;
  if (Array.isArray(value)) return value.some(hasFunction);
  if (value && typeof value === 'object') return Object.values(value).some(hasFunction);
  return false;
};

test('findConversationMenuItems hands back the live items array of the conversation menu fiber', () => {
  const items = [hostItem('rename'), hostItem('pin'), hostItem('delete')];

  // array-valued prop, found on the first hop and returned by reference so the Host closures survive
  const node = { __reactFiber$a: { memoizedProps: { items }, return: null } };
  assert.equal(findConversationMenuItems(node), items);

  // function-valued prop is invoked, not inspected
  let calls = 0;
  const fnNode = { __reactFiber$a: { memoizedProps: { items: () => { calls += 1; return items } }, return: null } };
  assert.equal(findConversationMenuItems(fnNode), items);
  assert.equal(calls, 1, 'a function items prop must be called to be read');

  // the testId spelling of the rename anchor counts too
  const testIdMenu = [{ id: 'copy', testId: 'conversation-rename-menu-item' }];
  assert.equal(findConversationMenuItems({ __reactFiber$a: { memoizedProps: { items: testIdMenu }, return: null } }), testIdMenu);
  const lowerTestIdMenu = [{ id: 'share', testid: 'conversation-rename-menu-item' }];
  assert.equal(findConversationMenuItems({ __reactFiber$a: { memoizedProps: { items: lowerTestIdMenu }, return: null } }), lowerTestIdMenu);

  // walking upward: the nearest ancestor that owns a conversation menu wins
  const parent = { memoizedProps: { items }, return: null };
  const child = { memoizedProps: { items: [{ id: 'open-in-editor' }] }, return: parent };
  const deep = { memoizedProps: {}, return: child };
  assert.equal(findConversationMenuItems({ __reactFiber$a: deep }), items, 'the walk must skip menus that are not the conversation menu');

  // opts.isAnchor lets a caller widen the anchor set
  assert.equal(findConversationMenuItems({ __reactFiber$a: child }, { isAnchor: it => it?.id === 'open-in-editor' }), child.memoizedProps.items);
});

test('findConversationMenuItems returns null instead of guessing at a menu it cannot identify', () => {
  // an unrelated context menu (no conversation anchor id) must never be taken over
  const foreign = [{ id: 'copy' }, { id: 'open-in-new-window' }, { type: 'separator' }];
  assert.equal(findConversationMenuItems({ __reactFiber$a: { memoizedProps: { items: foreign }, return: null } }), null);

  // no fiber at all, and a fiber whose items are neither array nor callable
  assert.equal(findConversationMenuItems({}), null);
  assert.equal(findConversationMenuItems(null), null);
  assert.equal(findConversationMenuItems({ __reactFiber$a: { memoizedProps: { items: 'rename' }, return: null } }), null);
  assert.equal(findConversationMenuItems({ __reactFiber$a: { memoizedProps: {}, return: null } }), null);

  // a throwing items() is treated as missing and the walk continues upward
  const parent = { memoizedProps: { items: [hostItem('mark-read')] }, return: null };
  const child = { memoizedProps: { items: () => { throw new Error('menu not ready') } }, return: parent };
  assert.equal(findConversationMenuItems({ __reactFiber$a: child }).length, 1);

  // a cyclic return chain must terminate
  const a = { memoizedProps: { items: [{ id: 'copy' }] } };
  const b = { memoizedProps: { items: [{ id: 'paste' }] }, return: a };
  a.return = b;
  assert.equal(findConversationMenuItems({ __reactFiber$a: a }), null);

  // depth cap: eight hops by default, and the legacy __reactFiber handle is accepted
  let fiber = { memoizedProps: { items: [hostItem('rename')] }, return: null };
  const anchor = fiber;
  for (let i = 0; i < 8; i += 1) fiber = { memoizedProps: {}, return: fiber };
  const node = { __reactFiber$a: fiber };
  assert.equal(findConversationMenuItems(node), null, 'the default walk must stop after eight hops');
  assert.equal(findConversationMenuItems(node, { maxHops: 12 }), anchor.memoizedProps.items);

  // the legacy __reactFiber handle works as well as the generated __reactFiber$ suffix
  const legacy = { __reactFiber: { memoizedProps: { items: [hostItem('archive')] }, return: null } };
  assert.equal(findConversationMenuItems(legacy).length, 1);
});

test('injectTopicActions filters the Host items it cannot show and inserts the topic actions after mark-read', () => {
  const input = {
    convId: 'c-1',
    labels: { ctxNewTopic: 'New Topic', ctxMoveToTopic: 'Move to Topic', ctxRemoveFromTopic: 'Remove from Topic' },
    topics: [{ key: 'TOPIC:ALPHA', label: 'ALPHA', slug: 'alpha' }],
    spec: { showNewTopic: true, showMoveSubmenu: true, showRemove: true, showMore: false },
  };
  const raw = [
    hostItem('rename'),
    { type: 'separator' },
    { type: 'separator' },
    hostItem('mark-read'),
    hostItem('hidden-one', { hidden: true }),
    hostItem('invisible-one', { visible: false }),
    null,
    hostItem('delete'),
    { type: 'separator' },
  ];
  const handlers = new Map();
  const frozen = JSON.stringify(raw.map(x => (x ? Object.keys(x).sort().join(',') : 'null')));
  const out = injectTopicActions(raw, { ...input, handlers });

  assert.equal(JSON.stringify(raw.map(x => (x ? Object.keys(x).sort().join(',') : 'null'))), frozen, 'the Host array must never be mutated in place');
  // wave 4: 移出本话题 left the submenu and became a top-level action, so it lands immediately after
  // 移动到话题 and owns no separator of its own. The Host rule count is the thing that must not move.
  assert.deepEqual(out.map(x => x.id ?? x.type), ['rename', 'separator', 'mark-read', 'agy-ctx-new-topic', 'agy-ctx-move-topic', 'agy-ctx-remove-topic', 'delete']);
  assert.equal(out.filter(x => x?.type === 'separator').length, 1, 'the doubled separator collapses to one and the trailing one is dropped');

  const moved = out.find(x => x.id === 'agy-ctx-move-topic');
  assert.equal(moved.type, 'submenu');
  assert.deepEqual(moved.items.map(x => x.id ?? x.type), ['agy-ctx-move-topic:alpha']);
  assert.equal(moved.items[0].label, 'ALPHA');

  // #139-1: promoting the row must not leave the old copy behind, and #145 fixes its slot
  const flat = out.flatMap(x => [x.id ?? x.type, ...(x.items ?? []).map(y => y.id ?? y.type)]);
  assert.equal(flat.filter(id => id === 'agy-ctx-remove-topic').length, 1, 'the menu carries exactly one remove node');
  assert.equal(out.findIndex(x => x.id === 'agy-ctx-remove-topic'), out.findIndex(x => x.id === 'agy-ctx-move-topic') + 1);
  assert.equal(moved.items.some(x => x?.type === 'separator'), false, 'the submenu is topics only');

  // every click handler lives in the Map, keyed by the id the main process will echo back
  assert.deepEqual([...handlers.keys()].sort(), ['agy-ctx-move-topic:alpha', 'agy-ctx-new-topic', 'agy-ctx-remove-topic']);
});

test('injectTopicActions covers the three switch combinations and the fallback insertion points', () => {
  const labels = { ctxNewTopic: 'New Topic', ctxMoveToTopic: 'Move to Topic', ctxRemoveFromTopic: 'Remove from Topic' };
  const topics = [{ key: 'TOPIC:ALPHA', label: 'ALPHA', slug: 'alpha' }, { key: 'TOPIC:BETA', label: 'BETA', slug: 'beta' }];
  const base = { convId: 'c-1', labels, topics };

  const both = injectTopicActions([hostItem('rename'), hostItem('mark-read')], {
    ...base, spec: { showNewTopic: true, showMoveSubmenu: true, showRemove: true },
  });
  assert.deepEqual(both.map(x => x.id ?? x.type), ['rename', 'mark-read', 'agy-ctx-new-topic', 'agy-ctx-move-topic', 'agy-ctx-remove-topic']);
  assert.deepEqual(both[3].items.map(x => x.id ?? x.type), ['agy-ctx-move-topic:alpha', 'agy-ctx-move-topic:beta']);

  const noRemove = injectTopicActions([hostItem('rename'), hostItem('mark-read')], {
    ...base, spec: { showNewTopic: true, showMoveSubmenu: true, showRemove: false },
  });
  assert.deepEqual(noRemove[3].items.map(x => x.id ?? x.type), ['agy-ctx-move-topic:alpha', 'agy-ctx-move-topic:beta']);

  const onlyNew = injectTopicActions([hostItem('rename'), hostItem('mark-read')], {
    ...base, spec: { showNewTopic: true, showMoveSubmenu: false, showRemove: true },
  });
  // 移出本话题 is independent of the move submenu: with nothing to move into, it must still be offered
  assert.deepEqual(onlyNew.map(x => x.id ?? x.type), ['rename', 'mark-read', 'agy-ctx-new-topic', 'agy-ctx-remove-topic']);

  const onlyMove = injectTopicActions([hostItem('rename'), hostItem('mark-read')], {
    ...base, spec: { showNewTopic: false, showMoveSubmenu: true, showRemove: false },
  });
  assert.deepEqual(onlyMove.map(x => x.id ?? x.type), ['rename', 'mark-read', 'agy-ctx-move-topic']);

  const none = injectTopicActions([hostItem('rename'), { type: 'separator' }, hostItem('mark-read')], {
    ...base, spec: { showNewTopic: false, showMoveSubmenu: false, showRemove: false },
  });
  assert.deepEqual(none.map(x => x.id ?? x.type), ['rename', 'separator', 'mark-read'], 'a spec that asks for nothing must leave the cleaned Host menu untouched');

  // no spec means clean-up only, which is what a non-topic conversation gets
  const unspecced = injectTopicActions([hostItem('rename'), { type: 'separator' }, { type: 'divider' }, hostItem('delete'), { type: 'separator' }], { ...base, spec: null });
  assert.deepEqual(unspecced.map(x => x.id ?? x.type), ['rename', 'separator', 'delete']);

  // insertion fallbacks: before copy, then before the first separator, then the tail
  const withCopy = injectTopicActions([hostItem('copy'), hostItem('delete')], {
    ...base, spec: { showNewTopic: true, showMoveSubmenu: false, showRemove: false },
  });
  assert.deepEqual(withCopy.map(x => x.id ?? x.type), ['agy-ctx-new-topic', 'copy', 'delete']);

  const withSeparator = injectTopicActions([hostItem('rename'), { type: 'separator' }, hostItem('delete')], {
    ...base, spec: { showNewTopic: true, showMoveSubmenu: false, showRemove: false },
  });
  assert.deepEqual(withSeparator.map(x => x.id ?? x.type), ['rename', 'agy-ctx-new-topic', 'separator', 'delete']);

  const tail = injectTopicActions([hostItem('rename'), hostItem('pin')], {
    ...base, spec: { showNewTopic: true, showMoveSubmenu: false, showRemove: false },
  });
  assert.deepEqual(tail.map(x => x.id ?? x.type), ['rename', 'pin', 'agy-ctx-new-topic']);

  assert.deepEqual(injectTopicActions(null, base), []);
});

test('the native topic submenu is capped and slugged exactly like the DOM menu', () => {
  const labels = { ctxNewTopic: 'New Topic', ctxMoveToTopic: 'Move to Topic', ctxRemoveFromTopic: 'Remove from Topic' };
  const topics = Array.from({ length: NATIVE_MENU_MAX_TOPICS + 10 }, (_, i) => ({ key: `TOPIC:T${i}`, label: `T${i}`, recencyMs: NOW - i * 1000 }));
  const built = buildTopicMenuItems({ topics, groupIdleAtMs: {}, limit: NATIVE_MENU_MAX_TOPICS, hasTopicOverride: true, alreadyUnassigned: false });
  assert.equal(built.showMore, true, 'the builder must report that the catalog did not fit');
  assert.equal(built.items.length, NATIVE_MENU_MAX_TOPICS);

  const injected = injectTopicActions([hostItem('mark-read')], { convId: 'c-1', labels, topics: built.items, spec: built });
  const submenu = injected.find(x => x.id === 'agy-ctx-move-topic').items;
  assert.equal(submenu.length, NATIVE_MENU_MAX_TOPICS, 'the cap counts topics only; the remove row no longer rides inside the submenu');
  assert.equal(injected.filter(x => x.id === 'agy-ctx-remove-topic').length, 1, 'a capped catalog must not cost the row its top-level 移出本话题');
  assert.equal(submenu.some(x => x.id === 'agy-ctx-more-topics' || /More/.test(String(x.label))), false, 'a native submenu must not grow a second-level More entry');

  // a topic without a precomputed slug falls back to resolveTopicSlug(key)
  const slugless = injectTopicActions([hostItem('mark-read')], {
    convId: 'c-1', labels,
    topics: [{ key: 'TOPIC:Fix Issue 24' }],
    spec: { showNewTopic: false, showMoveSubmenu: true, showRemove: false },
  });
  const child = slugless.find(x => x.id === 'agy-ctx-move-topic').items[0];
  assert.equal(child.label, 'TOPIC:Fix Issue 24', 'a catalog entry with no label falls back to the key');
  assert.match(child.id, /^agy-ctx-move-topic:[a-z0-9-]+$/);
});

test('serializeNativeMenu emits exactly the fields the main process reads and keeps every click target', () => {
  const handlers = new Map();
  const hostRename = hostItem('rename');
  const payload = serializeNativeMenu([
    hostRename,
    { type: 'separator' },
    { id: 'agy-ctx-new-topic', label: 'ignored', nativeLabel: 'New Topic', type: 'item', onClick: () => 'new' },
    { id: 'plain-label-row', label: 'Working directory', type: 'label' },
    { id: 'checked-row', label: 'Pin', type: 'checkbox', checked: true },
    { id: 'radio-row', label: 'Sort', type: 'radio', checked: false },
    null,
    { id: 'agy-ctx-move-topic', label: 'Move to Topic', type: 'submenu', items: [{ id: 'agy-ctx-move-topic:alpha', label: 'ALPHA', onClick: () => 'move' }] },
  ], handlers);

  // structured clone keeps keys whose value is undefined, so the payload shape is asserted with the
  // undefined fields written out rather than through JSON.stringify, which would swallow them
  assert.deepEqual(payload, [
    { id: 'rename', label: 'host rename', type: 'normal', checked: undefined, disabled: undefined },
    { id: undefined, label: undefined, type: 'separator', checked: undefined, disabled: undefined },
    { id: 'agy-ctx-new-topic', label: 'New Topic', type: 'normal', checked: undefined, disabled: undefined },
    { id: 'plain-label-row', label: 'Working directory', type: 'normal', checked: undefined, disabled: true },
    { id: 'checked-row', label: 'Pin', type: 'checkbox', checked: true, disabled: undefined },
    { id: 'radio-row', label: 'Sort', type: 'radio', checked: false, disabled: undefined },
    {
      id: 'agy-ctx-move-topic', label: 'Move to Topic', type: 'submenu', checked: undefined, disabled: undefined,
      submenu: [{ id: 'agy-ctx-move-topic:alpha', label: 'ALPHA', type: 'normal', checked: undefined, disabled: undefined }],
    },
  ]);
  assert.deepEqual(Object.keys(payload[1]), ['id', 'label', 'type', 'checked', 'disabled'], 'a separator still carries the five keys the main process reads');
  assert.equal(payload[2].label, 'New Topic', 'nativeLabel must win over the DOM label');
  assert.equal(payload[3].type, 'normal', 'type label is rejected by Electron buildFromTemplate');
  assert.equal(payload[3].disabled, true, 'a label row is serialised as a disabled item');
  assert.equal(payload[4].type, 'checkbox');
  assert.equal(payload[4].checked, true);
  assert.equal(payload[5].type, 'radio');
  assert.equal(hasFunction(payload), false, 'the payload crosses IPC, so no function may survive in it');

  // handlers are filled in place and cover the injected actions as well as the Host originals
  assert.deepEqual([...handlers.keys()].sort(), ['agy-ctx-move-topic:alpha', 'agy-ctx-new-topic', 'rename']);
  assert.equal(handlers.get('rename'), hostRename.onClick, 'the Host onClick must be kept verbatim, not wrapped');
  assert.equal(typeof handlers.get('rename'), 'function');
  assert.equal(handlers.get('rename')(), 'clicked:rename', 'the stored Host closure must still produce its own side effect');

  // an empty menu is the documented no-take-over signal for the main process
  assert.deepEqual(serializeNativeMenu([], handlers), []);
  assert.deepEqual(serializeNativeMenu(undefined, handlers), []);
});

test('normalizeNativeAccelerator translates the macOS glyph modifiers Electron cannot render', () => {
  assert.equal(normalizeNativeAccelerator('\u2303\u2325\u21e7\u2318R'), 'Control+Alt+Shift+CmdOrCtrl+R');
  assert.equal(normalizeNativeAccelerator('\u23ce'), 'Enter');
  assert.equal(normalizeNativeAccelerator('Shift+CmdOrCtrl+P'), 'Shift+CmdOrCtrl+P', 'an already-ascii accelerator passes through');
  assert.equal(normalizeNativeAccelerator(''), '');
  assert.equal(normalizeNativeAccelerator(undefined), '');
  assert.equal(normalizeNativeAccelerator(null), '');
  assert.equal(normalizeNativeAccelerator(42), '');

  const payload = serializeNativeMenu([
    { id: 'rename', label: 'Rename', accelerator: '\u2318R', onClick: () => 1 },
    { id: 'pin', label: 'Pin', accelerator: '', onClick: () => 2 },
    { id: 'archive', label: 'Archive', onClick: () => 3 },
  ]);
  assert.equal(payload[0].accelerator, 'CmdOrCtrl+R');
  assert.equal('accelerator' in payload[1], false, 'an empty accelerator must be dropped, not sent as an empty string');
  assert.equal('accelerator' in payload[2], false);
});

test('a serialised native menu click still runs the Host original handler', () => {
  const calls = [];
  const host = [
    { id: 'rename', label: 'Rename', onClick: () => calls.push('host-rename') },
    { id: 'mark-read', label: 'Mark as Read', onClick: () => calls.push('host-mark-read') },
    { id: 'delete', label: 'Delete', onClick: () => calls.push('host-delete') },
    { type: 'separator' },
  ];
  const handlers = new Map();
  const spec = { showNewTopic: true, showMoveSubmenu: true, showRemove: true };
  const injected = injectTopicActions(host, {
    convId: 'c-9',
    handlers,
    spec,
    topics: [{ key: 'TOPIC:ALPHA', label: 'ALPHA', slug: 'alpha' }],
    labels: { ctxNewTopic: 'New Topic', ctxMoveToTopic: 'Move to Topic', ctxRemoveFromTopic: 'Remove from Topic' },
    onNewTopic: id => calls.push(`new:${id}`),
    onMove: (id, topic) => calls.push(`move:${id}:${topic.key}`),
    onRemove: id => calls.push(`remove:${id}`),
  });
  const payload = serializeNativeMenu(injected, handlers);
  const click = id => {
    if (!id) return;
    const fn = handlers.get(String(id));
    fn?.();
  };

  // the ids the main process echoes back are the item ids we serialised
  assert.deepEqual(payload.map(x => x.id ?? x.type), ['rename', 'mark-read', 'agy-ctx-new-topic', 'agy-ctx-move-topic', 'agy-ctx-remove-topic', 'delete']);
  for (const entry of payload) assert.equal(typeof entry.id === 'string' || entry.type === 'separator', true);

  click('rename');
  click('mark-read');
  click('delete');
  assert.deepEqual(calls, ['host-rename', 'host-mark-read', 'host-delete'], 'taking over the menu must not turn rename, mark-read or delete into a no-op');

  calls.length = 0;
  click('agy-ctx-new-topic');
  click('agy-ctx-move-topic:alpha');
  click('agy-ctx-remove-topic');
  assert.deepEqual(calls, ['new:c-9', 'move:c-9:TOPIC:ALPHA', 'remove:c-9']);

  calls.length = 0;
  assert.doesNotThrow(() => click('agy-ctx-move-topic'));
  assert.doesNotThrow(() => click('does-not-exist'));
  assert.doesNotThrow(() => click(null));
  assert.doesNotThrow(() => click(undefined));
  assert.deepEqual(calls, [], 'the submenu parent, an unknown id and a dismissed menu must run nothing');
});

test('shouldIgnoreTopicNamingBlur only protects the input inside its grace window', () => {
  assert.equal(TOPIC_NAMING_BLUR_GRACE_MS, 150);

  const nowMs = 1_000_000;
  assert.equal(shouldIgnoreTopicNamingBlur({ nowMs, phase: 'naming', graceUntilMs: nowMs + 1 }), true);
  assert.equal(shouldIgnoreTopicNamingBlur({ nowMs, phase: 'naming', graceUntilMs: nowMs }), false, 'the boundary is strict >, the grace window is exclusive');
  assert.equal(shouldIgnoreTopicNamingBlur({ nowMs, phase: 'naming', graceUntilMs: nowMs - 1 }), false);
  assert.equal(shouldIgnoreTopicNamingBlur({ nowMs, phase: 'committed', graceUntilMs: nowMs + 10_000 }), false);
  assert.equal(shouldIgnoreTopicNamingBlur({ nowMs, phase: undefined, graceUntilMs: nowMs + 10_000 }), false);

  // a never-armed guard (0, null, undefined or junk) must not swallow the blur
  for (const graceUntilMs of [0, null, undefined, NaN, 'soon']) {
    assert.equal(shouldIgnoreTopicNamingBlur({ nowMs, phase: 'naming', graceUntilMs }), false, `graceUntilMs=${String(graceUntilMs)} must not block the blur`);
  }
  assert.equal(shouldIgnoreTopicNamingBlur({}), false);
  assert.equal(shouldIgnoreTopicNamingBlur(), false);

  // numeric strings still compare numerically, which is what Date.now() arithmetic produces
  assert.equal(shouldIgnoreTopicNamingBlur({ nowMs: '1000', phase: 'naming', graceUntilMs: '1150' }), true);
});

test('Inbox topic groups keep the partition rank order and leave the Inbox header counters alone', () => {
  const twoTopics = {
    ...TOPIC_OVERRIDES,
    'i-follow': { key: 'TOPIC:DELTA', label: 'DELTA' },
    'i-read': { key: 'TOPIC:BETA', label: 'BETA' },
  };
  const scoped = assignRequirements(CONVS, { topicOverrides: twoTopics, explicitTopicsOnly: true });
  const groupCtxById = new Map();
  for (const cluster of buildReqClusters(scoped, 'last_updated').clusters) {
    if (cluster.highestStatus === 'idle') continue;
    for (const id of cluster.heldDoneIds) groupCtxById.set(id, { heldDone: true });
  }
  const { inboxEntries } = partitionInboxBuckets(scoped, INBOX_PREFS, NOW, groupCtxById);
  // i-read is the fresher anchor, i-follow is the follow-up: Inbox ordering is rank first, so a
  // grouped section must not silently re-sort its clusters by recency.
  assert.deepEqual(inboxEntries.map(e => e.conv.id), ['i-follow', 'i-read']);

  const opts = { t: { inboxTitle: 'Inbox', showMore: 'Show more' }, collapsedSet: new Set(), expandedReadIdleGroups: new Set(), expandedLimits: {} };
  const flat = buildInboxSectionItems(inboxEntries, opts);
  const nested = buildInboxSectionItems(inboxEntries, { ...opts, groupInboxByTopic: true });

  const nestedExpanded = buildInboxSectionItems(inboxEntries, {
    ...opts,
    groupInboxByTopic: true,
    collapsedSet: new Set(['exp:inbox/req:TOPIC:beta']),
  });
  const headers = nested.filter(x => x._agyKind === 'req-header').map(x => x._agyTopicKey);
  assert.deepEqual(headers, ['TOPIC:delta', 'TOPIC:beta'], 'topic groups must follow the Inbox rank order');
  assert.deepEqual(
    nestedExpanded.filter(x => x.type === 'row').map(x => x.id),
    flat.filter(x => x.type === 'row').map(x => x.id),
    'when expanded, grouping keeps the exact same rows and rank order as flat Inbox',
  );

  const keys = it => Object.keys(it).sort().join('|');
  const inboxHeader = items => items.find(x => x.id === 'header-inbox');
  assert.equal(keys(inboxHeader(nested)), keys(inboxHeader(flat)), 'grouping must not add or drop Inbox header fields');
  for (const field of ['count', '_agyUnread', '_agyUnreadIds', '_agySettleableIds', 'isCollapsed', '_agyToggleKey']) {
    assert.deepEqual(inboxHeader(nested)[field], inboxHeader(flat)[field], `${field} changed when Inbox was grouped`);
  }
});

// =========================================================================
// The takeover, mounted for real: the row interceptor must run on the capture
// phase, must block the Host only once a payload exists, and must hand the click
// back to the closure the Host created. `mountProjectSidebarWidget` is the module
// export, so calling the factory without __unitTestOnly installs the listeners.
// =========================================================================

const CTX_CONV_ID = 'conv-native-1';
const tick = () => new Promise(resolve => setImmediate(resolve));
// the tree arrives through the async bridge, so quiesce the microtask queue instead of sleeping
const settle = async (rounds = 24) => { for (let i = 0; i < rounds; i += 1) await tick() };

const matchesSel = (node, selector) => String(selector).split(',').map(part => part.trim()).some(part => {
  const quoted = [...part.matchAll(/\[([a-z-]+)="([^"]+)"\]/gi)];
  if (quoted.length) return quoted.every(m => String(node.getAttribute(m[1]) ?? '') === m[2]);
  const bare = [...part.matchAll(/^\[([a-z-]+)\]$/gi)];
  if (bare.length) return node.getAttribute(bare[0][1]) != null;
  return false;
});

const mkEl = (attrs = {}) => {
  const el = {
    tagName: 'DIV', children: [], parentNode: null, attrs: { ...attrs }, style: {}, dataset: {},
    id: attrs.id || '', textContent: attrs.text || '', innerHTML: '', listeners: new Map(),
    classList: { add() {}, remove() {}, contains: () => false, toggle() {} },
    get parentElement() { return this.parentNode },
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v) },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null },
    removeAttribute(k) { delete this.attrs[k] },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c },
    insertBefore(c, ref) {
      const at = ref ? this.children.indexOf(ref) : -1;
      c.parentNode = this;
      this.children.splice(at < 0 ? this.children.length : at, 0, c);
      return c;
    },
    remove() {
      const at = this.parentNode ? this.parentNode.children.indexOf(this) : -1;
      if (at >= 0) this.parentNode.children.splice(at, 1);
      this.parentNode = null;
    },
    addEventListener(t, fn) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(fn) },
    removeEventListener(t, fn) { this.listeners.get(t)?.delete(fn) },
    contains(o) { return o === this || this.children.some(c => c.contains?.(o)) },
    closest(sel) { let cur = this; while (cur) { if (matchesSel(cur, sel)) return cur; cur = cur.parentNode } return null },
    querySelectorAll(sel) {
      const out = [];
      const walk = n => { for (const c of n.children) { if (matchesSel(c, sel)) out.push(c); walk(c) } };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null },
    getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 120, bottom: 30, width: 120, height: 30 }),
    focus() {}, blur() {}, scrollIntoView() {}, removeChildren() { this.children = [] },
    animate: () => ({ finished: Promise.resolve(), cancel() {} }),
  };
  return el;
};

class RowMenuEvent {
  constructor(target) {
    this.type = 'contextmenu';
    this.target = target;
    this.defaultPrevented = false;
    this.propagationStopped = false;
  }

  preventDefault() { this.defaultPrevented = true }

  stopPropagation() { this.propagationStopped = true }
}

const mountRowMenuHost = ({ bridge, bridgeRaw, menuItems, overrides = {} }) => {
  const shown = [];
  const ctl = { clicked: null };
  const body = mkEl();
  const row = mkEl({ 'data-testid': 'conversation-row-sidebar', 'data-cascade-id': CTX_CONV_ID });
  if (menuItems) row.__reactFiber$ctx = { memoizedProps: { items: menuItems }, return: null };
  const listEl = mkEl({ 'data-testid': 'conversation-list-sidebar' });
  listEl.__reactFiber$list = {
    type: () => ({ $$typeof: Symbol.for('react.element'), type: 'div', props: {} }),
    memoizedProps: { surface: 'sidebar', items: [], subtitleContext: { setting: 'on', groupBy: 'status' } },
    return: null,
  };
  body.appendChild(row);
  body.appendChild(listEl);

  const doc = {
    body,
    head: mkEl(),
    documentElement: mkEl(),
    createElement: () => mkEl(),
    createElementNS: () => mkEl(),
    getElementById: () => null,
    querySelector: sel => body.querySelector(sel),
    querySelectorAll: sel => body.querySelectorAll(sel),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    activeElement: null,
  };

  const win = {
    location: { pathname: `/c/${CTX_CONV_ID}`, href: `http://127.0.0.1:1/c/${CTX_CONV_ID}` },
    innerWidth: 1200,
    innerHeight: 800,
    binds: new Map(),
    addEventListener(type, fn, capture) {
      if (!this.binds.has(type)) this.binds.set(type, []);
      this.binds.get(type).push({ fn, capture: capture === true });
    },
    removeEventListener(type, fn) {
      const list = this.binds.get(type);
      const at = list ? list.findIndex(h => h.fn === fn) : -1;
      if (at >= 0) list.splice(at, 1);
    },
    emit(type, ev) { for (const h of [...(this.binds.get(type) || [])]) h.fn(ev) },
    dispatchEvent() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: cb => { cb(); return 1 },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    __agyProjectSidebarHost: {
      getTree: async () => ({
        projects: [{ id: 'p1', name: 'Alpha' }],
        conversations: [{
          id: CTX_CONV_ID, title: '1225 | 功能 | NATIVE row right click', statusGroup: 'idle',
          isUnread: false, updatedAtMs: Date.now(), projectKey: 'p1',
        }],
        preferences: {
          groupByDimensions: ['status', 'topic'], inboxEnabled: true, collapsedGroupKeys: [],
          topicOverrides: overrides, groupIdleAtMs: {}, language: 'en',
        },
      }),
      setPreferences: async patch => patch,
      patchTopics: async () => ({}),
    },
  };
  if (bridgeRaw !== undefined) {
    // bridgeRaw lets a test hand the widget an unusable bridge: absent, falsy or non-callable
    win.electronNative = bridgeRaw;
  } else if (bridge) {
    win.electronNative = {
      showContextMenu: async payload => { shown.push(payload); return ctl.clicked },
    };
  }
  win.window = win;
  win.top = win;

  const prev = {
    window: globalThis.window, document: globalThis.document, observer: globalThis.MutationObserver,
    raf: globalThis.requestAnimationFrame, interval: globalThis.setInterval, clear: globalThis.clearInterval,
    timeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout,
  };
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.MutationObserver = class { constructor(cb) { this.cb = cb } observe() {} disconnect() {} };
  globalThis.requestAnimationFrame = cb => { cb(); return 1 };
  globalThis.setInterval = () => 1;
  globalThis.clearInterval = () => {};
  const timers = [];
  globalThis.setTimeout = (fn, _ms, ...args) => { timers.push({ fn, args }); return timers.length };
  globalThis.clearTimeout = () => {};

  require(WIDGET)({ updateConversationAnnotations: () => ({}) });

  const restore = async () => {
    win.__agyProjectSidebarDispose?.();
    // drain every queued timer and promise chain while the fakes are still installed, otherwise the
    // widget resumes after the globals are gone and node:test reports post-test async activity
    for (let guard = 0; guard < 20 && timers.length > 0; guard += 1) {
      const due = timers.splice(0, timers.length);
      for (const dueTimer of due) dueTimer.fn(...dueTimer.args);
    }
    for (let i = 0; i < 4; i += 1) await tick();
    globalThis.window = prev.window;
    globalThis.document = prev.document;
    globalThis.MutationObserver = prev.observer;
    globalThis.requestAnimationFrame = prev.raf;
    globalThis.setInterval = prev.interval;
    globalThis.clearInterval = prev.clear;
    globalThis.setTimeout = prev.timeout;
    globalThis.clearTimeout = prev.clearTimeout;
  };
  return { win, doc, row, shown, ctl, restore };
};

const hostMenuFixture = (hostCalls = []) => ([
  { id: 'rename', label: 'Rename', type: 'item', onClick: () => hostCalls.push('rename') },
  { id: 'pin', label: 'Pin', type: 'item', onClick: () => hostCalls.push('pin') },
  { type: 'separator' },
  { id: 'mark-read', label: 'Mark as Read', type: 'item', onClick: () => hostCalls.push('mark-read') },
  { id: 'delete', label: 'Delete', type: 'item', onClick: () => hostCalls.push('delete') },
]);

test('The row menu interceptor is bound on the capture phase, and an unrecognised row is left alone', async () => {
  const h = mountRowMenuHost({ bridge: true, menuItems: null });
  try {
    for (let i = 0; i < 8 && !h.win.__agyProjectSidebarDiag?.(); i += 1) await tick();
    const bound = h.win.binds.get('contextmenu') || [];
    assert.equal(bound.length, 1, 'exactly one contextmenu interceptor may be installed');
    assert.deepEqual(bound.map(b => b.capture), [true], 'the interceptor has to run in the capture phase to beat the Host handler');
    assert.equal((h.win.binds.get('pointerdown') || []).every(b => b.capture === true), true);

    // a row with no conversation menu fiber cannot be taken over, so the native menu must be untouched
    const ev = new RowMenuEvent(h.row);
    h.win.emit('contextmenu', ev);
    assert.equal(ev.defaultPrevented, false, 'a row we cannot read must keep the Host native menu');
    assert.equal(ev.propagationStopped, false);
    assert.equal(h.shown.length, 0, 'no payload, no native popup');
    const diag = h.win.__agyProjectSidebarDiag();
    assert.equal(diag.lastMode, 'fallback');
    assert.equal(diag.nativeMenusShown, 0);
    assert.equal(diag.nativeMenuFallback, 1);
  } finally {
    await h.restore();
  }
});

test('Without the native bridge the row interceptor stays completely out of the way', async () => {
  const hostCalls = [];
  const h = mountRowMenuHost({ bridge: false, menuItems: hostMenuFixture(hostCalls) });
  try {
    for (let i = 0; i < 8 && !h.win.__agyProjectSidebarDiag?.(); i += 1) await tick();
    const ev = new RowMenuEvent(h.row);
    h.win.emit('contextmenu', ev);
    assert.equal(ev.defaultPrevented, false);
    assert.equal(ev.propagationStopped, false);
    assert.equal(h.shown.length, 0);
    assert.deepEqual(h.win.__agyProjectSidebarDiag().nativeMenuFallback, 0, 'a missing bridge is not a failed takeover, it is no takeover attempt');
    assert.equal(hostCalls.length, 0);
  } finally {
    await h.restore();
  }
});

test('A Host menu that is entirely hidden still yields a non-empty topic menu', async () => {
  // showNewTopic is unconditional, so the injected actions are what keeps the payload non-empty: an
  // empty payload is the no-take-over signal, and it can only come from serializeNativeMenu([])
  const hostCalls = [];
  const items = [
    { id: 'rename', label: 'Rename', hidden: true, onClick: () => hostCalls.push('rename') },
    { id: 'mark-read', label: 'Mark as Read', visible: false, onClick: () => hostCalls.push('mark-read') },
  ];
  const h = mountRowMenuHost({ bridge: true, menuItems: items });
  try {
    await settle();
    const ev = new RowMenuEvent(h.row);
    h.win.emit('contextmenu', ev);
    assert.equal(h.shown.length, 1);
    const payload = h.shown[0];
    assert.equal(payload.length > 0, true, 'the payload handed to the main process may never be empty, or no menu shows at all');
    assert.deepEqual(payload.map(x => x.id), ['agy-ctx-new-topic'], 'every hidden Host item is dropped, leaving only the topic entry');
    assert.equal(ev.defaultPrevented, true);
    assert.equal(ev.propagationStopped, true);
    assert.equal(h.win.__agyProjectSidebarDiag().lastMode, 'selfcall');
    assert.equal(hostCalls.length, 0);
    assert.deepEqual(serializeNativeMenu([], new Map()), [], 'an empty item list is the documented empty payload');
  } finally {
    await h.restore();
  }
});

test('A successful takeover blocks the Host once and keeps every Host action reachable', async () => {
  const hostCalls = [];
  const h = mountRowMenuHost({
    bridge: true,
    menuItems: hostMenuFixture(hostCalls),
    overrides: { [CTX_CONV_ID]: { key: 'TOPIC:alpha', label: 'Alpha' } },
  });
  try {
    await settle();
    h.ctl.clicked = 'rename';
    const ev = new RowMenuEvent(h.row);
    h.win.emit('contextmenu', ev);

    assert.equal(ev.defaultPrevented, true, 'a takeover has to cancel the Host menu, which renders on the bubble phase');
    assert.equal(ev.propagationStopped, true);
    assert.equal(h.shown.length, 1, 'exactly one native menu may be requested per right click');
    const payload = h.shown[0];
    assert.deepEqual(payload.map(x => x.id ?? x.type), [
      'rename', 'pin', 'separator', 'mark-read', 'agy-ctx-new-topic', 'agy-ctx-move-topic', 'agy-ctx-pin-in-topic', 'agy-ctx-remove-topic', 'delete',
    ]);
    assert.equal(payload.every(x => x.type !== 'label'), true, 'a label item would make Electron throw and drop the whole menu');
    const move = payload.find(x => x.id === 'agy-ctx-move-topic');
    assert.equal(move.type, 'submenu');
    assert.equal(Array.isArray(move.submenu), true, 'the main process reads submenu, not items');
    assert.deepEqual(move.submenu.map(x => x.id ?? x.type), [`agy-ctx-move-topic:${resolveTopicSlug('TOPIC:alpha')}`]);
    for (const entry of payload) assert.equal(hasFunction(entry), false);

    const diagAfterShow = h.win.__agyProjectSidebarDiag();
    assert.equal(diagAfterShow.lastMode, 'selfcall');
    assert.equal(diagAfterShow.nativeMenusShown, 1);
    assert.equal(diagAfterShow.nativeMenuFallback, 0);

    // the main process answers with the clicked id; rename must still reach the Host closure
    await tick();
    await tick();
    assert.deepEqual(hostCalls, ['rename'], 'the clicked Host item must run its own onClick, not a no-op');
  } finally {
    await h.restore();
  }
});

// =========================================================================
// Merge gates: a menu that renders must never show a dangling rule, a bridge that
// cannot be called must leave the Host menu alone, and the click contract must be
// keyed on id so a translated label cannot silently break it.
// =========================================================================

const isSep = item => Boolean(item) && (item.type === 'separator' || item.type === 'divider');

const assertNoDanglingSeparators = (list, note) => {
  assert.equal(list.length > 0 && isSep(list[0]), false, `${note}: a leading separator hangs`);
  assert.equal(list.length > 0 && isSep(list[list.length - 1]), false, `${note}: a trailing separator hangs`);
  for (let i = 1; i < list.length; i += 1) {
    assert.equal(isSep(list[i - 1]) && isSep(list[i]), false, `${note}: separator at ${i} doubles up`);
  }
};

test('injectTopicActions cannot leave a leading, trailing or doubled separator for any Host shape', () => {
  const shapes = [
    [{ type: 'separator' }, { id: 'rename' }, { type: 'separator' }, { type: 'separator' }, { id: 'mark-read' }, { type: 'separator' }],
    [{ type: 'separator' }],
    [{ type: 'divider' }, { id: 'rename' }, { type: 'separator' }, { id: 'mark-read' }, { id: 'delete' }],
    [{ id: 'rename' }, { type: 'separator' }, { type: 'divider' }],
    [{ id: 'mark-read' }, { type: 'separator' }],
    [],
  ];
  const spec = { showNewTopic: true, showMoveSubmenu: true, showRemove: true };
  shapes.forEach((items, at) => {
    const src = items.map(x => x.id ?? x.type);
    // cleanup only, and the fully injected menu: neither may hang a rule
    assertNoDanglingSeparators(injectTopicActions(items, {}), `shape ${at} cleaned`);
    const injected = injectTopicActions(items, { spec, convId: 'c-1', topics: [], labels: {} });
    assertNoDanglingSeparators(injected, `shape ${at} injected`);
    // the injected block, remove row included, may never introduce a rule the Host did not already have
    assert.equal(injected.filter(isSep).length, injectTopicActions(items, {}).filter(isSep).length, `shape ${at}: the injected block grew a separator`);
    assert.equal(injected !== items, true, `shape ${at}: the Host array is handed back as a copy`);
    assert.deepEqual(items.map(x => x.id ?? x.type), src, `shape ${at}: the Host menu array must not be mutated`);
  });

  // both Host rules carry meaning and survive; the injected block lands between them, so the one
  // that used to trail mark-read now trails the topic actions and still has delete after it
  const kept = injectTopicActions([
    { id: 'rename' }, { type: 'separator' }, { id: 'mark-read' }, { type: 'separator' }, { id: 'delete' },
  ], { spec, convId: 'c-1', topics: [], labels: {} });
  assert.deepEqual(kept.map(x => x.id ?? x.type), [
    'rename', 'separator', 'mark-read', 'agy-ctx-new-topic', 'agy-ctx-move-topic', 'agy-ctx-remove-topic', 'separator', 'delete',
  ]);
  assert.equal(kept.filter(isSep).length, 2, 'the promoted remove row must not add a rule of its own');

  // mark-read last, and a menu whose only content was rules: no rule can be left behind
  assert.deepEqual(injectTopicActions(
    [{ id: 'rename' }, { type: 'separator' }, { id: 'mark-read' }],
    { spec, convId: 'c-1', topics: [], labels: {} },
  ).map(x => x.id ?? x.type), ['rename', 'separator', 'mark-read', 'agy-ctx-new-topic', 'agy-ctx-move-topic', 'agy-ctx-remove-topic']);
  assert.deepEqual(injectTopicActions(
    [{ id: 'copy' }, { type: 'separator' }],
    { spec: { showNewTopic: false, showMoveSubmenu: false }, convId: 'c-1', topics: [], labels: {} },
  ).map(x => x.id ?? x.type), ['copy']);
});

test('the injected actions keep their id contract when the labels are translated', async () => {
  const handlers = new Map();
  const labels = { ctxNewTopic: '新建话题并归入', ctxMoveToTopic: '移至话题', ctxRemoveFromTopic: '移出当前话题' };
  const calls = [];
  const injected = injectTopicActions(
    [{ id: 'rename', label: '重命名', onClick: () => calls.push('host-rename') }],
    {
      spec: { showNewTopic: true, showMoveSubmenu: true, showRemove: true },
      convId: 'c-7',
      handlers,
      topics: [{ key: 'TOPIC:ZH', label: '中文话题', slug: 'zh' }],
      labels,
      onNewTopic: id => calls.push(`new:${id}`),
      onMove: (id, topic) => calls.push(`move:${id}:${topic.key}`),
      onRemove: id => calls.push(`remove:${id}`),
    },
  );
  const payload = serializeNativeMenu(injected, handlers);

  // the labels carry the shared prefix 「话题」, so a prefix match would still work here; the ids
  // prove the contract never needed one: the constants are exact, and the label is display only
  assert.deepEqual(payload.map(x => x.id ?? x.type), ['rename', 'agy-ctx-new-topic', 'agy-ctx-move-topic', 'agy-ctx-remove-topic']);
  assert.deepEqual(payload.map(x => x.label ?? ''), ['重命名', labels.ctxNewTopic, labels.ctxMoveToTopic, labels.ctxRemoveFromTopic]);
  assert.deepEqual(payload[2].submenu.map(x => x.id ?? x.type), ['agy-ctx-move-topic:zh']);
  assert.deepEqual(payload[2].submenu.map(x => x.label ?? ''), ['中文话题']);

  for (const id of ['rename', 'agy-ctx-new-topic', 'agy-ctx-move-topic:zh', 'agy-ctx-remove-topic']) {
    handlers.get(id)?.();
  }
  assert.deepEqual(calls, ['host-rename', 'new:c-7', 'move:c-7:TOPIC:ZH', 'remove:c-7']);

  // an odd label must not be able to redirect the click
  calls.length = 0;
  const hostile = serializeNativeMenu(injectTopicActions([], {
    spec: { showNewTopic: true, showMoveSubmenu: false, showRemove: false },
    convId: 'c-8',
    handlers: new Map(),
    labels: { ctxNewTopic: 'agy-ctx-move-topic' },
    onNewTopic: id => calls.push(`new:${id}`),
  }), new Map());
  assert.deepEqual(hostile.map(x => [x.id, x.label]), [['agy-ctx-new-topic', 'agy-ctx-move-topic']]);
  handlers.get('agy-ctx-new-topic')?.();
  assert.deepEqual(calls, ['new:c-7']);
});

test('A bridge that is absent, falsy or not callable is never taken over', async () => {
  const cases = [
    ['no electronNative property', undefined],
    ['electronNative is null', null],
    ['electronNative is 0', 0],
    ['showContextMenu is missing', {}],
    ['showContextMenu is a number', { showContextMenu: 42 }],
    ['showContextMenu is a string', { showContextMenu: 'showContextMenu' }],
    ['showContextMenu is an object', { showContextMenu: { then: () => {} } }],
  ];
  for (const [note, bridgeRaw] of cases) {
    const hostCalls = [];
    const items = hostMenuFixture(hostCalls);
    const h = mountRowMenuHost({ bridge: false, bridgeRaw, menuItems: items });
    try {
      await settle();
      const ev = new RowMenuEvent(h.row);
      assert.doesNotThrow(() => h.win.emit('contextmenu', ev), note);
      assert.equal(ev.defaultPrevented, false, `${note}: an unusable bridge must not cancel the Host menu`);
      assert.equal(ev.propagationStopped, false, `${note}: an unusable bridge must not swallow the event`);
      assert.equal(h.shown.length, 0, note);
      const diag = h.win.__agyProjectSidebarDiag();
      assert.equal(diag.nativeMenusShown, 0, `${note}: nothing was shown, so it must not be counted`);
      assert.equal(diag.nativeMenuFallback, 0, `${note}: an unusable bridge is not a failed takeover attempt`);
      assert.equal(diag.lastMode, null, note);
      assert.equal(diag.nativeMenuLastError, null, `${note}: no error may be recorded for a bridge never called`);
      assert.equal(diag.nativeMenuErrorStep, null, note);
      assert.deepEqual(items.map(x => x.id ?? x.type), ['rename', 'pin', 'separator', 'mark-read', 'delete'], note);
      assert.equal(hostCalls.length, 0, note);
    } finally {
      await h.restore();
    }
  }
});

test('Two right clicks rebuild the menu from the live Host items instead of stacking a copy', async () => {
  // injectTopicActions is pure and would duplicate if its own output were fed back in, but the
  // production path cannot do that: selfCallRowMenu re-reads the Host fiber array through
  // findConversationMenuItems on every right click and never writes back, so this asserts the
  // invariant where it actually matters.
  const hostCalls = [];
  const items = hostMenuFixture(hostCalls);
  const shape = items.map(x => x.id ?? x.type);
  const h = mountRowMenuHost({
    bridge: true,
    menuItems: items,
    overrides: { [CTX_CONV_ID]: { key: 'TOPIC:alpha', label: 'Alpha' } },
  });
  try {
    await settle();
    h.win.emit('contextmenu', new RowMenuEvent(h.row));
    h.win.emit('contextmenu', new RowMenuEvent(h.row));
    await settle();
    assert.equal(h.shown.length, 2);
    const ids = payload => payload.map(x => x.id ?? x.type);
    assert.deepEqual(ids(h.shown[1]), ids(h.shown[0]), 'the second open must be byte-identical to the first');
    for (const payload of h.shown) {
      assert.equal(payload.filter(x => x.id === 'agy-ctx-new-topic').length, 1);
      assert.equal(payload.filter(x => x.id === 'agy-ctx-move-topic').length, 1);
      assertNoDanglingSeparators(payload, 'mounted payload');
    }
    assert.deepEqual(items.map(x => x.id ?? x.type), shape, 'the Host fiber array is never written back to');
    assert.equal(h.win.__agyProjectSidebarDiag().nativeMenusShown, 2);
  } finally {
    await h.restore();
  }
});

test('The bridge is called as a method of window.electronNative, so no .call is needed', async () => {
  const receivers = [];
  const hostCalls = [];
  const bridgeRaw = {
    showContextMenu(payload) {
      receivers.push(this);
      return Promise.resolve(String(payload[0]?.id ?? ''));
    },
  };
  const h = mountRowMenuHost({ bridge: false, bridgeRaw, menuItems: hostMenuFixture(hostCalls) });
  try {
    await settle();
    h.win.emit('contextmenu', new RowMenuEvent(h.row));
    await settle();
    assert.equal(receivers.length, 1);
    assert.equal(receivers[0], bridgeRaw, 'the bridge keeps its own receiver, so this inside it survives the takeover');
    assert.deepEqual(hostCalls, ['rename'], 'the id the bridge answered with has to reach the Host closure');
  } finally {
    await h.restore();
  }
});

test('A rejected showContextMenu is recorded at the dispatch step and never escapes the module', async () => {
  const attempts = [];
  const rejections = [];
  const onRejection = reason => rejections.push(reason);
  process.on('unhandledRejection', onRejection);
  const bridgeRaw = {
    showContextMenu: async payload => {
      attempts.push(payload);
      throw new Error('ipc channel unavailable');
    },
  };
  const h = mountRowMenuHost({ bridge: false, bridgeRaw, menuItems: hostMenuFixture([]) });
  try {
    await settle();
    const ev = new RowMenuEvent(h.row);
    h.win.emit('contextmenu', ev);
    await settle();
    assert.equal(attempts.length, 1);
    assert.equal(ev.defaultPrevented, true);
    const diag = h.win.__agyProjectSidebarDiag();
    assert.equal(diag.lastMode, 'selfcall');
    assert.equal(diag.nativeMenusShown, 1, 'the menu was requested, so the counter is honest');
    assert.match(String(diag.nativeMenuLastError), /ipc channel unavailable/);
    assert.equal(diag.nativeMenuErrorStep, 'dispatch', 'a rejected bridge is a dispatch failure, not a prepare failure');
    assert.deepEqual(rejections, [], 'the rejection has to be caught inside the module');
  } finally {
    process.off('unhandledRejection', onRejection);
    await h.restore();
  }
});
