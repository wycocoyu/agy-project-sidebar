import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');

const DRIVER = `
import inspect, io, json, os, subprocess, sys, time, urllib.request
from contextlib import redirect_stdout, redirect_stderr
from pathlib import Path

sys.path.insert(0, os.environ['AGY_PS_REPO'])
import manage

SANDBOX = Path(os.environ['AGY_PS_SANDBOX']).resolve()
TRACKED = ('PLUGIN_DIR', 'SIDECAR_DATA', 'PANEL_DATA', 'SETTINGS_FILE', 'OWNER_FILE', 'HEALTH_FILE')
LS_PORT = 59001
FAKE_PID = 4191234
PAGE = '<script>window.__APP_CONFIG__ = {"productName":"antigravity","csrfToken":"%s","version":1}</script>'
LS_LINE = 'language_ 4321 dev 24u IPv4 0t0 TCP 127.0.0.1:%d (LISTEN)\\n'


def isolate(name):
    home = SANDBOX / ('home-' + name)
    home.mkdir(parents=True, exist_ok=True)
    os.environ['HOME'] = str(home)
    manage.HOME = home
    base = home / '.gemini'
    manage.PLUGIN_DIR = base / 'config' / 'plugins' / manage.PLUGIN_NAME
    manage.SIDECAR_DATA = base / 'antigravity' / 'sidecar_data' / manage.PLUGIN_NAME
    manage.PANEL_DATA = manage.SIDECAR_DATA / 'panel'
    manage.SETTINGS_FILE = manage.SIDECAR_DATA / 'settings.json'
    manage.OWNER_FILE = manage.PANEL_DATA / 'ownership.json'
    manage.HEALTH_FILE = manage.PANEL_DATA / 'integration-state.json'
    time.sleep = lambda _seconds: None
    urllib.request.build_opener = lambda *a, **k: DeadOpener()


class DeadOpener:
    def open(self, url, timeout=None):
        raise AssertionError('a test must never reach a live language server: ' + url)


class StubOpener:
    def __init__(self, pages):
        self.pages = pages

    def open(self, url, timeout=None):
        if url not in self.pages:
            raise OSError('connection refused')
        return FakeResponse(self.pages[url])


class FakeResponse:
    def __init__(self, body):
        self._body = body

    def read(self):
        return self._body


def sandboxed():
    prefix = str(SANDBOX) + os.sep
    return all(str(getattr(manage, attr)).startswith(prefix) for attr in TRACKED)


def alive_owner(tier=2):
    manage.PANEL_DATA.mkdir(parents=True, exist_ok=True)
    manage.OWNER_FILE.write_text(json.dumps({'tier': tier, 'pid': os.getpid()}), encoding='utf-8')


def make_popen(sink):
    def popen_fn(command, **options):
        sink.append('--bootstrap' in [str(part) for part in command])
        return type('PseudoProcess', (), {'pid': FAKE_PID})()
    return popen_fn


def no_call():
    def call_fn(port, token, method, payload=None):
        raise AssertionError('the LS RPC must stay untouched: ' + method)
    return call_fn


class Ls:
    def __init__(self, statuses, raise_on=None):
        self.statuses = list(statuses)
        self.raise_on = raise_on

    def __call__(self, port, token, method, payload=None):
        if self.raise_on == method:
            raise RuntimeError('csrf token rejected')
        if method != 'GetSidecars':
            return {'action': (payload or {}).get('action')}
        status = self.statuses.pop(0)
        return {'sidecars': [{'sidecarId': manage.PLUGIN_NAME + '/panel', 'status': status}]}


def discover_case(pages, lsof_text=None, lsof_fails=False):
    isolate('discover')
    if lsof_fails:
        def boom(*args, **kwargs):
            raise OSError('lsof unavailable')
        subprocess.check_output = boom
    else:
        subprocess.check_output = lambda *a, **k: lsof_text
    urllib.request.build_opener = lambda *a, **k: StubOpener(pages)
    return list(manage.discover_ls())


def run_bootstrap(name, restart, owner, discover, call_ls_fn, inject=True):
    isolate(name)
    if owner:
        alive_owner(owner)
    log = []
    spawn = []

    def discover_fn():
        log.append('discover')
        return discover()

    def call_fn(port, token, method, payload=None):
        log.append(method)
        return call_ls_fn(port, token, method, payload)

    if inject:
        run = lambda: manage.start_bootstrap_if_needed(
            restart_if_running=restart, popen_fn=make_popen(spawn),
            discover_ls_fn=discover_fn, call_ls_fn=call_fn)
    else:
        manage.discover_ls = discover_fn
        manage.call_ls = call_fn
        run = lambda: manage.start_bootstrap_if_needed(restart_if_running=restart, popen_fn=make_popen(spawn))
    out, err = io.StringIO(), io.StringIO()
    error = None
    mode = None
    try:
        with redirect_stdout(out), redirect_stderr(err):
            mode = run()
    except Exception as exc:
        error = exc.__class__.__name__ + ': ' + str(exc)
    return {
        'mode': mode, 'error': error, 'log': log, 'spawn': spawn,
        'sandboxed': sandboxed(), 'settings': manage.SETTINGS_FILE.is_file(),
    }


def run_cmd_install(name, owner, discover, prepare=None):
    isolate(name)
    if owner:
        alive_owner(owner)
    if prepare:
        prepare()
    log = []
    spawn = []
    out, err = io.StringIO(), io.StringIO()
    error = None
    try:
        with redirect_stdout(out), redirect_stderr(err):
            manage.cmd_install(popen_fn=make_popen(spawn), discover_ls_fn=lambda: discover(),
                               call_ls_fn=no_call())
    except Exception as exc:
        error = exc.__class__.__name__ + ': ' + str(exc)
    try:
        payload = json.loads(out.getvalue())
    except Exception:
        payload = {}
    return {
        'error': error,
        'payload': payload,
        'stdout': out.getvalue(),
        'stderr': err.getvalue(),
        'log': log,
        'spawn': spawn,
        'sandboxed': sandboxed(),
        'settings': manage.SETTINGS_FILE.is_file(),
        'plugin_items': sorted(item.name for item in manage.PLUGIN_DIR.iterdir()) if manage.PLUGIN_DIR.exists() else [],
    }


def prepare_self_install():
    manage.PLUGIN_DIR.mkdir(parents=True, exist_ok=True)
    (manage.PLUGIN_DIR / 'sentinel.txt').write_text('keep-me', encoding='utf-8')
    (manage.PLUGIN_DIR / 'plugin.json').write_text(json.dumps({'name': manage.PLUGIN_NAME}), encoding='utf-8')
    manage.SOURCE = manage.PLUGIN_DIR


def prepare_entry_symlinks():
    manage.PLUGIN_DIR.mkdir(parents=True, exist_ok=True)
    (manage.PLUGIN_DIR / 'plugin.json').symlink_to(manage.SOURCE / 'plugin.json')
    (manage.PLUGIN_DIR / 'skills').symlink_to(manage.SOURCE / 'skills')


CASES = {
    'signatures': lambda: {
        'install_discover_default': inspect.signature(manage.cmd_install).parameters['discover_ls_fn'].default is None,
        'install_call_default': inspect.signature(manage.cmd_install).parameters['call_ls_fn'].default is None,
        'bootstrap_discover_default': inspect.signature(manage.start_bootstrap_if_needed).parameters['discover_ls_fn'].default is None,
        'bootstrap_call_default': inspect.signature(manage.start_bootstrap_if_needed).parameters['call_ls_fn'].default is None,
        'popen_defaults': (
            inspect.signature(manage.cmd_install).parameters['popen_fn'].default is subprocess.Popen
            and inspect.signature(manage.start_bootstrap_if_needed).parameters['popen_fn'].default is subprocess.Popen),
        'restart_modes': list(manage.RESTART_REQUIRED_MODES),
    },
    'discover_ls': lambda: {
        'empty': discover_case({page(LS_PORT): (PAGE % '').encode()}, LS_LINE % LS_PORT),
        'token': discover_case({page(LS_PORT): (PAGE % 'tok').encode()}, LS_LINE % LS_PORT),
        'prefers_non_empty': discover_case(
            {page(LS_PORT): (PAGE % '').encode(), page(59002): (PAGE % 'tok').encode()},
            (LS_LINE % LS_PORT) + (LS_LINE % 59002)),
        'empty_lowest_port': discover_case(
            {page(59004): (PAGE % '').encode(), page(59003): (PAGE % '').encode()},
            (LS_LINE % 59004) + (LS_LINE % 59003)),
        'no_csrf_field': discover_case({page(LS_PORT): b'<html>not the LS</html>'}, LS_LINE % LS_PORT),
        'unreachable': discover_case({}, LS_LINE % LS_PORT),
        'lsof_fails': discover_case({}, None, lsof_fails=True),
    },
    'bootstrap': lambda: {
        'token_empty': run_bootstrap('t-empty', True, 2, lambda: (LS_PORT, ''), no_call()),
        'no_ls': run_bootstrap('t-nols', True, 2, lambda: (None, None), no_call()),
        'rpc_raises': run_bootstrap('t-raise', True, 2, lambda: (LS_PORT, 'tok'),
                                    Ls(['SIDECAR_STATUS_RUNNING'], raise_on='GetSidecars')),
        'rpc_restarted': run_bootstrap('t-restarted', True, 2, lambda: (LS_PORT, 'tok'),
                                       Ls(['SIDECAR_STATUS_RUNNING', 'SIDECAR_STATUS_RUNNING'])),
        'rpc_hot': run_bootstrap('t-hot', True, 2, lambda: (LS_PORT, 'tok'),
                                 Ls(['SIDECAR_STATUS_STOPPED', 'SIDECAR_STATUS_RUNNING'])),
        'poll_never_running': run_bootstrap('t-poll', True, 2, lambda: (LS_PORT, 'tok'),
                                            Ls(['SIDECAR_STATUS_STOPPED'] * 12)),
        'no_restart_alive_owner': run_bootstrap('t-alive', False, 2, lambda: (LS_PORT, 'tok'), no_call()),
        'fallthrough_bootstrap': run_bootstrap('t-fall', True, None, lambda: (None, None), no_call()),
        'module_patch': run_bootstrap('t-module', True, 2, lambda: (LS_PORT, 'tok'),
                                      Ls(['SIDECAR_STATUS_RUNNING', 'SIDECAR_STATUS_RUNNING']), inject=False),
    },
    'self_install': lambda: run_cmd_install('self-install', 2, lambda: (LS_PORT, ''), prepare_self_install),
    'install_entry_symlinks': lambda: run_cmd_install('install-symlink', None, lambda: (None, None), prepare_entry_symlinks),
    'install_restart_required': lambda: run_cmd_install('install-token', 2, lambda: (LS_PORT, '')),
    'install_ls_unavailable': lambda: run_cmd_install('install-nols', 2, lambda: (None, None)),
    'install_normal': lambda: run_cmd_install('install-normal', None, lambda: (None, None)),
}


def page(port):
    return 'http://127.0.0.1:%d/' % port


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
  assert.equal(res.status, 0, `driver ${name} exited ${res.status}: ${String(res.stderr).slice(0, 600)}`);
  const match = /@@RESULT@@([\s\S]*)/.exec(res.stdout || '');
  assert.ok(match, `driver ${name} printed no result: ${String(res.stdout).slice(0, 400)}`);
  return JSON.parse(match[1]);
};

test('discover_ls keeps the listening LS port even when its csrfToken is empty', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-discover-'));
  try {
    const sig = invoke('signatures', sandbox);
    assert.equal(sig.install_discover_default, true, 'cmd_install must default discover_ls_fn to None');
    assert.equal(sig.install_call_default, true, 'cmd_install must default call_ls_fn to None');
    assert.equal(sig.bootstrap_discover_default, true, 'start_bootstrap must default discover_ls_fn to None');
    assert.equal(sig.bootstrap_call_default, true, 'start_bootstrap must default call_ls_fn to None');
    assert.equal(sig.popen_defaults, true, 'popen_fn must keep subprocess.Popen as its default');
    assert.deepEqual(sig.restart_modes, ['ls-token-unavailable', 'ls-unavailable', 'host-sidecar-restart-failed']);

    const d = invoke('discover_ls', sandbox);
    assert.deepEqual(d.empty, [59001, ''], 'an empty csrfToken must still report the LS port');
    assert.deepEqual(d.token, [59001, 'tok'], 'a real csrfToken must be returned verbatim');
    assert.deepEqual(d.prefers_non_empty, [59002, 'tok'], 'a later port with a token wins over an empty one');
    assert.deepEqual(d.empty_lowest_port, [59003, ''], 'with only empty tokens the lowest port wins');
    assert.deepEqual(d.no_csrf_field, [null, null], 'a page without csrfToken is not an LS');
    assert.deepEqual(d.unreachable, [null, null], 'an unreachable listening port is not an LS');
    assert.deepEqual(d.lsof_fails, [null, null], 'a failing lsof must not raise out of discover_ls');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('a live tier-2 host sidecar reports why the restart did not activate', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-boot-'));
  try {
    const b = invoke('bootstrap', sandbox);
    for (const name of Object.keys(b)) {
      assert.equal(b[name].error, null, `${name} raised: ${b[name].error}`);
      assert.equal(b[name].sandboxed, true, `${name} must run against sandbox module paths`);
      assert.equal(b[name].settings, false, `${name} must not write settings.json`);
    }

    assert.equal(b.token_empty.mode, 'ls-token-unavailable', 'an empty token must not be reported as host-sidecar');
    assert.deepEqual(b.token_empty.log, ['discover'], 'an empty token must never reach the LS RPC');
    assert.deepEqual(b.token_empty.spawn, [], 'a refused restart must not spawn a bootstrap process');

    assert.equal(b.no_ls.mode, 'ls-unavailable', 'a missing language server must not read as host-sidecar');
    assert.deepEqual(b.no_ls.log, ['discover'], 'without a port there is nothing to call');
    assert.deepEqual(b.no_ls.spawn, [], 'a refused restart must not spawn a bootstrap process');

    assert.equal(b.rpc_raises.mode, 'host-sidecar-restart-failed', 'an RPC error must be a failed restart');
    assert.deepEqual(b.rpc_raises.log, ['discover', 'GetSidecars'], 'the first failure must skip the retry loop');

    assert.equal(b.rpc_restarted.mode, 'host-sidecar-restarted', 'a running sidecar that restarts stays reported');
    assert.deepEqual(b.rpc_restarted.log, ['discover', 'GetSidecars', 'ManageSidecar', 'GetSidecars']);
    assert.equal(b.rpc_hot.mode, 'host-sidecar-hot', 'a stopped sidecar brought up must stay reported');
    assert.deepEqual(b.rpc_hot.log, ['discover', 'GetSidecars', 'ManageSidecar', 'ManageSidecar', 'GetSidecars']);

    assert.equal(b.poll_never_running.mode, 'host-sidecar-restart-failed', 'never RUNNING means not activated');
    assert.equal(b.poll_never_running.log.filter((entry) => entry === 'GetSidecars').length, 11, 'the poll stops after 10 tries');

    assert.equal(b.no_restart_alive_owner.mode, 'host-sidecar', 'a plain install keeps its fast path');
    assert.deepEqual(b.no_restart_alive_owner.log, [], 'the fast path must not probe the LS at all');

    assert.equal(b.fallthrough_bootstrap.mode, 'bootstrap-started', 'without a live owner the fallback still runs');
    assert.deepEqual(b.fallthrough_bootstrap.spawn, [true], 'the fallback must spawn the bootstrap sidecar once');

    assert.equal(b.module_patch.mode, 'host-sidecar-restarted', 'monkeypatching manage.discover_ls must still work');
    assert.deepEqual(b.module_patch.log, ['discover', 'GetSidecars', 'ManageSidecar', 'GetSidecars'], 'defaults resolve late');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('install refuses to copy the plugin onto itself before touching anything', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-self-'));
  try {
    const self = invoke('self_install', sandbox);
    assert.equal(self.error !== null, true, 'installing the plugin directory onto itself must raise');
    assert.equal(self.error.startsWith('RuntimeError:'), true, `the guard must raise RuntimeError: ${self.error}`);
    assert.equal(self.error.includes('Refusing to install plugin onto itself'), true, `guard message must name itself: ${self.error}`);
    assert.equal(self.stdout, '', 'a refused install must print no success payload');
    assert.deepEqual(self.plugin_items, ['plugin.json', 'sentinel.txt'], 'a refused install must copy and delete nothing');
    assert.equal(self.settings, false, 'a refused install must not write settings.json');
    assert.deepEqual(self.log, [], 'a refused install must never talk to the language server');
    assert.deepEqual(self.spawn, [], 'a refused install must never spawn a sidecar');
    assert.equal(self.sandboxed, true, 'the driver must run against sandbox module paths');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('install still skips destination entries that symlink back into the checkout', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-link-'));
  try {
    const linked = invoke('install_entry_symlinks', sandbox);
    assert.equal(linked.error, null, `a symlinked destination entry raised: ${linked.error}`);
    assert.deepEqual(linked.payload.copiedItems, ['assets', 'compat', 'sidecars', 'manage.py'], 'a destination entry that resolves back to the source must be skipped instead of crashing shutil');
    assert.equal('selfCopySkipped' in linked.payload, false, 'the payload must not carry a field nobody consumes');
    assert.equal(linked.payload.copied, 4, 'the remaining entries must still install');
    assert.equal(linked.payload.restartRequired, false);
    assert.equal(linked.sandboxed, true, 'install must run against sandbox module paths');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test('install flags restartRequired when the host sidecar keeps running old code', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-install-'));
  try {
    const blocked = invoke('install_restart_required', sandbox);
    assert.equal(blocked.error, null, `install raised: ${blocked.error}`);
    assert.equal(blocked.sandboxed, true, 'install must run against sandbox module paths');
    assert.equal(blocked.payload.runtimeActivation, 'ls-token-unavailable');
    assert.equal(blocked.payload.restartRequired, true, 'an unrestarted host sidecar must be flagged');
    assert.equal(String(blocked.payload.status).startsWith('installed'), true, `unexpected status: ${blocked.payload.status}`);
    assert.deepEqual(blocked.log, [], 'the LS RPC must stay untouched');
    assert.deepEqual(blocked.spawn, [], 'no bootstrap may be spawned while the host owns the panel');
    assert.equal(blocked.stderr.includes('was NOT restarted'), true, `stderr must warn: ${blocked.stderr}`);
    assert.equal(blocked.stderr.includes('runtimeActivation=ls-token-unavailable'), true, 'stderr must quote the mode');

    const noLs = invoke('install_ls_unavailable', sandbox);
    assert.equal(noLs.error, null, `install without LS raised: ${noLs.error}`);
    assert.equal(noLs.payload.runtimeActivation, 'ls-unavailable');
    assert.equal(noLs.payload.restartRequired, true);
    assert.equal(noLs.stderr.includes('runtimeActivation=ls-unavailable'), true, 'stderr must quote the mode');

    const clean = invoke('install_normal', sandbox);
    assert.equal(clean.error, null, `install on a fresh sandbox raised: ${clean.error}`);
    assert.equal(clean.sandboxed, true, 'install must run against sandbox module paths');
    assert.equal(clean.payload.restartRequired, false, 'a freshly started bootstrap needs no restart flag');
    assert.equal(clean.payload.runtimeActivation, 'bootstrap-started');
    assert.equal(String(clean.payload.status).startsWith('installed'), true, `unexpected status: ${clean.payload.status}`);
    assert.equal(clean.payload.copied, 6, 'every RUNTIME_ITEM must land in the sandbox plugin dir');
    assert.deepEqual(clean.spawn, [true], 'the normal path must spawn the bootstrap sidecar once');
    assert.equal(clean.settings, true, 'the sandbox settings file must be written');
    assert.equal(clean.stderr.includes('was NOT restarted'), false, 'no restart warning on the clean path');
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

