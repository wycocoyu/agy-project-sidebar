#!/usr/bin/env node
// Generate crisp light-theme README PNG diagrams for agy-project-sidebar.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");
const outDir = resolve(repo, "docs/assets");

// Crisp light-github / Antigravity light palette for GitHub README readability
const c = {
  chrome: "#f6f8fa",
  bg: "#ffffff",
  surface: "#eef1f4",
  hover: "#eaeef2",
  border: "#d8dee4",
  borderSoft: "#e6ebf0",
  fg: "#1f2328",
  muted: "#57606a",
  dim: "#6e7781",
  blue: "#2563eb",
  blueBg: "#eff6ff",
  blueBorder: "#bfdbfe",
  green: "#1a7f37",
  greenBg: "#dafbe1",
  greenBorder: "#aceebb",
  amber: "#9a6700",
  amberBg: "#fff8c5",
  amberBorder: "#efd87a",
  purple: "#6e40c9",
  purpleBg: "#f2edff",
  purpleBorder: "#d8c7ff",
  red: "#cf222e",
};

const baseCss = `
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: transparent;
  color: ${c.fg};
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "SF Pro Text", "Helvetica Neue", sans-serif;
  -webkit-font-smoothing: antialiased;
}
.mono { font-family: "JetBrains Mono", "SF Mono", Menlo, monospace; }
.pill {
  display: inline-flex; align-items: center; gap: 4px;
  font-size: 10.5px; font-weight: 500; line-height: 1.25;
  padding: 2px 7px; border-radius: 999px;
  border: 1px solid ${c.border}; background: ${c.surface}; color: ${c.muted};
  white-space: nowrap;
}
.pill-blue { background: ${c.blueBg}; border-color: ${c.blueBorder}; color: ${c.blue}; }
.pill-green { background: ${c.greenBg}; border-color: ${c.greenBorder}; color: ${c.green}; }
.pill-amber { background: ${c.amberBg}; border-color: ${c.amberBorder}; color: ${c.amber}; }
.pill-purple { background: ${c.purpleBg}; border-color: ${c.purpleBorder}; color: ${c.purple}; }
.dot { width: 7px; height: 7px; border-radius: 99px; display: inline-block; flex: none; }
.dot-run { background: ${c.blue}; box-shadow: 0 0 0 2.5px rgba(37,99,235,0.18); }
.dot-block { background: ${c.amber}; }
.dot-idle { border: 1.5px solid ${c.dim}; background: transparent; }
.dot-unread { width: 6px; height: 6px; border-radius: 99px; background: ${c.blue}; display: inline-block; flex: none; }
.card {
  background: ${c.bg};
  border: 1px solid ${c.border};
  border-radius: 12px;
}
.shadow-pop {
  box-shadow: 0 12px 28px rgba(31, 35, 40, 0.12), 0 2px 6px rgba(31, 35, 40, 0.06);
}
.menu-item {
  height: 29px; padding: 0 10px; border-radius: 6px;
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  font-size: 12.5px; color: ${c.fg};
}
.menu-item.hover { background: ${c.hover}; }
.menu-item.injected { background: ${c.blueBg}; color: ${c.blue}; font-weight: 500; }
.menu-sep { height: 1px; background: ${c.borderSoft}; margin: 4px 6px; }
`;

