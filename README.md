# AGY Project Sidebar

[中文文档](README.zh-CN.md)

No-new-panel **Multi-Select Group By + Topics** extension for Antigravity's official
`Display Options -> Group By` menu and conversation-row context menu, built cleanly with
**AGY Sidecar (`restart_policy: "always"`) + Loopback CDP Runtime UI** (`DevToolsActivePort`).

## Why It Never Disappears on Restart or Update

Legacy web-bundle patches modified `/Applications/Antigravity.app` binaries and injected
regex replacements into minified `main.js`. Every Antigravity auto-update overwrote those
files and invalidated minified symbols.

`agy-project-sidebar` never modifies `/Applications/Antigravity.app`. It runs as a standard
plugin under `~/.gemini/config/plugins/agy-project-sidebar/` and extends Antigravity's
official `Group By` menu directly, cleanly coexisting alongside
[`wycocoyu/agy-context-dashboard`](https://github.com/wycocoyu/agy-context-dashboard).

Antigravity `2.43.1` renamed the `Group By` menu anchors from `group-by-option-*` to
`customize-group-by-option-*`. The plugin matches both spellings, so the injected `Topics`
row still lands on 2.43.x and on the older builds already covered.

## Native in 2.43.1 vs Added by the Plugin

Verified against AGY Desktop `2.43.1` with `agy` CLI `1.6.4`.

**Native, left untouched:**

- `Group By` offers only `Project`, `Status`, `None`

- `Sort By` (`Last Updated`), `Filters`, the `Archived Only` switch and the collapsed
  `Advanced` section

- `sidebar-inbox-mode`, plus drag-to-reorder of sidebar sections
  (`sidebar-section-id`, `sidebar-section-drop-id`)

- The conversation-row context menu itself: `Rename`, `Pin`, `Mark Unread`, `Copy`,
  `Split`, `Archive`, `Delete`

**Added by this plugin:**

- A `Topics` row inside the native `Group By` submenu

- Ordered multi-select on that native menu (`Status + Topics`, `Project + Topics`,
  shown as `1 ✓`, `2 ✓`)

- The nested collapsible tree rendered from the selected dimensions

- Group-level sticky status, and the Inbox actions layered on native Inbox mode

- Topic actions injected into that same row menu, using the native item naming family

Clicking `None` clears the multi-select and hands rendering straight back to native
Antigravity.

## Features

- **No Second Sidebar**: the plugin mounts no panel, search box, or side rail of its own. It
  wraps the native conversation list's renderer in place — delegating straight back to native
  whenever custom grouping is not in use, and restoring the original component on disable —
  keeps the native header and pinned section live, then adds two header buttons (a Topics /
  Inbox view switch and Reveal in sidebar) rendered with the app's own button classes, plus
  the row actions inside native menus.

- **Official Multi-Select `Group By`**: appends `Topics` into the native
  `Display Options -> Group By` submenu (which natively lists only
  `Project / Status / None`) and turns it into an ordered multi-select menu
  (`1 ✓`, `2 ✓`). `Sort By`, `Filters`, `Archived Only` and `Advanced` stay native and
  unchanged.

- **Multi-Level Collapsible Nested Tree**: renders nested hierarchy sections
  (e.g. `In Progress -> MUL-797` and `Idle -> #2814 / Q137 / Standalone`) from
  Antigravity's full SQLite database + `language_server` projects while keeping
  `Pinned Conversations` and the `Conversations` header live.

- **Right-Click Topic Actions**: assign, move, or un-assign a conversation from its own
  row menu, with inline topic naming instead of a dialog. See the section below.

- **Group-Level Sticky Status**: a topic group crosses between `Running` and `Idle` as one
  unit instead of session by session. See the section below.

- **Inbox Actions on Top of Native Inbox**: `Follow-up` pin, `Settle all` and a 24h
  auto-retire, layered over native `sidebar-inbox-mode` rather than replacing it.
  See the section below.

- **Bundled `agy-sidebar-grouping` Skill**: ships a plugin skill
  (`skills/agy-sidebar-grouping`) with a read-only preview CLI so Antigravity agents can
  search historical chats, verify cross-project prefix tokens (`COC-4` vs `Issue 4`), and
  bundle related sessions into a topic without altering titles or timestamps.

- **No npm Packages**: the sidecar runs on Antigravity Helper's bundled Node v24
  (`node:sqlite`, global `WebSocket`) and the Python 3 standard library. The panel binds to
  Antigravity's own `SidecarApp` SDK — the host module when it resolves, otherwise extracted
  from the installed agent binary and cached under the plugin data directory.

## Group-Level Sticky Status

Conversation status is aggregated per topic group, so members no longer migrate between
sections on their own.

- While at least one member of a group is still `Running`, the whole group stays in the
  `Running` section.

- A member that finishes does not sink into `Idle` by itself. It stays inside the group,
  is labelled `Done · held`, and sorts to the tail of the group.

- Once every member of the group is idle, the whole group moves to `Idle` in one step, as
  an atomic unit.

- A new conversation that joins an already-idle group lifts the entire group back into
  `Running`.

- The retirement clock anchors on the moment the group as a whole turned idle, reusing the
  existing 24h auto-retire.

- Stickiness has no toggle. Standalone conversations without a topic do not get it.

- Stickiness applies while status is the outer dimension (`Status + Topics`). With
  `Topics` outer and `Status` inner, rows are sub-sectioned by status inside each group,
  so no cross-section stickiness applies there.

- The per-row `Done · held` badge is visible once the group tail is expanded
  (`▸ Show {n} read idle`); while collapsed, the group header states the held count
  instead (`{n} done · held`).

## Right-Click Topic Actions

Antigravity already gives every conversation row a context menu. The plugin injects its
topic actions into that menu and reuses the native
`conversation-<action>-menu-item` / `conversation-<action>-submenu` naming family, so the
entries sit inside the native menu. The four injected nodes are
`conversation-new-topic-menu-item`, `conversation-move-topic-submenu`,
`conversation-remove-topic-menu-item` and `conversation-move-topic-more-menu-item`.

**Menu items**

- `New topic & assign`: always present, on a grouped or a standalone row alike

- `Move to topic`: a submenu of existing topics, most recently used first, capped at
  8 entries with a trailing `More…` item, shown only once at least one topic exists

- `More…` opens the remaining topics in a plugin-drawn popover (`agy-move-topic-popover`),
  the only surface this feature renders outside the native menu

- `Remove from topic`: its own top-level entry, placed right after `Move to topic`, and it
  stays there even when no topic exists yet so the submenu is absent. It deletes the row's
  explicit override, offers undo, and appears only when such an override exists, since a topic
  inferred from the row title has nothing to remove

**Inline naming instead of a dialog**

- Picking `New topic & assign` turns the group header into an edit field, and adds
  `Topics` to the current `Group By` selection when it is missing, since the header is what
  carries the input

- `Enter` commits; `Esc` restores whatever topic the row had before, so a standalone row
  stays standalone and a row already in a topic goes back to it

- Cancelling also puts the earlier `Group By` selection back; committing keeps `Topics` in it

- A name that matches an existing topic assigns to it rather than creating a duplicate

**Deliberate boundaries**

- No multi-select batch move in the menu; batching stays in the CLI
  (`preview-grouping.mjs apply`)

- Dissolving a topic and renaming a topic are not menu items; they stay CLI / skill flows

- The menu introduces no new storage: it writes the same `topicOverrides` entries the CLI
  writes, so a menu move and a CLI move are interchangeable

- Nothing is written while the inline field is open: the pending name lives in memory only,
  so closing, crashing or reloading mid-naming cannot leave a half-made topic on disk

- If the Sidecar write bridge is missing, the action is refused with a
  `Topic write unavailable` toast rather than rewriting the whole topic map — no topic change
  persists until the injected renderer and the sidecar are back on the same version

- Moving a row changes group membership, which is the input to sticky status: the moved
  conversation then follows the target group's section behaviour

## Inbox Actions on Top of Native

Native `2.43.1` already ships `sidebar-inbox-mode` and section drag-to-reorder, so the
plugin does not rebuild an Inbox. It adds these actions to the native list:

- **`Follow-up` pin**: keep a settled conversation pinned, and keep it out of `Settle all`.

- **`Settle all`**: settle a whole group in one click, with undo, and follow-up-protected
  entries left alone.

- **`24h` auto-retire**: an entry retires automatically 24h after it settled; for a topic
  group the clock starts when the whole group turns idle.

## Compatibility

| Item | Value |
| :--- | :--- |
| Desktop tested | 2.43.1 |
| CLI tested | 1.6.4 |
| Menu anchors | dual-named |
| Bundle edits | 0 |

## Storage Keys and Legacy Spelling

`Topics` is the label of the menu row this plugin adds; a single group is a topic, and the
Sidecar stores them under `topicOverrides`.

- Current `preferences.json` keys: `topicOverrides` and `groupIdleAtMs`

- `requirementOverrides`, and a `groupByDimensions` entry spelled `requirement`, are
  accepted only as legacy input and normalized on read

- Sidecar endpoint: `/api/topic-overrides`

- Topic keys written for a named topic use the `TOPIC:<name>` form

- `req:` inside `collapsedGroupKeys` is an opaque persisted path prefix, not a
  user-visible name, and is deliberately untouched by the rename to `Topics`

- Both anchor spellings resolve through one helper: the plugin prefix-matches
  `group-by-option-*` and `customize-group-by-option-*`, and the row it injects is
  `customize-group-by-option-topic`

## Quick Install

Always work from one checkout directory and run `manage.py` from inside it — `install` copies
the folder the script itself lives in, so an old checkout installs old code.

```bash
git clone https://github.com/wycocoyu/agy-project-sidebar.git
cd agy-project-sidebar
python3 ./manage.py install
```

Manage lifecycle anytime (same directory):

```bash
python3 ./manage.py status
python3 ./manage.py disable
python3 ./manage.py enable
python3 ./manage.py uninstall
```

### Reading the install output

`install` prints JSON. These are the fields worth glancing at:

- `source.dir` and `source.head` — which checkout was copied, so an update that appears to do
  nothing can be traced to the wrong tree

- `status: installed` plus `copied: 6` — the checkout was complete and matched `origin/main`

- `status: installed-unverified-source` — that checkout cannot be compared to the published
  history; `source.reason` is `not-a-git-checkout` or `missing-origin-main`, and a matching
  warning line goes to stderr

- `runtimeActivation` — how the panel actually picked up this build: `bootstrap-started`,
  `host-sidecar-restarted`, `host-sidecar-hot` or `host-sidecar`

- `restartRequired: true` — the files are on disk but the running host sidecar was **not** restarted,
  so the sidebar keeps executing the previous code. `runtimeActivation` names the reason
  (`ls-token-unavailable`, `ls-unavailable`, `host-sidecar-restart-failed`) and stderr repeats it.
  Quit and reopen Antigravity to activate the new build

- `copied: 0` no longer describes a harmless self-install. Running `install` from the installed copy
  raises `RuntimeError` before anything is copied, prints no JSON and exits with code 1, so run
  `manage.py` from your clone instead

### Relaunching the host

Nothing restarts Antigravity by itself. `manage.py status` reports `autoRelaunchDebug: false`
out of the box, and the debug port only returns once you open the generated launcher or run:

```bash
python3 ./manage.py launch --relaunch   # quits the running instance, then relaunches with a debug port
python3 ./manage.py launch --dry-run    # prints what it would do and touches nothing
```

Unattended recovery is opt-in via `manage.py set-auto-relaunch on`. If a scheduled relaunch
fails, the cause surfaces as `inlineIntegration.relaunchFault` (`spawn-failed` or
`script-missing`) rather than quietly burning the cooldown window; `set-auto-relaunch off`
turns it back off.

## Run Tests

```bash
ELECTRON_RUN_AS_NODE=1 "/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper" --test tests/*.test.mjs
```
