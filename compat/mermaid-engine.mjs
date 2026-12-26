import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_VENDOR = join(HERE, 'vendor', 'mermaid-elk.mjs');
const MAX_SOURCE_BYTES = 65536;
const INIT_DIRECTIVE_RE = /%%\{[\s\S]*?\}%%/g;
const SECURITY_LEVEL_RE = /["']?securityLevel["']?\s*:/i;
const CLICK_LINE_RE = /^\s*click\s+.*$/gim;
const FLOWCHART_HEAD_RE = /^\s*(?:flowchart|graph)\b/im;
const WIDE_LR_HEAD_RE = /^(\s*(?:flowchart|graph)\s+)(?:LR|RL)\b/im;
const AUTO_VERTICAL_MIN_WIDTH = 760;
const AUTO_VERTICAL_MIN_RATIO = 2.2;

const CODEX_SVG_STYLE = [
  '.agy-mm-svg{--mermaid-fontFamily:var(--font-sans,-apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang SC","Helvetica Neue",sans-serif);--mermaid-fontSize:14px;--mermaid-background:transparent;--mermaid-primaryColor:var(--agy-mm-node);--mermaid-mainBkg:var(--agy-mm-node);--mermaid-nodeBorder:var(--agy-mm-border);--mermaid-primaryBorderColor:var(--agy-mm-border);--mermaid-nodeTextColor:var(--agy-mm-text);--mermaid-lineColor:var(--agy-mm-line);--mermaid-arrowheadColor:var(--agy-mm-line);--mermaid-edgeLabelBackground:var(--agy-mm-label-bg);--mermaid-flowchartEdgeLabelBackground:var(--agy-mm-label-bg);--mermaid-flowchartEdgeLabelBorderColor:var(--agy-mm-label-border);--mermaid-flowchartEdgeLabelColor:var(--agy-mm-text);--mermaid-clusterBkg:var(--agy-mm-cluster);--mermaid-clusterBorder:var(--agy-mm-border);--mermaid-strokeWidth:1px}',
  '.agy-mm-svg .nodes text{font-size:14px;font-weight:600;fill:var(--agy-mm-text)}',
  '.agy-mm-svg .edgeLabels text{font-size:13px;font-weight:600;letter-spacing:-0.08px;fill:var(--agy-mm-text)}',
  '.agy-mm-svg .nodes .node rect{rx:16px;ry:16px;fill:var(--agy-mm-node);stroke:var(--agy-mm-border);stroke-width:1px}',
  '.agy-mm-svg .nodes .node polygon{fill:var(--agy-mm-decision);stroke:var(--agy-mm-border);stroke-width:1px;stroke-dasharray:2 2}',
  '.agy-mm-svg .clusters rect{rx:14px;ry:14px;fill:var(--agy-mm-cluster);stroke:var(--agy-mm-border);stroke-width:1px;stroke-dasharray:4 3}',
  '.agy-mm-svg .edgeLabels rect{rx:13px;ry:13px;fill:var(--agy-mm-label-bg);stroke:var(--agy-mm-label-border);stroke-width:1px}',
  '.agy-mm-svg .edgePaths .flowchart-link path:not(.marker){stroke:var(--agy-mm-line);stroke-width:1px;stroke-linecap:round;stroke-linejoin:round}',
  '.agy-mm-svg .edgePaths .agy-chevron{fill:none;stroke:var(--agy-mm-line);stroke-width:1.25px;stroke-linecap:round;stroke-linejoin:round}',
].join('');

export function sanitizeMermaidSource(raw) {
  if (typeof raw !== 'string') return null;
  if (Buffer.byteLength(raw, 'utf8') > MAX_SOURCE_BYTES) return null;
  let blocked = false;
  const cleaned = raw
    .replace(INIT_DIRECTIVE_RE, match => {
      if (SECURITY_LEVEL_RE.test(match)) {
        blocked = true;
        return '';
      }
      return match;
    })
    .replace(CLICK_LINE_RE, '')
    .trim();
  if (blocked || !cleaned) return null;
  return cleaned;
}

export function repairFlowchartLabels(source) {
  if (!FLOWCHART_HEAD_RE.test(source) || !/[()|]/.test(source)) return source;
  return source
    .split('\n')
    .map(line => {
      if (/^\s*%%/.test(line)) return line;
      return line.replace(/(\b[A-Za-z0-9_]+)\[([^\]"\n]+)\]/g, (full, id, label) => {
        if (!/[()|]/.test(label)) return full;
        const safe = label.trim().replaceAll('"', '#quot;');
        return `${id}["${safe}"]`;
      });
    })
    .join('\n');
}

function fmt(n) {
  return Number(n.toFixed(2)).toString();
}

function parseTriangleMarker(d) {
  const m = d.match(/^M\s*([-\d.]+)[,\s]+([-\d.]+)\s*L\s*([-\d.]+)[,\s]+([-\d.]+)\s*L\s*([-\d.]+)[,\s]+([-\d.]+)\s*Z$/i);
  if (!m) return null;
  return {
    tip: { x: Number(m[1]), y: Number(m[2]) },
    left: { x: Number(m[3]), y: Number(m[4]) },
    right: { x: Number(m[5]), y: Number(m[6]) },
  };
}

function buildOpenChevron(tri, pullback = 5.5, wing = 4.4, back = 4.4) {
  const midX = (tri.left.x + tri.right.x) / 2;
  const midY = (tri.left.y + tri.right.y) / 2;
  const dx = tri.tip.x - midX;
  const dy = tri.tip.y - midY;
  const len = Math.hypot(dx, dy);
  if (!len) return null;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;
  const tx = tri.tip.x - ux * pullback;
  const ty = tri.tip.y - uy * pullback;
  const w1x = tx - ux * back + px * wing;
  const w1y = ty - uy * back + py * wing;
  const w2x = tx - ux * back - px * wing;
  const w2y = ty - uy * back - py * wing;
  return {
    tip: { x: tx, y: ty },
    origTip: tri.tip,
    ux,
    uy,
    d: `M${fmt(w1x)},${fmt(w1y)}L${fmt(tx)},${fmt(ty)}L${fmt(w2x)},${fmt(w2y)}`,
  };
}

function adjustEdgePathEndpoints(pathD, chevrons) {
  if (!chevrons.length) return pathD;
  const cmds = [...pathD.matchAll(/[ML][^MLAZ]+/g)];
  if (cmds.length < 2) return pathD;
  let out = pathD;
  for (const ch of chevrons) {
    const startMatch = out.match(/^M\s*([-\d.]+)[,\s]+([-\d.]+)/);
    if (startMatch) {
      const sx = Number(startMatch[1]);
      const sy = Number(startMatch[2]);
      if (Math.hypot(sx - ch.origTip.x, sy - ch.origTip.y) < 12) {
        out = out.replace(/^M\s*[-\d.]+[,\s]+[-\d.]+/, `M${fmt(ch.tip.x)},${fmt(ch.tip.y)}`);
        continue;
      }
    }
    const endMatch = out.match(/L\s*([-\d.]+)[,\s]+([-\d.]+)$/);
    if (endMatch) {
      const ex = Number(endMatch[1]);
      const ey = Number(endMatch[2]);
      if (Math.hypot(ex - ch.origTip.x, ey - ch.origTip.y) < 12) {
        out = out.replace(/L\s*[-\d.]+[,\s]+[-\d.]+$/, `L${fmt(ch.tip.x)},${fmt(ch.tip.y)}`);
      }
    }
  }
  return out;
}

function enhanceFlowchartEdges(svg) {
  return svg.replace(/<g class="edge flowchart-link[^"]*"[^>]*>[\s\S]*?<\/g>/g, group => {
    const chevrons = [];
    const updatedMarkers = group.replace(
      /<path class="marker" d="([^"]+)"([^>]*)\/>/g,
      (full, d) => {
        const tri = parseTriangleMarker(d);
        if (!tri) return full;
        const ch = buildOpenChevron(tri);
        if (!ch) return full;
        chevrons.push(ch);
        return `<path class="marker agy-chevron" d="${ch.d}" fill="none" stroke="var(--_ah)" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>`;
      },
    );
    if (!chevrons.length) return updatedMarkers;
    return updatedMarkers.replace(
      /<path d="([^"]+)" fill="none"\/>/,
      (_, d) => `<path d="${adjustEdgePathEndpoints(d, chevrons)}" fill="none"/>`,
    );
  });
}