function wrapDoc(width, height, bodyHtml) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${baseCss}</style></head>
<body style="width:${width}px;height:${height}px;overflow:hidden;">${bodyHtml}</body></html>`;
}

// 1. Hero overview: Native sidebar in-place enhancement + Display Options -> Group By multi-select
function heroHtml() {
  return wrapDoc(1180, 700, `
  <div style="width:1180px;height:700px;border-radius:14px;overflow:hidden;border:1px solid ${c.border};background:${c.chrome};display:flex;">
    <!-- Native Antigravity Sidebar (enhanced in-place, 326px) -->
    <div style="width:326px;height:100%;background:${c.chrome};border-right:1px solid ${c.border};display:flex;flex-direction:column;">
      <!-- Window traffic lights -->
      <div style="height:36px;padding:0 12px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid ${c.borderSoft};">
        <div style="display:flex;gap:7px;">
          <span style="width:11px;height:11px;border-radius:99px;background:#ff5f57;display:inline-block;"></span>
          <span style="width:11px;height:11px;border-radius:99px;background:#febc2e;display:inline-block;"></span>
          <span style="width:11px;height:11px;border-radius:99px;background:#28c840;display:inline-block;"></span>
        </div>
        <span style="font-size:11px;color:${c.dim};font-weight:500;">Antigravity Desktop 2.43.1</span>
      </div>

      <!-- Native Conversations header + 2 injected native-style buttons -->
      <div style="height:40px;padding:0 10px 0 12px;display:flex;align-items:center;gap:6px;border-bottom:1px solid ${c.borderSoft};background:${c.bg};">
        <span style="font-size:13px;font-weight:600;color:${c.fg};">Conversations</span>
        <span style="flex:1;"></span>
        <span style="height:24px;padding:0 8px;border-radius:6px;background:${c.blueBg};border:1px solid ${c.blueBorder};color:${c.blue};font-size:11px;font-weight:600;display:inline-flex;align-items:center;gap:4px;">话题</span>
        <span style="height:24px;padding:0 7px;border-radius:6px;background:${c.surface};color:${c.muted};font-size:11px;font-weight:500;display:inline-flex;align-items:center;">定位</span>
        <span style="width:24px;height:24px;border-radius:6px;background:${c.hover};color:${c.fg};font-size:12px;display:inline-flex;align-items:center;justify-content:center;border:1px solid ${c.border};">⚙</span>
      </div>

      <!-- Sidebar body -->
      <div style="flex:1;padding:10px 10px 12px;display:flex;flex-direction:column;gap:10px;overflow:hidden;">
        <!-- Native Pinned Conversations (kept live) -->
        <div>
          <div style="padding:0 6px 4px;display:flex;align-items:center;justify-content:space-between;font-size:10.5px;font-weight:600;color:${c.dim};text-transform:uppercase;letter-spacing:0.3px;">
            <span>Pinned Conversations</span>
            <span style="font-weight:400;text-transform:none;">原生保留</span>
          </div>
          <div style="height:30px;padding:0 8px;border-radius:7px;background:${c.bg};border:1px solid ${c.borderSoft};display:flex;align-items:center;gap:7px;font-size:12px;">
            <span style="font-size:11px;">📌</span>
            <span style="flex:1;color:${c.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">日常架构备忘与排障清单</span>
            <span style="font-size:10.5px;color:${c.dim};">1h</span>
          </div>
        </div>

        <!-- Pinned Topics -->
        <div>
          <div style="padding:0 6px 4px;display:flex;align-items:center;justify-content:space-between;font-size:10.5px;font-weight:600;color:${c.dim};">
            <span>置顶话题</span>
            <span>1</span>
          </div>
          <div style="border-radius:9px;background:${c.bg};border:1px solid ${c.border};padding:7px 8px;">
            <div style="display:flex;align-items:center;gap:6px;margin-bottom:5px;">
              <span style="font-size:11px;color:${c.dim};">▾</span>
              <span style="font-size:12px;font-weight:600;color:${c.fg};flex:1;">MUL-797 侧栏多选架构</span>
              <span class="pill pill-purple">置顶</span>
              <span style="font-size:10.5px;color:${c.dim};">2 条</span>
            </div>
            <div style="padding-left:14px;display:flex;flex-direction:column;gap:3px;">
              <div style="height:24px;padding:0 6px;border-radius:5px;display:flex;align-items:center;gap:6px;font-size:11.5px;color:${c.muted};">
                <span class="dot dot-idle"></span>
                <span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">双命名锚点兼容与单测</span>
                <span style="font-size:10px;color:${c.dim};">18m</span>
              </div>
            </div>
          </div>
        </div>

        <!-- In Progress (Status + Topics, group-level sticky) -->
        <div>
          <div style="padding:0 6px 4px;display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:600;color:${c.blue};">
            <span>In Progress</span>
            <span class="pill pill-blue">状态 + 话题 · 组级粘性</span>
          </div>
          <!-- Topic Group 1 -->
          <div style="border-radius:9px;background:${c.bg};border:1px solid ${c.blueBorder};box-shadow:0 1px 3px rgba(37,99,235,0.06);padding:8px;margin-bottom:7px;">
            <div style="display:flex;align-items:center;gap:5px;margin-bottom:6px;">
              <span style="font-size:11px;color:${c.dim};">▾</span>
              <span style="font-size:12.5px;font-weight:600;color:${c.fg};flex:1;">登录流程重构</span>
              <span style="font-size:10.5px;color:${c.blue};font-weight:600;">1 条运行中</span>
              <span style="font-size:10.5px;color:${c.dim};">···</span>
            </div>
            <div style="border-left:1.5px solid ${c.blueBorder};padding-left:8px;display:flex;flex-direction:column;gap:4px;">
              <!-- Pinned-in-topic row -->
              <div style="height:26px;padding:0 6px;border-radius:6px;background:${c.blueBg};display:flex;align-items:center;gap:6px;font-size:11.5px;">
                <span style="font-size:10px;">📌</span>
                <span style="flex:1;font-weight:600;color:${c.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">OAuth 回调时序定稿</span>
                <span class="dot dot-run"></span>
              </div>
              <!-- Running row -->
              <div style="height:26px;padding:0 6px;border-radius:6px;display:flex;align-items:center;gap:6px;font-size:11.5px;">
                <span class="dot-unread"></span>
                <span style="flex:1;color:${c.fg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Token 刷新并发锁单测</span>
                <span style="font-size:10px;color:${c.dim};">2m</span>
              </div>
              <!-- Held done row -->
              <div style="height:26px;padding:0 6px;border-radius:6px;background:${c.chrome};display:flex;align-items:center;gap:6px;font-size:11.5px;color:${c.muted};">
                <span class="dot dot-idle"></span>
                <span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">旧 Session 清理脚本</span>
                <span class="pill">已完成 · 留组</span>
              </div>
            </div>
          </div>

          <!-- Topic Group 2 (collapsed with held count) -->
          <div style="border-radius:9px;background:${c.bg};border:1px solid ${c.border};padding:7px 8px;">
            <div style="display:flex;align-items:center;gap:5px;">
              <span style="font-size:11px;color:${c.dim};">▸</span>
              <span style="font-size:12px;font-weight:600;color:${c.fg};flex:1;">PR #28 侧栏交互</span>
              <span class="pill pill-amber">1 条待处理</span>
              <span style="font-size:10px;color:${c.dim};">整组保持 2 条</span>
            </div>
          </div>
        </div>

        <!-- Idle section -->
        <div>
          <div style="padding:0 6px 4px;display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:600;color:${c.dim};">
            <span>Idle</span>
            <span>整组空闲后原子迁入</span>
          </div>
          <div style="border-radius:9px;background:${c.bg};border:1px solid ${c.borderSoft};padding:7px 8px;display:flex;flex-direction:column;gap:5px;">
            <div style="display:flex;align-items:center;gap:5px;">
              <span style="font-size:11px;color:${c.dim};">▾</span>
              <span style="font-size:12px;font-weight:600;color:${c.muted};flex:1;">Q137 知识库同步</span>
              <span style="font-size:10.5px;color:${c.dim};">4 条</span>
            </div>
            <div style="padding-left:14px;display:flex;align-items:center;justify-content:space-between;font-size:11px;color:${c.muted};">
              <span>增量索引字段校验</span>
              <span style="color:${c.blue};font-weight:500;">另 3 条 ▸</span>
            </div>
            <div style="height:1px;background:${c.borderSoft};margin:1px 0;"></div>
            <div style="display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:${c.dim};padding:0 2px;">
              <span>独立会话（无话题）</span>
              <span>3 条</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Right Workspace Canvas: Floating Official Display Options -> Group By Popover + Key Highlights -->
    <div style="flex:1;background:${c.bg};padding:26px 28px;display:flex;flex-direction:column;justify-content:space-between;">
      <!-- Top Title Banner -->
      <div>
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px;">
          <span class="pill pill-blue">AGY Project Sidebar</span>
          <span class="pill pill-green">0 安装包改动</span>
          <span class="pill">Sidecar + Loopback CDP</span>
        </div>
        <div style="font-size:24px;font-weight:700;color:${c.fg};letter-spacing:-0.3px;margin-bottom:6px;">
          不另起侧栏，就地扩展官方 Group By 与右键菜单
        </div>
        <div style="font-size:13.5px;color:${c.muted};line-height:1.55;">
          在 Antigravity 原生会话列表上原位叠加「多选组合分组」「话题单段聚合」「组级粘性状态」与「收件箱工作流」，升级与重启后永久保留。
        </div>
      </div>

      <!-- Middle: Official Display Options + Group By Multi-Select Submenu -->
      <div style="display:flex;gap:16px;align-items:flex-start;margin:16px 0;">
        <!-- Display Options main popover -->
        <div class="card shadow-pop" style="width:246px;padding:6px;">
          <div style="padding:4px 10px 6px;font-size:11px;font-weight:600;color:${c.dim};">Display Options（原生菜单）</div>
          <div class="menu-item hover">
            <span style="font-weight:600;">Group By</span>
            <span style="font-size:11px;color:${c.blue};font-weight:600;">状态 + 话题 ▸</span>
          </div>
          <div class="menu-item">
            <span>Sort By</span>
            <span style="font-size:11px;color:${c.dim};">Last Updated ▸</span>
          </div>
          <div class="menu-item">
            <span>Filters</span>
            <span style="font-size:11px;color:${c.dim};">▸</span>
          </div>
          <div class="menu-item">
            <span>Archived Only</span>
            <span style="width:26px;height:15px;border-radius:99px;background:${c.border};display:inline-flex;align-items:center;padding:0 2px;"><span style="width:11px;height:11px;border-radius:99px;background:#fff;"></span></span>
          </div>
          <div class="menu-sep"></div>
          <div style="padding:3px 10px;font-size:10.5px;font-weight:600;color:${c.blue};">插件增强项</div>
          <div class="menu-item injected">
            <span>收件箱工作流</span>
            <span>✓</span>
          </div>
          <div class="menu-item">
            <span>自动退场时限</span>
            <span style="font-size:11px;color:${c.dim};">24h ▸</span>
          </div>
          <div class="menu-item">
            <span>单行紧凑模式</span>
            <span style="font-size:11px;color:${c.dim};">关</span>
          </div>
        </div>

        <!-- Group By Submenu (Ordered Multi-Select) -->
        <div class="card shadow-pop" style="width:236px;padding:6px;border-color:${c.blueBorder};">
          <div style="padding:4px 10px 6px;display:flex;align-items:center;justify-content:space-between;">
            <span style="font-size:11px;font-weight:600;color:${c.blue};">Group By 顺序多选</span>
            <span class="mono" style="font-size:10px;color:${c.dim};">1 ✓ → 2 ✓</span>
          </div>
          <div class="menu-item">
            <span>Project</span>
            <span style="font-size:11px;color:${c.dim};">原生</span>
          </div>
          <div class="menu-item hover">
            <span style="font-weight:600;">Status</span>
            <span class="pill pill-blue" style="padding:1px 6px;font-weight:700;">1 ✓</span>
          </div>
          <div class="menu-item injected">
            <span style="font-weight:600;">话题（Topics）</span>
            <span class="pill pill-blue" style="padding:1px 6px;font-weight:700;background:${c.blue};color:#fff;border-color:${c.blue};">2 ✓</span>
          </div>
          <div class="menu-sep"></div>
          <div class="menu-item">
            <span style="color:${c.muted};">None</span>
            <span style="font-size:10.5px;color:${c.dim};">清空并交还原生</span>
          </div>
          <div style="margin-top:6px;padding:7px 9px;border-radius:7px;background:${c.chrome};font-size:11px;color:${c.muted};line-height:1.5;">
            按点击顺序叠层渲染：先选 <b>Status</b> 再选 <b>话题</b> 即启用组级粘性；点 <b>None</b> 一键还原生。
          </div>
        </div>

        <!-- Right compact metric/highlight column -->
        <div style="flex:1;display:flex;flex-direction:column;gap:10px;">
          <div style="padding:12px 14px;border-radius:10px;background:${c.chrome};border:1px solid ${c.borderSoft};">
            <div style="font-size:12px;font-weight:700;color:${c.fg};margin-bottom:4px;">单段不分裂</div>
            <div style="font-size:11.5px;color:${c.muted};line-height:1.5;">每个话题只落在一个分组段，不把同一话题拆散到 Running 与 Idle 两头。</div>
          </div>
          <div style="padding:12px 14px;border-radius:10px;background:${c.chrome};border:1px solid ${c.borderSoft};">
            <div style="font-size:12px;font-weight:700;color:${c.fg};margin-bottom:4px;">话题内置顶</div>
            <div style="font-size:11.5px;color:${c.muted};line-height:1.5;">关键会话可在话题内置顶，排在未读与空闲之上，且不被智能折叠收起。</div>
          </div>
          <div style="padding:12px 14px;border-radius:10px;background:${c.chrome};border:1px solid ${c.borderSoft};">
            <div style="font-size:12px;font-weight:700;color:${c.fg};margin-bottom:4px;">双命名锚点兼容</div>
            <div style="font-size:11.5px;color:${c.muted};line-height:1.5;">同时匹配 <span class="mono">group-by-option-*</span> 与 <span class="mono">customize-group-by-option-*</span>。</div>
          </div>
        </div>
      </div>

      <!-- Bottom Status Strip -->
      <div style="padding:10px 14px;border-radius:10px;background:${c.chrome};border:1px solid ${c.border};display:flex;align-items:center;justify-content:space-between;font-size:12px;color:${c.muted};">
        <span><b>零 npm 依赖</b>：运行于 Antigravity Helper 内置 Node v24 (<span class="mono">node:sqlite</span> + <span class="mono">WebSocket</span>)</span>
        <span style="color:${c.green};font-weight:600;">✔ 与 agy-context-dashboard 零冲突共存</span>
      </div>
    </div>
  </div>`);
}

// 2. Group-Level Sticky Status + Inbox Overlay Actions
function stickyAndInboxHtml() {
  return wrapDoc(1080, 520, `
  <div style="width:1080px;height:520px;border-radius:14px;background:${c.chrome};border:1px solid ${c.border};padding:20px;display:flex;gap:20px;">
    <!-- Left Panel: Group-Level Sticky Status State Flow -->
    <div class="card" style="flex:1.05;padding:16px 18px;display:flex;flex-direction:column;justify-content:space-between;">
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
          <span style="font-size:14px;font-weight:700;color:${c.fg};">组级粘性状态（状态 + 话题）</span>
          <span class="pill pill-blue">整组原子迁移</span>
        </div>
        <div style="font-size:12px;color:${c.muted};margin-bottom:14px;">话题成员不再逐条掉进 Idle，而是随整组统一起落。</div>

        <!-- Step 1: Running with held done -->
        <div style="border-radius:10px;border:1px solid ${c.blueBorder};background:${c.blueBg};padding:10px 12px;margin-bottom:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <span style="font-size:12px;font-weight:700;color:${c.blue};">① 组内 ≥1 条运行中 → 整组留在 In Progress</span>
            <span class="pill pill-blue">Running</span>
          </div>
          <div style="background:${c.bg};border-radius:7px;border:1px solid ${c.blueBorder};padding:6px 8px;display:flex;flex-direction:column;gap:4px;font-size:11.5px;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <span><span class="dot dot-run" style="margin-right:6px;"></span><b>会话 A</b> · 正在跑集成测试</span>
              <span style="color:${c.blue};font-weight:600;">运行中</span>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;color:${c.muted};">
              <span><span class="dot dot-idle" style="margin-right:6px;"></span>会话 B · 已跑完，留在组尾不沉底</span>
              <span class="pill">已完成 · 留组</span>
            </div>
          </div>
        </div>

        <div style="text-align:center;font-size:11.5px;color:${c.dim};margin:4px 0;">↓ 组内最后一条运行中会话也结束</div>

        <!-- Step 2: Atomic move to Idle -->
        <div style="border-radius:10px;border:1px solid ${c.border};background:${c.chrome};padding:10px 12px;margin-bottom:8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
            <span style="font-size:12px;font-weight:700;color:${c.fg};">② 全部空闲 → 整组一次性迁入 Idle</span>
            <span class="pill">24h 退场计时起点</span>
          </div>
          <div style="font-size:11.5px;color:${c.muted};">记录 <span class="mono">groupIdleAtMs</span>，收起态组头展示留组条数，不再跨区撕裂。</div>
        </div>

        <div style="text-align:center;font-size:11.5px;color:${c.dim};margin:4px 0;">↑ 新会话加入或任一成员重新运行</div>

        <!-- Step 3: Lift back -->
        <div style="border-radius:10px;border:1px solid ${c.greenBorder};background:${c.greenBg};padding:9px 12px;display:flex;align-items:center;justify-content:space-between;">
          <span style="font-size:12px;font-weight:700;color:${c.green};">③ 整组立即回升至 In Progress</span>
          <span style="font-size:11px;color:${c.green};">独立会话不启用粘性</span>
        </div>
      </div>

      <div style="font-size:11px;color:${c.dim};padding-top:8px;border-top:1px solid ${c.borderSoft};">
        注：外层为「话题」、内层为「状态」时在组内分子标题，不跨区粘性。
      </div>
    </div>

    <!-- Right Panel: Inbox Overlay on Native sidebar-inbox-mode -->
    <div class="card" style="flex:0.95;padding:16px 18px;display:flex;flex-direction:column;justify-content:space-between;">
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
          <span style="font-size:14px;font-weight:700;color:${c.fg};">叠加在原生之上的 Inbox 动作</span>
          <span class="pill pill-green">不重造收件箱</span>
        </div>
        <div style="font-size:12px;color:${c.muted};margin-bottom:14px;">复用原生 <span class="mono">sidebar-inbox-mode</span> 与拖拽排序，补齐高频整理动作。</div>

        <!-- Simulated Inbox Card -->
        <div style="border-radius:10px;border:1px solid ${c.border};background:${c.chrome};padding:10px;">
          <!-- Inbox header -->
          <div style="display:flex;align-items:center;justify-content:space-between;padding:0 4px 8px;border-bottom:1px solid ${c.borderSoft};margin-bottom:8px;">
            <span style="font-size:12.5px;font-weight:700;color:${c.fg};">收件箱 <span style="font-weight:400;color:${c.dim};">· 仅计待处理会话</span></span>
            <span style="height:22px;padding:0 8px;border-radius:6px;background:${c.bg};border:1px solid ${c.border};font-size:11px;font-weight:600;color:${c.fg};display:inline-flex;align-items:center;">✓ 一键全部完成</span>
          </div>

          <!-- Topic inside inbox -->
          <div style="border-radius:8px;background:${c.bg};border:1px solid ${c.border};padding:8px;display:flex;flex-direction:column;gap:6px;">
            <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;">
              <span style="font-weight:600;">▾ 发布前验收清单</span>
              <span class="pill pill-blue">2 条待处理</span>
            </div>
            <!-- Row 1: Follow-up pinned -->
            <div style="padding:6px 8px;border-radius:6px;background:${c.amberBg};border:1px solid ${c.amberBorder};display:flex;align-items:center;gap:6px;font-size:11.5px;">
              <span>📌</span>
              <span style="flex:1;font-weight:600;color:${c.fg};">线上回滚脚本复核</span>
              <span class="pill pill-amber" style="background:#fff;">待续保留 · 豁免清空</span>
            </div>
            <!-- Row 2: Settleable -->
            <div style="padding:6px 8px;border-radius:6px;background:${c.hover};display:flex;align-items:center;gap:6px;font-size:11.5px;">
              <span class="dot-unread"></span>
              <span style="flex:1;color:${c.fg};">变更日志与版本号核对</span>
              <span style="padding:2px 7px;border-radius:5px;background:${c.green};color:#fff;font-size:10.5px;font-weight:600;">✓ 已完成</span>
            </div>
            <div style="font-size:11px;color:${c.blue};padding:0 4px;">▸ 展开其余 3 条（精简模式仅留最新 1 条）</div>
          </div>
        </div>

        <!-- Floating Undo Toast -->
        <div style="margin-top:12px;padding:8px 12px;border-radius:10px;background:${c.bg};border:1px solid ${c.border};box-shadow:0 6px 16px rgba(31,35,40,0.08);display:flex;align-items:center;justify-content:space-between;font-size:12px;">
          <span>已清空收件箱 3 条会话至 Idle（保留 📌 待续）</span>
          <span style="padding:3px 9px;border-radius:6px;background:${c.blueBg};color:${c.blue};font-weight:600;font-size:11.5px;">撤销</span>
        </div>
      </div>

      <div style="display:flex;gap:8px;padding-top:8px;border-top:1px solid ${c.borderSoft};font-size:11px;color:${c.muted};">
        <span class="pill">Follow-up 钉住</span>
        <span class="pill">Settle all + 撤销</span>
        <span class="pill">24h / 7 天自动退场</span>
      </div>
    </div>
  </div>`);
}

// 3. Right-Click Context Menu Topic Actions + Inline Naming + Topic Header Menu
function contextMenuHtml() {
  return wrapDoc(1080, 540, `
  <div style="width:1080px;height:540px;border-radius:14px;background:${c.chrome};border:1px solid ${c.border};padding:20px;display:flex;gap:20px;">
    <!-- Left: Native Context Menu + Injected Topic/Inbox Items + MRU Submenu -->
    <div class="card" style="flex:1.18;padding:16px 18px;display:flex;flex-direction:column;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
        <span style="font-size:14px;font-weight:700;color:${c.fg};">会话行右键菜单（原生 + 话题/收件箱注入）</span>
        <span class="pill pill-blue">沿用原生命名族</span>
      </div>
      <div style="font-size:12px;color:${c.muted};margin-bottom:14px;">直接注入原生会话右键菜单，无需打开额外面板。</div>

      <div style="display:flex;gap:14px;align-items:flex-start;flex:1;">
        <!-- Main Context Menu -->
        <div class="card shadow-pop" style="width:248px;padding:6px;">
          <div class="menu-item"><span style="color:${c.muted};">Rename / 重命名</span><span style="font-size:10px;color:${c.dim};">原生</span></div>
          <div class="menu-item"><span style="color:${c.muted};">Pin / 置顶</span><span style="font-size:10px;color:${c.dim};">原生</span></div>
          <div class="menu-item"><span style="color:${c.muted};">Mark Unread / 标为未读</span><span style="font-size:10px;color:${c.dim};">原生</span></div>
          <div class="menu-item"><span style="color:${c.muted};">Copy · Split · Archive · Delete</span><span style="font-size:10px;color:${c.dim};">原生</span></div>
          <div class="menu-sep"></div>
          <div style="padding:2px 10px;font-size:10px;font-weight:600;color:${c.blue};">插件注入 · 话题动作</div>
          <div class="menu-item injected">
            <span>＋ 新建话题并归入</span>
            <span style="font-size:10px;">内联命名</span>
          </div>
          <div class="menu-item hover" style="background:${c.blueBg};color:${c.blue};font-weight:600;">
            <span>↳ 移动到话题</span>
            <span>▸</span>
          </div>
          <div class="menu-item">
            <span>📌 话题内置顶</span>
            <span style="font-size:10px;color:${c.dim};">防折叠</span>
          </div>
          <div class="menu-item">
            <span>✕ 移出本话题</span>
            <span style="font-size:10px;color:${c.dim};">可撤销</span>
          </div>
          <div class="menu-sep"></div>
          <div style="padding:2px 10px;font-size:10px;font-weight:600;color:${c.green};">插件注入 · 收件箱动作</div>
          <div class="menu-item">
            <span>✓ 已完成（移至 Idle）</span>
          </div>
          <div class="menu-item">
            <span>📌 待续保留（锁定收件箱）</span>
          </div>
        </div>

        <!-- Cascading Submenu: Move to topic (MRU <= 8 + More...) -->
        <div style="flex:1;display:flex;flex-direction:column;gap:10px;margin-top:116px;">
          <div class="card shadow-pop" style="padding:6px;border-color:${c.blueBorder};">
            <div style="padding:3px 10px 5px;font-size:10.5px;font-weight:600;color:${c.blue};display:flex;justify-content:space-between;">
              <span>移动到话题（最近使用）</span>
              <span style="color:${c.dim};font-weight:400;">上限 8 条</span>
            </div>
            <div class="menu-item hover"><span>登录流程重构</span><span style="font-size:10.5px;color:${c.dim};">3 条</span></div>
            <div class="menu-item"><span>MUL-797 侧栏多选架构</span><span style="font-size:10.5px;color:${c.dim};">2 条</span></div>
            <div class="menu-item"><span>PR #28 侧栏交互</span><span style="font-size:10.5px;color:${c.dim};">2 条</span></div>
            <div class="menu-item"><span>Q137 知识库同步</span><span style="font-size:10.5px;color:${c.dim};">4 条</span></div>
            <div class="menu-sep"></div>
            <div class="menu-item" style="color:${c.blue};font-weight:500;">
              <span>更多…</span>
              <span style="font-size:10px;color:${c.dim};">agy-move-topic-popover</span>
            </div>
          </div>
          <div style="font-size:11px;color:${c.dim};line-height:1.5;padding:0 4px;">
            写入与 CLI 相同的 <span class="mono">topicOverrides</span>，菜单操作与 <span class="mono">preview-grouping.mjs</span> 完全互通。
          </div>
        </div>
      </div>
    </div>

    <!-- Right: Inline Naming + Topic Header ··· Menu -->
    <div style="flex:0.82;display:flex;flex-direction:column;gap:16px;">
      <!-- Top: Inline Naming -->
      <div class="card" style="padding:16px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
          <span style="font-size:13.5px;font-weight:700;color:${c.fg};">组头内联命名（零弹窗）</span>
          <span class="pill pill-green">未提交不写盘</span>
        </div>
        <div style="font-size:11.5px;color:${c.muted};margin-bottom:12px;">选「新建话题并归入」后组头直接变为输入框，必要时自动勾选 Topics 维度。</div>
        <div style="border-radius:9px;background:${c.chrome};border:1px solid ${c.border};padding:10px;">
          <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px;">
            <span style="font-size:11px;color:${c.dim};">▾</span>
            <div style="flex:1;height:28px;border-radius:6px;background:${c.bg};border:1.5px solid ${c.blue};padding:0 8px;display:flex;align-items:center;justify-content:space-between;font-size:12.5px;font-weight:600;color:${c.fg};box-shadow:0 0 0 3px rgba(37,99,235,0.12);">
              <span>发布流水线改造<span style="color:${c.blue};">|</span></span>
              <span style="font-size:10px;color:${c.blue};font-weight:500;">Enter 提交</span>
            </div>
          </div>
          <div style="display:flex;gap:8px;font-size:11px;color:${c.muted};">
            <span class="pill pill-blue">Enter：提交并保留 Topics</span>
            <span class="pill">Esc：恢复原话题与原 Group By</span>
          </div>
        </div>
      </div>

      <!-- Bottom: Topic Header ··· Menu -->
      <div class="card" style="flex:1;padding:16px;display:flex;flex-direction:column;justify-content:space-between;">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
            <span style="font-size:13.5px;font-weight:700;color:${c.fg};">话题组头 ··· 快捷菜单</span>
            <span class="pill">整组管理</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:10px;">
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};font-size:12px;">📌 置顶话题 / 取消置顶</div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};font-size:12px;">✓ 本组全部标为已读</div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};font-size:12px;">↗ 移出收件箱</div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};font-size:12px;">✔ 完成话题</div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};font-size:12px;">✎ 重命名话题</div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};font-size:12px;color:${c.red};">⊘ 解散话题（保留会话）</div>
          </div>
        </div>
        <div style="font-size:11px;color:${c.dim};padding-top:8px;border-top:1px solid ${c.borderSoft};">
          批量归组与跨项目前缀校验（如 <span class="mono">COC-4</span> vs <span class="mono">Issue 4</span>）交由内置 <span class="mono">agy-sidebar-grouping</span> 技能完成。
        </div>
      </div>
    </div>
  </div>`);
}

// 4. Non-invasive 3-Layer Architecture Diagram
function architectureHtml() {
  return wrapDoc(1080, 420, `
  <div style="width:1080px;height:420px;border-radius:14px;background:${c.chrome};border:1px solid ${c.border};padding:22px 24px;display:flex;flex-direction:column;justify-content:space-between;">
    <div style="display:flex;align-items:center;justify-content:space-between;">
      <div>
        <div style="font-size:16px;font-weight:700;color:${c.fg};">零侵入三层运行架构：为什么重启与升级后再也不会消失</div>
        <div style="font-size:12px;color:${c.muted};margin-top:2px;">不修改 <span class="mono">/Applications/Antigravity.app</span> 任何文件，全链路运行于标准插件目录 <span class="mono">~/.gemini/config/plugins/agy-project-sidebar/</span></div>
      </div>
      <span class="pill pill-green" style="font-size:11.5px;padding:4px 10px;">0 安装包改动 · 0 npm 依赖</span>
    </div>

    <!-- 3 Columns Flow -->
    <div style="display:flex;align-items:stretch;gap:14px;margin:14px 0;flex:1;">
      <!-- Layer 1 -->
      <div class="card" style="flex:1;padding:15px 16px;display:flex;flex-direction:column;justify-content:space-between;">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span class="pill">Layer 1 · 数据与状态源</span>
            <span class="mono" style="font-size:10.5px;color:${c.dim};">只读 + 偏好</span>
          </div>
          <div style="font-size:14px;font-weight:700;color:${c.fg};margin-bottom:10px;">宿主数据库与偏好存储</div>
          <div style="display:flex;flex-direction:column;gap:7px;font-size:12px;">
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};">
              <b>Antigravity SQLite</b>
              <div style="font-size:11px;color:${c.muted};">全量会话记录、状态与时间戳</div>
            </div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};">
              <b>language_server</b>
              <div style="font-size:11px;color:${c.muted};">工作区项目与环境元数据</div>
            </div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.blueBg};border:1px solid ${c.blueBorder};">
              <b class="mono" style="color:${c.blue};">preferences.json</b>
              <div style="font-size:11px;color:${c.muted};"><span class="mono">topicOverrides</span> · <span class="mono">groupIdleAtMs</span></div>
            </div>
          </div>
        </div>
      </div>

      <div style="display:flex;align-items:center;color:${c.dim};font-size:18px;font-weight:700;">→</div>

      <!-- Layer 2 -->
      <div class="card" style="flex:1.08;padding:15px 16px;border-color:${c.blueBorder};display:flex;flex-direction:column;justify-content:space-between;">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span class="pill pill-blue">Layer 2 · AGY 原生 Sidecar</span>
            <span class="mono" style="font-size:10.5px;color:${c.blue};">restart_policy: always</span>
          </div>
          <div style="font-size:14px;font-weight:700;color:${c.fg};margin-bottom:10px;">聚合采集与写盘桥</div>
          <div style="display:flex;flex-direction:column;gap:7px;font-size:12px;">
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};">
              <b>Helper 内置 Node v24</b>
              <div style="font-size:11px;color:${c.muted};">原生 <span class="mono">node:sqlite</span> + 全局 <span class="mono">WebSocket</span></div>
            </div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};">
              <b class="mono">/api/topic-overrides</b>
              <div style="font-size:11px;color:${c.muted};">版本校验写桥，错位拒写防覆盖</div>
            </div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.purpleBg};border:1px solid ${c.purpleBorder};">
              <b style="color:${c.purple};">内置 agy-sidebar-grouping 技能</b>
              <div style="font-size:11px;color:${c.muted};">CLI 批量归纳与 UI 共享同一份存储</div>
            </div>
          </div>
        </div>
      </div>

      <div style="display:flex;align-items:center;color:${c.dim};font-size:18px;font-weight:700;">→</div>

      <!-- Layer 3 -->
      <div class="card" style="flex:1;padding:15px 16px;border-color:${c.greenBorder};display:flex;flex-direction:column;justify-content:space-between;">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <span class="pill pill-green">Layer 3 · 运行时 UI 注入</span>
            <span class="mono" style="font-size:10.5px;color:${c.green};">DevToolsActivePort</span>
          </div>
          <div style="font-size:14px;font-weight:700;color:${c.fg};margin-bottom:10px;">本机回环 CDP 就地增强</div>
          <div style="display:flex;flex-direction:column;gap:7px;font-size:12px;">
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};">
              <b>就地包裹原生列表组件</b>
              <div style="font-size:11px;color:${c.muted};">选 <span class="mono">None</span> 或禁用即秒还原生</div>
            </div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.chrome};border:1px solid ${c.borderSoft};">
              <b>双命名菜单锚点匹配</b>
              <div style="font-size:11px;color:${c.muted};">同时兼容 2.43.1 新旧 <span class="mono">data-testid</span></div>
            </div>
            <div style="padding:7px 9px;border-radius:7px;background:${c.greenBg};border:1px solid ${c.greenBorder};">
              <b style="color:${c.green};">多插件安全共存</b>
              <div style="font-size:11px;color:${c.muted};">与 <span class="mono">agy-context-dashboard</span> 互不干扰</div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;color:${c.dim};padding-top:6px;border-top:1px solid ${c.borderSoft};">
      <span>管理脚本：<span class="mono">python3 ./manage.py install | status | disable | enable | launch --relaunch</span></span>
      <span>实测基线：AGY Desktop 2.43.1 · agy CLI 1.6.4</span>
    </div>
  </div>`);
}

async function renderAll() {
  await mkdir(outDir, { recursive: true });
  const tmpDir = await mkdtemp(join(os.tmpdir(), "agy-sidebar-assets-"));
  const swiftScript = join(here, "render-html-png.swift");

  const specs = [
    { name: "hero-zh.png", w: 1180, h: 700, html: heroHtml() },
    { name: "sticky-and-inbox-zh.png", w: 1080, h: 520, html: stickyAndInboxHtml() },
    { name: "context-menu-zh.png", w: 1080, h: 540, html: contextMenuHtml() },
    { name: "architecture-zh.png", w: 1080, h: 420, html: architectureHtml() },
  ];

  try {
    for (const s of specs) {
      const htmlPath = join(tmpDir, `${s.name}.html`);
      const outPath = join(outDir, s.name);
      await writeFile(htmlPath, s.html, "utf8");
      execFileSync("swift", [swiftScript, htmlPath, outPath, String(s.w), String(s.h)], {
        stdio: "inherit",
      });
      console.log(`rendered ${outPath} (${s.w}x${s.h})`);
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
}

renderAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
