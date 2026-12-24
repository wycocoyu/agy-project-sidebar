import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANAGE = join(REPO, 'manage.py');
const OURS_ID = 'io.github.wycocoyu.agy-project-sidebar.launcher';
const LINUX_MARKER = 'X-Agy-Project-Sidebar-Launcher=true';
const FAKE_PID = 4191234;

const DRIVER = `
import io, json, os, plistlib, signal, sys, tempfile, time
from contextlib import redirect_stdout
from pathlib import Path

sys.path.insert(0, os.environ['AGY_PS_REPO'])
import manage

HOME = Path(os.environ['AGY_PS_SANDBOX']).resolve()
HOST_APP = HOME / 'host' / 'Antigravity.app'
HOST_EXE = HOST_APP / 'Contents' / 'MacOS' / 'Antigravity'
FAKE_PID = int(os.environ['AGY_PS_FAKE_PID'])
SIGTERM = int(signal.SIGTERM)
SIGKILL = int(signal.SIGKILL)
PS_STATE = {'lines': ['']}
OURS_ID = 'io.github.wycocoyu.agy-project-sidebar.launcher'
LINUX_MARKER = 'X-Agy-Project-Sidebar-Launcher=true'


def setup_host():
    (HOST_APP / 'Contents' / 'MacOS').mkdir(parents=True, exist_ok=True)
    if not HOST_EXE.is_file():
        HOST_EXE.write_text('#!/bin/sh\\nexit 0\\n', encoding='utf-8')
        os.chmod(HOST_EXE, 0o755)
    os.environ['AGY_PROJECT_SIDEBAR_APP'] = str(HOST_APP)


class Completed:
    def __init__(self, stdout, returncode=0):
        self.stdout = stdout
        self.returncode = returncode
        self.stderr = ''


def recorder():
    calls = []

    def run_fn(cmd, *args, **kwargs):
        calls.append([str(part) for part in cmd])
        return Completed('\\n'.join(PS_STATE['lines']) + '\\n')
    return calls, run_fn


def ps_lines(lines):
    PS_STATE['lines'] = lines


def probe(alive_pids, signals):
    """Fake os.kill: pid is alive only while it sits in alive_pids."""
    def kill_fn(pid, sig):
        signals.append([pid, int(sig)])
        if pid not in alive_pids:
            raise ProcessLookupError()
    return kill_fn


def emit(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False))


def write_plist(path, bundle_id):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(plistlib.dumps({'CFBundleIdentifier': bundle_id, 'CFBundleExecutable': 'launcher'}))


def _spy(sink):
    def popen_fn(command, **options):
        plain = {}
        for key, value in options.items():
            if key == 'env':
                plain['env_keys'] = sorted(value.keys())
            elif isinstance(value, bool):
                plain[key] = value
            else:
                plain[key] = str(value)
        sink.append({'command': [str(part) for part in command], 'options': plain})
        return type('PseudoProcess', (), {'pid': FAKE_PID})()
    return popen_fn


def case_owns():
    root = HOME / 'owns'
    out = {}

    foreign = root / 'foreign.app'
    write_plist(foreign / 'Contents' / 'Info.plist', 'com.example.someother.app')
    out['foreign_bundle'] = manage.launcher_owns(foreign, 'darwin')

    victim = root / 'victim-contents'
    write_plist(victim / 'Info.plist', OURS_ID)
    linked = root / 'linked.app'
    (linked / 'Contents').parent.mkdir(parents=True, exist_ok=True)
    os.symlink(victim, linked / 'Contents')
    out['contents_symlink'] = manage.launcher_owns(linked, 'darwin')
    out['contents_symlink_victim_alive'] = (victim / 'Info.plist').is_file()

    plain_file = root / 'plain-file.app'
    plain_file.parent.mkdir(parents=True, exist_ok=True)
    plain_file.write_text('not a bundle at all\\n', encoding='utf-8')
    out['file_as_dir'] = manage.launcher_owns(plain_file, 'darwin')

    corrupt = root / 'corrupt.app'
    corrupt_plist = corrupt / 'Contents' / 'Info.plist'
    corrupt_plist.parent.mkdir(parents=True, exist_ok=True)
    corrupt_plist.write_bytes(b'<<corrupt not a plist>>')
    out['corrupt_plist'] = manage.launcher_owns(corrupt, 'darwin')

    out['missing_path'] = manage.launcher_owns(root / 'does-not-exist.app', 'darwin')

    linux_foreign = root / 'foreign.desktop'
    linux_foreign.parent.mkdir(parents=True, exist_ok=True)
    linux_foreign.write_text('[Desktop Entry]\\nName=Antigravity\\nExec=/usr/bin/antigravity\\n', encoding='utf-8')
    out['linux_foreign_script'] = manage.launcher_owns(linux_foreign, 'linux')

    ours = root / 'ours.app'
    write_plist(ours / 'Contents' / 'Info.plist', OURS_ID)
    out['darwin_owned'] = manage.launcher_owns(ours, 'darwin')

    linux_ours = root / 'ours.desktop'
    linux_ours.write_text('[Desktop Entry]\\nName=Antigravity (Debug)\\n' + LINUX_MARKER + '\\n', encoding='utf-8')
    out['linux_owned'] = manage.launcher_owns(linux_ours, 'linux')

    win32_foreign = root / 'foreign.cmd'
    win32_foreign.write_text('@echo off\\r\\nstart antigravity.exe\\r\\n', encoding='utf-8')
    out['win32_foreign_script'] = manage.launcher_owns(win32_foreign, 'win32')

    emit(out)


def case_refuse():
    home = HOME / 'refuse-home'
    base = home / 'Applications'
    target = base / 'Antigravity (Debug).app'
    setup_host()
    out = {}

    write_plist(target / 'Contents' / 'Info.plist', 'com.example.someother.app')
    foreign_bytes = (target / 'Contents' / 'Info.plist').read_bytes()
    try:
        manage.uninstall_launcher(plat='darwin', home=home)
        out['uninstall_foreign_raised'] = False
    except RuntimeError as exc:
        out['uninstall_foreign_raised'] = True
        out['uninstall_foreign_message'] = str(exc)
    out['uninstall_foreign_survives'] = (
        target.is_dir()
        and (target / 'Contents' / 'Info.plist').read_bytes() == foreign_bytes
        and not (target / 'Contents' / 'MacOS').exists()
    )
    out['uninstall_foreign_still_not_ours'] = not manage.launcher_owns(target, 'darwin')

    try:
        manage.install_launcher(plat='darwin', home=home)
        out['install_foreign_raised'] = False
    except RuntimeError as exc:
        out['install_foreign_raised'] = True
        out['install_foreign_message'] = str(exc)
    out['install_foreign_untouched'] = (target / 'Contents' / 'Info.plist').read_bytes() == foreign_bytes

    escaped = HOME / 'escape-victim'
    write_plist(escaped / 'Info.plist', OURS_ID)
    sym_home = HOME / 'sym-home'
    sym_base = sym_home / 'Applications'
    sym_base.mkdir(parents=True, exist_ok=True)
    os.symlink(escaped, sym_base / 'Antigravity (Debug).app')
    try:
        manage.uninstall_launcher(plat='darwin', home=sym_home)
        out['uninstall_symlink_raised'] = False
    except RuntimeError as exc:
        out['uninstall_symlink_raised'] = True
        out['uninstall_symlink_message'] = str(exc)
    out['uninstall_symlink_target_survives'] = (escaped / 'Info.plist').is_file()
    out['uninstall_symlink_link_survives'] = (sym_base / 'Antigravity (Debug).app').is_symlink()

    ours_home = HOME / 'ours-home'
    ours_target = ours_home / 'Applications' / 'Antigravity (Debug).app'
    write_plist(ours_target / 'Contents' / 'Info.plist', OURS_ID)
    res = manage.uninstall_launcher(plat='darwin', home=ours_home)
    out['uninstall_owned_removed'] = bool(res.get('removed'))
    out['uninstall_owned_gone'] = not ours_target.exists()

    emit(out)


def case_quit_timeout():
    calls, run_fn = recorder()
    signals = []
    out = {'raised': False, 'message': None, 'run_calls': calls}
    try:
        manage.quit_and_wait(
            [FAKE_PID], plat='darwin', run_fn=run_fn, sleep_fn=lambda _s: None,
            kill_fn=probe({FAKE_PID}, signals), timeout_s=0.3, force_after_s=0.1,
        )
    except RuntimeError as exc:
        out['raised'] = True
        out['message'] = str(exc)
    out['probed'] = len([entry for entry in signals if entry[1] == 0])
    out['term'] = [entry for entry in signals if entry[1] == SIGTERM]
    out['kill'] = [entry for entry in signals if entry[1] == SIGKILL]
    emit(out)


def case_quit_force():
    calls, run_fn = recorder()
    signals = []
    gone = set()

    def kill_fn(pid, sig):
        signals.append([pid, int(sig)])
        if int(sig) == SIGTERM:
            gone.add(pid)
        if pid in gone:
            raise ProcessLookupError()

    res = manage.quit_and_wait(
        [FAKE_PID], plat='darwin', run_fn=run_fn, sleep_fn=lambda _s: None,
        kill_fn=kill_fn, timeout_s=5.0, force_after_s=0.1,
    )
    emit({
        'stopped': res['stopped'],
        'forced': res['forced'],
        'term': [entry for entry in signals if entry[1] == SIGTERM],
        'kill': [entry for entry in signals if entry[1] == SIGKILL],
        'osascript': [entry for entry in calls if entry and entry[0] == 'osascript'],
    })


def case_quit_clean():
    calls, run_fn = recorder()
    signals = []
    sleeps = []
    res = manage.quit_and_wait(
        [FAKE_PID], plat='darwin', run_fn=run_fn, sleep_fn=lambda s: sleeps.append(s),
        kill_fn=probe(set(), signals), timeout_s=5.0, force_after_s=0.1,
    )
    emit({
        'stopped': res['stopped'],
        'forced': res['forced'],
        'signalled': [entry for entry in signals if entry[1] != 0],
        'osascript': [entry for entry in calls if entry and entry[0] == 'osascript'],
        'final_sleep': sleeps[-1] if sleeps else None,
    })


def case_quit_empty():
    calls, run_fn = recorder()
    res = manage.quit_and_wait([], plat='darwin', run_fn=run_fn, sleep_fn=lambda _s: None,
                               kill_fn=probe(set(), []))
    emit({'stopped': res['stopped'], 'forced': res['forced'], 'run_calls': calls})


def case_launch_skip():
    setup_host()
    popen_calls = []
    calls, run_fn = recorder()
    ps_lines(['  %d %s' % (FAKE_PID, HOST_EXE)])
    buf = io.StringIO()
    with redirect_stdout(buf):
        manage.cmd_launch(relaunch=False, popen_fn=_spy(popen_calls), run_fn=run_fn)
    emit({'payload': json.loads(buf.getvalue()), 'popen_calls': len(popen_calls),
          'osascript': [entry for entry in calls if entry and entry[0] == 'osascript']})


def case_launch_debug_flag():
    setup_host()
    popen_calls = []
    calls, run_fn = recorder()
    ps_lines(['  %d %s --remote-debugging-port=0' % (FAKE_PID, HOST_EXE)])
    buf = io.StringIO()
    with redirect_stdout(buf):
        manage.cmd_launch(relaunch=False, popen_fn=_spy(popen_calls), run_fn=run_fn)
    emit({'payload': json.loads(buf.getvalue()), 'popen_calls': len(popen_calls)})


def case_launch_dry_relaunch():
    setup_host()
    popen_calls = []
    calls, run_fn = recorder()
    ps_lines(['  %d %s' % (FAKE_PID, HOST_EXE)])
    buf = io.StringIO()
    with redirect_stdout(buf):
        manage.cmd_launch(relaunch=True, dry_run=True, popen_fn=_spy(popen_calls), run_fn=run_fn)
    emit({'payload': json.loads(buf.getvalue()), 'popen_calls': len(popen_calls),
          'osascript': [entry for entry in calls if entry and entry[0] == 'osascript']})


def case_launch_timeout_no_spawn():
    setup_host()
    popen_calls = []
    calls, run_fn = recorder()
    ps_lines(['  %d %s' % (FAKE_PID, HOST_EXE)])
    original_alive = manage.pid_alive_via
    original_monotonic = time.monotonic
    ticks = iter([0.0, manage.QUIT_TIMEOUT_S + 1.0])
    time.monotonic = lambda: next(ticks)
    manage.pid_alive_via = lambda kill_fn, pid: True
    message = None
    buf = io.StringIO()
    try:
        with redirect_stdout(buf):
            manage.cmd_launch(relaunch=True, popen_fn=_spy(popen_calls), run_fn=run_fn)
    except RuntimeError as exc:
        message = str(exc)
    finally:
        manage.pid_alive_via = original_alive
        time.monotonic = original_monotonic
    emit({
        'message': message,
        'popen_calls': len(popen_calls),
        'stdout': buf.getvalue(),
        'osascript': [entry for entry in calls if entry and entry[0] == 'osascript'],
        'ps_calls': [entry for entry in calls if entry and entry[0] == 'ps'],
    })


def case_launch_spawns_after_clean_quit():
    setup_host()
    popen_calls = []
    calls, run_fn = recorder()
    ps_lines(['  %d %s' % (FAKE_PID, HOST_EXE)])
    buf = io.StringIO()
    with redirect_stdout(buf):
        manage.cmd_launch(relaunch=True, popen_fn=_spy(popen_calls), run_fn=run_fn)
    emit({'payload': json.loads(buf.getvalue()), 'popen_calls': popen_calls,
          'executable': str(HOST_EXE)})


def case_hint_contracts():
    root = Path(tempfile.mkdtemp(prefix='agy-ps-prof-'))
    scenarios = {
        'absent': None,
        'garbage': 'not-a-port',
        'negative': '-1',
        'unreadable': None,
    }
    out = {'cases': {}, 'ready_hint': None, 'unknown_hint': None, 'launcher_first': None}
    for name, payload in scenarios.items():
        prof = root / name
        prof.mkdir(parents=True, exist_ok=True)
        port_file = prof / manage.DEBUG_PORT_FILENAME
        if name == 'unreadable':
            port_file.mkdir()
        elif payload is not None:
            port_file.write_text(payload, encoding='utf-8')
        os.environ[manage.HOST_PROFILE_ENV] = str(prof)
        state = manage.debug_port_state()
        reason = state['reason']
        out['cases'][name] = {
            'reason': reason,
            'hint': manage.debug_port_hint(state, {'installed': False}, []),
        }
    os.environ.pop(manage.HOST_PROFILE_ENV, None)
    out['ready_hint'] = manage.debug_port_hint(
        {'reason': 'ready', 'port': 9222, 'available': True}, {'installed': False}, [])
    out['unknown_hint'] = manage.debug_port_hint(
        {'reason': 'brand-new-reason', 'port': None, 'available': False}, {'installed': False}, [])
    out['launcher_first'] = manage.debug_port_hint(
        {'reason': 'missing-debug-port', 'port': None, 'available': False},
        {'installed': True, 'path': '/tmp/Antigravity (Debug).app'}, [])
    emit(out)


CASES = {
    'owns': case_owns,
    'refuse': case_refuse,
    'quit_timeout': case_quit_timeout,
    'quit_force': case_quit_force,
    'quit_clean': case_quit_clean,
    'quit_empty': case_quit_empty,
    'launch_skip': case_launch_skip,
    'launch_debug_flag': case_launch_debug_flag,
    'launch_dry_relaunch': case_launch_dry_relaunch,
    'launch_timeout_no_spawn': case_launch_timeout_no_spawn,
    'launch_spawns_after_clean_quit': case_launch_spawns_after_clean_quit,
    'hint_contracts': case_hint_contracts,
}

CASES[sys.argv[1]]()
`;

