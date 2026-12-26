import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { makeRendererSource, RuntimeUi, validTarget, discoverTargets, DebugPortError, relaunchDue } from '../compat/runtime-ui.mjs';
import { DEFAULT_PREFERENCES, PreferencesStore, VALID_DIMENSIONS } from '../compat/preferences.mjs';

const require = createRequire(import.meta.url);

test('renderer source strictly isolates namespaces, removes custom bars, and supports multi-select Group By', () => {
  const i18n = readFileSync(new URL('../compat/i18n.cjs', import.meta.url), 'utf8');
  const widget = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');
  const src = makeRendererSource(i18n, widget, 'owner-1', 1000);

  assert.equal(src.includes('__agPulse'), false);
  assert.equal(src.includes('ag-pulse-status-bar'), false);
  assert.equal(src.includes('agy-ps-drawer'), false);
  assert.equal(src.includes('agy-ps-restore-pill'), false);
  assert.equal(src.includes('agy-project-sidebar-filter-bar'), false);
  assert.equal(src.includes('agy-req-groups-viewport'), false);
  assert.equal(src.includes('agy-req-row'), false);
  assert.equal(src.includes('__agyProjectSidebarCallV1'), true);
  assert.equal(src.includes('agy-group-by-option-topic'), true);
  assert.equal(src.includes('customize-group-by-option-'), true);
  assert.equal(src.includes('group-by-submenu-trigger'), true);
  assert.equal(src.includes('data-agy-order'), true);
  assert.equal(src.includes('buildVirtualItemsForDims'), true);
  assert.equal(src.includes("surface === 'sidebar'"), true);
  assert.equal(src.includes("subtitleContext?.setting === 'on'"), true);
  assert.equal(src.includes('agy-group-mark-read'), true);
  assert.equal(src.includes('updateConversationAnnotations'), true);

  assert.equal(validTarget({
    type: 'page',
    url: 'https://127.0.0.1:63280/c/11111111-1111-1111-1111-111111111111',
    webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1',
  }, 9222), true);

  assert.equal(validTarget({
    type: 'page',
    url: 'http://localhost:58005/?token=secret',
    webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/2',
  }, 9222), false);

  const createI18n = require('../compat/i18n.cjs');
  assert.equal(createI18n('zh-CN').labels.topic, '话题');
  assert.equal(createI18n('zh-CN').markGroupRead, '本组全部标为已读');
  assert.equal(createI18n('en').labels.topic, 'Topics');
  assert.equal(createI18n('en').labels.status, 'Status');
  assert.equal(createI18n('en').markGroupRead, 'Mark group as read');
});

