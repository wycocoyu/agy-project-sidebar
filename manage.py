#!/usr/bin/env python3
"""Dependency-free lifecycle manager for AGY Project Sidebar."""
import argparse
import json
import os
from pathlib import Path
import plistlib
import re
import shlex
import shutil
import signal
import stat
import subprocess
import sys
import time
import urllib.request

PLUGIN_NAME = 'agy-project-sidebar'
SOURCE = Path(__file__).resolve().parent
MANAGE_SCRIPT = SOURCE / 'manage.py'
HOME = Path.home()
PLUGINS_ROOT = HOME / '.gemini' / 'config' / 'plugins'
PLUGIN_DIR = PLUGINS_ROOT / PLUGIN_NAME
SIDECAR_DATA = HOME / '.gemini' / 'antigravity' / 'sidecar_data' / PLUGIN_NAME
PANEL_DATA = SIDECAR_DATA / 'panel'
SETTINGS_FILE = SIDECAR_DATA / 'settings.json'
OWNER_FILE = PANEL_DATA / 'ownership.json'
HEALTH_FILE = PANEL_DATA / 'integration-state.json'
RUNTIME_ITEMS = ('plugin.json', 'assets', 'compat', 'sidecars', 'skills', 'manage.py')
RESTART_REQUIRED_MODES = ('ls-token-unavailable', 'ls-unavailable', 'host-sidecar-restart-failed')
IGNORE = shutil.ignore_patterns('__pycache__', '*.pyc', '*.log', '.DS_Store', 'data', 'sdk')

DEBUG_ARGS = ('--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1')
DEBUG_PORT_FILENAME = 'DevToolsActivePort'
LAUNCHER_BUNDLE_ID = 'io.github.wycocoyu.agy-project-sidebar.launcher'
LINUX_LAUNCHER_MARKER = 'X-Agy-Project-Sidebar-Launcher=true'
WIN32_LAUNCHER_MARKER = 'REM AGY_PROJECT_SIDEBAR_LAUNCHER_V1'
APP_BUNDLE_NAME = 'Antigravity.app'
APP_EXECUTABLE_NAME = 'Antigravity'
HOST_APP_ENV = 'AGY_PROJECT_SIDEBAR_APP'
HOST_PROFILE_ENV = 'AGY_PROJECT_SIDEBAR_PROFILE'
QUIT_TIMEOUT_S = 25.0
QUIT_FORCE_S = 8.0


def read_json(path: Path, default=None):
    if not path.is_file():
        return {} if default is None else default
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write_json_atomic(path: Path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + '.tmp')
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    os.replace(tmp, path)


def update_settings(patch: dict):
    settings = read_json(SETTINGS_FILE, {})
    if not isinstance(settings, dict):
        settings = {}
    settings.update(patch)
    write_json_atomic(SETTINGS_FILE, settings)
    return settings


def host_platform():
    if sys.platform == 'darwin':
        return 'darwin'
    if os.name == 'nt':
        return 'win32'
    return 'linux'


def profile_dir():
    override = os.environ.get(HOST_PROFILE_ENV)
    if override and override.strip():
        return Path(override).expanduser()
    plat = host_platform()
    if plat == 'darwin':
        return HOME / 'Library' / 'Application Support' / 'Antigravity'
    if plat == 'win32':
        return Path(os.environ.get('APPDATA') or HOME / 'AppData' / 'Roaming') / 'Antigravity'
    return Path(os.environ.get('XDG_CONFIG_HOME') or HOME / '.config') / 'Antigravity'


def debug_port_file():
    return profile_dir() / DEBUG_PORT_FILENAME


def discover_ls():
    try:
        out = subprocess.check_output(
            ['lsof', '-nP', '-iTCP', '-sTCP:LISTEN', '-a', '-c', 'language_'],
            text=True,
            stderr=subprocess.DEVNULL,
        )
    except Exception:
        return None, None
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    empty_token_port = None
    for port in sorted(set(int(m) for m in re.findall(r':(\d+)\s+\(LISTEN\)', out))):
        try:
            html = opener.open(f'http://127.0.0.1:{port}/', timeout=1).read().decode('utf-8', 'ignore')
            m = re.search(r'"csrfToken"\s*:\s*"([^"]*)"', html)
            if not m:
                continue
            if m.group(1):
                return port, m.group(1)
            if empty_token_port is None:
                empty_token_port = port
        except Exception:
            pass
    if empty_token_port is not None:
        return empty_token_port, ''
    return None, None


def call_ls(port, token, method, payload=None):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    req = urllib.request.Request(
        f'http://127.0.0.1:{port}/exa.language_server_pb.LanguageServerService/{method}',
        data=json.dumps(payload or {}).encode('utf-8'),
        headers={'Content-Type': 'application/json', 'x-codeium-csrf-token': token},
        method='POST',
    )
    with opener.open(req, timeout=3) as resp:
        return json.loads(resp.read().decode('utf-8'))