let pythonBin = null;

function resolvePython() {
  if (pythonBin) {
    return pythonBin;
  }
  for (const candidate of [process.env.PYTHON3, 'python3', '/usr/bin/python3']) {
    if (!candidate) {
      continue;
    }
    const check = spawnSync(candidate, ['-c', 'print(1)'], { encoding: 'utf8', timeout: 20000 });
    if (check.status === 0 && check.stdout.trim() === '1') {
      pythonBin = candidate;
      return pythonBin;
    }
  }
  throw new Error('no usable python3 interpreter found to exercise manage.py guards');
}

function runCase(caseName) {
  const sandbox = mkdtempSync(join(tmpdir(), 'agy-ps-launcher-'));
  const driverPath = join(sandbox, 'driver.py');
  writeFileSync(driverPath, DRIVER, 'utf8');
  try {
    const result = spawnSync(resolvePython(), [driverPath, caseName], {
      encoding: 'utf8',
      timeout: 60000,
      cwd: sandbox,
      env: {
        ...process.env,
        HOME: sandbox,
        AGY_PS_REPO: REPO,
        AGY_PS_SANDBOX: sandbox,
        AGY_PS_FAKE_PID: String(FAKE_PID),
      },
    });
    assert.equal(result.status, 0, `driver ${caseName} exited ${result.status}: ${result.stderr}`);
    return JSON.parse(result.stdout);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
}

const appAsar = join('/Applications', 'Antigravity.app', 'Contents', 'Resources', 'app.asar');
const realLauncher = join(homedir(), 'Applications', 'Antigravity (Debug).app');

function fingerprint(path) {
  try {
    const st = statSync(path);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return 'absent';
  }
}

test('launcher_owns rejects foreign bundles and accepts only its own ownership markers', () => {
  const asarBefore = fingerprint(appAsar);
  const launcherPresent = existsSync(realLauncher);
  const owns = runCase('owns');

  assert.equal(owns.foreign_bundle, false, 'a same-named .app with a foreign bundle id must not be ours');
  assert.equal(owns.contents_symlink, false, 'a symlinked Contents must not be treated as ours');
  assert.equal(owns.contents_symlink_victim_alive, true, 'the directory behind the symlink must be untouched');
  assert.equal(owns.file_as_dir, false, 'a regular file must not pass the darwin bundle check');
  assert.equal(owns.corrupt_plist, false, 'an unparseable Info.plist must not pass the darwin bundle check');
  assert.equal(owns.missing_path, false, 'a non-existent path must not be treated as ours');
  assert.equal(owns.linux_foreign_script, false, 'a foreign .desktop file must not be ours');
  assert.equal(owns.win32_foreign_script, false, 'a foreign .cmd file must not be ours');
  assert.equal(owns.darwin_owned, true, 'our CFBundleIdentifier must be recognised on darwin');
  assert.equal(owns.linux_owned, true, 'our linux marker line must be recognised');

  assert.equal(fingerprint(appAsar), asarBefore, 'app.asar must not have been touched');
  assert.equal(existsSync(realLauncher), launcherPresent, 'the real home launcher must not be created or removed');
});

test('install and uninstall refuse to overwrite or delete a launcher the plugin does not own', () => {
  const res = runCase('refuse');

  assert.equal(res.uninstall_foreign_raised, true, 'uninstall must raise on a foreign-owned launcher');
  assert.match(res.uninstall_foreign_message, /does not own/);
  assert.equal(res.uninstall_foreign_survives, true, 'the foreign bundle must survive byte-for-byte');
  assert.equal(res.uninstall_foreign_still_not_ours, true, 'the refused uninstall must not rewrite the plist');
  assert.equal(res.install_foreign_raised, true, 'install must refuse to overwrite a foreign launcher');
  assert.match(res.install_foreign_message, /Refusing to overwrite/);
  assert.equal(res.install_foreign_untouched, true, 'the refused install must leave the foreign plist alone');
  assert.equal(res.uninstall_symlink_raised, true, 'a symlinked launcher path component must be refused');
  assert.match(res.uninstall_symlink_message, /symlink/i);
  assert.equal(res.uninstall_symlink_target_survives, true, 'the directory behind the symlink must not be deleted');
  assert.equal(res.uninstall_symlink_link_survives, true, 'the symlink itself must not be removed');
  assert.equal(res.uninstall_owned_removed, true, 'a launcher we do own must still be removable');
  assert.equal(res.uninstall_owned_gone, true, 'the owned launcher directory must be gone afterwards');
});

test('quit_and_wait raises once the timeout passes while host PIDs are still alive', () => {
  const res = runCase('quit_timeout');

  assert.equal(res.raised, true, 'a host that will not exit must make quit_and_wait raise');
  assert.match(res.message, /Timed out waiting for Antigravity to exit/);
  assert.ok(res.message.includes(String(FAKE_PID)), 'the raise must name the surviving pid');
  assert.ok(res.term.length >= 1, 'a stalled host must receive SIGTERM at force_after_s');
  assert.equal(res.kill.length, 0, 'quit_and_wait must never escalate to SIGKILL');
  assert.ok(res.probed > res.term.length, 'liveness must keep being probed after the forced SIGTERM');
});

test('quit_and_wait sends the stalled host one SIGTERM and returns when it exits', () => {
  const res = runCase('quit_force');

  assert.equal(res.forced, true, 'a host that only dies after SIGTERM must be reported as forced');
  assert.deepEqual(res.term, [[FAKE_PID, 15]], 'exactly one SIGTERM is sent to the stalled main pid');
  assert.equal(res.kill.length, 0, 'no SIGKILL may be issued');
  assert.deepEqual(res.stopped, [FAKE_PID], 'the stopped list must name the pid that was quit');
  assert.equal(res.osascript.length, 1, 'darwin must ask the app to quit before signalling');
});

test('quit_and_wait returns without signalling a host that already exited', () => {
  const res = runCase('quit_clean');

  assert.equal(res.forced, false, 'a host that exits on its own must not be flagged forced');
  assert.deepEqual(res.stopped, [FAKE_PID]);
  assert.deepEqual(res.signalled, [], 'no signal beyond liveness probes may be sent');
  assert.equal(res.osascript.length, 1);
  assert.equal(res.final_sleep, 0.3, 'a settle delay must run before the caller spawns the host');
});

test('quit_and_wait is a no-op when no host process was found', () => {
  const res = runCase('quit_empty');

  assert.deepEqual(res.stopped, []);
  assert.equal(res.forced, false);
  assert.equal(res.run_calls.length, 0, 'nothing may be run when there is no host to quit');
});

test('launch without --relaunch never spawns while the host runs without the debug port', () => {
  const res = runCase('launch_skip');

  assert.equal(res.payload.launched, false);
  assert.equal(res.payload.skipped, 'already-running');
  assert.deepEqual(res.payload.pids, [FAKE_PID]);
  assert.equal(res.popen_calls, 0, 'the default launch path must never spawn the host');
  assert.equal(res.osascript.length, 0, 'the default launch path must never ask the host to quit');
});

test('launch leaves a host that already holds the debug port alone', () => {
  const res = runCase('launch_debug_flag');

  assert.equal(res.payload.launched, false);
  assert.equal(res.payload.skipped, 'debug-flag-present');
  assert.equal(res.popen_calls, 0, 'a debugging host must not be relaunched on top of itself');
});

test('launch --relaunch --dry-run reports the plan without signalling or spawning', () => {
  const res = runCase('launch_dry_relaunch');

  assert.equal(res.payload.launched, false);
  assert.equal(res.payload.dryRun, true);
  assert.deepEqual(res.payload.quitPids, [FAKE_PID]);
  assert.equal(res.payload.command[1], '--remote-debugging-port=0');
  assert.equal(res.popen_calls, 0);
  assert.equal(res.osascript.length, 0, 'dry-run must not ask the host to quit');
});

test('launch --relaunch never spawns when the host refuses to exit in time', () => {
  const res = runCase('launch_timeout_no_spawn');

  assert.ok(res.message, 'the timeout must propagate out of cmd_launch instead of being swallowed');
  assert.match(res.message, /Timed out waiting for Antigravity to exit/);
  assert.equal(res.popen_calls, 0, 'a host that has not exited must never be replaced by a new instance');
  assert.equal(res.stdout, '', 'no launch result may be printed on the timeout path');
  assert.equal(res.osascript.length, 1, 'the real quit was attempted before giving up');
  assert.equal(res.ps_calls.length, 1, 'the host list must be read once for the launch decision');
});

test('launch --relaunch spawns exactly once after every host pid has exited', () => {
  const res = runCase('launch_spawns_after_clean_quit');

  assert.equal(res.payload.launched, true);
  assert.deepEqual(res.payload.quitPids, [FAKE_PID]);
  assert.equal(res.popen_calls.length, 1, 'the healthy path must spawn once, proving the zero-call guards are live');
  assert.deepEqual(res.popen_calls[0].command, [
    res.executable,
    '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1',
  ]);
  assert.equal(res.popen_calls[0].options.start_new_session, true, 'the spawned host must be detached');
  assert.ok(!res.popen_calls[0].options.env_keys.includes('ELECTRON_RUN_AS_NODE'),
    'ELECTRON_RUN_AS_NODE must be stripped from the spawned host environment');
});

test('launch CLI offers no escape hatch that skips the exit wait', () => {
  const launchHelp = spawnSync(resolvePython(), [MANAGE, 'launch', '--help'], { encoding: 'utf8' });
  assert.equal(launchHelp.status, 0, `launch --help exited ${launchHelp.status}: ${launchHelp.stderr}`);
  const text = launchHelp.stdout;

  assert.ok(text.includes('--relaunch'), 'the explicit opt-in to quitting must stay named');
  assert.ok(text.includes('--restart'), 'the --restart alias must stay, renaming it breaks documented CLI');
  assert.ok(text.includes('--dry-run'), 'the no-touch preview must stay named');
  assert.ok(text.includes('--workspace'), 'the workspace argument must stay named');

  assert.ok(!text.includes('--force'), '--force would bypass quit_and_wait and relaunch a host in use');
  assert.ok(!text.includes('--yes'), '--yes would let scripts skip the exit wait');

  const topHelp = spawnSync(resolvePython(), [MANAGE, '--help'], { encoding: 'utf8' });
  assert.equal(topHelp.status, 0, `--help exited ${topHelp.status}: ${topHelp.stderr}`);
  assert.ok(!topHelp.stdout.includes('--force'), 'no top-level escape hatch either');
});

test('every debug port diagnosis the tool can produce yields actionable text', () => {
  const res = runCase('hint_contracts');
  const reasons = Object.values(res.cases).map((entry) => entry.reason);

  assert.ok(new Set(reasons).size >= 2, `expected distinct reasons, got ${JSON.stringify(reasons)}`);
  assert.ok(!reasons.includes('ready'), 'no scenario here should report a healthy port');
  for (const [name, entry] of Object.entries(res.cases)) {
    assert.ok(typeof entry.hint === 'string' && entry.hint.length > 0,
      `reason ${entry.reason} (${name}) produced no fix guidance`);
    assert.ok(entry.hint.startsWith(entry.reason),
      `hint for ${entry.reason} must name the reason so status is greppable, got: ${entry.hint}`);
    assert.ok(entry.hint.includes('manage.py'), `hint for ${entry.reason} must cite the repair command`);
  }

  assert.equal(res.ready_hint, '', 'a working debug port must produce no fix hint at all');
  assert.ok(res.unknown_hint.startsWith('brand-new-reason'),
    'an unrecognised reason must still be reported, not silently dropped');
  assert.ok(res.launcher_first.includes("open '"), 'the installed launcher must be offered');
  assert.ok(res.launcher_first.indexOf("open '") < res.launcher_first.indexOf('launch --relaunch'),
    'with the launcher installed it must be the first suggestion, ahead of a host relaunch');
  assert.ok(!res.cases.absent.hint.includes("open '"),
    'without the launcher installed no open command may be suggested, so the ordering claim is not vacuous');
});