test('PreferencesStore validates multi-select groupByDimensions and persists atomically', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-pref-'));
  try {
    const store = new PreferencesStore(join(dir, 'preferences.json'));
    const initial = await store.get();
    assert.deepEqual(initial, DEFAULT_PREFERENCES);
    assert.deepEqual(DEFAULT_PREFERENCES, {
      language: 'zh-CN',
      groupByDimensions: null,
      collapsedGroupKeys: [],
      showArchived: false,
      inboxEnabled: true,
      inboxEnabledAtMs: 0,
      inboxUnreadSinceMs: 0,
      inboxAutoRetireHours: 24,
      inboxSettled: {},
      inboxFollowUp: {},
      inboxReminders: {},
      explicitTopicsOnly: true,
      topicOverrides: {},
      pinnedTopics: [],
      topicPinnedIds: [],
      groupIdleAtMs: {},
      inboxCompactLatest: false,
      compactSingleLine: true,
      attentionShortcut: 'Alt+Shift+J',
      mermaidRenderEnabled: true,
    });
    await store.set({ mermaidRenderEnabled: false });
    await store.set({ attentionShortcut: 'Ctrl+Shift+Y' });
    assert.equal((await store.get()).mermaidRenderEnabled, false);
    await store.set({ mermaidRenderEnabled: true });
    assert.equal((await store.get()).attentionShortcut, 'Ctrl+Shift+Y');
    assert.equal((await store.set({ attentionShortcut: 'J' })).attentionShortcut, 'Ctrl+Shift+Y');
    assert.equal((await store.set({ attentionShortcut: '' })).attentionShortcut, '');

    const updated = await store.set({
      language: 'en',
      groupByDimensions: ['status', 'requirement', 'status', 'invalid_dim'],
      collapsedGroupKeys: ['status:idle/req:ISSUE:MUL-797', 'status:idle/req:ISSUE:MUL-797', 'status:idle/req:ISSUE:Q137'],
      showArchived: true,
      inboxEnabled: true,
      inboxEnabledAtMs: 1700000000123,
      inboxAutoRetireHours: 48,
      inboxSettled: { 'c-1': { atMs: 1700000100000, updatedMs: 1700000090000 }, bad: 'nope' },
      inboxFollowUp: { 'c-2': 1700000200000, bad: -5 },
      inboxSnoozed: { 'c-3': { untilMs: 1700005000000, setAtMs: 1700000300000, updatedMs: 1700000000000 } },
      groupIdleAtMs: { 'topic:a': 1700000400000, bad: -5, half: 1.5, future: Date.now() + 86_400_000, ['t'.repeat(320)]: 1700000400002, ['u'.repeat(321)]: 1700000400003 },
    });
    assert.equal(updated.language, 'en');
    assert.deepEqual(updated.groupByDimensions, ['status', 'topic']);
    assert.deepEqual(updated.collapsedGroupKeys, ['status:idle/req:ISSUE:MUL-797', 'status:idle/req:ISSUE:Q137']);
    assert.equal(updated.showArchived, true);
    assert.equal(updated.inboxEnabledAtMs, 1700000000123);
    assert.equal(updated.inboxAutoRetireHours, 48);
    assert.deepEqual(updated.inboxSettled, { 'c-1': { atMs: 1700000100000, updatedMs: 1700000090000 } });
    assert.deepEqual(updated.inboxFollowUp, { 'c-2': 1700000200000 });
    // inboxSnoozed was retired with the Snooze feature: an unknown key must not survive a write,
    // and the persisted shape must equal the default shape exactly.
    assert.equal(Object.prototype.hasOwnProperty.call(updated, 'inboxSnoozed'), false);
    assert.deepEqual(Object.keys(updated).sort(), Object.keys(DEFAULT_PREFERENCES).sort());
    assert.deepEqual(updated.groupIdleAtMs, { 'topic:a': 1700000400000, ['t'.repeat(320)]: 1700000400002 });

    const cleared = await store.set({ groupByDimensions: [] });
    assert.deepEqual(cleared.groupByDimensions, []);

    const reset = await store.set({ groupByDimensions: null });
    assert.equal(reset.groupByDimensions, null);

    const invalid = await store.set({ language: 'fr', groupByDimensions: 'bad', collapsedGroupKeys: [123, ''], inboxAutoRetireHours: 99 });
    assert.equal(invalid.language, 'en');
    assert.equal(invalid.groupByDimensions, null);
    assert.deepEqual(invalid.collapsedGroupKeys, []);
    assert.equal(invalid.inboxAutoRetireHours, 48);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('upgrading preserves existing unread items past the read deadline without backfilling older history', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-unread-'));
  try {
    const file = join(dir, 'preferences.json');
    const store = new PreferencesStore(file);
    const now = 1_800_000_000_000;
    const hr = 3600000;
    await store.set({ inboxEnabledAtMs: now - 72 * hr });
    await store.initializeInbox(now);
    await new PreferencesStore(file).initializeInbox(now + 48 * hr);
    const prefs = await store.get();
    assert.equal(prefs.inboxUnreadSinceMs, now - 24 * hr);
    const { buildVirtualItemsForDims } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
    const chats = [
      { id: 'older', updatedAtMs: now - 25 * hr, isUnread: true },
      { id: 'pending', updatedAtMs: now - 23 * hr, isUnread: true },
      { id: 'manual', updatedAtMs: now - 90 * hr, markedAsUnread: true },
      { id: 'read', updatedAtMs: now - 23 * hr },
    ];
    const inbox = { enabledAtMs: prefs.inboxEnabledAtMs, unreadSinceMs: prefs.inboxUnreadSinceMs };
    const render = () => buildVirtualItemsForDims(chats, ['status'], { inbox, nowMs: now + 48 * hr });
    assert.deepEqual(render().find(i => i.id === 'header-inbox')._agyUnreadIds.sort(), ['manual', 'pending']);
    chats[1].isUnread = false;
    assert.deepEqual(render().find(i => i.id === 'header-inbox')._agySettleableIds, ['manual']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('session reminders survive reload, suppress attention until due and yield to pending approvals', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-reminder-'));
  const file = join(dir, 'preferences.json');
  const { buildVirtualItemsForDims, resolveRevealPlan } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
  const nowMs = 1_800_000_000_000;
  const due = nowMs + 1800000;
  try {
    const store = new PreferencesStore(file);
    await Promise.all([
      store.patchInboxState({ remind: { a: due, bad: -1, invalid: 'tomorrow' } }),
      store.patchInboxState({ remind: { b: due + 60000 } }),
    ]);
    const reminders = (await new PreferencesStore(file).get()).inboxReminders;
    assert.deepEqual(reminders, { a: due, b: due + 60000 });
    const convs = [
      { id: 'running', statusGroup: 'in_progress', updatedAtMs: nowMs },
      { id: 'a', statusGroup: 'idle', updatedAtMs: nowMs - 999999999 },
      { id: 'b', statusGroup: 'idle', updatedAtMs: nowMs, isUnread: true },
    ];
    const dims = ['status', 'topic'];
    const opts = { nowMs, inbox: { enabled: true, reminders }, outMetaById: new Map() };
    const items = () => buildVirtualItemsForDims(convs, dims, opts);
    const scheduled = items();
    assert.equal(scheduled.find(x => x.id === 'header-agy:reminders').count, 2);
    assert.equal(scheduled.find(x => x.id === 'header-inbox').count, 0);
    assert.deepEqual(scheduled.filter(x => x.type === 'row').map(x => x.id), ['running']);
    assert.equal(opts.outMetaById.get('b').bucket, 'later');
    const reveal = resolveRevealPlan(convs, dims, 'a', opts);
    assert.equal(reveal.found, true);
    assert.deepEqual(reveal.toggleOps, [{ toggleKey: 'exp:reminders', action: 'add' }]);
    opts.nowMs = due;
    const delivered = items();
    assert.deepEqual(delivered.map(x => x.id), ['header-status-in-progress', 'running', 'header-inbox', 'a', 'header-agy:reminders']);
    assert.equal(delivered[2]._agyUnread, 0);
    assert.deepEqual(delivered[2]._agyDueIds, ['a']);
    assert.equal(opts.outMetaById.get('a').reminderDue, true);
    convs[2].statusGroup = 'blocked';
    const urgent = items();
    assert.equal(urgent[0].id, 'header-status-blocked');
    assert.equal(urgent[1].id, 'b');
    assert.equal(urgent.some(x => x.id === 'header-agy:reminders'), false);
    assert.equal(urgent.filter(x => x.cascadeId === 'b').length, 1);
    assert.deepEqual((await store.patchInboxState({ remind: { b: 0 } })).inboxReminders, { a: due });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('reading an Inbox result keeps pinned, waiting, running, Inbox and history in place', () => {
  const { buildVirtualItemsForDims } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
  const nowMs = 1_800_000_000_000;
  const convs = ['pin', 'blocked', 'running', 'result'].map(id => ({ id, updatedAtMs: nowMs, statusGroup: 'idle' }));
  convs[1].statusGroup = 'blocked';
  convs[2].statusGroup = 'in_progress';
  convs[3].isUnread = true;
  convs.push({ id: 'old', statusGroup: 'idle', updatedAtMs: nowMs - 3600000 });
  const headers = () => buildVirtualItemsForDims(convs, ['status', 'topic'], {
    inbox: { enabled: true, enabledAtMs: nowMs - 60000 }, nowMs, pinnedTopics: ['TOPIC:pin'],
    topicOverrides: { pin: { key: 'TOPIC:pin', label: 'Pinned' } },
  }).filter(x => x._agyKind === 'top-header').map(x => x.id);
  const before = headers();
  assert.deepEqual(before.slice(1), ['header-status-blocked', 'header-status-in-progress', 'header-inbox', 'header-status-idle']);
  assert.match(before[0], /pinned/);
  convs[3].isUnread = false;
  assert.deepEqual(headers(), before);
});

test('due targets survive Inbox compaction, collapse and paging without changing unread or settle-all', () => {
  const { buildVirtualItemsForDims, resolveRevealPlan } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
  const nowMs = 1_800_000_000_000;
  const fresh = Array.from({ length: 41 }, (_, i) => ({
    id: 'new-' + i, isUnread: true, statusGroup: 'idle', updatedAtMs: nowMs - i,
  }));
  const convs = [...fresh, ...['a', 'b'].map(id => ({ id, statusGroup: 'idle', updatedAtMs: nowMs - 10000 }))];
  const dims = ['status', 'topic'];
  const topic = { key: 'TOPIC:due', label: 'Review' };
  const opts = {
    nowMs, inbox: { enabled: true, enabledAtMs: nowMs - 60000, reminders: { a: nowMs - 1000, b: nowMs - 2000 }, compactSingleLine: true },
    topicOverrides: { a: topic, b: topic }, inboxCompactLatest: true,
  };
  const unread = fresh.map(c => c.id);
  for (const collapsedKeys of [[], ['col:inbox']]) {
    const layout = { ...opts, collapsedKeys };
    const items = buildVirtualItemsForDims(convs, dims, layout);
    const header = items.find(x => x.id === 'header-inbox');
    assert.deepEqual(header._agyDueIds, ['a', 'b']);
    assert.deepEqual(header._agyUnreadIds, unread);
    assert.deepEqual(header._agySettleableIds, unread);
    assert.deepEqual(items.filter(x => x.type === 'row').map(x => x.id), collapsedKeys.length ? [] : ['new-0']);
    for (const id of header._agyDueIds) {
      const plan = resolveRevealPlan(convs, dims, id, layout);
      assert.equal(plan.inboxCompactExpand, true);
      assert.equal(plan.items[plan.virtualIndex].cascadeId, id);
      assert.equal(plan.items.filter(x => x.cascadeId === id).length, 1);
    }
  }
});

test('a due session kept in an active or pinned topic has one shortcut in its own section', () => {
  const { buildVirtualItemsForDims, resolveRevealPlan } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
  const nowMs = 1_800_000_000_000;
  const convs = [{ id: 'run', statusGroup: 'in_progress' }, { id: 'due', statusGroup: 'idle' }];
  const topic = { key: 'TOPIC:shared', label: 'Shared' };
  const dims = ['status', 'topic'];
  for (const pinned of [false, true]) {
    const opts = {
      nowMs, inbox: { enabled: true, reminders: { due: nowMs } }, topicOverrides: { run: topic, due: topic },
      pinnedTopics: pinned ? [topic.key] : [], collapsedKeys: ['col:pinned-topics', 'col:status:in_progress'],
    };
    const items = buildVirtualItemsForDims(convs, dims, opts);
    const targets = items.filter(x => x._agyDueIds);
    assert.deepEqual(targets.map(x => x.id), [pinned ? 'header-agy:pinned-topics' : 'header-status-in-progress']);
    assert.deepEqual(targets[0]._agyDueIds, ['due']);
    assert.equal(items.find(x => x.id === 'header-inbox').count, 0);
    const plan = resolveRevealPlan(convs, dims, 'due', opts);
    assert.equal(plan.items[plan.virtualIndex].cascadeId, 'due');
    assert.equal(plan.items.filter(x => x.cascadeId === 'due').length, 1);
  }
});

test('RuntimeUi handles attach, tree RPC, and detach without errors', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-rt-'));
  const sent = [];
  let eventHandler = null;
  let notifyResolve = null;
  const resolveDelivered = new Promise(r => { notifyResolve = r; });
  const fakeConn = {
    closed: false,
    open: async () => {},
    close() { this.closed = true; },
    async command(method, params) {
      sent.push({ method, params });
      if (method === 'Page.getFrameTree') return { frameTree: { frame: { id: 'frame-1' } } };
      if (method === 'Page.addScriptToEvaluateOnNewDocument') return { identifier: 'script-1' };
      if (method === 'Runtime.evaluate' && params.returnByValue) return { result: { value: { mounted: true, bridge: true } } };
      if (method === 'Runtime.evaluate' && String(params.expression).includes('resolve(1,')) notifyResolve?.();
      return {};
    },
  };
  const store = new PreferencesStore(join(dir, 'preferences.json'));
  const ui = new RuntimeUi({
    snapshot: async () => ({ projects: [{ id: 'p1', name: 'demo' }], conversations: [], stats: { totalProjects: 1, totalConversations: 0, runningCount: 0 } }),
    preferences: store,
    source: 'window.__ok = true;',
    profile: dir,
    dataDir: dir,
    discover: async () => [{ type: 'page', url: 'https://127.0.0.1:63280/', webSocketDebuggerUrl: 'ws://127.0.0.1:9222/devtools/page/1' }],
    connect: (_url, { onEvent }) => { eventHandler = onEvent; return fakeConn; },
  });

  try {
    await ui.tick();
    assert.equal(ui.sessions.size, 1);
    assert.equal(ui.health.state, 'attached');
    assert.ok(sent.some(c => c.method === 'Runtime.addBinding' && c.params.name === '__agyProjectSidebarCallV1'));

    eventHandler({
      method: 'Runtime.executionContextCreated',
      params: { context: { id: 7, origin: 'https://127.0.0.1:63280', auxData: { isDefault: true, frameId: 'frame-1' } } },
    });
    eventHandler({
      method: 'Runtime.bindingCalled',
      params: {
        name: '__agyProjectSidebarCallV1',
        executionContextId: 7,
        payload: JSON.stringify({ id: 1, type: 'tree', input: { force: true } }),
      },
    });
    await resolveDelivered;
    assert.ok(sent.some(c => c.method === 'Runtime.evaluate' && String(c.params.expression).includes('resolve(1,')));

    // Incremental chunked inboxPatch stays strictly under Chromium's 8192-byte binding cap
    const allIds = [];
    for (let i = 0; i < 120; i += 1) {
      allIds.push(`conv-bulk-${String(i).padStart(4, '0')}-0000-0000-000000000000`);
    }
    for (let i = 0; i < allIds.length; i += 25) {
      const slice = allIds.slice(i, i + 25);
      const settle = Object.fromEntries(slice.map((id, idx) => [id, { atMs: 1_800_000_000_000 + i + idx, updatedMs: 1_799_999_000_000 + i + idx }]));
      const chunkPayload = JSON.stringify({ id: 10 + i, type: 'inboxPatch', input: { settle } });
      assert.ok(chunkPayload.length < 4096, `chunk too large: ${chunkPayload.length}`);
      await ui.event(fakeConn, {
        method: 'Runtime.bindingCalled',
        params: { name: '__agyProjectSidebarCallV1', executionContextId: 7, payload: chunkPayload },
      });
    }
    const savedPrefs = await store.get();
    assert.equal(Object.keys(savedPrefs.inboxSettled).length, 120);

    // Incremental unsettle removes only specified IDs without re-sending entire map
    const unsettlePayload = JSON.stringify({ id: 999, type: 'inboxPatch', input: { unsettle: allIds.slice(0, 10) } });
    assert.ok(unsettlePayload.length < 1024);
    await ui.event(fakeConn, {
      method: 'Runtime.bindingCalled',
      params: { name: '__agyProjectSidebarCallV1', executionContextId: 7, payload: unsettlePayload },
    });
    const afterUnsettle = await store.get();
    assert.equal(Object.keys(afterUnsettle.inboxSettled).length, 110);

    await ui.stop();
    assert.equal(fakeConn.closed, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Requirement, Status + Requirement, and Requirement + Status produce distinct native layouts with single-session req groups and Plan A folding', () => {
  const widgetModule = require('../compat/sidebar-widget.cjs');
  const { buildVirtualItemsForDims } = widgetModule({ __unitTestOnly: true });

  const now = 1_800_000_000_000;
  const min = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;

  const sampleConvs = [
    // Active multi-session #12 + clean 'Issue 12' (merges into canonical ISSUE:12 without # in header label!)
    { id: 'r12-run', title: '1115 | 功能 | #12 重试幂等锁实现', projectKey: 'p-ord', statusGroup: 'in_progress', isUnread: false, updatedAtMs: now - 1 * min },
    { id: 'r12-unr', title: '1115 | 设计 | #12 方案评审记录', projectKey: 'p-ord', statusGroup: 'idle', isUnread: true, updatedAtMs: now - 5 * min },
    { id: 'r12-old1', title: '1114 | 调研 | Issue 12 历史压测日志', projectKey: 'p-ord', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 2 * hour },
    { id: 'r12-old2', title: '1113 | 分析 | #12 初版设计草稿', projectKey: 'p-ord', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 1 * day },

    // Single-session unread #3 -> clean label 'LoopForge支持CNB方案' (NO '#3'!) + untagged unread s-unr-plain
    { id: 's-unr-tag', title: '1115 | 设计 | #3 LoopForge支持CNB方案', projectKey: 'p-loop', statusGroup: 'idle', isUnread: true, updatedAtMs: now - 10 * min },
    { id: 's-unr-plain', title: '1115 | 功能 | REA逆向Todos复刻流水线', projectKey: 'p-agent', statusGroup: 'idle', isUnread: true, updatedAtMs: now - 15 * min },

    // Unread multi-session MUL-770 (all idle, >=1 unread -> Idle unread zone)
    { id: 'm770-unr', title: '1115 | 分析 | MUL-770 DA上云方案', projectKey: 'p-ark', statusGroup: 'idle', isUnread: true, updatedAtMs: now - 20 * min },
    { id: 'm770-read', title: '1114 | 调研 | MUL-770 旧日志', projectKey: 'p-ark', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 1 * day },

    // Freshly finished read idle untagged (s-now) + single-session tagged #2814
    { id: 's-now', title: '1115 | 功能 | 拆分agy-project-sidebar插件', projectKey: 'p-coco', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 500 },
    { id: 's-2814', title: '1115 | 调试 | #2814 OpenCLI reply多图排查', projectKey: 'p-coco', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 2 * hour },

    // All-read historical multi-session Q180 (count = 2) -> collapsed by default
    { id: 'q180-1', title: '1113 | 分析 | Q180 需求研读', projectKey: 'p-egg', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 1 * day },
    { id: 'q180-2', title: '1108 | 分析 | Q180 早期调研', projectKey: 'p-egg', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 6 * day },
  ];

  // 1) Status + Requirement: status skeleton + unwrapped untagged rows + clean #-free requirement headers
  const itemsSR = buildVirtualItemsForDims(sampleConvs, ['status', 'requirement']);
  assert.equal(itemsSR.some(x => x.type === 'header' && /Standalone/i.test(x.label)), false);
  assert.equal(itemsSR.some(x => x.type === 'header' && /#/.test(x.label)), false);

  const progIdx = itemsSR.findIndex(x => x.id === 'header-status-in-progress');
  const idleIdx = itemsSR.findIndex(x => x.id === 'header-status-idle');
  assert.ok(progIdx >= 0 && idleIdx > progIdx);

  const progSlice = itemsSR.slice(progIdx, idleIdx);
  assert.ok(progSlice.some(x => x.type === 'row' && x.cascadeId === 'r12-run'));
  assert.ok(progSlice.some(x => x.type === 'row' && x.cascadeId === 'r12-unr'));
  assert.equal(progSlice.some(x => x.type === 'row' && x.cascadeId === 'r12-old1'), false);
  const foldHdr = progSlice.find(x => x._agyKind === 'req-header' && x._agyFoldKey);
  assert.ok(foldHdr && foldHdr._agyFoldLabel.includes('2'), 'the progressive fold chip sits inline on the topic header');
  assert.equal(progSlice.some(x => x.type === 'show-more' && String(x.groupId).startsWith('agy-fold:')), false, 'no bottom show-more fold row sits below a topic group');

  // Clicking the inline fold chip reveals the 2 read idle siblings (including 'Issue 12 历史压测日志')
  const foldKey = foldHdr._agyFoldKey;
  const expandedItems = buildVirtualItemsForDims(sampleConvs, ['status', 'requirement'], {
    expandedReadIdleKeys: [foldKey],
  });
  assert.ok(expandedItems.some(x => x.type === 'row' && x.cascadeId === 'r12-old1'));
  assert.ok(expandedItems.some(x => x.type === 'row' && x.cascadeId === 'r12-old2'));
  assert.ok(expandedItems.some(x => x._agyKind === 'req-header' && x._agyFoldKey === foldKey && x._agyFoldLabel === '收纳'));

  // Idle section: collapsed req headers interleave with unwrapped untagged rows in isUnread -> latestMs order
  const idleSlice = itemsSR.slice(idleIdx + 1);
  const idxOfHeader = frag => idleSlice.findIndex(x => x.type === 'header' && x.label.includes(frag));
  const idxOfRow = id => idleSlice.findIndex(x => x.type === 'row' && x.id === id);

  const sr3Idx = idxOfHeader('LoopForge支持CNB方案');
  const srUnrPlainIdx = idxOfRow('s-unr-plain');
  const srM770Idx = idxOfHeader('MUL-770');
  const srNowIdx = idxOfRow('s-now');
  const sr2814Idx = idxOfHeader('OpenCLI reply多图排查');
  const srQ180Idx = idxOfHeader('Q180');

  assert.ok(sr3Idx >= 0 && idleSlice[sr3Idx].isCollapsed === true && idleSlice[sr3Idx].count === 1);
  assert.ok(srM770Idx >= 0 && idleSlice[srM770Idx].isCollapsed === true && idleSlice[srM770Idx]._agyUnread === 1);
  assert.ok(sr2814Idx >= 0 && idleSlice[sr2814Idx].isCollapsed === true && idleSlice[sr2814Idx].count === 1);
  assert.ok(srQ180Idx >= 0 && idleSlice[srQ180Idx].isCollapsed === true && idleSlice[srQ180Idx].count === 2);
  // Topics cluster cleanly at the top of Idle (unread topics first, then read topics), followed by standalone rows
  assert.ok(sr3Idx < srM770Idx && srM770Idx < sr2814Idx && sr2814Idx < srQ180Idx);
  assert.ok(srQ180Idx < srUnrPlainIdx && srUnrPlainIdx < srNowIdx);

  // 2) Requirement only: NO top status headers; #-free req headers on top + collapsed Standalone (with unread indicator) at bottom
  const itemsR = buildVirtualItemsForDims(sampleConvs, ['requirement']);
  assert.equal(itemsR.some(x => x.id === 'header-status-in-progress' || x.id === 'header-status-idle'), false);
  assert.equal(itemsR.some(x => x.type === 'header' && /#/.test(x.label)), false);
  const r12Hdr = itemsR.find(x => x._agyKind === 'req-header' && x.id.includes('ISSUE:12'));
  const r3Hdr = itemsR.find(x => x._agyKind === 'req-header' && x.label.includes('LoopForge支持CNB方案'));
  const r2814Hdr = itemsR.find(x => x._agyKind === 'req-header' && x.label.includes('OpenCLI reply多图排查'));
  const rStandaloneHdr = itemsR[itemsR.length - 1];

  assert.ok(r12Hdr && r12Hdr._agyDepth === 0 && r12Hdr.isCollapsed === false && !r12Hdr.label.includes('#') && r12Hdr.count === 4);
  assert.ok(r3Hdr && r3Hdr._agyDepth === 0 && r3Hdr.isCollapsed === true);
  assert.ok(r2814Hdr && r2814Hdr._agyDepth === 0 && r2814Hdr.isCollapsed === true);
  assert.ok(rStandaloneHdr && rStandaloneHdr.label === 'Standalone' && rStandaloneHdr.count === 2 && rStandaloneHdr._agyUnread === 1 && rStandaloneHdr.isCollapsed === true);
  assert.equal(itemsR.some(x => x.type === 'row' && (x.id === 's-unr-plain' || x.id === 's-now')), false);

  const itemsRExp = buildVirtualItemsForDims(sampleConvs, ['requirement'], {
    collapsedKeys: ['exp:req:INBOX'],
  });
  assert.ok(itemsRExp.some(x => x.type === 'row' && x.id === 's-unr-plain'));
  assert.ok(itemsRExp.some(x => x.type === 'row' && x.id === 's-now'));

  // 3) Requirement + Status: Requirement outer skeleton with nested Status headers inside expanded Requirements
  const itemsRS = buildVirtualItemsForDims(sampleConvs, ['requirement', 'status']);
  assert.notDeepEqual(itemsRS.map(x => x.id), itemsSR.map(x => x.id));
  const rs12Idx = itemsRS.findIndex(x => x._agyKind === 'req-header' && x.id.includes('ISSUE:12'));
  const rs3Idx = itemsRS.findIndex(x => x._agyKind === 'req-header' && x.label.includes('LoopForge支持CNB方案'));
  assert.ok(rs12Idx === 0 && rs3Idx > rs12Idx);
  const rs12Inner = itemsRS.slice(rs12Idx + 1, rs3Idx);
  const innerProg = rs12Inner.find(x => x._agyKind === 'top-header' && x.label === 'In Progress');
  const innerIdle = rs12Inner.find(x => x._agyKind === 'top-header' && x.label === 'Idle');
  assert.ok(innerProg && innerProg._agyDepth === 1 && innerProg.count === 1);
  assert.ok(innerIdle && innerIdle._agyDepth === 1 && innerIdle.count === 3);
  assert.equal(itemsRS[itemsRS.length - 1].label, 'Standalone');
});

test('Inbox Triage state machine covers watermark, read-stays-in-inbox, 24h auto-retire, follow-up, settle, and layout integration', () => {
  const widgetMount = require('../compat/sidebar-widget.cjs');
  const { classifyInboxConversation, partitionInboxBuckets, buildVirtualItemsForDims, normalizeDims } = widgetMount({ __unitTestOnly: true });

  const hr = 3600_000;
  const t0 = 1_700_000_000_000;
  const now = t0 + 10 * hr;

  const baseInbox = {
    enabled: true,
    enabledAtMs: t0,
    autoRetireHours: 24,
    settled: {
      'settled-still': { atMs: t0 + 2 * hr, updatedMs: t0 + 1 * hr },
      'settled-newturn': { atMs: t0 + 2 * hr, updatedMs: t0 + 1 * hr },
    },
    followUp: {
      'followup-old': t0 - 10 * hr,
      'followup-newturn': t0 + 3 * hr,
    },
    snoozed: {
      'snoozed-future': { untilMs: now + 2 * hr, setAtMs: t0 + 4 * hr, updatedMs: t0 + 3 * hr },
      'snoozed-woke': { untilMs: now - 30 * 60_000, setAtMs: t0 + 1 * hr, updatedMs: t0 - 72 * hr },
      'snoozed-early-turn': { untilMs: now + 5 * hr, setAtMs: t0 + 4 * hr, updatedMs: t0 + 3 * hr },
      'snoozed-expired-old': { untilMs: now - 30 * hr, setAtMs: t0 - 35 * hr, updatedMs: t0 - 40 * hr },
    },
  };

  // 1) Historical pre-watermark idle stays in Idle
  assert.equal(
    classifyInboxConversation({ id: 'hist', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 - 2 * hr }, baseInbox, now).bucket,
    'idle',
  );

  // 2) Active running stays active (Blocked / In Progress)
  assert.equal(
    classifyInboxConversation({ id: 'run', statusGroup: 'in_progress', isUnread: false, updatedAtMs: now - 1000 }, baseInbox, now).bucket,
    'active',
  );

  // 3) Read ≠ Settled: opening clears isUnread, but conversation remains in Inbox within 24h
  const readRecent = classifyInboxConversation({ id: 'read-recent', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 + 5 * hr }, baseInbox, now);
  assert.equal(readRecent.bucket, 'inbox');
  assert.equal(readRecent.reason, 'new_idle');

  // 4) 24h auto-retire removes unpinned read item after autoRetireHours
  assert.equal(
    classifyInboxConversation(
      { id: 'auto-old', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 25 * hr },
      { ...baseInbox, enabledAtMs: t0 - 30 * hr },
      now,
    ).bucket,
    'idle',
  );

  // 5) Follow-up stays in Inbox even > 72h past updatedAtMs
  const followOld = classifyInboxConversation({ id: 'followup-old', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 - 96 * hr }, baseInbox, now);
  assert.equal(followOld.bucket, 'inbox');
  assert.equal(followOld.isFollowUp, true);

  // 6) New user prompt + new AI reply after Follow-up clears Follow-up exemption back into normal Inbox confirmation
  const followReset = classifyInboxConversation(
    { id: 'followup-newturn', statusGroup: 'idle', isUnread: true, userInputAtMs: t0 + 8 * hr, updatedAtMs: t0 + 9 * hr },
    baseInbox,
    now,
  );
  assert.equal(followReset.bucket, 'inbox');
  assert.equal(Boolean(followReset.isFollowUp), false);

  // 7) Settle keeps idle until new turn finishes, then re-enters Inbox automatically
  assert.equal(
    classifyInboxConversation({ id: 'settled-still', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 + 1 * hr }, baseInbox, now).bucket,
    'idle',
  );
  assert.equal(
    classifyInboxConversation({ id: 'settled-newturn', statusGroup: 'idle', isUnread: true, updatedAtMs: t0 + 9 * hr }, baseInbox, now).bucket,
    'inbox',
  );

  // 8) The retired Snooze bucket must never come back: entries still present in inboxSnoozed have to
  //    fall through to the ordinary watermark rules instead of producing a fourth classification.
  const legacySnooze = ['snoozed-future', 'snoozed-woke', 'snoozed-early-turn', 'snoozed-expired-old']
    .map(id => ({ id, statusGroup: 'idle', isUnread: false, updatedAtMs: t0 + 3 * hr }));
  for (const conv of legacySnooze) {
    const cls = classifyInboxConversation(conv, baseInbox, now);
    assert.equal(['inbox', 'idle', 'active'].includes(cls.bucket), true, `${conv.id} landed in the retired bucket ${cls.bucket}`);
    assert.equal(Boolean(cls.isSnoozed), false);
    assert.equal(Boolean(cls.isWoke), false);
    assert.equal(Boolean(cls.snoozedUntilMs), false);
  }
  const legacyPartition = partitionInboxBuckets(legacySnooze, baseInbox, now);
  assert.equal(Object.prototype.hasOwnProperty.call(legacyPartition, 'snoozedEntries'), false);
  assert.deepEqual(Object.keys(legacyPartition).sort(), ['inboxEntries', 'metaById', 'remainingConvs']);

  // 9) Manual Mark Unread surfaces historical conversation in Inbox
  assert.equal(
    classifyInboxConversation({ id: 'manual-unread', statusGroup: 'idle', isUnread: true, markedAsUnread: true, updatedAtMs: t0 - 50 * hr }, baseInbox, now).bucket,
    'inbox',
  );

  // 10) Status + Status+Requirement layouts place Inbox below Active and above Idle with unique cascadeIds
  const sample = [
    { id: 'c-run', title: '1115 | 功能 | #9 active work', statusGroup: 'in_progress', isUnread: false, updatedAtMs: now - 1000 },
    { id: 'read-recent', title: '1115 | 功能 | #9 reviewed awaiting settle', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 + 5 * hr },
    { id: 'followup-old', title: '1114 | 调试 | pinned follow up', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 - 96 * hr },
    { id: 'snoozed-future', title: '1115 | 分析 | snoozed item', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 + 3 * hr },
    { id: 'hist', title: '1101 | 调研 | older settled work', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 - 2 * hr },
  ];

  for (const dims of [['status'], ['status', 'requirement']]) {
    const items = buildVirtualItemsForDims(sample, dims, { inbox: baseInbox, nowMs: now });
    const progI = items.findIndex(x => x.id === 'header-status-in-progress');
    const inboxI = items.findIndex(x => x.id === 'header-inbox');
    const idleI = items.findIndex(x => x.id === 'header-status-idle');

    assert.ok(progI >= 0 && progI < inboxI && inboxI < idleI);
    assert.equal(items.some(x => x.id === 'header-inbox-snoozed'), false);
    // Topic stickiness only engages when the Topic dimension participates in the layout:
    // read-recent shares topic ISSUE:9 with the running c-run, so a Topic layout holds it in the
    // group instead of pulling it into Inbox, which then carries followup-old only.
    const topicHeld = normalizeDims(dims).includes('topic');
    assert.equal(items[inboxI].count, topicHeld ? 2 : 3);
    assert.equal(items.some(x => x.type === 'row' && x.cascadeId === 'read-recent' && x.groupId === 'inbox'), !topicHeld);
    assert.equal(items.some(x => x._agyKind === 'req-header' && x._agyHeldDone === 1), topicHeld);
    assert.equal(items[inboxI].isCollapsed, false);
    assert.equal(items.some(x => x.type === 'row' && x.cascadeId === 'snoozed-future' && x.groupId === 'inbox'), true);

    // Every emitted row cascadeId appears at most once
    const rowIds = items.filter(x => x.type === 'row').map(x => x.cascadeId);
    assert.equal(new Set(rowIds).size, rowIds.length);
  }

  // Collapsing Inbox hides its rows, and the retired Snoozed toggle key is inert: it must not collapse
  // or expand anything any more.
  const collapsedInbox = buildVirtualItemsForDims(sample, ['status'], {
    inbox: baseInbox,
    nowMs: now,
    collapsedKeys: ['col:inbox'],
  });
  assert.equal(collapsedInbox.find(x => x.id === 'header-inbox').isCollapsed, true);
  assert.equal(collapsedInbox.some(x => x.type === 'row' && x.cascadeId === 'snoozed-future'), false);
  assert.equal(buildVirtualItemsForDims(sample, ['status'], {
    inbox: baseInbox, nowMs: now, collapsedKeys: ['exp:inbox:snoozed'],
  }).find(x => x.id === 'header-inbox').isCollapsed, false);

  // partitionInboxBuckets ranks Follow-up above Regular recent, and a pre-watermark conversation stays out
  const ranked = partitionInboxBuckets([
    { id: 'read-recent', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 1000 },
    { id: 'followup-old', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 - 96 * hr },
    { id: 'snoozed-woke', statusGroup: 'idle', isUnread: false, updatedAtMs: t0 - 72 * hr },
  ], baseInbox, now);
  assert.deepEqual(ranked.inboxEntries.map(e => e.conv.id), ['followup-old', 'read-recent']);
  assert.equal(Object.prototype.hasOwnProperty.call(ranked, 'snoozedEntries'), false);
});

test('resolveRevealPlan expands collapsed ancestors, Inbox, Plan A read-idle fold, and Show-more pagination precisely', () => {
  const widgetMount = require('../compat/sidebar-widget.cjs');
  const { resolveRevealPlan } = widgetMount({ __unitTestOnly: true });

  const now = 1_700_100_000_000;
  const sample = [
    { id: 'run-a', projectKey: 'p1', title: '1116 | 功能 | COC-4 live work', statusGroup: 'in_progress', isUnread: false, updatedAtMs: now },
    { id: 'idle-folded', projectKey: 'p1', title: '1116 | 调试 | COC-4 read idle sibling', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 10_000 },
    { id: 'snoozed-1', projectKey: 'p1', title: '1116 | 分析 | Q94 retired-snooze chat', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 2_000 },
    { id: 'other-1', projectKey: 'p2', title: '1115 | 设计 | MUL-700 unrelated', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 30_000 },
  ];
  // Add 50 standalone/grouped items past 40-cluster pagination in Requirement mode
  for (let i = 1; i <= 48; i += 1) {
    sample.push({
      id: `req-${i}`,
      projectKey: 'p2',
      title: `1115 | 功能 | REQ-${100 + i} paginated req ${i}`,
      statusGroup: 'idle',
      isUnread: false,
      updatedAtMs: now - (i + 5) * 60_000,
    });
  }

  const inboxCfg = {
    enabled: true,
    enabledAtMs: now - 5000,
    autoRetireHours: 24,
    settled: { 'idle-folded': { atMs: now - 2000, updatedMs: now - 10_000 } },
    followUp: {},
    snoozed: { 'snoozed-1': { untilMs: now + 3600_000, setAtMs: now - 1000, updatedMs: now - 20_000 } },
  };

  // 1) Target inside collapsed Idle + collapsed REQ-148 past limit 40 in Status + Requirement
  const plan1 = resolveRevealPlan(sample, ['status', 'requirement'], 'req-48', {
    collapsedKeys: ['col:status:idle'],
    inbox: inboxCfg,
    nowMs: now,
  });
  assert.equal(plan1.found, true);
  assert.deepEqual(plan1.toggleOps, [
    { toggleKey: 'col:status:idle', action: 'delete' },
    { toggleKey: 'exp:status:idle/req:ISSUE:REQ-148', action: 'add' },
  ]);
  assert.ok(plan1.limitPatches['status:idle'] >= 48);
  assert.equal(plan1.items[plan1.virtualIndex].cascadeId, 'req-48');
  assert.equal(plan1.trail[0], 'Idle');

  // 2) Plan A folded read-idle sibling inside active In Progress COC-4
  const plan2 = resolveRevealPlan(sample, ['status', 'requirement'], 'idle-folded', {
    collapsedKeys: [],
    inbox: inboxCfg,
    nowMs: now,
  });
  assert.equal(plan2.found, true);
  assert.deepEqual(plan2.readIdleKeys, ['status:in_progress/req:ISSUE:COC-4']);
  assert.equal(plan2.items[plan2.virtualIndex].cascadeId, 'idle-folded');

  // 3) A conversation left over in inboxSnoozed now lives in Inbox, so reveal has to expand the
  //    collapsed Inbox section instead of a dedicated bucket
  const plan3 = resolveRevealPlan(sample, ['status', 'requirement'], 'snoozed-1', {
    collapsedKeys: ['col:inbox'],
    inbox: inboxCfg,
    nowMs: now,
  });
  assert.equal(plan3.found, true);
  assert.deepEqual(plan3.toggleOps, [{ toggleKey: 'col:inbox', action: 'delete' }]);
  assert.equal(plan3.items[plan3.virtualIndex].cascadeId, 'snoozed-1');

  // 4) Paginated cluster #48 in Requirement-only view
  const plan4 = resolveRevealPlan(sample, ['requirement'], 'req-48', {
    collapsedKeys: [],
    inbox: inboxCfg,
    nowMs: now,
  });
  assert.equal(plan4.found, true);
  assert.ok(plan4.limitPatches['root:requirement'] >= 48);
  assert.deepEqual(plan4.toggleOps, [{ toggleKey: 'exp:req:ISSUE:REQ-148', action: 'add' }]);

  // 5) Missing / archived target returns clean not-in-list
  const missing = resolveRevealPlan(sample, ['status', 'requirement'], 'does-not-exist', {});
  assert.equal(missing.found, false);
  assert.equal(missing.reason, 'not-in-list');

  // 6) Regression guard: titlebar reveal button MUST opt out of Electron window-drag region and render clean borderless text-only style
  const widgetSrc = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');
  const cssSlice = widgetSrc.slice(widgetSrc.indexOf('#${REVEAL_BTN_ID} {'));
  assert.match(cssSlice.slice(0, 400), /-webkit-app-region:\s*no-drag/);
  assert.match(cssSlice.slice(0, 400), /height:\s*28px/);
  assert.match(cssSlice.slice(0, 400), /border:\s*none;/);
  assert.match(cssSlice.slice(0, 400), /background:\s*transparent;/);
  assert.equal(widgetSrc.includes('svgStrokeLocateIcon'), false);
  assert.equal(widgetSrc.includes("el('span', '', t.revealLabel)"), true);
});

test('2.35.0 additive mode yields to native single-dim/None, respects subtitleContext heights, preserves prefixItems, and follows Sort & Filter', () => {
  const widgetMount = require('../compat/sidebar-widget.cjs');
  const {
    shouldUseCustomGrouping,
    estimateItemTopPx,
    splitPrefixAndMainItems,
    extractNativeSidebarSettings,
    matchesNativeFilter,
    buildVirtualItemsForDims,
  } = widgetMount({ __unitTestOnly: true });

  // 1) Additive mode gating: yield when None/null/empty or single-dim non-inbox native Group By; enable flat Inbox on ['status'] + inboxEnabled
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: null, inboxEnabled: true }, detectedNativeDim: 'status' }), false);
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: null, inboxEnabled: true }, detectedNativeDim: 'project' }), false);
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: null, inboxEnabled: true }, detectedNativeDim: 'none' }), false);
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: [], inboxEnabled: true }, detectedNativeDim: 'status' }), false);
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: ['status'], inboxEnabled: false }, detectedNativeDim: 'status' }), false);
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: ['status'], inboxEnabled: true }, detectedNativeDim: 'status' }), true);
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: ['requirement'], inboxEnabled: false }, detectedNativeDim: 'status' }), true);
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: ['status', 'requirement'], inboxEnabled: false }, detectedNativeDim: 'status' }), true);
  assert.equal(shouldUseCustomGrouping({ prefs: { groupByDimensions: ['project', 'status'], inboxEnabled: false }, detectedNativeDim: 'status' }), true);

  // Pure Topics view (['requirement']) keeps all members of a topic unified without splitting Inbox items out
  const nowMs = Date.parse('2026-12-02T12:00:00Z');
  const topicViewItems = buildVirtualItemsForDims([
    { id: 't-new', title: '1202 | 功能 | 话题新消息', statusGroup: 'idle', updatedAtMs: nowMs - 60_000, projectKey: 'p1' },
    { id: 't-old', title: '1201 | 设计 | 话题旧消息', statusGroup: 'idle', updatedAtMs: nowMs - 72 * 3600_000, projectKey: 'p2' },
    { id: 't-solo', title: '1202 | 杂项 | Issue 99 未归话题单会话', statusGroup: 'idle', updatedAtMs: nowMs - 30_000, projectKey: 'p1' },
  ], ['requirement'], {
    explicitTopicsOnly: true,
    topicOverrides: {
      't-new': { key: 'TOPIC:侧边栏双视图', label: '侧边栏双视图' },
      't-old': { key: 'TOPIC:侧边栏双视图', label: '侧边栏双视图' },
    },
    inbox: { enabled: true, enabledAtMs: nowMs - 3600_000, autoRetireHours: 24, settled: {}, followUp: {}, snoozed: {} },
    nowMs,
  });
  assert.equal(topicViewItems.some(it => it.id === 'header-inbox'), false);
  const topicHdr = topicViewItems.find(it => it._agyKind === 'req-header');
  assert.equal(topicHdr?.label, '侧边栏双视图');
  assert.equal(topicHdr?.count, 2);

  // Inbox header exposes _agySettleableIds excluding pinned follow-up items
  const inboxViewItems = buildVirtualItemsForDims([
    { id: 'ib-1', title: 'Normal inbox', statusGroup: 'idle', updatedAtMs: nowMs - 60_000, projectKey: 'p1' },
    { id: 'ib-pin', title: 'Pinned follow-up', statusGroup: 'idle', updatedAtMs: nowMs - 120_000, projectKey: 'p1' },
  ], ['status'], {
    explicitTopicsOnly: true,
    inbox: { enabled: true, enabledAtMs: nowMs - 3600_000, autoRetireHours: 24, settled: {}, followUp: { 'ib-pin': nowMs - 1000 }, snoozed: {} },
    nowMs,
  });
  const inboxHdr = inboxViewItems.find(it => it.id === 'header-inbox');
  assert.deepEqual(inboxHdr?._agySettleableIds, ['ib-1']);

  // 2) estimateItemTopPx switches row height dynamically between 49px (subtitle on) and 33px (subtitle off)
  const mixedItems = [
    { type: 'section-header' }, // 24
    { type: 'sidebar-agent' },  // 33
    { type: 'spacer', height: 14 }, // 14
    { type: 'header' },         // 37
    { type: 'row' },            // 49 or 33
    { type: 'show-more' },      // 32
    { type: 'row' },
  ];
  assert.equal(estimateItemTopPx(mixedItems, 6, { subtitleContext: { setting: 'on' } }), 24 + 33 + 14 + 37 + 49 + 32);
  assert.equal(estimateItemTopPx(mixedItems, 6, { subtitleContext: { setting: 'off' } }), 24 + 33 + 14 + 37 + 33 + 32);

  // 3) splitPrefixAndMainItems preserves Coordinators/Agents, Pinned Conversations, and convgroup:* sections
  const raw235 = [
    { type: 'section-header', id: 'section-coordinator', collapseId: 'section-coordinator', title: 'Agents' },
    { type: 'sidebar-agent', id: 'sidebar-agent:a1', agentId: 'a1', groupId: 'section-coordinator' },
    { type: 'section-header', id: 'section-pinned', collapseId: 'pinned', title: 'Pinned Conversations' },
    { type: 'row', id: 'pin-1', cascadeId: 'pin-1', groupId: 'pinned' },
    { type: 'section-header', id: 'header-convgroup:g1', collapseId: 'convgroup:g1', title: 'Custom Group' },
    { type: 'row', id: 'cg-1', cascadeId: 'cg-1', groupId: 'convgroup:g1' },
    { type: 'spacer', height: 16 },
    { type: 'section-header', id: 'main-section-header', collapseId: 'main-section-header', title: 'Conversations' },
    { type: 'row', id: 'c-1', cascadeId: 'c-1', groupId: 'status-idle' },
  ];
  const split = splitPrefixAndMainItems(raw235, false);
  assert.equal(split.prefixItems.length, 8);
  assert.equal(split.mainHdr.id, 'main-section-header');
  assert.deepEqual(split.postMainItems.map(x => x.id), ['c-1']);
  assert.equal(splitPrefixAndMainItems(raw235, true).prefixItems.length, 0);

  // 4) Native settings extraction + Filter inheritance
  const fakeMainHdr = {
    type: 'section-header',
    id: 'main-section-header',
    headerActions: {
      props: {
        children: [{
          props: {
            groupBy: 'status',
            sortBy: 'last_user_prompt',
            filterBy: ['last_7_days', 'env:local'],
            customFilters: [{ id: 'last_7_days', enabled: true }],
          },
        }],
      },
    },
  };
  const nativeSettings = extractNativeSidebarSettings({ subtitleContext: { setting: 'on', groupBy: 'status' } }, fakeMainHdr);
  assert.equal(nativeSettings.groupBy, 'status');
  assert.equal(nativeSettings.sortBy, 'last_user_prompt');
  assert.deepEqual(nativeSettings.activeFilters, ['last_7_days', 'env:local']);

  const now = 1_800_000_000_000;
  const day = 86_400_000;
  assert.equal(matchesNativeFilter({ id: 'a', envKind: 'local', updatedAtMs: now - 2 * day, userInputAtMs: now - 2 * day }, null, nativeSettings.activeFilters, new Set(), now), true);
  assert.equal(matchesNativeFilter({ id: 'b', envKind: 'cloud', updatedAtMs: now - 2 * day, userInputAtMs: now - 2 * day }, null, nativeSettings.activeFilters, new Set(), now), false);
  assert.equal(matchesNativeFilter({ id: 'c', envKind: 'local', updatedAtMs: now - 10 * day, userInputAtMs: now - 10 * day }, null, nativeSettings.activeFilters, new Set(), now), false);

  // 5) Sort Conversations: Last Prompt uses userInputAtMs instead of updatedAtMs + optional Inbox disabled + 3-tier topicOverrides
  const sortConvs = [
    { id: 'bg-renamed', title: '1115 | 功能 | MUL-10 background rename', projectKey: 'p1', statusGroup: 'idle', isUnread: false, userInputAtMs: now - 5 * day, updatedAtMs: now - 1000 },
    { id: 'recent-prompt', title: '1115 | 功能 | MUL-20 fresh prompt', projectKey: 'p1', statusGroup: 'idle', isUnread: false, userInputAtMs: now - 60_000, updatedAtMs: now - 2 * day },
    { id: 'overridden', title: 'plain chat without tag', projectKey: 'p1', statusGroup: 'idle', isUnread: true, userInputAtMs: now - 30_000, updatedAtMs: now - 30_000 },
    { id: 'convgrp', title: 'native convgroup item', projectKey: 'p1', groupId: 'convgroup:sprint-1', statusGroup: 'idle', isUnread: false, userInputAtMs: now - 3 * day, updatedAtMs: now - 3 * day },
  ];

  const byLastPrompt = buildVirtualItemsForDims(sortConvs, ['status', 'requirement'], {
    sortBy: 'last_user_prompt',
    inbox: undefined,
    topicOverrides: { overridden: { key: 'ISSUE:COC-99', label: 'COC-99 Overridden' } },
  });
  assert.equal(byLastPrompt.some(x => x.id === 'header-inbox'), false);
  assert.ok(byLastPrompt.some(x => x._agyKind === 'req-header' && x.label === 'COC-99 Overridden'));
  assert.ok(byLastPrompt.some(x => x._agyKind === 'req-header' && x.id.includes('convgroup:sprint-1')));
  const idxMul20Prompt = byLastPrompt.findIndex(x => x.id === 'header-agy-req:status:idle/req:ISSUE:MUL-20');
  const idxMul10Prompt = byLastPrompt.findIndex(x => x.id === 'header-agy-req:status:idle/req:ISSUE:MUL-10');
  assert.ok(idxMul20Prompt > 0 && idxMul10Prompt > idxMul20Prompt);

  const byLastUpdated = buildVirtualItemsForDims(sortConvs, ['status', 'requirement'], {
    sortBy: 'last_updated',
    inbox: undefined,
  });
  const idxMul20Upd = byLastUpdated.findIndex(x => x.id === 'header-agy-req:status:idle/req:ISSUE:MUL-20');
  const idxMul10Upd = byLastUpdated.findIndex(x => x.id === 'header-agy-req:status:idle/req:ISSUE:MUL-10');
  assert.ok(idxMul10Upd > 0 && idxMul20Upd > idxMul10Upd);
});

