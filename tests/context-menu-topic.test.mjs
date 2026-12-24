import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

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
  assert.equal(layout.some(x => x.type === 'row' && x.cascadeId === 'r-done' && x.groupId === 'inbox'), true);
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