function enhanceFlowchartEdgeLabels(svg) {
  return svg.replace(/<g class="edgeLabels"[^>]*>[\s\S]*?<\/g>(?=<g class="nodes")/, block =>
    block.replace(
      /<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"([^>]*)\/>/g,
      (_, xStr, yStr, wStr, hStr, rest) => {
        const x = Number(xStr);
        const y = Number(yStr);
        const w = Number(wStr);
        const h = Number(hStr);
        const padX = 16;
        const nextW = w + padX;
        const nextH = Math.max(26, h + 2);
        const nextX = x - padX / 2;
        const nextY = y - (nextH - h) / 2;
        const cleanRest = rest
          .replace(/\s+rx="[^"]*"/g, '')
          .replace(/\s+ry="[^"]*"/g, '');
        return `<rect x="${fmt(nextX)}" y="${fmt(nextY)}" width="${fmt(nextW)}" height="${fmt(nextH)}" rx="13" ry="13"${cleanRest}/>`;
      },
    ),
  );
}

function enhanceFlowchartNodes(svg) {
  return svg.replace(/<g class="nodes"[^>]*>[\s\S]*?<\/g>(?=<\/svg>)/, block =>
    block.replace(
      /<rect x="([-\d.]+)" y="([-\d.]+)" width="([-\d.]+)" height="([-\d.]+)"([^>]*)\/>/g,
      (_, xStr, yStr, wStr, hStr, rest) => {
        const cleanRest = rest
          .replace(/\s+rx="[^"]*"/g, '')
          .replace(/\s+ry="[^"]*"/g, '');
        return `<rect x="${xStr}" y="${yStr}" width="${wStr}" height="${hStr}" rx="16" ry="16"${cleanRest}/>`;
      },
    ),
  );
}