test('per-group Mark all as read collects _agyUnreadIds, invokes native batch updateConversationAnnotations with Undo, and patches 2.35.0 surface Fiber cleanly', async t => {
  const widgetMount = require('../compat/sidebar-widget.cjs');
  const {
    buildVirtualItemsForDims,
    findAnnotationsContext,
    markGroupConversationsAsRead,
  } = widgetMount({ __unitTestOnly: true });

  const now = 1_800_000_000_000;
  const convs = [
    { id: 'u-1', projectKey: 'p1', projectName: 'Alpha', title: '1115 | 功能 | COC-4 one', statusGroup: 'idle', isUnread: true, updatedAtMs: now - 1000 },
    { id: 'u-2', projectKey: 'p1', projectName: 'Alpha', title: '1115 | 设计 | COC-4 two', statusGroup: 'idle', isUnread: true, updatedAtMs: now - 2000 },
    { id: 'r-1', projectKey: 'p1', projectName: 'Alpha', title: '1115 | 调研 | COC-4 three', statusGroup: 'idle', isUnread: false, updatedAtMs: now - 3000 },
    { id: 'u-3', projectKey: 'p2', projectName: 'Beta', title: '1115 | 功能 | standalone unread', statusGroup: 'idle', isUnread: true, updatedAtMs: now - 4000 },
  ];

  // Check _agyUnreadIds across Status + Requirement and Project headers
  const srItems = buildVirtualItemsForDims(convs, ['status', 'requirement'], { inbox: undefined });
  const idleHdr = srItems.find(x => x.id === 'header-status-idle');
  const coc4Hdr = srItems.find(x => x._agyKind === 'req-header' && x.id.includes('ISSUE:COC-4'));
  assert.deepEqual(idleHdr._agyUnreadIds, ['u-1', 'u-2', 'u-3']);
  assert.deepEqual(coc4Hdr._agyUnreadIds, ['u-1', 'u-2']);

  const projItems = buildVirtualItemsForDims(convs, ['project', 'status'], { inbox: undefined });
  const alphaHdr = projItems.find(x => x.id === 'header-agy:proj:p1');
  assert.deepEqual(alphaHdr._agyUnreadIds, ['u-1', 'u-2']);

  // findAnnotationsContext discovers React context dependency or provider value
  const calls = [];
  const ctxObj = {
    updateConversationAnnotations: (ids, patch, merge) => {
      calls.push({ ids, patch, merge });
    },
  };
  const fiberTree = {
    return: {
      dependencies: {
        firstContext: { memoizedValue: {}, next: { memoizedValue: ctxObj, next: null } },
      },
    },
  };
  assert.equal(findAnnotationsContext(fiberTree), ctxObj);

  const localViewedMs = new Map([['u-1', 12345]]);
  const res = markGroupConversationsAsRead(['u-1', 'u-2', 'u-1'], {
    updateConversationAnnotations: ctxObj.updateConversationAnnotations,
    localViewedMs,
    nowMs: 1_800_000_005_123,
  });
  assert.equal(res.ok, true);
  assert.equal(res.count, 2);
  assert.equal(localViewedMs.get('u-1'), 1_800_000_005_123);
  assert.equal(localViewedMs.get('u-2'), 1_800_000_005_123);
  assert.deepEqual(calls[0], {
    ids: ['u-1', 'u-2'],
    patch: { markedAsUnread: false, lastUserViewTime: { seconds: 1_800_000_005, nanos: 123_000_000 } },
    merge: true,
  });

  // Undo restores localViewedMs and reverts markedAsUnread: true
  res.undo();
  assert.equal(localViewedMs.get('u-1'), 12345);
  assert.equal(localViewedMs.has('u-2'), false);
  assert.deepEqual(calls[1], {
    ids: ['u-1', 'u-2'],
    patch: { markedAsUnread: true },
    merge: true,
  });

  // Live Fiber + DOM mounting smoke test with surface='sidebar' and multi-MR/PR row preservation
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origRaf = globalThis.requestAnimationFrame;
  const origSetInterval = globalThis.setInterval;
  const origClearInterval = globalThis.clearInterval;
  try {
    const fakeBodyChildren = [];
    const makeFakeNode = tag => ({
      tagName: String(tag).toUpperCase(),
      style: {},
      children: [],
      attrs: {},
      classList: { add() {}, remove() {} },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      hasAttribute(k) { return Object.hasOwn(this.attrs, k); },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { this.children.push(c); return c; },
      insertBefore(c) { this.children.unshift(c); return c; },
      addEventListener(name, fn) { this[name] = fn; },
      removeEventListener() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      closest() { return null; },
      remove() {},
    });
    const renderedCalls = [];
    const docListenerBinds = [];
    const docListenerUnbinds = [];
    const origListFn = props => { renderedCalls.push(props); return { rendered: true, props }; };
    const listFiber = {
      type: origListFn,
      elementType: origListFn,
      memoizedProps: {
        surface: 'sidebar',
        subtitleContext: { setting: 'on', groupBy: 'status' },
        items: [
          { type: 'section-header', id: 'section-pinned', collapseId: 'pinned', title: 'Pinned' },
          { type: 'row', id: 'pin-1', cascadeId: 'pin-1', groupId: 'pinned' },
          { type: 'section-header', id: 'main-section-header', collapseId: 'main-section-header', title: 'Conversations' },
          { type: 'row', id: 'u-3', cascadeId: 'u-3', groupId: 'status-idle', pullRequestOverflow: '+2' },
        ],
        customHeaderRenderer: () => ({ $$typeof: Symbol.for('react.element'), type: 'div', props: {} }),
        onFocusGroupId: () => {},
      },
      dependencies: { firstContext: { memoizedValue: ctxObj, next: null } },
      return: null,
    };
    const listDomEl = {
      ...makeFakeNode('div'),
      __reactFiber$test: listFiber,
    };
    const topbarHostEl = makeFakeNode('div');
    const attentionHost = makeFakeNode('div');
    const viewport = { clientHeight: 400, scrollHeight: 1000, scrollTop: 600 };
    const windowEvents = new Map();
    const prefWrites = [];
    const topicOverrides = {};
    let focused = false;
    listDomEl.getBoundingClientRect = () => ({ width: 360 });
    listDomEl.scrollHeight = listDomEl.clientHeight = 400;
    listDomEl.closest = sel => sel === '.bg-sidebar' ? { firstElementChild: attentionHost, querySelectorAll: () => [] } : null;
    const cues = [];
    const fakeDoc = {
      head: makeFakeNode('head'),
      body: { ...makeFakeNode('body'), children: fakeBodyChildren },
      createElement: tag => makeFakeNode(tag),
      createElementNS: (_ns, tag) => makeFakeNode(tag),
      getElementById: id => attentionHost.children.find(c => c.id === id),
      visibilityState: 'visible',
      hasFocus: () => focused,
      querySelector: sel => {
        if (sel.includes('autoscroll-viewport')) return viewport;
        const id = sel.match(/conversation-row-sidebar"\]\[data-cascade-id="([^"]+)"/)?.[1];
        if (id) return {
          animate(frames, options) {
            cues.push({ id, frames, duration: options.duration });
            return { cancel() {} };
          },
        };
        if (sel === '[data-testid="conversation-list-sidebar"]') return listDomEl;
        if (sel === '.agy-layout-vars') return topbarHostEl;
        return null;
      },
      querySelectorAll: () => [],
      dispatchEvent() {},
      addEventListener: (type, fn, capture) => docListenerBinds.push({ type, fn, capture }),
      removeEventListener: (type, fn, capture) => docListenerUnbinds.push({ type, fn, capture }),
    };
    const fakeWin = {
      location: { pathname: '/c/r-1' },
      CSS: { highlights: new Map(), escape: String },
      Highlight: Set,
      StaticRange: class { constructor(range) { Object.assign(this, range); } },
      getComputedStyle: () => ({ overflowY: 'auto' }),
      __agyProjectSidebarI18nFactory: require('../compat/i18n.cjs'),
      innerWidth: 1200,
      innerHeight: 800,
      addEventListener(name, fn) { windowEvents.set(name, fn); },
      removeEventListener(name, fn) { if (windowEvents.get(name) === fn) windowEvents.delete(name); },
      __agyProjectSidebarHost: {
        getTree: async () => ({
          projects: [{ id: 'p1', name: 'Alpha' }],
          conversations: convs,
          preferences: { groupByDimensions: ['status', 'requirement'], inboxEnabled: false, collapsedGroupKeys: [], topicOverrides },
        }),
        setPreferences: async p => { prefWrites.push(p); return p; },
      },
    };
    fakeWin.window = fakeWin;
    fakeWin.top = fakeWin;
    globalThis.window = fakeWin;
    globalThis.document = fakeDoc;
    let sync;
    globalThis.MutationObserver = class { constructor(fn) { sync = fn; } observe() {} disconnect() {} };
    globalThis.requestAnimationFrame = fn => { fn(); return 1; };
    globalThis.setInterval = () => 1;
    globalThis.clearInterval = () => {};

    widgetMount({ updateConversationAnnotations: ctxObj.updateConversationAnnotations });
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.notEqual(listFiber.type, origListFn);

    // 0) Reveal button renders clean borderless text-only label ("定位"/"Locate") with zero <svg> icons, no-drag, and tooltip
    const revealBtn = topbarHostEl.children.find(c => c.id === 'agy-reveal-sidebar-btn');
    assert.ok(revealBtn);
    assert.match(revealBtn.className, /\bh-7\b/);
    assert.match(revealBtn.className, /\bbg-transparent\b/);
    assert.equal(/\bw-7\b/.test(revealBtn.className), false);
    assert.equal(revealBtn.className.includes('agy-button-icon-lg'), false);
    assert.equal(revealBtn.style.webkitAppRegion, 'no-drag');
    assert.equal(revealBtn.attrs['data-testid'], 'agy-reveal-in-sidebar-button');
    assert.ok(revealBtn.attrs['aria-label'] && revealBtn.attrs.title === revealBtn.attrs['aria-label']);
    assert.equal(revealBtn.children.length, 1);
    assert.equal(revealBtn.children.some(n => n.tagName === 'SVG'), false);
    const labelSpan = revealBtn.children[0];
    assert.equal(labelSpan.tagName, 'SPAN');
    assert.equal(labelSpan.attrs['data-agy-reveal-label'], 'true');
    assert.equal(labelSpan.textContent, '定位');

    // 1) Additive mode active: Status + Requirement renders custom headers with Mark-all-as-read button & preserves native row metadata
    const folded = listFiber.type(listFiber.memoizedProps).props;
    const history = folded.items.find(x => x.id === 'header-status-idle');
    assert.equal(history.label, '历史会话');
    assert.equal(history.isCollapsed, true);
    assert.equal(history.count, 4);
    sync();
    const group = attentionHost.children.find(c => c.id === 'agy-sidebar-attention');
    const [waiting, unread] = group.children;
    assert.equal(waiting.hidden, true);
    assert.equal(unread.hidden, false);
    assert.equal(unread.textContent, '3 条未读');
    convs[0].statusGroup = 'blocked';
    convs[1].statusGroup = 'in_progress';
    const busy = listFiber.type(listFiber.memoizedProps).props;
    sync();
    assert.equal(waiting.textContent, '1 条等你');
    assert.equal(waiting.attrs['aria-label'], '1 条等你');
    assert.equal(waiting.attrs['data-count'], '1');
    assert.equal(unread.textContent, '1 条未读');
    assert.equal(group.attrs['data-dual'], 'true');
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now });
    const opened = [];
    const wrap = { ...makeFakeNode('div'), scrollIntoView() {} };
    const oldQuery = listDomEl.querySelectorAll;
    listDomEl.querySelectorAll = sel => sel.includes('conversation-row-sidebar') ? ['u-3', 'u-1'].map(id => ({
      ...makeFakeNode('div'),
      getAttribute: () => id,
      querySelector: selector => selector === 'a[href]' ? { ...makeFakeNode('a'), closest: () => wrap, click: () => opened.push(id) } : null,
    })) : [];
    listDomEl.scrollTop = 49;
    waiting.click();
    await new Promise(resolve => setImmediate(resolve));
    unread.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(opened, ['u-1', 'u-3']);
    const revealed = listFiber.type(listFiber.memoizedProps).props;
    const revealedHistory = revealed.items.find(x => x.id === 'header-status-idle');
    assert.equal(revealedHistory.isCollapsed, false);
    const go = id => {
      fakeWin.location.pathname = '/c/' + id;
      windowEvents.get('popstate')();
    };
    go('u-3');
    go('r-1');
    assert.equal(listDomEl.scrollTop, 49);
    const afterLeave = listFiber.type(listFiber.memoizedProps).props;
    assert.equal(afterLeave.items.find(x => x.id === 'header-status-idle').isCollapsed, true);
    assert.deepEqual(prefWrites, [], 'navigating never saves temporary fold keys');
    const shortcut = windowEvents.get('keydown');
    const key = { altKey: true, shiftKey: true, code: 'KeyJ', preventDefault() {}, stopPropagation() {} };
    shortcut({ ...key, target: { isContentEditable: true }, preventDefault: assert.fail });
    shortcut(key);
    await new Promise(resolve => setImmediate(resolve));
    go('u-1');
    shortcut(key);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(opened, ['u-1', 'u-3', 'u-1', 'u-3']);
    go('u-3');
    revealed.customHeaderRenderer(revealedHistory).props.children[0].props.onClick({ stopPropagation() {} });
    go('r-1');
    assert.equal(listFiber.type(listFiber.memoizedProps).props.items.find(x => x.id === 'header-status-idle').isCollapsed, true);
    assert.deepEqual(prefWrites, []);
    listDomEl.querySelectorAll = oldQuery;
    assert.equal(waiting.textContent, '1 条等你');
    assert.equal(busy.items.find(x => x.id === 'header-status-blocked').label, '待处理');
    assert.equal(busy.items.find(x => x.id === 'header-status-in-progress').label, '处理中');
    for (const c of convs.slice(0, 3)) topicOverrides[c.id] = { key: 'TOPIC:examples', label: 'Examples' };
    const grouped = listFiber.type(listFiber.memoizedProps).props;
    const topic = grouped.items.find(x => x._agyKind === 'req-header');
    const tip = grouped.customHeaderRenderer(topic).props.children[0].props.title;
    assert.match(tip, /1 条待处理 · 1 条处理中 · 2 条未读/);
    assert.match(tip, /最近更新 .*COC-4 one/);
    for (const c of convs) delete topicOverrides[c.id];
    convs[0].statusGroup = convs[1].statusGroup = 'idle';
    listFiber.type(listFiber.memoizedProps);
    sync();
    assert.equal(unread.textContent, '3 条未读');
    assert.equal(unread.attrs['data-count'], '3');
    assert.equal(waiting.hidden, true);
    let removed = false;
    group.remove = () => { removed = true; };
    const read = convs.map(c => c.isUnread);
    convs.forEach(c => { c.isUnread = false; });
    listFiber.type(listFiber.memoizedProps);
    sync();
    assert.equal(removed, true);
    convs.forEach((c, i) => { c.isUnread = read[i]; });
    assert.equal(folded.items.some(x => x.cascadeId === 'u-3'), false);
    const plan = widgetMount({ __unitTestOnly: true }).resolveRevealPlan(convs, ['status', 'topic'], 'u-3', {
      collapseHistory: true, explicitTopicsOnly: true,
    });
    assert.equal(plan.found, true);
    assert.deepEqual(plan.toggleOps, [{ toggleKey: 'exp:status:idle', action: 'add' }]);
    const filtered = listFiber.type({
      ...listFiber.memoizedProps,
      items: listFiber.memoizedProps.items.map(x => x.id === 'main-section-header'
        ? { ...x, headerActions: { props: { filterBy: 'unread' } } } : x),
    });
    assert.equal(filtered.props.items.find(x => x.id === 'header-status-idle').isCollapsed, false);
    folded.customHeaderRenderer(history).props.children[0].props.onClick({ stopPropagation() {} });
    const customOut = listFiber.type(listFiber.memoizedProps);
    assert.equal(customOut.props.items[0].id, 'section-pinned');
    assert.equal(customOut.props.items[1].id, 'pin-1');
    const customRow = customOut.props.items.find(x => x.type === 'row' && x.cascadeId === 'u-3');
    assert.equal(customRow.pullRequestOverflow, '+2');
    assert.equal(customOut.props.subtitleContext.setting, 'off');
    const row = makeFakeNode('div');
    const title = makeFakeNode('span');
    const link = Object.defineProperty(makeFakeNode('a'), 'title', {
      get() { return this.getAttribute('title'); },
      set(value) { this.setAttribute('title', value); },
    });
    const original = '1225 | 分析 | 回执 | 二次检查';
    title.textContent = original;
    title.firstChild = { data: original };
    row.setAttribute('data-cascade-id', 'u-3');
    row.querySelector = sel => ({ 'span.truncate.text-left': title, 'a[href]': link })[sel] || null;
    listDomEl.querySelectorAll = sel => sel.includes('conversation-row-sidebar') ? [row] : [];
    sync();
    assert.equal(title.getAttribute('data-agy-subject'), null);
    assert.equal(title.textContent, original);
    assert.equal(link.title, original);
    const [prefix] = fakeWin.CSS.highlights.get('agy-session-prefix');
    assert.equal(prefix.startContainer, title.firstChild);
    assert.equal(original.slice(prefix.startOffset, prefix.endOffset), '1225 | 分析 | ');
    title.firstChild.data = title.textContent = '手动命名的会话';
    sync();
    assert.equal(fakeWin.CSS.highlights.get('agy-session-prefix').size, 0);
    assert.equal(title.textContent, '手动命名的会话');
    listDomEl.querySelectorAll = oldQuery;
    const customHdr = customOut.props.items.find(x => x.id === 'header-status-idle');
    const hdrEl = customOut.props.customHeaderRenderer(customHdr);
    const actionsWrap = hdrEl.props.children.find(c => typeof c?.props?.className === 'string' && c.props.className.includes('agy-group-header-actions'));
    const markBtn = (actionsWrap ? [actionsWrap.props.children].flat() : hdrEl.props.children).find(c => c?.props?.['data-testid'] === 'agy-group-mark-read');
    assert.ok(markBtn);
    markBtn.props.onClick({ preventDefault() {}, stopPropagation() {} });
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[2].ids, ['u-1', 'u-2', 'u-3']);

    // The open chat can finish while AGY is unfocused, even if the native view timestamp advances.
    const summary = { status: 2, stepCount: 1, lastModifiedTime: { seconds: 1000 } };
    const summaries = {
      'r-1': summary,
      'u-3': { status: 1, lastModifiedTime: { seconds: 1000 }, annotations: { lastUserViewTime: { seconds: 1001 } } },
      other: { status: 1, lastModifiedTime: { seconds: 1001 } },
    };
    const context = listFiber.dependencies.firstContext;
    context.next = { memoizedValue: { store: { getState: () => ({ trajectorySummaries: { summaries } }) } } };
    const refresh = () => {
      listFiber.type(listFiber.memoizedProps);
      sync();
    };
    refresh();
    assert.equal(unread.textContent, '1 条未读');
    Object.assign(summary, { status: 1, stepCount: 2, lastModifiedTime: { seconds: 1002 },
      annotations: { lastUserViewTime: { seconds: 1003 } } });
    refresh();
    t.mock.timers.tick(2000);
    refresh();
    assert.equal(unread.textContent, '2 条未读');
    focused = true;
    windowEvents.get('focus')();
    t.mock.timers.tick(300);
    focused = false;
    windowEvents.get('blur')();
    t.mock.timers.tick(2000);
    focused = true;
    viewport.scrollTop = 10;
    windowEvents.get('focus')();
    t.mock.timers.tick(2000);
    refresh();
    assert.equal(unread.textContent, '2 条未读');
    viewport.scrollTop = 600;
    windowEvents.get('scroll')({ target: { matches: () => true } });
    t.mock.timers.tick(1000);
    refresh();
    assert.equal(unread.textContent, '1 条未读');
    summary.waitingSteps = [{}];
    refresh();
    t.mock.timers.tick(2000);
    refresh();
    assert.equal(waiting.hidden, false);
    assert.equal(waiting.textContent, '1 条等你');
    assert.equal(unread.textContent, '1 条未读');
    assert.match(waiting.title, /待处理/);
    const question = { case: 'askQuestion', value: { questions: [{ question: '选蓝色还是绿色？' }] } };
    const step = { requestedInteraction: { interaction: question }, metadata: { createdAt: { seconds: Date.now() / 1000 - 120 } } };
    summary.waitingSteps = [{ step }];
    row.setAttribute('data-cascade-id', 'r-1');
    listDomEl.querySelectorAll = sel => sel.includes('conversation-row-sidebar') ? [row] : [];
    refresh();
    assert.match(waiting.title, /等你回答 · 选蓝色还是绿色？ · 已等 2 分钟/);
    assert.match(link.title, /等你回答 · 选蓝色还是绿色？ · 已等 2 分钟/);
    summary.waitingSteps = [];
    summary.status = 2;
    refresh();
    assert.equal(waiting.hidden, true);
    assert.equal(link.title, null);
    listDomEl.querySelectorAll = oldQuery;

    const order = () => listFiber.type(listFiber.memoizedProps).props.items
      .filter(x => x.type === 'row').map(x => x.cascadeId);
    t.mock.timers.tick(500);
    summaries.other.status = 2;
    const running = order();
    assert.ok(running.indexOf('other') < running.indexOf('r-1'));
    summary.lastModifiedTime = { seconds: Math.ceil(Date.now() / 1000) + 30 };
    assert.deepEqual(order(), running, 'streaming updates must not reorder running rows');
    const child = parentConversationId => ({ status: 1, trajectoryMetadata: { parentConversationId, subagentSpec: { role: 'review' } } });
    summaries.child = child('r-1');
    const permission = { requestedInteraction: { interaction: { case: 'permission', value: {} } } };
    summaries.nested = { ...child('child'), waitingSteps: [{ step: permission }] };
    summaries.dead = { ...child('other'), waitingSteps: [{}], killed: true };
    summaries.orphan = { ...child('absent'), waitingSteps: [{}] };
    summaries.hidden = { ...child('other'), waitingSteps: [{}], annotations: { archived: true } };
    const immediateFrame = globalThis.requestAnimationFrame;
    const frames = [];
    globalThis.requestAnimationFrame = cb => frames.push(cb);
    fakeWin.matchMedia = query => ({ matches: query.includes('no-preference') });
    const elevatedView = listFiber.type(listFiber.memoizedProps).props;
    const elevated = elevatedView.items;
    while (frames.length) frames.shift()();
    globalThis.requestAnimationFrame = immediateFrame;
    assert.deepEqual(cues, [{ id: 'r-1', frames: [{ opacity: 0.86 }, { opacity: 1 }], duration: 140 }]);
    const runningHeader = elevated.find(x => x.id === 'header-status-in-progress');
    const toggle = elevatedView.customHeaderRenderer(runningHeader).props.children[0].props.onClick;
    toggle({ stopPropagation() {} });
    assert.equal(order().includes('other'), false);
    toggle({ stopPropagation() {} });
    assert.equal(order().includes('other'), true);
    assert.equal(cues.length, 1, 'folding and unfolding never animate sibling rows');
    fakeWin.matchMedia = query => ({ matches: query.includes('reduce)') });
    sync();
    assert.equal(waiting.textContent, '1 条等你');
    assert.equal(elevated.find(x => x.id === 'header-status-blocked').count, 1);
    assert.match(waiting.title, /等你审批 · review/);
    assert.ok(order().indexOf('r-1') < order().indexOf('other'));
    assert.deepEqual(order().slice().sort(), running.slice().sort());
    summaries.nested.waitingSteps = [];
    summaries['u-3'].annotations.markedAsUnread = true;
    refresh();
    assert.equal(cues.length, 1, 'reduced motion skips status cues');
    assert.equal(waiting.hidden, true);
    assert.equal(unread.textContent, '1 条未读');
    assert.equal(listFiber.type(listFiber.memoizedProps).props.items.some(x => x.id === 'header-status-blocked'), false);
    context.next = null;
    const viewToggle = topbarHostEl.children.find(c => c.attrs['data-testid'] === 'agy-view-toggle-button');
    const click = { preventDefault() {}, stopPropagation() {} };
    viewToggle.click(click);
    viewToggle.click(click);
    const enabled = prefWrites.at(-1);
    assert.equal(enabled.inboxEnabled, true);
    assert.equal(enabled.inboxEnabledAtMs, Date.now());
    assert.equal(enabled.inboxUnreadSinceMs, Date.now());
    t.mock.timers.reset();

    // 2) History surface ('background') is detected cleanly
    const histOut = listFiber.type({ ...listFiber.memoizedProps, surface: 'background' });
    assert.ok(histOut.props.items.every(x => x.id !== 'section-pinned'));

    // 3) Yield to native cleanly when groupByDimensions is null and detectedNativeDim is single-dim
    fakeWin.__agyProjectSidebarHost.getTree = async () => ({
      projects: [{ id: 'p1', name: 'Alpha' }],
      conversations: convs,
      preferences: { groupByDimensions: null, inboxEnabled: true, collapsedGroupKeys: [] },
    });
    const yieldedProps = { ...listFiber.memoizedProps, subtitleContext: { setting: 'on', groupBy: 'status' } };
    // Reset to native single-dim via dispose + remount with null groupByDimensions
    fakeWin.__agyProjectSidebarDispose?.();
    assert.equal(fakeWin.CSS.highlights.has('agy-session-prefix'), false);
    assert.equal(windowEvents.size, 0);
    widgetMount({ updateConversationAnnotations: ctxObj.updateConversationAnnotations });
    await new Promise(resolve => setTimeout(resolve, 10));
    const nativeOut = listFiber.type(yieldedProps);
    assert.deepEqual(nativeOut.props.items.map(x => x.id), yieldedProps.items.map(x => x.id));

    fakeWin.__agyProjectSidebarDispose?.();
    assert.equal(listFiber.type, origListFn);

    // the topic-naming pointerdown guard is bound on the capture phase, so dispose has to unbind it
    // with capture=true as well, or the listener leaks and every later pointerdown runs it again
    assert.equal(docListenerUnbinds.length, 2, 'each dispose must unbind the naming guard exactly once');
    for (const unbind of docListenerUnbinds) {
      assert.deepEqual([unbind.type, typeof unbind.fn, unbind.capture], ['pointerdown', 'function', true]);
    }
    assert.deepEqual(docListenerBinds, [], 'this case never enters topic naming, so the guard must never be armed');
  } finally {
    globalThis.window?.__agyProjectSidebarDispose?.();
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.setInterval = origSetInterval;
    globalThis.clearInterval = origClearInterval;
  }
});