def find_node_runtime():
    if sys.platform == 'darwin':
        helper = bundle_executable(find_app_bundle())
        helper = helper.parent.parent.parent / 'Frameworks' / 'Antigravity Helper.app' / 'Contents' / 'MacOS' / 'Antigravity Helper'
        if helper.is_file():
            env = {**os.environ, 'ELECTRON_RUN_AS_NODE': '1'}
            return [str(helper)], env
    node_bin = shutil.which('node')
    if node_bin:
        return [node_bin], dict(os.environ)
    return None, dict(os.environ)


def pid_alive(pid: int) -> bool:
    if not isinstance(pid, int) or pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def stop_bootstrap_process():
    owner = read_json(OWNER_FILE, None)
    if not owner or owner.get('tier') != 1:
        return
    pid = owner.get('pid')
    if pid_alive(pid):
        try:
            os.kill(pid, signal.SIGTERM)
            for _ in range(20):
                if not pid_alive(pid):
                    break
                time.sleep(0.1)
        except OSError:
            pass


def start_bootstrap_if_needed(restart_if_running: bool = False, popen_fn=subprocess.Popen,
                              discover_ls_fn=None, call_ls_fn=None):
    if discover_ls_fn is None:
        discover_ls_fn = discover_ls
    if call_ls_fn is None:
        call_ls_fn = call_ls
    owner = read_json(OWNER_FILE, None)
    owner_alive = bool(owner and owner.get('tier') == 2 and pid_alive(owner.get('pid')))
    if not restart_if_running and owner_alive:
        return 'host-sidecar'

    port, token = discover_ls_fn()
    if port and token:
        try:
            sidecars = call_ls_fn(port, token, 'GetSidecars', {}).get('sidecars', [])
            entry = next((s for s in sidecars if s.get('sidecarId') == f'{PLUGIN_NAME}/panel'), None)
            if entry:
                was_running = entry.get('status') == 'SIDECAR_STATUS_RUNNING'
                if was_running and not restart_if_running:
                    return 'host-sidecar'
                try:
                    if not was_running:
                        call_ls_fn(port, token, 'ManageSidecar', {'sidecarId': f'{PLUGIN_NAME}/panel', 'action': 'SIDECAR_ACTION_ENABLE'})
                    call_ls_fn(port, token, 'ManageSidecar', {'sidecarId': f'{PLUGIN_NAME}/panel', 'action': 'SIDECAR_ACTION_RESTART'})
                    for _ in range(10):
                        time.sleep(0.3)
                        sidecars2 = call_ls_fn(port, token, 'GetSidecars', {}).get('sidecars', [])
                        entry2 = next((s for s in sidecars2 if s.get('sidecarId') == f'{PLUGIN_NAME}/panel'), None)
                        if entry2 and entry2.get('status') == 'SIDECAR_STATUS_RUNNING':
                            return 'host-sidecar-restarted' if was_running else 'host-sidecar-hot'
                except Exception:
                    pass
        except Exception:
            pass

    if restart_if_running and owner_alive:
        if port is not None and token == '':
            return 'ls-token-unavailable'
        if port is None:
            return 'ls-unavailable'
        return 'host-sidecar-restart-failed'

    stop_bootstrap_process()
    cmd_prefix, env = find_node_runtime()
    if not cmd_prefix:
        return 'no-node-runtime'

    PANEL_DATA.mkdir(parents=True, exist_ok=True)
    log_path = PANEL_DATA / 'bootstrap.log'
    main_mjs = PLUGIN_DIR / 'sidecars' / 'panel' / 'main.mjs'
    with open(log_path, 'ab') as logf:
        popen_fn(
            [*cmd_prefix, str(main_mjs), '--bootstrap'],
            cwd=str(PLUGIN_DIR / 'sidecars' / 'panel'),
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=logf,
            stderr=logf,
            start_new_session=True,
        )
    return 'bootstrap-started'


