import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { PreferencesStore } from '../compat/preferences.mjs';
import { RuntimeUi } from '../compat/runtime-ui.mjs';

const require = createRequire(import.meta.url);

const topicApi = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
const {
  buildTopicMenuItems,
  resolveTopicSlug,
  sortTopicsByRecency,
  transitionTopicNaming,
  topicEffectToPatch,
  PENDING_TOPIC_KEY,
} = topicApi;

// Round 2 criterion 7: a context-menu move changes Topic group membership, which is the easiest way
// to break the group-level stickiness shipped in PR #22. These cases drive the real clustering and
// anchor functions, so they hold regardless of which UI entry point wrote topicOverrides.
test('Moving conversations between topics recomputes stickiness instead of trusting stale membership', () => {
  const {
    assignRequirements,
    buildReqClusters,
    reconcileGroupIdleAtMs,
    classifyInboxConversation,
    buildVirtualItemsForDims,
  } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });

  const hr = 3600_000;
  const now = 1_800_000_000_000;
  const inbox = { enabled: true, enabledAtMs: now - 60 * hr, autoRetireHours: 24, settled: {}, followUp: {}, snoozed: {} };
  const mk = (id, statusGroup, ageMs) => ({
    id, title: `plain chat ${id}`, statusGroup, isUnread: false, updatedAtMs: now - ageMs, projectKey: 'p1',
  });
  const rows = [
    mk('r-run', 'in_progress', 5 * 60_000),
    mk('r-done', 'idle', 2 * hr),
    mk('b-old', 'idle', 40 * hr),
    mk('b-new', 'idle', 2 * hr),
  ];
  const topic = (key, label) => ({ key: `TOPIC:${key}`, label });
  const base = {
    'r-run': topic('alpha', 'Alpha'),
    'r-done': topic('alpha', 'Alpha'),
    'b-old': topic('beta', 'Beta'),
    'b-new': topic('beta', 'Beta'),
  };

  const clusterize = overrides => {
    const scoped = assignRequirements(rows, { topicOverrides: overrides, explicitTopicsOnly: false });
    const { clusters, standaloneRows } = buildReqClusters(scoped, 'last_updated');
    return { clusters, standaloneRows, byKey: Object.fromEntries(clusters.map(c => [c.reqKey, c])) };
  };
  const asGroups = clusters => clusters.map(c => ({ topicKey: c.reqKey, allIdle: c.highestStatus === 'idle' }));

  // 1) a finished member moved out of a running group stops being held, and the group it left
  //    stops reporting a hold for it
  const before = clusterize(base);
  assert.deepEqual(before.byKey['TOPIC:alpha'].heldDoneIds, ['r-done']);
  assert.equal(before.byKey['TOPIC:beta'].highestStatus, 'idle');

  const movedOut = clusterize({ ...base, 'r-done': topic('beta', 'Beta') });
  assert.deepEqual(movedOut.byKey['TOPIC:alpha'].heldDoneIds, []);
  assert.equal(movedOut.byKey['TOPIC:alpha'].highestStatus, 'in_progress');
  assert.equal(movedOut.byKey['TOPIC:beta'].highestStatus, 'idle');
  assert.deepEqual(movedOut.byKey['TOPIC:beta'].items.map(i => i.id).sort(), ['b-new', 'b-old', 'r-done']);
  assert.equal(classifyInboxConversation(mk('r-done', 'idle', 2 * hr), inbox, now, null).bucket, 'inbox');

  // 2) a running conversation moved into an all-idle group lifts the whole group: every idle member
  //    becomes held, that group's idle anchor is dropped, and the group it left gains a fresh anchor
  const seeded = { 'TOPIC:beta': now - 3 * hr, 'TOPIC:zeta': now - 9 * hr };
  const lifted = clusterize({ ...base, 'r-run': topic('beta', 'Beta') });
  assert.equal(lifted.byKey['TOPIC:beta'].highestStatus, 'in_progress');
  assert.deepEqual(lifted.byKey['TOPIC:beta'].heldDoneIds.slice().sort(), ['b-new', 'b-old']);
  assert.equal(lifted.byKey['TOPIC:alpha'].highestStatus, 'idle');

  const anchors = reconcileGroupIdleAtMs(asGroups(lifted.clusters), seeded, now);
  assert.equal(Object.prototype.hasOwnProperty.call(anchors, 'TOPIC:beta'), false);
  assert.equal(anchors['TOPIC:alpha'], now);
  assert.equal(anchors['TOPIC:zeta'], seeded['TOPIC:zeta']);
  assert.deepEqual(seeded, { 'TOPIC:beta': now - 3 * hr, 'TOPIC:zeta': now - 9 * hr });

  // 3) hold wins over the group exit anchor, so a lifted member is never parked by a stale stamp
  const heldOld = classifyInboxConversation(mk('b-old', 'idle', 40 * hr), inbox, now, {
    heldDone: true,
    groupIdleAtMs: now - 3 * hr,
  });
  assert.equal(heldOld.bucket, 'active');
  assert.equal(heldOld.reason, 'topic_held');

  // 4) the lifted layout puts the whole group under In Progress and returns the stranded member to Inbox
  const layout = buildVirtualItemsForDims(rows, ['status', 'topic'], {
    inbox, nowMs: now, topicOverrides: { ...base, 'r-run': topic('beta', 'Beta') }, groupIdleAtMs: seeded,
  });
  const betaHeader = layout.find(x => x._agyKind === 'req-header' && x.id.includes('TOPIC:beta'));
  assert.ok(betaHeader);
  assert.equal(betaHeader._agyHeldDone, 2);
  assert.equal(betaHeader.id.includes('status:in_progress'), true);
  assert.equal(layout.find(x => x.id === 'header-inbox').count, 1);

  // the stranded member is no longer a flat Inbox row: because it is unsettled inside Inbox it
  // stays expanded under its topic header as ::pos=only until settled or auto-retired
  const strandedGroup = layout.find(x => x.id === 'header-agy-req:inbox/req:TOPIC:alpha');
  assert.equal(strandedGroup._agyKind, 'req-header');
  assert.equal(strandedGroup._agyDepth, 1);
  assert.equal(strandedGroup._agyTopicKey, 'TOPIC:alpha');
  assert.equal(strandedGroup._agyToggleKey, 'col:inbox/req:TOPIC:alpha');
  assert.equal(strandedGroup.isCollapsed, false);
  assert.equal(strandedGroup.count, 1);
  assert.equal(layout.filter(x => x.id === 'header-agy-req:inbox/req:TOPIC:alpha').length, 1, 'a grouped inbox topic header must be emitted exactly once');
  assert.equal(layout.some(x => x.type === 'row' && x.cascadeId === 'r-done' && x.groupId === 'inbox'), false);

  const stranded = layout.find(x => x.type === 'row' && x.cascadeId === 'r-done');
  assert.equal(stranded.groupId, 'agy-nested-d1:inbox/req:TOPIC:alpha::pos=only');
  assert.equal(stranded.isIndented, true);
  assert.equal(layout.some(x => x.type === 'row' && x.cascadeId === 'b-old' && x.groupId === 'status-idle'), false);

  // 5) removing a conversation from its topic makes it standalone, and it is never held
  const removed = clusterize(Object.fromEntries(Object.entries(base).filter(([id]) => id !== 'r-done')));
  assert.deepEqual(removed.standaloneRows.map(c => c.id), ['r-done']);
  assert.deepEqual(removed.byKey['TOPIC:alpha'].heldDoneIds, []);
  assert.equal(reconcileGroupIdleAtMs(asGroups(removed.clusters), seeded, now), seeded);

  // 6) a topic whose members have all moved away keeps its anchor: nothing re-derives it, and no
  //    other group's anchor is touched (PR #22 documented this as a bounded, LRU-capped leftover)
  const emptied = clusterize(Object.fromEntries(Object.entries(base).filter(([id]) => !id.startsWith('b-'))));
  const afterEmpty = reconcileGroupIdleAtMs(asGroups(emptied.clusters), seeded, now);
  assert.equal(Object.prototype.hasOwnProperty.call(afterEmpty, 'TOPIC:beta'), true);
  assert.equal(afterEmpty['TOPIC:beta'], seeded['TOPIC:beta']);
  assert.equal(afterEmpty['TOPIC:zeta'], seeded['TOPIC:zeta']);
  assert.equal(emptied.clusters.some(c => c.reqKey === 'TOPIC:beta'), false);
});