test('Every i18n key consumed through a count placeholder carries {n} in both dictionaries and matches widget fallbacks', () => {
  const widgetSrc = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');
  const createI18n = require('../compat/i18n.cjs');
  const dicts = [['zh-CN', createI18n('zh-CN')], ['en', createI18n('en')]];

  // both dictionaries must publish the same keys in the same order: deleting a phrase on one side
  // only is how an unreachable orphan survives a feature removal
  const zhKeys = Object.keys(createI18n('zh-CN'));
  const enKeys = Object.keys(createI18n('en'));
  assert.deepEqual(enKeys, zhKeys);
  for (const group of ['labels']) {
    assert.deepEqual(Object.keys(createI18n('en')[group]), Object.keys(createI18n('zh-CN')[group]));
  }

  // 1) each t.<key> handed to .replace('{n}', ...) must actually contain the placeholder,
  // otherwise the call is a silent no-op and the rendered text loses its count.
  const consumers = [];
  for (let at = widgetSrc.indexOf(".replace('{n}'"); at !== -1; at = widgetSrc.indexOf(".replace('{n}'", at + 1)) {
    const before = [...widgetSrc.slice(Math.max(0, at - 160), at).matchAll(/\bt\.([A-Za-z0-9_]+)/g)].pop();
    assert.ok(before, `no t.<key> found before .replace('{n}') at offset ${at}`);
    consumers.push(before[1]);
  }
  assert.equal(consumers.length >= 5, true);
  for (const key of consumers) {
    for (const [lang, dict] of dicts) {
      assert.equal(typeof dict[key], 'string', `${lang}.${key} is read by a {n} replace but is not defined`);
      assert.equal(dict[key].includes('{n}'), true, `${lang}.${key} is rendered via .replace('{n}') yet has no placeholder`);
    }
  }

  // 2) widget fallback literals must equal the canonical dictionary, so a reworded key cannot
  // leave the fallback path rendering an older phrase.
  const fallbacks = new Map();
  for (const match of widgetSrc.matchAll(/\braw\.([A-Za-z][A-Za-z0-9_]*)(?: \|\| raw\.[A-Za-z0-9_]+)? \|\| '([^']*)'/g)) {
    fallbacks.set(match[1], match[2]);
  }
  const [zhDict, enDict] = [dicts[0][1], dicts[1][1]];
  assert.equal(fallbacks.has('ctxNewTopic') && fallbacks.has('topicHeldDone') && fallbacks.has('switchToTopics'), true);
  assert.equal(fallbacks.size >= 40, true);
  for (const [key, literal] of fallbacks) {
    // widget keeps two fallback conventions (some literals mirror zh, some en); what must never happen
    // is a third variant that no dictionary ships, because that is how a reworded key goes unnoticed.
    assert.equal(typeof enDict[key], 'string', `i18n en.${key} is missing while widget falls back to it`);
    assert.equal(typeof zhDict[key], 'string', `i18n zh.${key} is missing while widget falls back to it`);
    assert.equal(literal === enDict[key] || literal === zhDict[key], true, `widget fallback for ${key} matches neither dictionary`);
  }
});