def git_output(args, cwd: Path):
    try:
        out = subprocess.run(['git', *args], cwd=str(cwd), capture_output=True, text=True, check=False, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    return (out.stdout or '').strip() or None


def source_provenance():
    """Which checkout is being installed, and whether it can be compared to the published history."""
    head = git_output(['rev-parse', '--short', 'HEAD'], SOURCE)
    if head is None:
        return {'dir': str(SOURCE), 'head': None, 'upstream': None, 'verified': False, 'reason': 'not-a-git-checkout'}
    upstream = git_output(['rev-parse', '--short', 'origin/main'], SOURCE)
    if upstream is None:
        return {'dir': str(SOURCE), 'head': head, 'upstream': None, 'verified': False, 'reason': 'missing-origin-main'}
    behind = git_output(['rev-list', '--count', f'{upstream}..{head}'], SOURCE)
    ahead = git_output(['rev-list', '--count', f'{head}..{upstream}'], SOURCE)
    return {
        'dir': str(SOURCE),
        'head': head,
        'upstream': upstream,
        'aheadOfUpstream': int(ahead) if ahead and ahead.isdigit() else None,
        'behindUpstream': int(behind) if behind and behind.isdigit() else None,
        'verified': True,
        'reason': None,
    }


def verify_source_complete():
    missing = [name for name in RUNTIME_ITEMS if not (SOURCE / name).exists()]
    if missing:
        raise RuntimeError(
            f'Source checkout {SOURCE} is missing {missing} from RUNTIME_ITEMS; '
            f'refusing to install an incomplete plugin (an old checkout also leaves manageScript dangling)'
        )


def verify_destination_safe():
    if PLUGIN_DIR.is_symlink():
        raise RuntimeError(f'Refusing to overwrite symlinked plugin directory: {PLUGIN_DIR}')
    if PLUGIN_DIR.exists():
        manifest = read_json(PLUGIN_DIR / 'plugin.json', {})
        if manifest and manifest.get('name') != PLUGIN_NAME:
            raise RuntimeError(f'Unexpected plugin at {PLUGIN_DIR}; refusing overwrite')


def cmd_install(with_launcher: bool = False, popen_fn=subprocess.Popen, discover_ls_fn=None, call_ls_fn=None):
    if SOURCE.resolve() == PLUGIN_DIR.resolve():
        raise RuntimeError(
            f'Refusing to install plugin onto itself ({SOURCE} == {PLUGIN_DIR}); '
            f'run install from a repository checkout instead'
        )
    provenance = source_provenance()
    verify_source_complete()
    verify_destination_safe()
    PLUGIN_DIR.mkdir(parents=True, exist_ok=True)
    copied = []
    for name in RUNTIME_ITEMS:
        src = SOURCE / name
        dst = PLUGIN_DIR / name
        if src.resolve() == dst.resolve():
            # a destination entry that resolves back into the checkout makes shutil raise SameFileError
            continue
        if src.is_dir():
            shutil.copytree(src, dst, dirs_exist_ok=True, ignore=IGNORE)
        else:
            shutil.copy2(src, dst)
        copied.append(name)
    settings = update_settings({'enabled': True, 'manageScript': str(PLUGIN_DIR / 'manage.py')})
    mode = start_bootstrap_if_needed(restart_if_running=True, popen_fn=popen_fn, discover_ls_fn=discover_ls_fn, call_ls_fn=call_ls_fn)
    launcher = install_launcher() if with_launcher else None
    print(json.dumps({
        'status': 'installed' if provenance['verified'] else 'installed-unverified-source',
        'pluginDir': str(PLUGIN_DIR),
        'source': provenance,
        'copied': len(copied),
        'copiedItems': copied,
        'runtimeActivation': mode,
        'restartRequired': mode in RESTART_REQUIRED_MODES,
        'launcher': launcher,
        'autoRelaunchDebug': settings.get('autoRelaunchDebug', False) is True,
        'note': 'Sidecar plugin installed cleanly with zero Antigravity app-bundle edits; survives restarts & updates.',
    }, ensure_ascii=False, indent=2))
    if mode in RESTART_REQUIRED_MODES:
        print(
            f'warning: the already-running host sidecar was NOT restarted (runtimeActivation={mode}); '
            f'the new plugin code is on disk but inactive until Antigravity is restarted yourself.',
            file=sys.stderr,
        )
    if not provenance['verified']:
        print(
            f"warning: source-unverified ({provenance['reason']}) at {provenance['dir']}: "
            f"installed code cannot be compared to origin/main, so a stale checkout is possible.",
            file=sys.stderr,
        )


def cmd_set_enabled(enabled: bool):
    settings = update_settings({'enabled': enabled})
    print(json.dumps({
        'enabled': enabled,
        'settingsFile': str(SETTINGS_FILE),
        'autoRelaunchDebug': settings.get('autoRelaunchDebug', False) is True,
    }, indent=2))


def cmd_uninstall():
    verify_destination_safe()
    update_settings({'enabled': False, 'autoRelaunchDebug': False})
    stop_bootstrap_process()
    if PLUGIN_DIR.exists():
        shutil.rmtree(PLUGIN_DIR)
    launcher = uninstall_launcher()
    print(json.dumps({
        'status': 'uninstalled',
        'pluginDir': str(PLUGIN_DIR),
        'launcher': launcher,
    }, indent=2))


def is_link(path: Path) -> bool:
    try:
        return stat.S_ISLNK(path.lstat().st_mode)
    except OSError:
        return False


def find_app_bundle() -> Path:
    override = os.environ.get(HOST_APP_ENV)
    if override and override.strip():
        return Path(override).expanduser()
    for candidate in (Path('/Applications') / APP_BUNDLE_NAME, HOME / 'Applications' / APP_BUNDLE_NAME):
        if candidate.is_dir():
            return candidate
    return Path('/Applications') / APP_BUNDLE_NAME


def bundle_executable(bundle: Path) -> Path:
    return bundle / 'Contents' / 'MacOS' / APP_EXECUTABLE_NAME


def launcher_base_dir(plat=None, home=HOME) -> Path:
    plat = plat or host_platform()
    if plat == 'darwin':
        return home / 'Applications'
    if plat == 'win32':
        return Path(os.environ.get('LOCALAPPDATA') or home / 'AppData' / 'Local') / PLUGIN_NAME
    return home / '.local' / 'share' / 'applications'


def launcher_path(plat=None, home=HOME) -> Path:
    plat = plat or host_platform()
    base = launcher_base_dir(plat, home)
    if plat == 'darwin':
        return base / 'Antigravity (Debug).app'
    if plat == 'win32':
        return base / 'Launch Antigravity (Debug).cmd'
    return base / 'agy-project-sidebar-debug.desktop'


def verify_launcher_target_safe(target: Path, base: Path):
    base = Path(base).expanduser()
    target = Path(target).expanduser()
    try:
        relative = target.relative_to(base)
    except ValueError:
        raise RuntimeError(f'Launcher path is outside its base directory: {target}')
    cursor = base
    for part in relative.parts:
        cursor = cursor / part
        if is_link(cursor):
            raise RuntimeError(f'Refusing symlinked launcher path component: {cursor}')
    if base.exists() and target.exists() and not target.resolve().is_relative_to(base.resolve()):
        raise RuntimeError(f'Launcher path resolves outside its base directory: {target}')


def launcher_owns(target: Path, plat=None) -> bool:
    plat = plat or host_platform()
    if not target.exists():
        return False
    if plat == 'darwin':
        contents = target / 'Contents'
        plist_path = contents / 'Info.plist'
        if not target.is_dir() or is_link(contents) or is_link(plist_path) or not plist_path.is_file():
            return False
        try:
            payload = plistlib.loads(plist_path.read_bytes())
        except Exception:
            return False
        return isinstance(payload, dict) and payload.get('CFBundleIdentifier') == LAUNCHER_BUNDLE_ID
    if not target.is_file():
        return False
    marker = LINUX_LAUNCHER_MARKER if plat == 'linux' else WIN32_LAUNCHER_MARKER
    try:
        text = target.read_text(encoding='utf-8-sig', errors='replace')
    except OSError:
        return False
    return any(line.strip() == marker for line in text.splitlines())


def inspect_launcher(plat=None, home=HOME):
    plat = plat or host_platform()
    target = launcher_path(plat, home)
    state = {'installed': False, 'path': str(target), 'platform': plat}
    try:
        verify_launcher_target_safe(target, launcher_base_dir(plat, home))
        state['installed'] = launcher_owns(target, plat)
    except RuntimeError as exc:
        state['error'] = str(exc)
    return state


def desktop_executable(plat=None, bundle=None) -> Path:
    plat = plat or host_platform()
    bundle = bundle or find_app_bundle()
    if plat == 'darwin':
        return bundle_executable(bundle)
    root = bundle.parent if bundle.name.endswith('.app') else bundle
    names = ('Antigravity.exe', 'antigravity.exe') if plat == 'win32' else ('antigravity', 'Antigravity')
    for name in names:
        candidate = root / name
        if candidate.is_file():
            return candidate
    return root / names[0]


def launcher_script(plat=None, bundle=None) -> str:
    plat = plat or host_platform()
    bundle = bundle or find_app_bundle()
    if plat == 'darwin':
        if not bundle.is_dir():
            raise RuntimeError(f'Antigravity app bundle not found: {bundle}')
        return darwin_launcher_script(bundle)
    executable = desktop_executable(plat, bundle.parent if bundle.name.endswith('.app') else bundle)
    if not executable.is_file():
        raise RuntimeError(f'Antigravity executable not found: {executable}')
    return win32_launcher_script(executable) if plat == 'win32' else linux_launcher_script(executable)


def darwin_launcher_script(bundle: Path) -> str:
    quoted_bundle = shlex.quote(str(bundle))
    applescript_bundle = str(bundle).replace('\\', '\\\\').replace('"', '\\"')
    quit_script = shlex.quote(f'tell application "{applescript_bundle}" to quit')
    debug_flags = ' '.join(DEBUG_ARGS)
    return (
        '#!/bin/sh\n'
        f'# {LINUX_LAUNCHER_MARKER}\n'
        'set -u\n'
        'unset ELECTRON_RUN_AS_NODE\n'
        "for _var in $(env | awk -F= '/^ANTIGRAVITY_[A-Za-z0-9_]*=/ {print $1}'); do\n"
        '  unset "$_var"\n'
        'done\n\n'
        f'BUNDLE={quoted_bundle}\n'
        f'TARGET_EXE="$BUNDLE/Contents/MacOS/{APP_EXECUTABLE_NAME}"\n\n'
        'MATCHES=$(ps axo pid=,command= | awk -v exe="$TARGET_EXE" \'\n'
        '  { pid = $1; cmd = $0\n'
        '    sub(/^[ \\t]*[0-9]+[ \\t]+/, "", cmd)\n'
        '    if (substr(cmd, 1, length(exe)) == exe &&\n'
        '        (length(cmd) == length(exe) || substr(cmd, length(exe) + 1, 1) == " ") &&\n'
        '        index(cmd, "--type=") == 0)\n'
        '      print pid (index(cmd, "--remote-debugging-port") > 0 ? " DEBUG" : " NODEBUG")\n'
        '  }\')\n\n'
        'if [ -z "$MATCHES" ]; then\n'
        f'  exec open -a "$BUNDLE" --args {debug_flags} "$@"\n'
        'fi\n\n'
        'case "$MATCHES" in\n'
        '  *" DEBUG"*) exec open -a "$BUNDLE" ;;\n'
        'esac\n\n'
        'if ! osascript -e \'display dialog "Antigravity is running without --remote-debugging-port.\\n\\nQuit and relaunch it with the debug port enabled?" buttons {"Cancel", "Relaunch"} default button "Relaunch" with title "Antigravity (Debug)"\' >/dev/null 2>&1; then\n'
        '  exit 0\n'
        'fi\n\n'
        "PIDS=$(printf '%s\\n' \"$MATCHES\" | awk '{print $1}')\n"
        f'osascript -e {quit_script} >/dev/null 2>&1 || true\n\n'
        'ticks=0\n'
        'while [ "$ticks" -lt 100 ]; do\n'
        '  alive=""\n'
        '  for pid in $PIDS; do\n'
        '    kill -0 "$pid" 2>/dev/null && alive="$alive $pid"\n'
        '  done\n'
        '  [ -z "$alive" ] && break\n'
        '  if [ "$ticks" -eq 64 ]; then\n'
        '    for pid in $alive; do kill -TERM "$pid" 2>/dev/null || true; done\n'
        '  fi\n'
        '  sleep 0.25\n'
        '  ticks=$((ticks + 1))\n'
        'done\n\n'
        'for pid in $PIDS; do\n'
        '  if kill -0 "$pid" 2>/dev/null; then\n'
        '    osascript -e \'display alert "Antigravity did not exit in time" message "Close Antigravity manually and try again." as warning\' >/dev/null 2>&1 || true\n'
        '    exit 1\n'
        '  fi\n'
        'done\n\n'
        'sleep 0.3\n'
        f'exec open -a "$BUNDLE" --args {debug_flags} "$@"\n'
    )


def linux_launcher_script(executable: Path) -> str:
    escaped_exe = str(executable).replace('\\', '\\\\').replace('"', '\\"')
    debug_flags = ' '.join(DEBUG_ARGS)
    return (
        '[Desktop Entry]\n'
        'Type=Application\n'
        'Name=Antigravity (Debug)\n'
        'Comment=Launch Antigravity with the loopback debug port enabled\n'
        f'Exec="{escaped_exe}" {debug_flags} %U\n'
        'Icon=antigravity\n'
        'Terminal=false\n'
        'Categories=Development;IDE;\n'
        'StartupNotify=true\n'
        f'{LINUX_LAUNCHER_MARKER}\n'
    )


def win32_launcher_script(executable: Path) -> str:
    exe_str = str(executable)
    if any(ch in exe_str for ch in '\r\n\x00"'):
        raise RuntimeError('Antigravity executable path contains unsupported control characters or quotes.')
    ps_exe = exe_str.replace("'", "''")
    arg_list = ','.join(f"'{arg}'" for arg in DEBUG_ARGS)
    lines = [
        '@echo off',
        WIN32_LAUNCHER_MARKER,
        'set "ELECTRON_RUN_AS_NODE="',
        (
            'powershell.exe -NoProfile -WindowStyle Hidden -Command '
            f'"Start-Process -FilePath \'{ps_exe}\' -ArgumentList {arg_list} -WindowStyle Normal"'
        ),
    ]
    return '\r\n'.join(lines) + '\r\n'


def install_launcher(dry_run: bool = False, plat=None, home=HOME):
    plat = plat or host_platform()
    bundle = find_app_bundle()
    target = launcher_path(plat, home)
    verify_launcher_target_safe(target, launcher_base_dir(plat, home))
    script = launcher_script(plat, bundle)
    if launcher_owns(target, plat):
        return {'installed': True, 'alreadyInstalled': True, 'path': str(target), 'platform': plat}
    if target.exists():
        raise RuntimeError(f'Refusing to overwrite a launcher this plugin does not own: {target}')
    if dry_run:
        return {'installed': False, 'dryRun': True, 'path': str(target), 'platform': plat, 'scriptLines': len(script.splitlines())}
    if plat == 'darwin':
        contents = target / 'Contents'
        macos = contents / 'MacOS'
        resources = contents / 'Resources'
        macos.mkdir(parents=True, exist_ok=True)
        resources.mkdir(parents=True, exist_ok=True)
        plist = {
            'CFBundleIdentifier': LAUNCHER_BUNDLE_ID,
            'CFBundleName': 'Antigravity (Debug)',
            'CFBundleDisplayName': 'Antigravity (Debug)',
            'CFBundleExecutable': 'launcher',
            'CFBundlePackageType': 'APPL',
            'NSHighResolutionCapable': True,
        }
        icon_source = bundle / 'Contents' / 'Resources' / 'icon.icns'
        icon_target = resources / 'icon.icns'
        if icon_source.is_file() and not is_link(icon_target):
            shutil.copy2(icon_source, icon_target)
            plist['CFBundleIconFile'] = 'icon.icns'
        (contents / 'Info.plist').write_bytes(plistlib.dumps(plist))
        launcher_exec = macos / 'launcher'
        launcher_exec.write_text(script, encoding='utf-8')
        os.chmod(launcher_exec, 0o755)
        codesign = shutil.which('codesign')
        if codesign:
            subprocess.run([codesign, '--force', '--sign', '-', str(target)], capture_output=True, text=True, check=False)
    else:
        launcher_base_dir(plat, home).mkdir(parents=True, exist_ok=True)
        if plat == 'win32':
            target.write_bytes(script.encode('utf-8'))
        else:
            target.write_text(script, encoding='utf-8')
            os.chmod(target, 0o755)
    return {'installed': True, 'alreadyInstalled': False, 'path': str(target), 'platform': plat}


def uninstall_launcher(dry_run: bool = False, plat=None, home=HOME):
    plat = plat or host_platform()
    target = launcher_path(plat, home)
    verify_launcher_target_safe(target, launcher_base_dir(plat, home))
    if not target.exists():
        return {'removed': False, 'installed': False, 'path': str(target), 'platform': plat}
    if not launcher_owns(target, plat):
        raise RuntimeError(f'Refusing to remove a launcher this plugin does not own: {target}')
    if dry_run:
        return {'removed': False, 'dryRun': True, 'path': str(target), 'platform': plat}
    if plat == 'darwin':
        shutil.rmtree(target)
    else:
        target.unlink()
    return {'removed': True, 'path': str(target), 'platform': plat}


def parse_main_processes(output, executable, current_pid=None):
    """Main browser processes only; renderer/GPU/helper children are excluded."""
    rows = []
    for line in str(output or '').splitlines():
        parts = line.lstrip().split(None, 1)
        if len(parts) < 2 or not parts[0].isdigit():
            continue
        command = parts[1]
        if '--type=' in command or 'Antigravity Helper' in command or 'crashpad' in command:
            continue
        if command == executable or command.startswith(executable + ' '):
            rows.append({'pid': int(parts[0]), 'debugFlag': '--remote-debugging-port' in command})
    if current_pid:
        rows = [row for row in rows if row['pid'] != current_pid]
    return rows


def host_processes(run_fn=subprocess.run):
    plat = host_platform()
    if plat in ('darwin', 'linux'):
        try:
            res = run_fn(['ps', 'axo', 'pid=,command='], capture_output=True, text=True, check=False, timeout=10)
        except Exception:
            return []
        if getattr(res, 'returncode', 0) != 0:
            return []
        return parse_main_processes(res.stdout, str(desktop_executable(plat)), os.getpid())
    try:
        res = run_fn(
            ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
             "Get-CimInstance Win32_Process -Filter \"Name='Antigravity.exe'\" "
             '| Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress'],
            capture_output=True, text=True, check=False, timeout=20,
        )
    except Exception:
        return []
    text = (getattr(res, 'stdout', '') or '').strip()
    if not text or text == 'null':
        return []
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        return []
    rows = []
    for item in parsed if isinstance(parsed, list) else [parsed]:
        if not isinstance(item, dict):
            continue
        pid, command = item.get('ProcessId'), str(item.get('CommandLine') or '')
        if isinstance(pid, int) and pid != os.getpid() and '--type=' not in command:
            rows.append({'pid': pid, 'debugFlag': '--remote-debugging-port' in command})
    return rows


