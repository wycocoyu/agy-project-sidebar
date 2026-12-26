import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMermaidEngine, repairFlowchartLabels, sanitizeMermaidSource } from '../compat/mermaid-engine.mjs';
import { PreferencesStore } from '../compat/preferences.mjs';
import { RuntimeUi, makeRendererSource } from '../compat/runtime-ui.mjs';

const CODEX_9_NODES = `flowchart TD
    A["本地 SQLite Store"] --> B["初始文件系统 V1"]
    B --> C["Codex 工作区"]
    B --> D["AGY 工作区"]
    B --> E["Pi 工作区"]
    C --> F["快照 A"]
    D --> G["快照 B"]
    E --> H["快照 C"]
    F --> I["选择、合并或回退"]
    G --> I
    H --> I`;

const CODEX_11_NODES = `flowchart TB
    A["个人工作区总控 Agent"]
    A --> B["Harness 项目"]
    A --> C["memex 知识项目"]
    A --> D["开源研究项目"]
    B <-->|"按需问答"| C
    C <-->|"按需问答"| D
    B --> E["项目独立记忆"]
    C --> F["项目独立记忆"]
    D --> G["项目独立记忆"]
    E --> H["个人云端文件存储"]
    F --> H
    G --> H
    I["HT 工作区总控 Agent"] --> J["公司内部项目群"]
    J --> K["公司独立存储与记忆"]`;

test('sanitizeMermaidSource strips click directives and blocks securityLevel overrides', () => {
  const safe = sanitizeMermaidSource('flowchart TD\nA --> B\nclick A "https://evil.example"');
  assert.equal(safe, 'flowchart TD\nA --> B');

  const blocked = sanitizeMermaidSource('%%{init: {"securityLevel": "loose"}}%%\nflowchart TD\nA --> B');
  assert.equal(blocked, null);

  assert.equal(sanitizeMermaidSource('   '), null);
  assert.equal(sanitizeMermaidSource('a'.repeat(70000)), null);
});

test('repairFlowchartLabels quotes unquoted node labels containing parentheses or pipes', () => {
  const repaired = repairFlowchartLabels('flowchart LR\n  A[Agent (AGY)] --> B[Store | SQLite]');
  assert.equal(repaired, 'flowchart LR\n  A["Agent (AGY)"] --> B["Store | SQLite"]');
});

test('createMermaidEngine renders Codex 9-node and 11-node samples with ELK, pills, open chevrons, and LRU cache', async () => {
  const engine = createMermaidEngine({ maxCache: 4 });

  const r9 = await engine.render(CODEX_9_NODES);
  assert.equal(r9.ok, true);
  assert.equal(r9.cached, false);
  assert.match(r9.svg, /rx="16" ry="16"/);
  assert.match(r9.svg, /class="marker agy-chevron"/);
  assert.doesNotMatch(r9.svg, /<path class="marker" d="M[^"]+Z"/);
  assert.match(r9.svg, /本地 SQLite Store/);

  const r9Cached = await engine.render(CODEX_9_NODES);
  assert.equal(r9Cached.ok, true);
  assert.equal(r9Cached.cached, true);
  assert.equal(r9Cached.svg, r9.svg);

  const r11 = await engine.render(CODEX_11_NODES);
  assert.equal(r11.ok, true);
  assert.match(r11.svg, /rx="16" ry="16"/);
  assert.match(r11.svg, /rx="13" ry="13"/);
  assert.match(r11.svg, /按需问答/);
  assert.match(r11.svg, /class="marker agy-chevron"/);

  const repaired = await engine.render('flowchart LR\n  A[Agent (AGY)] --> B[Store (SQLite)]');
  assert.equal(repaired.ok, true);
  assert.match(repaired.svg, /Agent \(AGY\)/);

  const seq = await engine.render('sequenceDiagram\n  U->>A: hello\n  A-->>U: world');
  assert.equal(seq.ok, true);
  assert.equal(seq.diagramType, 'sequence');

  const wideChain = await engine.render(`flowchart LR
    A["AGY 模型输出 Mermaid"] --> B["聊天区 DOM 监听"]
    B -->|"按需桥接"| C["Node Sidecar 编译"]
    C --> D["Mermaid 13 + ELK 布局"]
    D -->|"SVG 精修与缓存"| E["圆角卡片 + 胶囊标签"]
    E --> F["聊天区渲染与 PNG 导出"]`);
  assert.equal(wideChain.ok, true);
  const wideVb = wideChain.svg.match(/viewBox="[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)"/);
  assert.ok(wideVb && Number(wideVb[2]) > Number(wideVb[1]), 'overly wide LR chain auto-reflows to vertical TD');

  const shortLr = await engine.render('flowchart LR\n  A["输入"] --> B["输出"]');
  assert.equal(shortLr.ok, true);
  const shortVb = shortLr.svg.match(/viewBox="[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)"/);
  assert.ok(shortVb && Number(shortVb[1]) > Number(shortVb[2]), 'compact 2-node LR stays horizontal');
});

test('makeRendererSource wires createMermaidRenderer and RuntimeUi routes renderMermaid requests', async () => {
  const i18nSource = readFileSync(new URL('../compat/i18n.cjs', import.meta.url), 'utf8');
  const widgetSource = readFileSync(new URL('../compat/sidebar-widget.cjs', import.meta.url), 'utf8');
  const bundle = makeRendererSource(i18nSource, widgetSource, 'owner-1', 1);
  assert.match(bundle, /renderMermaid:\s*input\s*=>\s*call\('renderMermaid',\s*input\)/);
  assert.match(bundle, /createMermaidRenderer/);

  const dir = mkdtempSync(join(tmpdir(), 'agy-mm-pref-'));
  try {
    const store = new PreferencesStore(join(dir, 'preferences.json'));
    const updated = await store.set({ mermaidRenderEnabled: false });
    assert.equal(updated.mermaidRenderEnabled, false);
    assert.equal((await store.get()).mermaidRenderEnabled, false);

    const engine = createMermaidEngine();
    const evaluated = [];
    const ui = new RuntimeUi({
      snapshot: async () => ({ projects: [], conversations: [], stats: {} }),
      preferences: store,
      source: bundle,
      dataDir: dir,
      renderMermaid: input => engine.render(input?.source),
    });
    const fakeConn = {
      origin: 'http://127.0.0.1:1234',
      generation: 1,
      contexts: new Set([7]),
      contextCandidates: new Map(),
      inflight: 0,
      closed: false,
      async command(method, params) {
        evaluated.push({ method, params });
        return {};
      },
    };
    await ui.event(fakeConn, {
      method: 'Runtime.bindingCalled',
      params: {
        name: ui.binding,
        executionContextId: 7,
        payload: JSON.stringify({ id: 42, type: 'renderMermaid', input: { source: 'flowchart TD\nA["起点"] --> B["终点"]' } }),
      },
    });
    assert.equal(evaluated.length, 1);
    assert.equal(evaluated[0].method, 'Runtime.evaluate');
    assert.match(evaluated[0].params.expression, /resolve\(42,/);
    assert.match(evaluated[0].params.expression, /agy-mm-svg/);
    assert.match(evaluated[0].params.expression, /agy-chevron/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