test('Group By anchors resolve both testid spellings and the dimension vocabulary keeps a single source', () => {
  const widgetSrc = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');
  const {
    readGroupByDimFromTestid,
    queryGroupByOption,
    getEffectiveDimsFromState,
    normalizeDims,
  } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });

  // 1) native 2.35/2.42 spelling and the 2.43.1 customize- spelling must solve to the same dim
  for (const dim of ['project', 'repo', 'location', 'status', 'topic']) {
    assert.equal(readGroupByDimFromTestid(`group-by-option-${dim}`), dim);
    assert.equal(readGroupByDimFromTestid(`customize-group-by-option-${dim}`), dim);
  }
  assert.equal(
    readGroupByDimFromTestid('group-by-option-project') === readGroupByDimFromTestid('customize-group-by-option-project'),
    true,
  );
  assert.equal(readGroupByDimFromTestid('agy-group-by-option-topic'), null);
  assert.equal(readGroupByDimFromTestid('group-by-option-'), null);
  assert.equal(readGroupByDimFromTestid(''), null);
  assert.equal(readGroupByDimFromTestid(null), null);

  // 2) the DOM lookup must offer both spellings, and hit whichever one the renderer actually mounted
  const selectors = [];
  const fakeRoot = mountedTestids => ({
    querySelector(selector) {
      selectors.push(selector);
      const wanted = [...selector.matchAll(/\[data-testid="([^"]+)"\]/g)].map(m => m[1]);
      const hit = mountedTestids.find(tid => wanted.includes(tid));
      return hit ? { getAttribute: name => (name === 'data-testid' ? hit : null) } : null;
    },
  });
  assert.equal(queryGroupByOption(fakeRoot(['group-by-option-status']), 'status').getAttribute('data-testid'), 'group-by-option-status');
  assert.equal(queryGroupByOption(fakeRoot(['customize-group-by-option-status']), 'status').getAttribute('data-testid'), 'customize-group-by-option-status');
  assert.equal(queryGroupByOption(fakeRoot([]), 'topic'), null);
  assert.equal(queryGroupByOption(null, 'topic'), null);
  assert.equal(selectors.length >= 3, true);
  assert.equal(
    selectors.every(sel => sel.includes('[data-testid="group-by-option-') && sel.includes('[data-testid="customize-group-by-option-')),
    true,
  );

  // 3) a plugin-only dimension must survive the effective-dims path instead of being filtered away
  const effective = getEffectiveDimsFromState({ groupByDimensions: ['status', 'topic'] }, 'status');
  assert.equal(effective.length, 2);
  assert.deepEqual(effective, ['status', 'topic']);
  assert.deepEqual(normalizeDims(['status', 'requirement']), ['status', 'topic']);

  // 4) the renderer must not keep a second copy of the persisted dimension vocabulary
  const canonical = [...VALID_DIMENSIONS].sort().join(',');
  const clones = [...widgetSrc.matchAll(/\[((?:\s*'[a-z]+'\s*,)+\s*'[a-z]+'\s*)\]/g)]
    .map(list => [...list[1].matchAll(/'([^']+)'/g)].map(item => item[1]).sort().join(','))
    .filter(joined => joined === canonical);
  assert.deepEqual(clones, []);
});