def debug_port_state():
    file_path = debug_port_file()
    state = {
        'file': str(file_path),
        'profile': str(profile_dir()),
        'available': False,
        'port': None,
        'reason': None,
        'pidExitWaitSeconds': QUIT_TIMEOUT_S,
    }
    if not file_path.is_file():
        state['reason'] = 'missing-debug-port'
        return state
    try:
        first_line = file_path.read_text(encoding='utf-8', errors='replace').splitlines()[0].strip()
    except (OSError, IndexError):
        state['reason'] = 'debug-port-unreadable'
        return state
    if not first_line.isdigit() or not 1 <= int(first_line) <= 65535:
        state['reason'] = 'debug-port-invalid'
        return state
    port = int(first_line)
    state['port'] = port
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(f'http://127.0.0.1:{port}/json/list', timeout=2) as resp:
            resp.read(512)
        state['available'] = True
        state['reason'] = 'ready'
    except Exception:
        state['reason'] = 'debug-port-stale'
    return state


def debug_port_hint(port_state, launcher_state, processes):
    if port_state['reason'] == 'ready':
        return ''
    reason = port_state['reason']
    if reason == 'debug-port-stale':
        return (f"{reason}: profile port {port_state['port']} does not answer /json/list. "
                f'Quit Antigravity completely, then run: python3 {MANAGE_SCRIPT} launch')
    commands = [f'python3 {MANAGE_SCRIPT} launch --relaunch', f'python3 {MANAGE_SCRIPT} install-launcher']
    if launcher_state.get('installed'):
        commands.insert(0, f'open {shlex.quote(launcher_state["path"])}')
    running = ' running without' if processes and not any(row['debugFlag'] for row in processes) else ''
    return (f"{reason}: {DEBUG_PORT_FILENAME} is absent and Antigravity is{running} "
            f"--remote-debugging-port. Fix: {'  |  '.join(commands)}")