function parseViewBoxSize(svg) {
  const m = svg.match(/viewBox="[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)"/);
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null;
}

export function shouldReflowVertical(source, svg) {
  if (!WIDE_LR_HEAD_RE.test(source)) return false;
  const vb = parseViewBoxSize(svg);
  if (!vb || vb.height <= 0) return false;
  return vb.width > AUTO_VERTICAL_MIN_WIDTH && vb.width / vb.height > AUTO_VERTICAL_MIN_RATIO;
}

export function toVerticalFlowchart(source) {
  return source.replace(WIDE_LR_HEAD_RE, '$1TD');
}

export function styleCodexMermaidSvg(svg, diagramType = 'flowchart') {
  let out = svg.replace(/<svg\b([^>]*)>/, (full, attrs) => {
    const vbMatch = attrs.match(/viewBox="[\d.\-]+\s+[\d.\-]+\s+([\d.]+)\s+([\d.]+)"/);
    const maxW = vbMatch ? `${Math.ceil(Number(vbMatch[1]))}px` : '100%';
    let nextAttrs = attrs
      .replace(/\s+width="[^"]*"/, ' width="100%"')
      .replace(/\s+height="[^"]*"/, '');
    nextAttrs = nextAttrs.includes('class="')
      ? nextAttrs.replace(/class="([^"]*)"/, 'class="$1 agy-mm-svg"')
      : `${nextAttrs} class="agy-mm-svg"`;
    nextAttrs = nextAttrs.includes('style="')
      ? nextAttrs.replace(/style="([^"]*)"/, `style="max-width:${maxW};height:auto;$1"`)
      : `${nextAttrs} style="max-width:${maxW};height:auto"`;
    return `<svg${nextAttrs}><style>${CODEX_SVG_STYLE}</style>`;
  });
  if (diagramType.startsWith('flowchart') || out.includes('mermaid-flowchart')) {
    out = enhanceFlowchartEdges(out);
    out = enhanceFlowchartEdgeLabels(out);
    out = enhanceFlowchartNodes(out);
  }
  return out;
}