test('Topic group stickiness holds finished members, moves all-idle groups atomically and spares standalone chats', () => {
  const {
    assignRequirements,
    buildReqClusters,
    classifyInboxConversation,
    partitionInboxBuckets,
    reconcileGroupIdleAtMs,
    buildVirtualItemsForDims,
  } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });

  const hr = 3600_000;
  const now = 1_800_000_000_000;
  const inbox = { enabled: true, enabledAtMs: now - 60 * hr, autoRetireHours: 24, settled: {}, followUp: {}, snoozed: {} };
  const topicOverrides = {
    'r-run': { key: 'TOPIC:Running', label: 'Running topic' },
    'r-done': { key: 'TOPIC:Running', label: 'Running topic' },
    'a-old': { key: 'TOPIC:Atomic', label: 'Atomic topic' },
    'a-new': { key: 'TOPIC:Atomic', label: 'Atomic topic' },
  };
  const row = (id, statusGroup, ageMs) => ({
    id, title: `plain chat ${id}`, statusGroup, isUnread: false, updatedAtMs: now - ageMs, projectKey: 'p1',
  });
  const rows = [
    row('r-run', 'in_progress', 5 * 60_000),
    row('r-done', 'idle', 2 * hr),
    row('a-old', 'idle', 40 * hr),
    row('a-new', 'idle', 2 * hr),
    row('no-topic', 'idle', 2 * hr),
  ];
  const byId = id => rows.find(r => r.id === id);

  const scoped = assignRequirements(rows, { topicOverrides, explicitTopicsOnly: false });
  const { clusters, standaloneRows } = buildReqClusters(scoped, 'last_updated');

  // (a) a finished member of a still-running Topic group stays in the group instead of sinking to Idle
  const running = clusters.find(c => c.items.some(i => i.id === 'r-done'));
  assert.equal(running.highestStatus, 'in_progress');
  assert.deepEqual(running.heldDoneIds, ['r-done']);
  assert.equal(classifyInboxConversation(byId('r-done'), inbox, now, null).bucket, 'inbox');
  const held = classifyInboxConversation(byId('r-done'), inbox, now, { heldDone: true });
  assert.deepEqual(held, {
    bucket: 'active',
    reason: 'topic_held',
    isTopicHeld: true,
    heldBucket: 'inbox',
    isFollowUp: false,
    isSettled: false,
    isManualUnread: false,
    anchorMs: now - 2 * hr,
  });
  assert.equal(partitionInboxBuckets([byId('r-done')], inbox, now, new Map([['r-done', { heldDone: true }]])).inboxEntries.length, 0);

  const emptyAnchors = {};
  assert.equal(reconcileGroupIdleAtMs([{ topicKey: running.reqKey, allIdle: false }], emptyAnchors, now), emptyAnchors);

  const heldLayout = buildVirtualItemsForDims(rows, ['status', 'topic'], {
    inbox, nowMs: now, topicOverrides, groupIdleAtMs: {},
  });
  const heldHeader = heldLayout.find(x => x._agyKind === 'req-header' && x._agyHeldDone > 0);
  assert.ok(heldHeader);
  assert.equal(heldHeader.id.includes(running.reqKey), true);
  assert.equal(heldLayout.some(x => x.type === 'row' && x.cascadeId === 'r-done' && x.groupId === 'status-idle'), false);
  assert.equal(heldLayout.some(x => x.type === 'row' && x.cascadeId === 'r-done' && x.groupId === 'inbox'), false);

  const foldKey = heldHeader.id.replace('header-agy-req:', '');
  const revealed = buildVirtualItemsForDims(rows, ['status', 'topic'], {
    inbox, nowMs: now, topicOverrides, groupIdleAtMs: {}, expandedReadIdleKeys: [foldKey],
  });
  const revealedRow = revealed.find(x => x.type === 'row' && x.cascadeId === 'r-done');
  assert.ok(revealedRow);
  assert.equal(revealedRow.groupId.startsWith('agy-nested-'), true);

  // (b) an all-idle group is stamped once per group, and the stamp is reused without refreshing
  const atomic = clusters.find(c => c.items.some(i => i.id === 'a-old'));
  assert.equal(atomic.highestStatus, 'idle');
  assert.deepEqual(atomic.heldDoneIds, []);
  const groups = clusters.map(c => ({ topicKey: c.reqKey, allIdle: c.highestStatus === 'idle' }));
  const stamped = reconcileGroupIdleAtMs(groups, {}, now - 2 * hr);
  assert.deepEqual(stamped, { [atomic.reqKey]: now - 2 * hr });
  assert.equal(reconcileGroupIdleAtMs(groups, stamped, now), stamped);

  // the group stamp is what keeps the stale member from retiring alone ahead of its fresher sibling
  assert.equal(classifyInboxConversation(byId('a-old'), inbox, now, null).isAutoRetired, true);
  const anchoredOld = classifyInboxConversation(byId('a-old'), inbox, now, { groupIdleAtMs: stamped[atomic.reqKey] });
  const anchoredNew = classifyInboxConversation(byId('a-new'), inbox, now, { groupIdleAtMs: stamped[atomic.reqKey] });
  assert.equal(anchoredOld.bucket, 'inbox');
  assert.equal(anchoredOld.anchorMs, now - 2 * hr);
  assert.equal(anchoredOld.anchorMs, anchoredNew.anchorMs);

  // (c) a fresh conversation re-activating an idle group drops that group's stamp and keeps every other stamp
  const bounced = reconcileGroupIdleAtMs([{ topicKey: atomic.reqKey, allIdle: false }], stamped, now);
  assert.notEqual(bounced, stamped);
  assert.equal(Object.prototype.hasOwnProperty.call(bounced, atomic.reqKey), false);
  assert.deepEqual(stamped, { [atomic.reqKey]: now - 2 * hr });

  const mixed = { [atomic.reqKey]: now - 3 * hr, 'TOPIC:Elsewhere': now - 4 * hr };
  const afterMixed = reconcileGroupIdleAtMs([{ topicKey: atomic.reqKey, allIdle: false }], mixed, now);
  assert.equal(afterMixed['TOPIC:Elsewhere'], now - 4 * hr);

  // (d) a conversation without a Topic is never held and never gains a group anchor
  assert.deepEqual(standaloneRows.map(c => c.id), ['no-topic']);
  assert.deepEqual(
    classifyInboxConversation(byId('no-topic'), inbox, now, null),
    classifyInboxConversation(byId('no-topic'), inbox, now, undefined),
  );
  const anchoredLayout = buildVirtualItemsForDims(rows, ['status', 'topic'], {
    inbox, nowMs: now, topicOverrides, groupIdleAtMs: stamped,
  });
  assert.equal(anchoredLayout.some(x => x.type === 'row' && x.cascadeId === 'no-topic' && x.groupId === 'inbox'), true);
  const partitioned = partitionInboxBuckets(rows, inbox, now, new Map([[atomic.reqKey, { groupIdleAtMs: stamped[atomic.reqKey] }]]));
  assert.equal(partitioned.inboxEntries.some(e => e.conv.id === 'no-topic'), true);
});