def cmd_status():
    installed = (PLUGIN_DIR / 'plugin.json').is_file()
    settings = read_json(SETTINGS_FILE, {'enabled': True})
    if not isinstance(settings, dict):
        settings = {'enabled': True}
    owner = read_json(OWNER_FILE, None)
    health = read_json(HEALTH_FILE, None)
    port_state = debug_port_state()
    launcher_state = inspect_launcher()
    processes = host_processes()
    sidecar_info = None
    port, token = discover_ls()
    if port and token:
        try:
            sidecars = call_ls(port, token, 'GetSidecars', {}).get('sidecars', [])
            sidecar_info = next((s for s in sidecars if s.get('sidecarId') == f'{PLUGIN_NAME}/panel'), None)
        except Exception:
            pass
    payload = {
        'installed': installed,
        'enabled': settings.get('enabled', True) is not False,
        'pluginDir': str(PLUGIN_DIR),
        'owner': owner,
        'ownerAlive': bool(owner and pid_alive(owner.get('pid'))),
        'hostSidecarStatus': sidecar_info.get('status') if sidecar_info else None,
        'inlineIntegration': health,
        'debugPort': port_state,
        'launcher': launcher_state,
        'host': {
            'bundle': str(find_app_bundle()),
            'running': bool(processes),
            'mainPids': [row['pid'] for row in processes],
            'debugFlagPresent': any(row['debugFlag'] for row in processes),
        },
        'autoRelaunchDebug': settings.get('autoRelaunchDebug', False) is True,
        'relaunchGuard': read_json(PANEL_DATA / 'debug-relaunch-guard.json', None),
    }
    if port_state['reason'] != 'ready':
        payload['debugPortHint'] = debug_port_hint(port_state, launcher_state, processes)
    print(json.dumps(payload, ensure_ascii=False, indent=2))
    if port_state['reason'] != 'ready':
        print(f"fix: {payload['debugPortHint']}", file=sys.stderr)