// Round 2 criteria 3 and 6 at the storage seam: the row menu must be only another entry point into
// the one existing source of truth, and "remove from topic" must reach the same disk state the CLI
// clear/dissolve already produces.
test('Row-menu writes stay inside topicOverrides and removal means the entry is gone', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-ctx-'));
  try {
    const prefsPath = join(dir, 'preferences.json');
    const store = new PreferencesStore(prefsPath);
    const seed = await store.set({
      topicOverrides: {
        'c-1': { key: 'TOPIC:alpha', label: 'Alpha' },
        'c-2': { key: 'TOPIC:beta', label: 'Beta' },
        'c-3': { key: 'TOPIC:beta', label: 'Beta' },
      },
      groupByDimensions: ['status', 'topic'],
      groupIdleAtMs: { 'TOPIC:beta': 111 },
    });
    const seedDisk = JSON.parse(readFileSync(prefsPath, 'utf8'));
    const seedTopKeys = Object.keys(seedDisk).sort();

    // 1) "move to topic" rewrites only that conversation's entry
    const moved = await store.patchTopicOverrides({ 'c-2': { key: 'TOPIC:alpha', label: 'Alpha' } });
    assert.deepEqual(moved.topicOverrides['c-2'], { key: 'TOPIC:alpha', label: 'Alpha' });
    assert.deepEqual(moved.topicOverrides['c-1'], seed.topicOverrides['c-1']);
    assert.deepEqual(moved.topicOverrides['c-3'], seed.topicOverrides['c-3']);

    // 2) "remove from topic" deletes the entry; an empty object left in its place would be a second
    //    representation of "ungrouped" and the sticky layer would still see a group key
    const removed = await store.patchTopicOverrides({}, { remove: ['c-3'] });
    assert.equal(Object.prototype.hasOwnProperty.call(removed.topicOverrides, 'c-3'), false);
    const nulled = await store.patchTopicOverrides({ 'c-1': null });
    assert.equal(Object.prototype.hasOwnProperty.call(nulled.topicOverrides, 'c-1'), false);
    assert.deepEqual(nulled.topicOverrides, { 'c-2': { key: 'TOPIC:alpha', label: 'Alpha' } });
    assert.deepEqual(Object.keys(nulled.topicOverrides).sort(), ['c-2']);

    // 3) the trap this pins: an empty override is dropped by the trust boundary, so a UI that used
    //    { key: '', label: '' } to mean "remove" would silently keep the conversation in its group
    const added = await store.patchTopicOverrides({ 'c-9': { key: 'TOPIC:keep', label: 'Keep' } });
    const blankAttempt = await store.patchTopicOverrides({ 'c-9': { key: '', label: '' } });
    assert.deepEqual(blankAttempt.topicOverrides, added.topicOverrides);
    assert.deepEqual(blankAttempt.topicOverrides['c-9'], { key: 'TOPIC:keep', label: 'Keep' });

    // 4) INBOX is a distinct persisted meaning, not the ungrouped state
    const pinned = await store.patchTopicOverrides({ 'c-9': { key: 'INBOX', label: '' } });
    assert.deepEqual(pinned.topicOverrides['c-9'], { key: 'INBOX', label: '' });

    // 5) zero new storage: every write above left the other preferences and the key set untouched
    const finalDisk = JSON.parse(readFileSync(prefsPath, 'utf8'));
    assert.deepEqual(Object.keys(finalDisk).sort(), seedTopKeys);
    assert.deepEqual(finalDisk.topicOverrides, pinned.topicOverrides);
    assert.deepEqual(finalDisk.groupByDimensions, ['status', 'topic']);
    assert.deepEqual(finalDisk.groupIdleAtMs, { 'TOPIC:beta': 111 });
    for (const key of ['topicLastUsedMs', 'topicOrder', 'topicPinned', 'requirementOverrides']) {
      assert.equal(Object.prototype.hasOwnProperty.call(finalDisk, key), false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Why the row-menu write must be patch-shaped:
// entry written as a whole map silently drops whatever another writer (second window, or the CLI
// apply) added after the caller read its base. patchTopicOverrides re-reads inside the serial queue.
test('Whole-map preference writes clobber concurrent topic entries while patch writes merge', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-ctx-race-'));
  try {
    const store = new PreferencesStore(join(dir, 'preferences.json'));
    await store.set({ topicOverrides: { a: { key: 'TOPIC:alpha', label: 'Alpha' } } });

    // a UI read taken before another writer added "b", then written back as a whole map
    const staleBase = (await store.get()).topicOverrides;
    await store.patchTopicOverrides({ b: { key: 'TOPIC:beta', label: 'Beta' } });
    const clobbered = await store.set({ topicOverrides: { ...staleBase, c: { key: 'TOPIC:gamma', label: 'Gamma' } } });
    assert.equal(Object.prototype.hasOwnProperty.call(clobbered.topicOverrides, 'b'), false);
    assert.deepEqual(Object.keys(clobbered.topicOverrides).sort(), ['a', 'c']);

    // the patch-shaped path keeps entries it has never seen
    await store.patchTopicOverrides({ e: { key: 'TOPIC:epsilon', label: 'Epsilon' } });
    const merged = await store.patchTopicOverrides({ d: { key: 'TOPIC:delta', label: 'Delta' } }, { remove: ['a'] });
    assert.deepEqual(merged.topicOverrides.e, { key: 'TOPIC:epsilon', label: 'Epsilon' });
    assert.deepEqual(merged.topicOverrides.c, { key: 'TOPIC:gamma', label: 'Gamma' });
    assert.deepEqual(Object.keys(merged.topicOverrides).sort(), ['c', 'd', 'e']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Stated as an invariant rather than a race window (R2): patch-shaped writes converge to the same
// terminal map regardless of the order two writers land in, and a remove really disappears.
test('Patched topic writes converge regardless of the order two writers land in', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-ctx-merge-'));
  try {
    const runInOrder = async order => {
      const store = new PreferencesStore(join(dir, `preferences-${order}.json`));
      await store.set({ topicOverrides: { a: { key: 'TOPIC:alpha', label: 'Alpha' }, b: { key: 'TOPIC:beta', label: 'Beta' } } });
      const dropB = () => store.patchTopicOverrides({ c: { key: 'TOPIC:gamma', label: 'Gamma' } }, { remove: ['b'] });
      const dropA = () => store.patchTopicOverrides({ d: { key: 'TOPIC:delta', label: 'Delta' } }, { remove: ['a'] });
      if (order === 0) {
        await dropB();
        await dropA();
      } else {
        await dropA();
        await dropB();
      }
      return (await store.get()).topicOverrides;
    };

    const forward = await runInOrder(0);
    const reversed = await runInOrder(1);
    assert.deepEqual(Object.keys(forward).sort(), ['c', 'd']);
    assert.deepEqual(forward, reversed);
    assert.equal(Object.prototype.hasOwnProperty.call(forward, 'a'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(forward, 'b'), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The row menu must reach the store through the delta bridge. This pins the host-side half of the
// fix for the whole-map write path: a topicPatch request has to land on patchTopicOverrides, never on
// PreferencesStore.set, and malformed payloads must degrade to an empty delta instead of throwing.
test('topicPatch requests reach patchTopicOverrides and never the whole-map preferences branch', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-ctx-topicpatch-'));
  try {
    const store = new PreferencesStore(join(dir, 'preferences.json'));
    const calls = [];
    const origPatch = store.patchTopicOverrides.bind(store);
    const origSet = store.set.bind(store);
    store.patchTopicOverrides = (...args) => {
      calls.push({ kind: 'patch', args });
      return origPatch(...args);
    };
    store.set = (...args) => {
      calls.push({ kind: 'set', args });
      return origSet(...args);
    };
    await origSet.call(store, { topicOverrides: { 'c-1': { key: 'TOPIC:alpha', label: 'Alpha' } } });
    calls.length = 0;

    const sent = [];
    const fakeConn = {
      closed: false,
      open: async () => {},
      close() { this.closed = true; },
      async command(method, params) {
        sent.push({ method, params });
        if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame-1' } } };
        if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 's-1' };
        if (method === 'Runtime.evaluate' && params.returnByValue) return { result: { value: { mounted: true, bridge: true } } };
        return {};
      },
    };
    let eventHandler = null;
    const ui = new RuntimeUi({
      snapshot: async () => ({ projects: [], conversations: [] }),
      preferences: store,
      source: 'void 0;',
      profile: dir,
      dataDir: dir,
      discover: async () => [{
        type: 'page',
        url: 'https://127.0.0.1:63280/c/cccccccc-cccc-cccc-cccc-cccccccccccc',
        webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1',
      }],
      connect: (_url, { onEvent }) => { eventHandler = onEvent; return fakeConn; },
    });
    await ui.tick();
    eventHandler({
      method: 'Runtime.executionContextCreated',
      params: { context: { id: 7, origin: 'https://127.0.0.1:63280', auxData: { isDefault: true, frameId: 'frame-1' } } },
    });

    const ask = async (id, input) => {
      await ui.event(fakeConn, {
        method: 'Runtime.bindingCalled',
        params: { name: '__agyProjectSidebarCallV1', executionContextId: 7, payload: JSON.stringify({ id, type: 'topicPatch', input }) },
      });
    };

    await ask(21, { updates: { 'c-2': { key: 'TOPIC:beta', label: 'Beta' } }, remove: ['c-1', '', 42] });
    assert.deepEqual(calls.map(c => c.kind), ['patch']);
    assert.deepEqual(calls[0].args, [{ 'c-2': { key: 'TOPIC:beta', label: 'Beta' } }, { remove: ['c-1'] }]);
    const afterFirst = (await origPatch.call(store, {})).topicOverrides;
    assert.deepEqual(Object.keys(afterFirst).sort(), ['c-2']);
    assert.ok(sent.some(c => c.method === 'Runtime.evaluate' && String(c.params.expression).includes('resolve(21,')));

    // malformed payloads degrade to an empty delta instead of throwing or wiping the map
    await ask(22, null);
    await ask(23, { updates: 'nope', remove: 'nope' });
    assert.deepEqual(calls.map(c => c.kind), ['patch', 'patch', 'patch']);
    assert.deepEqual(calls[1].args, [{}, { remove: [] }]);
    assert.deepEqual(calls[2].args, [{}, { remove: [] }]);
    assert.deepEqual((await origPatch.call(store, {})).topicOverrides, afterFirst);

    const pins = ['first', 'c-2', 'last'];
    await origSet({ topicPinnedIds: pins });
    const previousEntry = afterFirst['c-2'];
    const entered = transitionTopicNaming(null, { type: 'enter', convId: 'c-2', previousEntry });
    const { effect } = transitionTopicNaming({ ...entered.state, draft: 'New' }, { type: 'commit', topics: [] });
    const { patch, undoPatch } = topicApi.planTopicChange(effect, pins);
    await ask(24, patch);
    const moved = await store.get();
    assert.equal(moved.topicOverrides['c-2'].label, 'New');
    assert.deepEqual(moved.topicPinnedIds, ['first', 'last']);
    await origSet({ topicPinnedIds: [...moved.topicPinnedIds, 'unrelated'] });
    await ask(25, undoPatch);
    const restored = await store.get();
    assert.deepEqual(restored.topicOverrides, afterFirst);
    assert.deepEqual(restored.topicPinnedIds, [...pins, 'unrelated']);
    const same = topicApi.planTopicChange({ ...effect, key: 'TOPIC:BETA', label: 'Beta' }, restored.topicPinnedIds);
    await ask(26, same.patch);
    assert.deepEqual((await store.get()).topicPinnedIds, restored.topicPinnedIds);
    await ui.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Criterion 1 and 2: the injected entries follow the native testid family, and each visibility rule
// (D22/D23/D24) is decided inside the pure builder rather than in the render layer.
test('Topic context menu keeps the native testid family and the agreed visibility rules', () => {
  const widgetSrc = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');

  // naming family is a DOM constant contract with no runtime seam, so it is checked verbatim
  const family = {
    CTX_NEW_TOPIC_TESTID: 'conversation-new-topic-menu-item',
    CTX_MOVE_TOPIC_TESTID: 'conversation-move-topic-submenu',
    CTX_REMOVE_TOPIC_TESTID: 'conversation-remove-topic-menu-item',
    CTX_MOVE_MORE_TESTID: 'conversation-move-topic-more-menu-item',
  };
  for (const [name, value] of Object.entries(family)) {
    assert.equal(widgetSrc.includes(`const ${name} = '${value}';`), true, `${name} left the conversation-<action>-menu-item family`);
  }
  assert.equal(/const CTX_[A-Z_]* = '(?!conversation-)/.test(widgetSrc), false);

  const topic = (n, ms) => ({ key: `TOPIC:${n}`, label: n, lastModifiedMs: ms });
  const many = Array.from({ length: 9 }, (_, i) => topic(`t${i}`, (i + 1) * 1000));

  // no topic at all: only "new topic" is offered, and there is nothing to move into
  const empty = buildTopicMenuItems({ topics: [], groupIdleAtMs: {}, hasTopicOverride: true });
  assert.deepEqual(empty.items, []);
  assert.equal(empty.showNewTopic, true);
  assert.equal(empty.showMoveSubmenu, false);
  assert.equal(empty.showMore, false);
  assert.equal(empty.showRemove, true);

  // exactly the cap: eight rows and no overflow entry
  const atCap = buildTopicMenuItems({ topics: many.slice(0, 8), groupIdleAtMs: {} });
  assert.equal(atCap.items.length, 8);
  assert.equal(atCap.showMore, false);
  assert.equal(atCap.showMoveSubmenu, true);

  // one over the cap: still eight rows, plus the overflow entry
  const overCap = buildTopicMenuItems({ topics: many, groupIdleAtMs: {} });
  assert.equal(overCap.items.length, 8);
  assert.equal(overCap.showMore, true);

  // every row testid is derivable from its topic key, so the menu and the DOM agree by construction
  for (const item of overCap.items) {
    assert.equal(item.testid, `conversation-move-topic-item-${resolveTopicSlug(item.key)}`);
    assert.match(item.testid, /^conversation-move-topic-item-[a-z0-9]+(-[a-z0-9]+)*-[a-z0-9]+$/);
  }
  assert.notEqual(resolveTopicSlug('TOPIC:侧边栏话题甲'), resolveTopicSlug('TOPIC:侧边栏话题乙'));
  assert.equal(resolveTopicSlug('TOPIC:AGY侧边栏重构'), resolveTopicSlug('TOPIC:AGY侧边栏重构'));
  assert.equal(resolveTopicSlug(''), '');

  // recency ranks by the fresher of the conversation timestamp and the group idle anchor
  const ranked = sortTopicsByRecency([topic('stale', 100), topic('held', 50)], { 'TOPIC:held': 900 }, 8);
  assert.deepEqual(ranked.map(t => t.key), ['TOPIC:held', 'TOPIC:stale']);

  // INBOX and the naming placeholder are never offered as move targets
  // the placeholder is filtered in both spellings, and the literals are written out here on purpose:
  // asserting against the exported constant would let a wrong constant cancel itself out
  assert.deepEqual(sortTopicsByRecency([
    { key: 'INBOX', label: 'inbox', lastModifiedMs: 10_000 },
    { key: 'topic:@@naming', label: '…', lastModifiedMs: 10_000 },
    { key: 'TOPIC:@@naming', label: '…', lastModifiedMs: 9_000 },
    { key: 'TOPIC:real', label: 'real', lastModifiedMs: 1 },
  ], {}, 8).map(t => t.key), ['TOPIC:real']);

  // D24: "remove from topic" keys off the persisted override, not off the mere existence of topics
  assert.equal(buildTopicMenuItems({ topics: [topic('a', 1)], groupIdleAtMs: {}, hasTopicOverride: false }).showRemove, false);  assert.equal(buildTopicMenuItems({ topics: [topic('a', 1)], groupIdleAtMs: {} }).showRemove, false);

  assert.equal(buildTopicMenuItems({ topics: [topic('a', 1)], groupIdleAtMs: {}, hasTopicOverride: true, alreadyUnassigned: true }).showRemove, false);
});

// Criterion 5 plus the D28 gate: the inline naming flow is a state machine, and no state of it may put
// the placeholder topic on disk — provisional and revert both translate into an empty patch.
test('Inline topic naming never persists the placeholder and only commits a real topic key', () => {
  const entered = transitionTopicNaming(null, { type: 'enter', convId: 'c-1', previousEntry: { key: 'TOPIC:old', label: 'old' } });
  assert.equal(entered.state.phase, 'naming');
  assert.equal(entered.effect.type, 'provisional');
  assert.deepEqual(topicEffectToPatch(entered.effect), { updates: {}, remove: [] });
  assert.deepEqual(transitionTopicNaming(null, { type: 'enter', convId: '' }), { state: null, effect: null });

  const drafted = transitionTopicNaming(entered.state, { type: 'draft', value: '  两个   空格  ' });
  assert.equal(drafted.state.draft, '两个 空格');
  assert.equal(drafted.effect, null);

  const blankState = { ...entered.state, draft: '   ' };
  const blank = transitionTopicNaming(blankState, { type: 'commit', topics: [] });
  assert.equal(blank.state, blankState);
  assert.equal(blank.effect, null);

  const reserved = transitionTopicNaming({ ...entered.state, draft: 'inbox' }, { type: 'commit', topics: [] });
  assert.equal(reserved.effect, null);

  const created = transitionTopicNaming(drafted.state, { type: 'commit', topics: [{ key: 'TOPIC:other', label: 'Other' }] });
  assert.equal(created.state, null);
  assert.deepEqual(topicEffectToPatch(created.effect), { updates: { 'c-1': { key: 'TOPIC:两个 空格', label: '两个 空格' } }, remove: [] });
  assert.equal(created.effect.merged, false);

  const merged = transitionTopicNaming({ ...entered.state, draft: 'AGY侧边栏重构' }, {
    type: 'commit',
    topics: [{ key: 'TOPIC:agy侧边栏重构', label: 'AGY侧边栏重构' }],
  });
  assert.equal(merged.effect.merged, true);
  assert.equal(merged.effect.key, 'TOPIC:agy侧边栏重构');

  const cancelled = transitionTopicNaming(entered.state, { type: 'cancel' });
  assert.equal(cancelled.state, null);
  assert.deepEqual(topicEffectToPatch(cancelled.effect), { updates: {}, remove: [] });

  // unassign and undo reach the delete path instead of an empty-object override
  assert.deepEqual(topicEffectToPatch({ type: 'unassign', convId: 'c-9' }), { updates: {}, remove: ['c-9'] });
  assert.deepEqual(topicEffectToPatch({ type: 'restore', convId: 'c-9', entry: { key: 'TOPIC:back', label: 'back' } }), {
    updates: { 'c-9': { key: 'TOPIC:back', label: 'back' } },
    remove: [],
  });
  assert.deepEqual(topicEffectToPatch({ type: 'restore', convId: 'c-9' }), { updates: {}, remove: ['c-9'] });
  assert.equal(topicEffectToPatch({ type: 'assign' }), null);
  assert.equal(topicEffectToPatch({ type: 'bogus', convId: 'c-1' }), null);

  // the reserved inbox word is refused, and any other accepted name is stored under the TOPIC: prefix
  assert.equal(transitionTopicNaming({ ...entered.state, draft: 'INBOX' }, { type: 'commit', topics: [] }).effect, null);
  const prefixed = transitionTopicNaming({ ...entered.state, draft: 'TOPIC:已存在前缀' }, { type: 'commit', topics: [] });
  assert.equal(prefixed.effect.key, 'TOPIC:TOPIC:已存在前缀');
  assert.equal(prefixed.effect.key === PENDING_TOPIC_KEY, false);
});

// Standing defence for the class of residue that `rg -i snooze` cannot see: a copy key whose feature
// is gone, or a key that only the fallback table knows about, stays green forever unless reachability
// is asserted. Every published key must have at least one render-site consumer.
test('Every i18n copy key is consumed at a render site', () => {
  const i18nSrc = readFileSync(new URL('../compat/i18n.cjs', import.meta.url), 'utf8');
  const createI18n = require('../compat/i18n.cjs');
  const zh = createI18n('zh-CN');
  const keys = Object.keys(zh).filter(k => k !== 'labels');

  const sources = [
    '../compat/sidebar-widget.cjs',
    '../compat/runtime-ui.mjs',
    '../compat/preferences.mjs',
    '../sidecars/panel/main.mjs',
    '../sidecars/panel/collector.mjs',
    '../sidecars/panel/panel-page.mjs',
    '../skills/agy-sidebar-grouping/scripts/preview-grouping.mjs',
  ].map(spec => readFileSync(new URL(spec, import.meta.url), 'utf8')).join('\n');

  assert.equal(keys.length >= 40, true);
  for (const key of keys) {
    assert.equal(
      new RegExp(`\\bt\\.${key}\\b`).test(sources),
      true,
      `i18n key ${key} has no t.${key} consumer: dead copy left behind by a removed feature`,
    );
  }
});

// The whole-map write path is gone: topic changes reach the host only through the topicPatch bridge,
// and the "bridge missing" branch is surfaced instead of silently falling back to a clobbering write.
test('Renderer topic writes go through the bridge and never fall back to a whole-map write', () => {
  const widgetSrc = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');

  assert.equal(widgetSrc.includes('updatePrefs({ topicOverrides'), false);
  assert.equal(widgetSrc.includes('setPreferences({ topicOverrides'), false);
  assert.equal(widgetSrc.includes('host.patchTopics(patch)'), true);
  assert.equal(widgetSrc.includes('typeof host?.patchTopics !=='), true);
  assert.equal(widgetSrc.includes('t.ctxBridgeUnavailable'), true);

  // and no code path keeps a stale whole-map snapshot around to write back later
  assert.equal(/topicOverrides:\s*next\b/.test(widgetSrc), false);
});

// Regression guard for the bug widget fixed in 42a1850: the resolver rewrites an override key to the
// upper-case TOPIC: prefix, so a lower-case placeholder constant silently broke inline naming (no
// input box ever mounted) and let the ghost topic into the move list. Both spellings are asserted
// against literals here instead of against the constant alone.
test('Placeholder topic key matches what the resolver produces in both spellings', () => {
  const probe = [{ id: 'c-p', title: 'plain chat', statusGroup: 'idle', isUnread: false, updatedAtMs: 1, projectKey: 'p-x' }];
  const scoped = topicApi.assignRequirements(probe, {
    topicOverrides: { 'c-p': { key: 'topic:@@naming', label: '…' } },
    explicitTopicsOnly: true,
  });
  assert.equal(scoped[0].reqKey, 'TOPIC:@@naming');
  assert.equal(scoped[0].reqKey, PENDING_TOPIC_KEY);
  assert.equal(topicApi.isPendingTopicKey('topic:@@naming'), true);
  assert.equal(topicApi.isPendingTopicKey('TOPIC:@@naming'), true);
  assert.equal(topicApi.isPendingTopicKey('TOPIC:@@naming '), false);
  assert.equal(topicApi.isPendingTopicKey('TOPIC:real'), false);
  assert.equal(topicApi.isPendingTopicKey(''), false);

  // the header the render layer gates the inline input on has to carry the constant verbatim
  const items = topicApi.buildVirtualItemsForDims(probe, ['status', 'topic'], {
    nowMs: 1_800_000_000_000,
    topicOverrides: { 'c-p': { key: 'topic:@@naming', label: '…' } },
  });
  const ghost = items.find(x => x._agyKind === 'req-header');
  assert.ok(ghost);
  assert.equal(ghost._agyTopicKey, PENDING_TOPIC_KEY);
  assert.equal(items.some(x => x._agyKind === 'req-header' && x.label === '…'), true);

  // ... while a committed topic is offered normally
  assert.deepEqual(buildTopicMenuItems({
    topics: [{ key: 'topic:@@naming', label: '…', lastModifiedMs: 5 }, { key: 'TOPIC:real', label: 'real', lastModifiedMs: 1 }],
    groupIdleAtMs: {},
  }).items.map(t => t.key), ['TOPIC:real']);
});

// The seam the pure-function suite could not reach: proving the entries are actually attached to the
// menu node, in a stable position, exactly once, and without the "open without a tracked target"
// fallback. Without this a whole-map of correct logic can still render nothing at all.
test('Row context menu attaches the injected topic entries to the DOM tree', async () => {
  const widgetMount = require('../compat/sidebar-widget.cjs');
  const orig = {
    window: globalThis.window,
    document: globalThis.document,
    KeyboardEvent: globalThis.KeyboardEvent,
    MouseEvent: globalThis.MouseEvent,
    observer: globalThis.MutationObserver,
    raf: globalThis.requestAnimationFrame,
    interval: globalThis.setInterval,
    clear: globalThis.clearInterval,
    warn: console.warn,
  };
  const warns = [];
  const patches = [];
  let moCallback = null;
  class FakeEvent {
    constructor(type, init = {}) {
      this.type = type;
      Object.assign(this, init);
    }
    preventDefault() {}
    stopPropagation() {}
  }

  const matches = (node, selector) => selector.split(',').map(part => part.trim()).some(part => {
    const attrs = [...part.matchAll(/\[([a-z-]+)="([^"]+)"\]/g)];
    if (!attrs.length) return false;
    return attrs.every(m => String(node.getAttribute(m[1]) ?? node[m[1]] ?? '') === m[2]);
  });
  const mkNode = (tag, attrs = {}) => {
    const node = {
      tagName: String(tag).toUpperCase(),
      children: [],
      parentNode: null,
      get parentElement() { return this.parentNode; },
      attrs: { ...attrs },
      style: {},
      id: attrs.id || '',
      textContent: attrs.text || '',
      listeners: new Map(),
      classList: { add() {}, remove() {}, contains: () => false },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) {
        c.parentNode = this;
        this.children.push(c);
        return c;
      },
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
      addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); },
      removeEventListener() {},
      contains(other) {
        if (other === this) return true;
        return this.children.some(c => c.contains?.(other));
      },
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
      getBoundingClientRect: () => ({ x: 10, y: 10, left: 10, top: 10, right: 120, bottom: 40, width: 110, height: 30 }),
    };
    return node;
  };

  // the store is authoritative after a write, which is what the real bridge does: patchTopics lands the
  // delta and setPreferences answers with the whole map. Without it a second click on a menu row that
  // outlived its own override could never observe the "nothing to restore" state.
  const topicStore = {
    overrides: {
      'conv-ctx-1': { key: 'TOPIC:已有话题', label: '已有话题' },
      'conv-ctx-2': { key: 'TOPIC:已有话题', label: '已有话题' },
    },
  };

  const row = mkNode('div', { 'data-testid': 'conversation-row-sidebar', 'data-cascade-id': 'conv-ctx-1' });
  const kebab = mkNode('button', { 'data-testid': 'conversation-kebab' });
  row.appendChild(kebab);

  const menu = mkNode('div', { role: 'menu' });
  const nativeOrder = [
    'conversation-rename-menu-item', 'conversation-pin-menu-item', 'conversation-mark-read-menu-item',
    'conversation-copy-submenu', 'conversation-split-submenu', 'conversation-archive-menu-item', 'conversation-delete-menu-item',
  ];
  for (const testid of nativeOrder) menu.appendChild(mkNode('div', { role: 'menuitem', 'data-testid': testid }));

  const listEl = mkNode('div', { 'data-testid': 'conversation-list-sidebar' });
  listEl.__reactFiber$ctx = {
    type: () => ({ $$typeof: Symbol.for('react.element'), type: 'div', props: {} }),
    memoizedProps: { surface: 'sidebar', items: [], subtitleContext: { setting: 'on', groupBy: 'status' } },
    return: null,
  };
  const varsHost = mkNode('div', { class: 'agy-layout-vars' });
  const body = mkNode('body');
  body.appendChild(row);
  body.appendChild(menu);
  body.appendChild(listEl);
  body.appendChild(varsHost);

  const doc = {
    body,
    head: mkNode('head'),
    documentElement: mkNode('html'),
    createElement: tag => mkNode(tag),
    createElementNS: (_ns, tag) => mkNode(tag),
    getElementById: id => [varsHost, listEl, menu].find(n => n.id === id) || body.children.find(n => n.id === id) || null,
    querySelector: sel => body.querySelector(sel),
    querySelectorAll: sel => body.querySelectorAll(sel),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  };

  const win = {
    location: { pathname: '/c/conv-ctx-1', href: 'http://127.0.0.1:63280/c/conv-ctx-1' },
    innerWidth: 1200,
    innerHeight: 800,
    handlers: new Map(),
    addEventListener(type, fn, capture) { if (!this.handlers.has(type)) this.handlers.set(type, new Set()); this.handlers.get(type).add(fn); },
    removeEventListener(type, fn) { this.handlers.get(type)?.delete(fn); },
    emit(type, event) { for (const fn of this.handlers.get(type) || []) fn(event); },
    dispatchEvent() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: cb => { cb(); return 1; },
    __agyProjectSidebarHost: {
      getTree: async () => ({
        projects: [{ id: 'p1', name: 'Alpha' }],
        conversations: [
          { id: 'conv-ctx-1', title: '1116 | 功能 | COC-9 ctx case', statusGroup: 'idle', isUnread: false, updatedAtMs: Date.now(), projectKey: 'p1' },
          { id: 'conv-ctx-2', title: '1116 | 设计 | COC-9 sibling', statusGroup: 'idle', isUnread: false, updatedAtMs: Date.now() - 60_000, projectKey: 'p1' },
        ],
        preferences: {
          groupByDimensions: ['status', 'topic'],
          inboxEnabled: true,
          collapsedGroupKeys: [],
          topicOverrides: topicStore.overrides,
          groupIdleAtMs: {},
          language: 'zh-CN',
        },
      }),
      setPreferences: async patch => ({ ...patch, topicOverrides: { ...topicStore.overrides } }),
      patchTopics: async input => {
        patches.push(input);
        for (const [id, entry] of Object.entries(input?.updates || {})) topicStore.overrides[id] = entry;
        for (const id of input?.remove || []) delete topicStore.overrides[id];
        return {};
      },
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
  console.warn = (...args) => { warns.push(args.join(' ')); };

  try {
    // convergence is polled through observable state instead of a fixed sleep, so the case cannot
    // flake on a slow machine and still fails loudly when the sync wiring is missing
    const tick = () => new Promise(resolve => setImmediate(resolve));
    const ctxNodes = () => menu.querySelectorAll('[data-agy-ctx="true"]');

    widgetMount({ updateConversationAnnotations: () => ({}) });
    for (let i = 0; i < 8 && !win.__agyProjectSidebarDiag?.().bridgeAvailable; i += 1) await tick();
    assert.equal(win.__agyProjectSidebarDiag().bridgeAvailable, true, 'renderer bridge never came up');

    // the initial mount sync legitimately warns (no row menu has been opened yet); only a warn after
    // the menu was opened with a known target would mean the tracking path is broken
    const warnsBefore = warns.length;
    // the mount-time sync legitimately runs before any row menu exists; only what happens after the
    // menu was opened with a known target is a defect signal
    const mountDiag = win.__agyProjectSidebarDiag();
    win.emit('pointerdown', { target: kebab });
    moCallback?.();
    for (let i = 0; i < 8 && ctxNodes().length < 2; i += 1) {
      await tick();
      moCallback?.();
    }

    const diagAfterOpen = win.__agyProjectSidebarDiag();
    assert.equal(diagAfterOpen.contextConvId, 'conv-ctx-1');
    assert.equal(diagAfterOpen.bridgeAvailable, true);
    assert.equal(diagAfterOpen.lastError ?? null, null);
    assert.equal(diagAfterOpen.menusSeen > mountDiag.menusSeen, true, `menu open was never observed: ${JSON.stringify(diagAfterOpen)}`);

    // passes counts sync runs while nodes counts attached entries. This block requires the nodes
    // sample to run AFTER the showMoveSubmenu branch (widget 0d1c5a1): moving that sample back above
    // the branch makes `after.nodes === before.nodes` hold vacuously on the first pass (dom=2, diag=1),
    // so these assertions are the order guard, not a snapshot of the current layout.
    const diagBeforeExtra = win.__agyProjectSidebarDiag();
    moCallback?.();
    await tick();
    const diagAfterExtra = win.__agyProjectSidebarDiag();
    assert.equal(diagAfterExtra.passes, diagBeforeExtra.passes + 1, `passes must advance one per sync: ${JSON.stringify({ diagBeforeExtra, diagAfterExtra })}`);
    assert.equal(diagAfterExtra.nodes, diagBeforeExtra.nodes, `nodes moved on a no-op sync, so it is not the entry count: ${JSON.stringify({ diagBeforeExtra, diagAfterExtra })}`);
    assert.equal(diagAfterExtra.nodes, ctxNodes().length, `diag.nodes must equal the DOM entry count: ${JSON.stringify(diagAfterExtra)}`);
    assert.equal(diagAfterExtra.injected, diagAfterExtra.nodes, `legacy injected alias must report nodes, not passes: ${JSON.stringify(diagAfterExtra)}`);

    const injected = ctxNodes();
    const ids = injected.map(n => n.getAttribute('data-testid'));
    // unified gate (verifier #233): at least one entry always, and the move submenu additionally
    // appears because this harness seeded an existing topic override
    assert.equal(injected.length >= 2, true, `injected=${injected.length} (${ids.join(',')}); warns=${warns.join(' | ') || 'none'}`);
    assert.equal(ids.includes('conversation-new-topic-menu-item'), true);
    assert.equal(ids.includes('conversation-move-topic-submenu'), true);

    const slots = menu.children.map(n => n.getAttribute('data-testid'));
    assert.equal(slots.indexOf('conversation-new-topic-menu-item') < slots.indexOf('conversation-copy-submenu'), true);

    // #145 + topic-inner-pin: the injected block reads 新建话题 → 移动到话题 → 话题内置顶 → 移出本话题
    assert.deepEqual(ids, [
      'conversation-new-topic-menu-item', 'conversation-move-topic-submenu', 'conversation-pin-in-topic-menu-item', 'conversation-remove-topic-menu-item',
    ], 'exactly one of each first-level topic entry, in contract order');
    assert.equal(slots.indexOf('conversation-remove-topic-menu-item') > slots.indexOf('conversation-move-topic-submenu'), true);
    assert.equal(slots.indexOf('conversation-remove-topic-menu-item') < slots.indexOf('conversation-copy-submenu'), true, 'the promoted row may not spill past the Host tail');

    // re-entrant syncs must not stack a second copy of anything
    moCallback?.();
    win.emit('pointerdown', { target: kebab });
    moCallback?.();
    await tick();
    assert.deepEqual(
      ctxNodes().map(n => n.getAttribute('data-testid')).sort(),
      ids.slice().sort(),
    );

    // #139-3 / #139-4: drive the live nodes, so the promoted row is proven reachable exactly once
    // (the remount below tears this mount down, and a detached node belongs to a dead closure).
    const moveRow = injected[1];
    for (const fn of moveRow.listeners.get('click') || []) fn({ preventDefault() {}, stopPropagation() {} });
    const pop = body.children.find(n => n.id === 'agy-move-topic-popover');
    assert.ok(pop, 'clicking 移动到话题 must open the move popover');
    const popIds = pop.children.map(n => n.getAttribute('data-testid') ?? '');
    assert.equal(popIds.every(id => id.startsWith('conversation-move-topic-item-')), true, `the popover offers move targets only: ${popIds.join(',')}`);
    assert.equal(popIds.filter(id => id === 'conversation-remove-topic-menu-item').length, 0, '移出本话题 must not be re-offered inside the move popover');

    const removeRow = injected.find(n => n.getAttribute('data-testid') === 'conversation-remove-topic-menu-item');
    assert.ok(removeRow, 'remove row must be present in injected menu items');
    for (const fn of removeRow.listeners.get('click') || []) fn({ preventDefault() {}, stopPropagation() {} });
    assert.deepEqual(patches, [{ updates: {}, remove: ['conv-ctx-1'] }], 'the first-level row writes an unassign delta through the bridge');
    assert.equal(body.children.some(n => n.id === 'agy-move-topic-popover'), false, 'the action must close the move popover it left open');
    const toast = body.children.filter(n => n.id === 'agy-inbox-toast').at(-1);
    assert.ok(toast, 'the action must confirm itself with a toast');
    const undo = toast.querySelector('[data-testid="agy-inbox-undo-button"]');
    assert.ok(undo, 'a row that had a persisted override is restorable, so the toast must carry undo');
    for (const fn of undo.listeners.get('click') || []) fn({ preventDefault() {}, stopPropagation() {} });
    assert.deepEqual(
      patches[1],
      { updates: { 'conv-ctx-1': { key: 'TOPIC:已有话题', label: '已有话题' } }, remove: [] },
      'undo has to put the exact previous entry back, not re-derive it',
    );

    // #167 裁定 1 + 2: the injected row stays in the Host menu until the next sync, so a user can click it
    // again after the removal already landed. The write is still owed, but there is nothing left to
    // restore, so the confirmation must stop offering an undo button for it.
    for (const fn of removeRow.listeners.get('click') || []) fn({ preventDefault() {}, stopPropagation() {} });
    await tick();
    const reRemoved = body.children.filter(n => n.id === 'agy-inbox-toast').at(-1);
    assert.ok(reRemoved?.querySelector('[data-testid="agy-inbox-undo-button"]'), 'the entry the undo restored is there to lose a second time');
    for (const fn of removeRow.listeners.get('click') || []) fn({ preventDefault() {}, stopPropagation() {} });
    assert.equal(patches.length, 4, `every click owes exactly one delta, and a stale row is not a no-op: ${JSON.stringify(patches)}`);
    const stale = patches[3];
    assert.deepEqual(stale, { updates: {}, remove: ['conv-ctx-1'] }, 'the stale row still removes itself through the bridge');
    assert.equal('conv-ctx-1' in stale.updates, false, 'an empty previous may never leave a key in updates, or the read side still counts the row as an explicit topic member');
    const staleToasts = body.children.filter(n => n.id === 'agy-inbox-toast');
    assert.equal(staleToasts.length, 1, `a new confirmation replaces the previous one instead of stacking: ${staleToasts.length}`);
    assert.equal(staleToasts[0].querySelector('[data-testid="agy-inbox-undo-button"]'), null, 'nothing was lost, so the toast may not promise to bring it back');
    const rowLabel = removeRow.children.map(c => c.textContent).join('');
    assert.ok(rowLabel, 'the promoted row must render its own label, or the toast comparison below proves nothing');
    assert.equal(staleToasts[0].children.map(c => c.textContent).includes(rowLabel), true, `the stale confirmation has to name the promoted row: ${JSON.stringify({ toast: staleToasts[0].children.map(c => c.textContent), rowLabel })}`);

    // the naming gate further down asserts that entering naming writes nothing, so start it from an empty log
    patches.length = 0;

    // remount against a conversation set without any topic override: the conditional entry must be
    // reclaimed and nodes must drop to the single unconditional entry (not stay pinned at 2)
    topicStore.overrides = {};
    win.__agyProjectSidebarDispose();
    assert.equal(ctxNodes().length, 0, 'dispose must detach every injected entry');
    assert.equal(win.__agyProjectSidebarDiag, undefined, 'dispose must drop the diagnostic hook');
    win.__agyProjectSidebarHost.getTree = async () => ({
      projects: [{ id: 'p1', name: 'Alpha' }],
      conversations: [
        { id: 'conv-ctx-1', title: 'plain row without a topic', statusGroup: 'idle', isUnread: false, updatedAtMs: Date.now(), projectKey: 'p1' },
      ],
      preferences: {
        groupByDimensions: ['status', 'topic'],
        inboxEnabled: true,
        collapsedGroupKeys: [],
        topicOverrides: {},
        groupIdleAtMs: {},
        language: 'zh-CN',
      },
    });
    widgetMount({ updateConversationAnnotations: () => ({}) });
    for (let i = 0; i < 8 && !win.__agyProjectSidebarDiag?.().bridgeAvailable; i += 1) await tick();
    // the remount's own sync legitimately runs with no tracked target yet
    const warnsAfterRemount = warns.length;
    win.emit('pointerdown', { target: kebab });
    moCallback?.();
    await tick();
    assert.deepEqual(ctxNodes().map(n => n.getAttribute('data-testid')), ['conversation-new-topic-menu-item']);
    assert.equal(win.__agyProjectSidebarDiag().contextConvId, 'conv-ctx-1');
    assert.equal(
      warns.slice(warnsAfterRemount).filter(w => /without a tracked conversation target/.test(w)).length,
      0,
      `remount lost the tracked target: ${warns.slice(warnsAfterRemount).join(' | ')}`,
    );
    assert.equal(win.__agyProjectSidebarDiag().nodes, 1, `nodes must follow the reclaimed submenu: ${JSON.stringify(win.__agyProjectSidebarDiag())}`);

    // the tracked-target fallback must not have fired at any point after the first open either
    assert.equal(
      warns.slice(warnsBefore).filter(w => /without a tracked conversation target/.test(w)).length,
      1,
      `target tracking regressed between opens: ${warns.slice(warnsBefore).join(' | ')}`,
    );

    // activating "new topic and assign" enters the naming phase without touching the store (D28)
    const newTopicItem = menu.querySelector('[data-testid="conversation-new-topic-menu-item"]');
    for (const fn of newTopicItem.listeners.get('click') || []) fn({ preventDefault() {}, stopPropagation() {} });
    assert.equal(win.__agyProjectSidebarDiag().topicNamingPhase, 'naming');
    assert.deepEqual(patches, []);

    // disposal must remove every injected node and drop the diagnostic hook
    win.__agyProjectSidebarDispose();
    assert.equal(ctxNodes().length, 0);
    assert.equal(win.__agyProjectSidebarDiag, undefined);
  } finally {
    globalThis.window?.__agyProjectSidebarDispose?.();
    globalThis.window = orig.window;
    // a widget callback can still be in flight here; keep a harmless document so late cleanup cannot
    // crash the runner, while all real assertions above already ran against the harness document
    globalThis.document = orig.document ?? {
      body: null,
      head: null,
      documentElement: null,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
      createElement: () => null,
      createElementNS: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
    };
    globalThis.KeyboardEvent = orig.KeyboardEvent ?? FakeEvent;
    globalThis.MouseEvent = orig.MouseEvent ?? FakeEvent;
    globalThis.MutationObserver = orig.observer;
    globalThis.requestAnimationFrame = orig.raf;
    globalThis.setInterval = orig.interval;
    globalThis.clearInterval = orig.clear;
    console.warn = orig.warn;
  }
});

// RM-b (board #188): the overlay row menu derives 移动到话题 from the catalog length and 移出本话题
// from the override flags, and the two branches at compat/sidebar-widget.cjs:4001 / :4007 are
// independent. The reachable "catalog empty while an override still exists" state is a pending
// placeholder key: collectTopicCatalog skips it (:3489) while conversationHasTopicOverride only
// excludes INBOX (:3465) and conversationAlreadyUnassigned requires it (:3460).
test('Row context menu keeps the remove entry when the pending placeholder leaves the catalog empty', async () => {
  const widgetMount = require('../compat/sidebar-widget.cjs');
  const orig = {
    window: globalThis.window,
    document: globalThis.document,
    KeyboardEvent: globalThis.KeyboardEvent,
    MouseEvent: globalThis.MouseEvent,
    observer: globalThis.MutationObserver,
    raf: globalThis.requestAnimationFrame,
    interval: globalThis.setInterval,
    clear: globalThis.clearInterval,
    warn: console.warn,
  };
  const PENDING = 'TOPIC:@@naming';

  const matches = (node, selector) => selector.split(',').map(part => part.trim()).some(part => {
    const attrs = [...part.matchAll(/\[([a-z-]+)="([^"]+)"\]/g)];
    if (!attrs.length) return false;
    return attrs.every(m => String(node.getAttribute(m[1]) ?? node[m[1]] ?? '') === m[2]);
  });
  const mkNode = (tag, attrs = {}) => {
    const node = {
      tagName: String(tag).toUpperCase(),
      children: [],
      parentNode: null,
      get parentElement() { return this.parentNode; },
      attrs: { ...attrs },
      style: {},
      id: attrs.id || '',
      textContent: attrs.text || '',
      listeners: new Map(),
      classList: { add() {}, remove() {}, contains: () => false },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); },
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
      addEventListener(type, fn) { if (!this.listeners.has(type)) this.listeners.set(type, new Set()); this.listeners.get(type).add(fn); },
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
      getBoundingClientRect: () => ({ x: 10, y: 10, left: 10, top: 10, right: 120, bottom: 40, width: 110, height: 30 }),
    };
    return node;
  };

  let overrides = { 'conv-rm-b': { key: 'TOPIC:catalog', label: 'CATALOG' } };
  const tree = () => ({
    projects: [{ id: 'p1', name: 'Alpha' }],
    conversations: [
      { id: 'conv-rm-b', title: '1225 | 调试 | COC-9 pending catalog case', statusGroup: 'idle', isUnread: false, updatedAtMs: Date.now(), projectKey: 'p1' },
    ],
    preferences: {
      groupByDimensions: ['status', 'topic'],
      inboxEnabled: true,
      collapsedGroupKeys: [],
      topicOverrides: overrides,
      groupIdleAtMs: {},
      language: 'zh-CN',
    },
  });

  const row = mkNode('div', { 'data-testid': 'conversation-row-sidebar', 'data-cascade-id': 'conv-rm-b' });
  const kebab = mkNode('button', { 'data-testid': 'conversation-kebab' });
  row.appendChild(kebab);
  const menu = mkNode('div', { role: 'menu' });
  for (const testid of ['conversation-rename-menu-item', 'conversation-copy-submenu']) {
    menu.appendChild(mkNode('div', { role: 'menuitem', 'data-testid': testid }));
  }
  const listEl = mkNode('div', { 'data-testid': 'conversation-list-sidebar' });
  listEl.__reactFiber$ctx = {
    type: () => ({ $$typeof: Symbol.for('react.element'), type: 'div', props: {} }),
    memoizedProps: { surface: 'sidebar', items: [], subtitleContext: { setting: 'on', groupBy: 'status' } },
    return: null,
  };
  const varsHost = mkNode('div', { class: 'agy-layout-vars' });
  const body = mkNode('body');
  for (const n of [row, menu, listEl, varsHost]) body.appendChild(n);

  const doc = {
    body,
    head: mkNode('head'),
    documentElement: mkNode('html'),
    createElement: tag => mkNode(tag),
    createElementNS: (_ns, tag) => mkNode(tag),
    getElementById: id => [varsHost, listEl, menu].find(n => n.id === id) || body.children.find(n => n.id === id) || null,
    querySelector: sel => body.querySelector(sel),
    querySelectorAll: sel => body.querySelectorAll(sel),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  };

  const win = {
    location: { pathname: '/c/conv-rm-b', href: `http://127.0.0.1:63280/c/conv-rm-b` },
    innerWidth: 1200,
    innerHeight: 800,
    handlers: new Map(),
    addEventListener(type, fn) { if (!this.handlers.has(type)) this.handlers.set(type, new Set()); this.handlers.get(type).add(fn); },
    removeEventListener(type, fn) { this.handlers.get(type)?.delete(fn); },
    emit(type, event) { for (const fn of this.handlers.get(type) || []) fn(event); },
    dispatchEvent() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: cb => { cb(); return 1; },
    __agyProjectSidebarHost: {
      getTree: async () => tree(),
      setPreferences: async patch => ({ ...patch, topicOverrides: { ...overrides } }),
      patchTopics: async () => ({}),
    },
  };
  win.window = win;
  win.top = win;

  class FakeEvent {
    constructor(type, init = {}) { this.type = type; Object.assign(this, init); }
    preventDefault() {}
    stopPropagation() {}
  }
  globalThis.KeyboardEvent = FakeEvent;
  globalThis.MouseEvent = FakeEvent;
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.MutationObserver = class { constructor(cb) { this.cb = cb; } observe() { globalThis.__rmObserver = this.cb; } disconnect() {} };
  globalThis.requestAnimationFrame = cb => { cb(); return 1; };
  globalThis.setInterval = () => 1;
  globalThis.clearInterval = () => {};

  const tick = () => new Promise(resolve => setImmediate(resolve));
  const ctxNodes = () => menu.querySelectorAll('[data-agy-ctx="true"]');
  const ids = () => ctxNodes().map(n => n.getAttribute('data-testid'));
  // every pass of the sync is idempotent, so convergence is polled on the observable entry set
  // instead of a fixed sleep: the first pass may still run on an unhydrated preference map, and the
  // wanted set is asserted verbatim afterwards, never used as a loose predicate.
  const openMenu = async (want) => {
    win.emit('pointerdown', { target: kebab });
    let seen = ids();
    for (let i = 0; i < 12 && JSON.stringify(seen) !== JSON.stringify(want); i += 1) {
      globalThis.__rmObserver?.();
      seen = ids();
      if (JSON.stringify(seen) !== JSON.stringify(want)) await tick();
    }
    return seen;
  };

  try {
    widgetMount({ updateConversationAnnotations: () => ({}) });
    for (let i = 0; i < 8 && !win.__agyProjectSidebarDiag?.().bridgeAvailable; i += 1) await tick();
    assert.equal(win.__agyProjectSidebarDiag().bridgeAvailable, true, 'renderer bridge never came up');
    const before = await openMenu([
      'conversation-new-topic-menu-item', 'conversation-move-topic-submenu', 'conversation-pin-in-topic-menu-item', 'conversation-remove-topic-menu-item',
    ]);
    assert.deepEqual(before, [
      'conversation-new-topic-menu-item', 'conversation-move-topic-submenu', 'conversation-pin-in-topic-menu-item', 'conversation-remove-topic-menu-item',
    ], 'the seeded catalog topic is what makes this a real before/after pair, not a menu that never renders');

    win.__agyProjectSidebarDispose();
    assert.equal(ctxNodes().length, 0, 'dispose must detach every injected entry before the pending pass');

    overrides = { 'conv-rm-b': { key: PENDING, label: '…' } };
    widgetMount({ updateConversationAnnotations: () => ({}) });
    for (let i = 0; i < 8 && !win.__agyProjectSidebarDiag?.().bridgeAvailable; i += 1) await tick();
    const after = await openMenu([
      'conversation-new-topic-menu-item', 'conversation-remove-topic-menu-item',
    ]);
    assert.deepEqual(after, [
      'conversation-new-topic-menu-item', 'conversation-remove-topic-menu-item',
    ], 'an empty catalog may not swallow the promoted remove row');
    assert.equal(
      menu.querySelector('[data-testid="conversation-move-topic-submenu"][data-agy-ctx="true"]'),
      null,
      'the else branch must reclaim a move submenu that survived from the previous state',
    );
    assert.equal(win.__agyProjectSidebarDiag().nodes, 2, `diag.nodes must follow the reclaimed submenu: ${JSON.stringify(win.__agyProjectSidebarDiag())}`);
    assert.equal(win.__agyProjectSidebarDiag().contextConvId, 'conv-rm-b');
    const slots = menu.children.map(n => n.getAttribute('data-testid')).filter(Boolean);
    assert.deepEqual(
      slots,
      [
        'conversation-rename-menu-item',
        'conversation-new-topic-menu-item', 'conversation-remove-topic-menu-item',
        'conversation-copy-submenu',
      ],
      'the remove row is promoted to the first level and stays ahead of the native tail it is inserted before',
    );
    assert.equal(
      slots.indexOf('conversation-remove-topic-menu-item') < slots.indexOf('conversation-copy-submenu'),
      true,
      'the reclaimed submenu slot may not push the promoted row past the Host tail',
    );
  } finally {
    globalThis.window?.__agyProjectSidebarDispose?.();
    globalThis.window = orig.window;
    globalThis.document = orig.document ?? {
      body: null,
      head: null,
      documentElement: null,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
      createElement: () => null,
      createElementNS: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
    };
    globalThis.KeyboardEvent = orig.KeyboardEvent ?? FakeEvent;
    globalThis.MouseEvent = orig.MouseEvent ?? FakeEvent;
    globalThis.MutationObserver = orig.observer;
    globalThis.requestAnimationFrame = orig.raf;
    globalThis.setInterval = orig.interval;
    globalThis.clearInterval = orig.clear;
    console.warn = orig.warn;
  }
});