test('RuntimeUi classifies every DevToolsActivePort failure and reports the reason to onMissingDebugPort', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-dport-'));
  const cases = [
    { name: 'missing-debug-port', readImpl: async () => { throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); } },
    { name: 'invalid-debug-port', readImpl: async () => 'not-a-port\n/devtools/page/1' },
    { name: 'debug-port-stale', readImpl: async () => '59999\n/devtools/page/1' },
  ];
  try {
    // 1) the classifier itself: three distinct physical causes, each with an actionable hint
    for (const c of cases) {
      let caught = null;
      try {
        await discoverTargets(dir, c.readImpl);
      } catch (error) {
        caught = error;
      }
      assert.ok(caught instanceof DebugPortError, `${c.name} must surface as DebugPortError`);
      assert.equal(caught.reason, c.name);
      assert.equal(typeof caught.hint, 'string');
      assert.equal(caught.hint.includes('manage.py'), true);
    }

    // 2) tick() forwards that reason to the host integration, and stays alive when the listener throws
    for (const c of cases) {
      const reports = [];
      const spawns = [];
      const ui = new RuntimeUi({
        snapshot: async () => ({ projects: [], conversations: [] }),
        preferences: { get: async () => ({}) },
        source: '',
        profile: dir,
        dataDir: dir,
        settingsFile: join(dir, 'settings.json'),
        manageScript: '/tmp/agy-ps-manage.py',
        discover: () => discoverTargets(dir, c.readImpl),
        spawnImpl: (bin, args) => { spawns.push({ bin, args }); return { on() {}, unref() {} }; },
        nowFn: () => 1_800_000_000_000,
        onMissingDebugPort: payload => { reports.push(payload); },
      });
      await ui.tick();
      assert.equal(reports.length, 1, `${c.name} must be reported exactly once per tick`);
      assert.equal(reports[0].reason, c.name);
      assert.equal(reports[0].relaunch.scheduled, false);
      assert.equal(reports[0].relaunch.reason, 'disabled');
      assert.equal(reports[0].hint.includes('manage.py'), true);
      assert.equal(ui.health.state, 'waiting');
      assert.equal(ui.health.reason, c.name);
      assert.equal(spawns.length, 0);

      const screaming = new RuntimeUi({
        snapshot: async () => ({ projects: [], conversations: [] }),
        preferences: { get: async () => ({}) },
        source: '',
        profile: dir,
        dataDir: dir,
        settingsFile: join(dir, 'settings.json'),
        discover: () => discoverTargets(dir, c.readImpl),
        spawnImpl: () => ({ on() {}, unref() {} }),
        onMissingDebugPort: () => { throw new Error('listener exploded'); },
      });
      await screaming.tick();
      assert.equal(screaming.health.reason, c.name);
      assert.equal(screaming.health.state, 'waiting');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('RuntimeUi spawns a debug relaunch only when autoRelaunchDebug is on, then throttles to 2 per window', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'agy-ps-relaunch-'));
  const base = 1_800_000_000_000;
  const failingDiscover = async () => { throw new DebugPortError('missing-debug-port', 'DevToolsActivePort is absent'); };
  const build = ({ dataDir, settingsFile, autoRelaunch, nowFn }) => {
    const spawns = [];
    const ui = new RuntimeUi({
      snapshot: async () => ({ projects: [], conversations: [] }),
      preferences: { get: async () => ({}) },
      source: '',
      profile: dataDir,
      dataDir,
      settingsFile,
      manageScript: '/tmp/agy-ps-manage.py',
      autoRelaunch,
      discover: failingDiscover,
      spawnImpl: (bin, args, options) => { spawns.push({ bin, args, options }); return { on() {}, unref() {} }; },
      nowFn,
    });
    return { ui, spawns };
  };

  try {
    // the throttle is not what keeps the host alive: an unthrottled decision needs an explicit opt-in
    assert.deepEqual(relaunchDue({ guard: null, now: base }), { due: true, reason: null, retryInMs: 0 });

    const off = mkdtempSync(join(dir, 'off-'));
    writeFileSync(join(off, 'settings.json'), JSON.stringify({ theme: 'dark' }));
    const disabled = build({
      dataDir: off,
      settingsFile: join(off, 'settings.json'),
      autoRelaunch: null,
      nowFn: () => base,
    });
    await disabled.ui.tick();
    await disabled.ui.tick();
    assert.deepEqual(disabled.spawns, []);
    assert.equal(disabled.ui.health.relaunch, 'disabled');
    assert.equal(existsSync(join(off, 'debug-relaunch-guard.json')), false);
    assert.equal(JSON.parse(readFileSync(join(off, 'integration-state.json'), 'utf8')).relaunch, 'disabled');

    // explicit opt-in by constructor flag, then by the persisted settings.json key
    for (const [label, setup] of [
      ['flag', { autoRelaunch: true, writeSettings: false }],
      ['settings', { autoRelaunch: null, writeSettings: true }],
    ]) {
      const on = mkdtempSync(join(dir, `on-${label}-`));
      const settingsFile = join(on, 'settings.json');
      if (setup.writeSettings) writeFileSync(settingsFile, JSON.stringify({ autoRelaunchDebug: true }));
      let now = base;
      const harness = build({ dataDir: on, settingsFile, autoRelaunch: setup.autoRelaunch, nowFn: () => now });
      await harness.ui.tick();
      assert.equal(harness.spawns.length, 1, `${label}: exactly one spawn on the first failure`);
      assert.equal(harness.spawns[0].bin, process.env.AGY_SIDEBAR_PYTHON || 'python3');
      assert.deepEqual(harness.spawns[0].args, ['/tmp/agy-ps-manage.py', 'launch', '--relaunch']);
      assert.equal(harness.spawns[0].options.detached, true);
      assert.equal(harness.ui.health.relaunch, 'scheduled');
      const guard = JSON.parse(readFileSync(join(on, 'debug-relaunch-guard.json'), 'utf8'));
      assert.deepEqual(guard.history, [base]);
      assert.equal(guard.reason, 'missing-debug-port');

      await harness.ui.tick();
      assert.equal(harness.ui.health.relaunch, 'cooldown');
      assert.equal(harness.spawns.length, 1);

      now = base + 61_000;
      await harness.ui.tick();
      assert.equal(harness.spawns.length, 2);
      assert.deepEqual(JSON.parse(readFileSync(join(on, 'debug-relaunch-guard.json'), 'utf8')).history, [base, base + 61_000]);

      now = base + 121_001;
      await harness.ui.tick();
      assert.equal(harness.ui.health.relaunch, 'attempt-limit');
      assert.deepEqual(JSON.parse(readFileSync(join(on, 'debug-relaunch-guard.json'), 'utf8')).history, [base, base + 61_000]);
      assert.equal(harness.spawns.length, 2);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('RuntimeUi reports a failed relaunch as spawn-failed with the cause kept in detail', async () => {
  const base = 1_800_000_000_000;
  const root = mkdtempSync(join(tmpdir(), 'agy-ps-spawn-failed-'));
  const build = (dataDir, spawnImpl) => {
    const reports = [];
    const ui = new RuntimeUi({
      snapshot: async () => ({ projects: [], conversations: [] }),
      preferences: { get: async () => ({}) },
      source: '',
      profile: dataDir,
      dataDir,
      settingsFile: join(dataDir, 'settings.json'),
      manageScript: '/tmp/agy-ps-manage.py',
      autoRelaunch: true,
      discover: async () => { throw new DebugPortError('missing-debug-port', 'DevToolsActivePort is absent'); },
      spawnImpl,
      nowFn: () => base,
      onMissingDebugPort: payload => { reports.push(payload); },
    });
    return { ui, reports };
  };

  try {
    // the spawn itself throws: maybeRelaunchHost returns the machine-readable token plus the cause
    const spawnDir = mkdtempSync(join(root, 'spawn-'));
    const eager = build(spawnDir, () => { throw new Error('spawn-eager-boom'); });
    await eager.ui.tick();
    assert.equal(eager.reports.length, 1);
    assert.equal(eager.reports[0].reason, 'missing-debug-port');
    assert.equal(eager.reports[0].relaunch.scheduled, false);
    assert.equal(eager.reports[0].relaunch.reason, 'spawn-failed');
    assert.equal(eager.reports[0].relaunch.detail, 'spawn-eager-boom');
    assert.equal(eager.ui.health.relaunch, 'spawn-failed');
    assert.equal(existsSync(join(spawnDir, 'debug-relaunch-guard.json')), false, 'a failed spawn must not spend the cooldown budget');

    // maybeRelaunchHost itself blows up: tick() must not smear the message into the reason token
    const throwDir = mkdtempSync(join(root, 'throw-'));
    const inside = build(throwDir, () => { throw new Error('unused'); });
    inside.ui.maybeRelaunchHost = async () => { throw new Error('relaunch-inside-boom'); };
    await inside.ui.tick();
    assert.equal(inside.reports.length, 1);
    assert.equal(inside.reports[0].relaunch.scheduled, false);
    assert.equal(inside.reports[0].relaunch.reason, 'spawn-failed');
    assert.equal(inside.reports[0].relaunch.detail, 'relaunch-inside-boom');
    assert.equal(inside.ui.health.relaunch, 'spawn-failed');
    assert.equal(existsSync(join(throwDir, 'debug-relaunch-guard.json')), false);
    assert.equal(JSON.parse(readFileSync(join(throwDir, 'integration-state.json'), 'utf8')).relaunch, 'spawn-failed');

    // both relaunch failure paths now answer with the same shape
    assert.deepEqual(
      { scheduled: inside.reports[0].relaunch.scheduled, reason: inside.reports[0].relaunch.reason },
      { scheduled: eager.reports[0].relaunch.scheduled, reason: eager.reports[0].relaunch.reason });

    // a non-Error throw still reports a readable cause instead of crashing the tick
    const nullishDir = mkdtempSync(join(root, 'nullish-'));
    const nullish = build(nullishDir, () => { throw new Error('unused'); });
    nullish.ui.maybeRelaunchHost = async () => { throw 'relaunch-threw-a-string'; };
    await nullish.ui.tick();
    assert.equal(nullish.reports[0].relaunch.reason, 'spawn-failed');
    assert.equal(nullish.reports[0].relaunch.detail, 'relaunch-threw-a-string');
    assert.equal(nullish.ui.health.relaunch, 'spawn-failed');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