export function createMermaidEngine({ vendorPath = DEFAULT_VENDOR, maxCache = 128 } = {}) {
  let apiPromise = null;
  let seq = 0;
  let queue = Promise.resolve();
  const cache = new Map();

  async function loadMermaid() {
    if (!apiPromise) {
      apiPromise = import(pathToFileURL(vendorPath).href).then(mod => {
        const api = mod.mermaid || mod.default;
        api.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'base',
          layout: 'elk',
          flowchart: {
            useMaxWidth: false,
            htmlLabels: false,
            wrappingWidth: 320,
            padding: 14,
            nodeSpacing: 34,
            rankSpacing: 46,
          },
          sequence: { useMaxWidth: false },
          class: { useMaxWidth: false },
          state: { useMaxWidth: false },
          er: { useMaxWidth: false },
          gantt: { useMaxWidth: false },
          themeVariables: {
            fontSize: '14px',
          },
        });
        return api;
      }).catch(err => {
        apiPromise = null;
        throw err;
      });
    }
    return apiPromise;
  }

  function remember(key, value) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, value);
    if (cache.size > maxCache) {
      const oldest = cache.keys().next().value;
      cache.delete(oldest);
    }
  }

  async function renderOnce(source) {
    const sanitized = sanitizeMermaidSource(source);
    if (!sanitized) return { ok: false, error: 'Empty or unsafe Mermaid source' };
    const hash = createHash('sha256').update(sanitized).digest('hex').slice(0, 16);
    const hit = cache.get(hash);
    if (hit) {
      remember(hash, hit);
      return { ok: true, ...hit, cached: true };
    }
    const api = await loadMermaid();
    const id = `agy-mm-${hash}-${++seq}`;
    let finalSource = sanitized;
    let rendered;
    try {
      rendered = await api.render(id, sanitized);
    } catch (firstErr) {
      const repaired = repairFlowchartLabels(sanitized);
      if (repaired === sanitized) {
        return { ok: false, error: String(firstErr?.message || firstErr) };
      }
      try {
        rendered = await api.render(`${id}-r`, repaired);
        finalSource = repaired;
      } catch (secondErr) {
        return { ok: false, error: String(secondErr?.message || secondErr) };
      }
    }
    if (shouldReflowVertical(finalSource, rendered.svg)) {
      const verticalSource = toVerticalFlowchart(finalSource);
      try {
        const verticalRendered = await api.render(`${id}-td`, verticalSource);
        const origSize = parseViewBoxSize(rendered.svg);
        const vertSize = parseViewBoxSize(verticalRendered.svg);
        if (origSize && vertSize && vertSize.width < origSize.width) {
          rendered = verticalRendered;
        }
      } catch {
        // Keep original LR render if vertical reflow fails.
      }
    }
    const diagramType = rendered.diagramType || (FLOWCHART_HEAD_RE.test(finalSource) ? 'flowchart' : 'other');
    const svg = styleCodexMermaidSvg(rendered.svg, diagramType);
    const entry = { svg, diagramType, hash };
    remember(hash, entry);
    return { ok: true, ...entry, cached: false };
  }

  return {
    render(source) {
      const run = queue.then(() => renderOnce(source), () => renderOnce(source));
      queue = run.catch(() => {});
      return run;
    },
    clearCache() {
      cache.clear();
    },
  };
}