def cmd_set_auto_relaunch(enabled: bool):
    settings = update_settings({'autoRelaunchDebug': bool(enabled)})
    print(json.dumps({
        'autoRelaunchDebug': settings.get('autoRelaunchDebug', False) is True,
        'settingsFile': str(SETTINGS_FILE),
        'note': 'The sidecar relaunches Antigravity only when DevToolsActivePort is missing, with a 60s cooldown.',
    }, indent=2))


def pid_alive_via(kill_fn, pid: int) -> bool:
    try:
        kill_fn(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def send_signal(kill_fn, pid: int, sig):
    try:
        kill_fn(pid, sig)
    except OSError:
        return False
    return True


def quit_and_wait(pids, plat=None, run_fn=subprocess.run, sleep_fn=time.sleep, kill_fn=os.kill,
                  timeout_s=QUIT_TIMEOUT_S, force_after_s=QUIT_FORCE_S):
    """Quit the running host and return only after every main PID has exited."""
    plat = plat or host_platform()
    remaining = list(pids)
    if not remaining:
        return {'stopped': [], 'forced': False}
    if plat == 'darwin':
        bundle_str = str(find_app_bundle()).replace('\\', '\\\\').replace('"', '\\"')
        run_fn(['osascript', '-e', f'tell application "{bundle_str}" to quit'],
               capture_output=True, text=True, check=False)
    elif plat == 'win32':
        for pid in remaining:
            run_fn(['taskkill', '/PID', str(pid)], capture_output=True, text=True, check=False)
    else:
        for pid in remaining:
            send_signal(kill_fn, pid, signal.SIGTERM)

    started = time.monotonic()
    forced = False
    while True:
        if plat == 'win32':
            alive = {row['pid'] for row in host_processes(run_fn)}
            remaining = [pid for pid in remaining if pid in alive]
        else:
            remaining = [pid for pid in remaining if pid_alive_via(kill_fn, pid)]
        if not remaining:
            break
        elapsed = time.monotonic() - started
        if elapsed >= timeout_s:
            raise RuntimeError(f'Timed out waiting for Antigravity to exit; still running: {remaining}')
        if not forced and elapsed >= force_after_s:
            forced = True
            if plat == 'win32':
                for pid in remaining:
                    run_fn(['taskkill', '/F', '/PID', str(pid)], capture_output=True, text=True, check=False)
            else:
                for pid in remaining:
                    send_signal(kill_fn, pid, signal.SIGTERM)
        sleep_fn(0.25)
    sleep_fn(0.3)
    return {'stopped': list(pids), 'forced': forced}


def clean_child_env(source_env=None):
    env = dict(os.environ if source_env is None else source_env)
    env.pop('ELECTRON_RUN_AS_NODE', None)
    for key in [key for key in env if key.startswith('ANTIGRAVITY_')]:
        env.pop(key, None)
    return env


def cmd_launch(relaunch=False, dry_run=False, workspace=None, popen_fn=subprocess.Popen, run_fn=subprocess.run):
    plat = host_platform()
    bundle = find_app_bundle()
    if plat == 'darwin' and not bundle.is_dir():
        raise RuntimeError(f'Antigravity app bundle not found: {bundle}')
    executable = str(desktop_executable(plat, bundle))
    if not Path(executable).is_file():
        raise RuntimeError(f'Antigravity executable not found: {executable}')
    processes = host_processes(run_fn)
    pids = [row['pid'] for row in processes]

    if pids and any(row['debugFlag'] for row in processes):
        print(json.dumps({'launched': False, 'skipped': 'debug-flag-present', 'pids': pids,
                          'note': 'Antigravity already runs with the loopback debug port.'}, indent=2))
        return
    if pids and not relaunch:
        print(json.dumps({'launched': False, 'skipped': 'already-running', 'pids': pids,
                          'note': f'Antigravity runs without the debug port. Re-run with --relaunch to quit it first.'}, indent=2))
        return

    stopped = {'stopped': [], 'forced': False}
    if pids:
        stopped = {'stopped': pids, 'forced': False, 'dryRun': True} if dry_run else quit_and_wait(pids, plat, run_fn)

    command = [executable, *DEBUG_ARGS]
    if workspace:
        command.append(str(Path(workspace).expanduser().resolve()))
    if dry_run:
        print(json.dumps({
            'launched': False,
            'dryRun': True,
            'quitPids': stopped['stopped'],
            'command': command,
            'envStripped': ['ELECTRON_RUN_AS_NODE', 'ANTIGRAVITY_*'],
            'note': 'No process was signalled and no application was launched.',
        }, indent=2))
        return

    options = {'stdin': subprocess.DEVNULL, 'stdout': subprocess.DEVNULL, 'stderr': subprocess.DEVNULL,
               'env': clean_child_env()}
    if plat == 'win32':
        options['creationflags'] = getattr(subprocess, 'DETACHED_PROCESS', 0x00000008) | getattr(
            subprocess, 'CREATE_NEW_PROCESS_GROUP', 0x00000200)
    else:
        options['start_new_session'] = True
    process = popen_fn(command, **options)
    print(json.dumps({
        'launched': True,
        'command': command,
        'pid': getattr(process, 'pid', None),
        'quitPids': stopped['stopped'],
        'waitForPidExit': True,
    }, indent=2))


def main():
    parser = argparse.ArgumentParser(description='AGY Project Sidebar lifecycle manager')
    sub = parser.add_subparsers(dest='action', required=True)
    p = sub.add_parser('install')
    p.add_argument('--with-launcher', action='store_true',
                   help='Also create the Antigravity (Debug) launcher that enables the loopback debug port')
    for action in ('uninstall', 'enable', 'disable', 'status'):
        sub.add_parser(action)
    p = sub.add_parser('install-launcher', help='Create a launcher that starts Antigravity with the loopback debug port')
    p.add_argument('--dry-run', action='store_true', help='Report the planned launcher without writing any file')
    p = sub.add_parser('uninstall-launcher', help='Remove the debug-port launcher created by this plugin')
    p.add_argument('--dry-run', action='store_true', help='Report the launcher that would be removed')
    p = sub.add_parser('launch', help='Launch Antigravity with the loopback debug port enabled')
    p.add_argument('--relaunch', '--restart', action='store_true',
                   help='Quit every running Antigravity main process before launching')
    p.add_argument('--dry-run', action='store_true',
                   help='Print the planned quit and launch commands without touching any process')
    p.add_argument('--workspace', help='Optional workspace folder to open')
    p = sub.add_parser('set-auto-relaunch', help='Let the sidecar relaunch Antigravity when the debug port is missing')
    p.add_argument('state', choices=('on', 'off'))
    args = parser.parse_args()
    try:
        if args.action == 'install':
            cmd_install(with_launcher=args.with_launcher)
        elif args.action == 'enable':
            cmd_set_enabled(True)
        elif args.action == 'disable':
            cmd_set_enabled(False)
        elif args.action == 'uninstall':
            cmd_uninstall()
        elif args.action == 'status':
            cmd_status()
        elif args.action == 'install-launcher':
            print(json.dumps(install_launcher(dry_run=args.dry_run), ensure_ascii=False, indent=2))
        elif args.action == 'uninstall-launcher':
            print(json.dumps(uninstall_launcher(dry_run=args.dry_run), ensure_ascii=False, indent=2))
        elif args.action == 'launch':
            cmd_launch(relaunch=args.relaunch, dry_run=args.dry_run, workspace=args.workspace)
        elif args.action == 'set-auto-relaunch':
            cmd_set_auto_relaunch(args.state == 'on')
    except Exception as exc:
        print(f'agy-project-sidebar: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
