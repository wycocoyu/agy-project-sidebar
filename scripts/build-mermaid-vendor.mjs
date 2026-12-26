#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'compat', 'vendor', 'mermaid-elk.mjs');
const work = mkdtempSync(join(tmpdir(), 'agy-mermaid-vendor-'));

try {
  execFileSync('npm', ['init', '-y'], { cwd: work, stdio: 'ignore' });
  execFileSync('npm', ['install', '--no-audit', '--no-fund', 'mermaid@13', '@mermaid-js/layout-elk@13', 'esbuild'], {
    cwd: work,
    stdio: 'inherit',
  });
  execFileSync('node', [join(work, 'node_modules', 'esbuild', 'install.js')], { cwd: work, stdio: 'inherit' });
  writeFileSync(
    join(work, 'entry.mjs'),
    "import mermaid from 'mermaid';\nimport elkLayouts from '@mermaid-js/layout-elk';\nmermaid.registerLayoutLoaders(elkLayouts);\nexport { mermaid, elkLayouts };\n",
  );
  execFileSync(
    join(work, 'node_modules', '.bin', 'esbuild'),
    ['entry.mjs', '--bundle', '--format=esm', '--platform=node', '--minify', '--outfile=mermaid-elk.mjs'],
    { cwd: work, stdio: 'inherit' },
  );
  mkdirSync(dirname(OUT), { recursive: true });
  copyFileSync(join(work, 'mermaid-elk.mjs'), OUT);
  console.log(`Built ${OUT}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
