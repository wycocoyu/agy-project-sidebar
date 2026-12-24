import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SidebarCollector,
  buildSidebarSnapshot,
  filterRealProjects,
  readProjectsFromDisk,
} from '../sidecars/panel/collector.mjs';

const projectFile = (id, name, folder) => ({
  id,
  name,
  projectResources: { resources: [{ gitFolder: { folderUri: `file://${folder}` } }] },
});

const rows = [
  {
    conversation_id: 'c-alpha', title: '1225 | 功能 | PR 886 alpha 侧', group_id: '',
    project_id: 'proj-a', workspace_uris: JSON.stringify([`file://${'/sandbox/alpha'}`]),
    last_modified_time: '2026-12-25 01:00:00+00:00',
  },
  {
    conversation_id: 'c-beta', title: '1225 | 功能 | PR 886 beta 侧', group_id: '',
    project_id: 'proj-b', workspace_uris: JSON.stringify([`file://${'/sandbox/beta'}`]),
    last_modified_time: '2026-12-25 00:30:00+00:00',
  },
];

const keysOf = snapshot => snapshot.conversations.map(c => c.reqKey).sort();

test('disk project table is the source when the LS probe yields nothing, and the cache holds', async () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-fb-'));
  const home = join(sandbox, 'home');
  const projectsDir = join(home, '.gemini', 'config', 'projects');
  const originalHome = process.env.HOME;
  try {
    mkdirSync(projectsDir, { recursive: true });
    writeFileSync(join(projectsDir, 'a.json'), JSON.stringify(projectFile('proj-a', 'alpha', '/sandbox/alpha')));
    writeFileSync(join(projectsDir, 'b.json'), JSON.stringify(projectFile('proj-b', 'beta', '/sandbox/beta')));
    writeFileSync(join(projectsDir, 'broken.json'), '{ this is not json');
    process.env.HOME = home;

    const disk = readProjectsFromDisk();
    assert.deepEqual(disk.map(p => p.id).sort(), ['proj-a', 'proj-b'], 'unreadable files must be skipped, not fatal');

    const lsShaped = [
      projectFile('proj-a', 'alpha', '/sandbox/alpha'),
      projectFile('proj-b', 'beta', '/sandbox/beta'),
    ];
    assert.deepEqual(
      filterRealProjects(disk).map(p => p.id).sort(),
      filterRealProjects(lsShaped).map(p => p.id).sort(),
      'both project sources must resolve to the same project table',
    );
    assert.deepEqual(keysOf(buildSidebarSnapshot({ rawProjects: disk, rows })), keysOf(buildSidebarSnapshot({ rawProjects: lsShaped, rows })));
    assert.equal(new Set(keysOf(buildSidebarSnapshot({ rawProjects: disk, rows }))).size, 2, 'two repositories carrying PR 886 must not merge into one topic');

    const collector = new SidebarCollector({
      conversationsDb: join(sandbox, 'missing.db'),
      preferences: join(sandbox, 'preferences.json'),
      pluginConfig: join(sandbox, 'plugin-config.json'),
    });
    let probes = 0;
    collector.ensureEndpoint = async () => {
      probes += 1;
      return null;
    };

    const first = await collector.fetchProjectsCached();
    const second = await collector.fetchProjectsCached();
    const third = await collector.fetchProjectsCached();
    assert.equal(probes, 1, `an empty LS result must be remembered, not re-probed: ${probes} probes`);
    assert.deepEqual(first.rawProjects.map(p => p.id).sort(), ['proj-a', 'proj-b']);
    assert.equal(second.rawProjects.length, first.rawProjects.length);
    assert.equal(third.rawProjects.length, first.rawProjects.length);

    rmSync(projectsDir, { recursive: true, force: true });
    collector.projectsCache = { fetchedAt: 0, rawProjects: [], sidecarProjectIds: new Set() };
    const beforeEmpty = probes;
    const emptyFirst = await collector.fetchProjectsCached();
    const emptySecond = await collector.fetchProjectsCached();
    assert.equal(probes - beforeEmpty, 1, 'an empty disk table must also be cached instead of re-probed');
    assert.deepEqual(emptyFirst.rawProjects, []);
    assert.deepEqual(emptySecond.rawProjects, []);
  } finally {
    process.env.HOME = originalHome;
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('without any project table the grouping collapses, which is why the fallback exists', () => {
  const collapsed = keysOf(buildSidebarSnapshot({ rawProjects: [], rows }));
  assert.equal(collapsed.length, 2);
  assert.equal(new Set(collapsed).size, 1, 'a missing project table must collapse both repositories into one unassigned topic');
  assert.equal(collapsed[0].startsWith('__unassigned__::'), true);

  const restored = keysOf(buildSidebarSnapshot({
    rawProjects: [
      projectFile('proj-a', 'alpha', '/sandbox/alpha'),
      projectFile('proj-b', 'beta', '/sandbox/beta'),
    ],
    rows,
  }));
  assert.notDeepEqual(restored, collapsed, 'restoring the project table must separate the two topics again');
});

// Anchor keys must only ever come from the reqKeys of the same render, in either attribution state:
// with the disk-backed project table, and with no table at all. Stale entries survive by design and
// are excluded from the check, so this is a producer-side guard rather than a snapshot comparison.
test('group idle anchors are derived from the same render and add no invented keys', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const { buildReqClusters, reconcileGroupIdleAtMs } = require('../compat/sidebar-widget.cjs')({ __unitTestOnly: true });
  const nowMs = 1_800_000_000_000;

  for (const rawProjects of [[], [
    projectFile('proj-a', 'alpha', '/sandbox/alpha'),
    projectFile('proj-b', 'beta', '/sandbox/beta'),
  ]]) {
    const snapshot = buildSidebarSnapshot({ rawProjects, rows });
    const reqKeys = new Set(snapshot.conversations.map(c => c.reqKey));
    const { clusters } = buildReqClusters(snapshot.conversations, 'last_updated');
    const groups = clusters.map(c => ({ topicKey: c.reqKey, allIdle: c.highestStatus === 'idle' }));
    const prev = { 'topic:never-rendered': nowMs - 90_000_000 };
    const anchors = reconcileGroupIdleAtMs(groups, prev, nowMs);

    const fresh = Object.keys(anchors).filter(key => !(key in prev));
    assert.equal(fresh.every(key => reqKeys.has(key)), true, `invented anchor key: ${JSON.stringify({ fresh, reqKeys: [...reqKeys] })}`);
    assert.equal(fresh.every(key => anchors[key] === nowMs), true, 'a new anchor must stamp the passed-in time');
    assert.equal(anchors['topic:never-rendered'], prev['topic:never-rendered'], 'a stale anchor survives untouched');
  }
});
