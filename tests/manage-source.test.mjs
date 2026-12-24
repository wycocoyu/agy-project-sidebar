import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

const DRIVER = `
import hashlib, io, inspect, json, os, shutil, subprocess, sys
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path

sys.path.insert(0, os.environ['AGY_PS_REPO'])
import manage

SANDBOX = Path(os.environ['AGY_PS_SANDBOX']).resolve()
ITEMS = list(manage.RUNTIME_ITEMS)
FAKE_PID = 4191234


def fingerprint(path):
    path = Path(path)
    if not path.exists():
        return {'missing': True}
    return {'missing': False, 'dir': path.is_dir()}


def make_checkout(name, drop=None, with_git=True):
    src = Path(os.environ['AGY_PS_REPO'])
    dst = SANDBOX / name
    if dst.exists():
        shutil.rmtree(dst)
    dst.mkdir(parents=True)
    for item in ITEMS:
        if drop and item in drop:
            continue
        if (src / item).is_dir():
            shutil.copytree(src / item, dst / item)
        else:
            shutil.copy2(src / item, dst / item)
    if with_git:
        (dst / '.git').mkdir()
    return dst


def relocate(source, home):
    manage.SOURCE = Path(source)
    os.environ['HOME'] = str(home)
    base = home / '.gemini'
    manage.PLUGIN_DIR = base / 'config' / 'plugins' / manage.PLUGIN_NAME
    manage.DATA_DIR = base / 'antigravity' / 'sidecar_data' / manage.PLUGIN_NAME
    manage.SETTINGS_FILE = manage.DATA_DIR / 'settings.json'
    return manage.PLUGIN_DIR


def spy_popen(sink):
    def popen_fn(command, **options):
        sink.append('--bootstrap' in [str(part) for part in command])
        return type('PseudoProcess', (), {'pid': FAKE_PID})()
    return popen_fn


def run_install(name, drop=None, with_git=True, other_plugin=False, real_source=False):
    src = Path(os.environ['AGY_PS_REPO']) if real_source else make_checkout(name, drop=drop, with_git=with_git)
    home = SANDBOX / ('home-' + name)
    home.mkdir(parents=True, exist_ok=True)
    plugin = relocate(src, home)
    before = fingerprint(home)
    if other_plugin:
        plugin.mkdir(parents=True, exist_ok=True)
        (plugin / 'plugin.json').write_text(json.dumps({'name': 'other-plugin'}), encoding='utf-8')
    spawns = []
    manage.discover_ls = lambda: (None, None)
    out, err = io.StringIO(), io.StringIO()
    error = None
    try:
        with redirect_stdout(out), redirect_stderr(err):
            manage.cmd_install(popen_fn=spy_popen(spawns))
    except Exception as exc:
        error = exc.__class__.__name__ + ': ' + str(exc)
    try:
        payload = json.loads(out.getvalue())
    except Exception:
        payload = {}
    return {
        'error': error,
        'status': payload.get('status'),
        'copied': payload.get('copied'),
        'verified': (payload.get('source') or {}).get('verified'),
        'reason': (payload.get('source') or {}).get('reason'),
        'spawns': spawns,
        'stderr': err.getvalue(),
        'plugin_items': sorted(item for item in ITEMS if (plugin / item).exists()),
        'plugin_exists': plugin.exists(),
        'home_before': before,
        'home_after': fingerprint(home),
    }


CASES = {
    'signatures': lambda: {
        'items': sorted(ITEMS),
        'install_default': inspect.signature(manage.cmd_install).parameters['popen_fn'].default is subprocess.Popen,
        'bootstrap_default': inspect.signature(manage.start_bootstrap_if_needed).parameters['popen_fn'].default is subprocess.Popen,
    },
    'complete': lambda: run_install('complete', real_source=True),
    'partial': lambda: run_install('partial', drop={'assets'}),
    'nogit': lambda: run_install('nogit', with_git=False),
    'occupied': lambda: run_install('occupied', other_plugin=True),
}

sys.stdout.write('@@RESULT@@' + json.dumps(CASES[os.environ['AGY_PS_CASE']](), ensure_ascii=False))
`;

const invoke = (name, sandbox) => {
  const script = join(sandbox, `driver-${name}.py`);
  writeFileSync(script, DRIVER);
  const res = spawnSync('python3', [script], {
    encoding: 'utf8',
    env: { ...process.env, AGY_PS_REPO: REPO, AGY_PS_SANDBOX: sandbox, AGY_PS_CASE: name },
    timeout: 180000,
  });
  assert.equal(res.status, 0, `driver ${name} exited ${res.status}: ${String(res.stderr).slice(0, 400)}`);
  const match = /@@RESULT@@([\s\S]*)/.exec(res.stdout || '');
  assert.ok(match, `driver ${name} printed no result: ${String(res.stdout).slice(0, 300)}`);
  return JSON.parse(match[1]);
};

test('install refuses an incomplete source checkout and names the missing item', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-src-'));
  try {
    const sig = invoke('signatures', sandbox);
    assert.equal(sig.items.length >= 5, true, `unexpected RUNTIME_ITEMS: ${JSON.stringify(sig.items)}`);
    assert.equal(sig.install_default, true, 'cmd_install must keep subprocess.Popen as its default');
    assert.equal(sig.bootstrap_default, true, 'start_bootstrap_if_needed must keep subprocess.Popen as its default');

    const partial = invoke('partial', sandbox);
    assert.equal(partial.error !== null, true, 'an incomplete checkout must raise instead of installing');
    assert.equal(partial.error.startsWith('RuntimeError:'), true, `the completeness guard must raise, not a copy error: ${partial.error}`);
    assert.equal(partial.error.includes('refusing to install an incomplete'), true, `the error must be the guard's own message: ${partial.error}`);
    assert.equal(partial.error.includes('assets'), true, `the error must name the missing item: ${partial.error}`);
    assert.deepEqual(partial.spawns, [], 'a refused install must not spawn the sidecar');
    assert.equal(partial.plugin_exists, false, 'a refused install must not create the plugin directory');
    assert.equal(partial.home_after.missing, partial.home_before.missing, 'a refused install must not touch the sandbox home');
    assert.equal(partial.status ?? null, null, 'a refused install must not report a success status');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('a complete checkout installs every listed item and an unverifiable source says so', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-ok-'));
  try {
    const sig = invoke('signatures', sandbox);
    const good = invoke('complete', sandbox);
    assert.equal(good.error, null, `install on a complete checkout raised: ${good.error}`);
    assert.equal(good.status, 'installed');
    assert.equal(good.verified, true);
    assert.equal(good.copied, sig.items.length);
    assert.deepEqual(good.plugin_items, sig.items, 'every RUNTIME_ITEM must land in the plugin directory');

    const nogit = invoke('nogit', sandbox);
    assert.equal(nogit.error, null, `install without .git raised: ${nogit.error}`);
    assert.equal(nogit.status, 'installed-unverified-source');
    assert.equal(nogit.reason, 'not-a-git-checkout');
    assert.equal(nogit.stderr.includes('source-unverified'), true, 'stderr must warn instead of staying silent');

    const occupied = invoke('occupied', sandbox);
    assert.equal(occupied.error !== null, true, 'a directory owned by another plugin must stay refused');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});
