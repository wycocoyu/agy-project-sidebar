# AGY Project Sidebar

[中文文档](README.md)

No-new-panel **Multi-Select Group By + Topics** extension for Antigravity's official
`Display Options -> Group By` menu and conversation-row context menu, built cleanly with
**AGY Sidecar (`restart_policy: "always"`) + Loopback CDP Runtime UI** (`DevToolsActivePort`).

<div align="center">

<img src="docs/assets/hero-zh.png" width="100%" alt="AGY Project Sidebar overview: native sidebar in-place enhancement, ordered multi-select Group By, and single-section topic tree" />

<sub>Illustrative UI & architecture diagrams rendered directly by `tools/render-assets.mjs`.</sub>

</div>

<table>
<tr><th width="50%">Group-Level Sticky Status + Inbox Overlay</th><th width="50%">Context Menu Topic Actions + Inline Naming</th></tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/sticky-and-inbox-zh.png" width="100%" alt="Group-level sticky status flow and Inbox overlay actions" /></td>
<td width="50%" valign="top"><img src="docs/assets/context-menu-zh.png" width="100%" alt="Conversation row context menu topic actions and inline header naming" /></td>
</tr>
</table>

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

<div align="center">

<img src="docs/assets/architecture-zh.png" width="100%" alt="AGY Project Sidebar non-invasive 3-layer architecture" />

</div>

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

- The nested collapsible tree rendered from the selected dimensions, with single-section
  topic grouping, pinned topics, and in-topic conversation pinning

- Group-level sticky status, and the Inbox actions layered on native Inbox mode

- Topic and Inbox actions injected into that same row menu, using the native item naming family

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
  `Pinned Conversations` and the `Conversations` header live. Each topic stays in a single
  section and supports pinned topics, in-topic conversation pinning, and a topic header `···` menu.

- **Right-Click Topic & Inbox Actions**: assign, move, pin in topic, un-assign, or settle/follow-up
  a conversation from its own row menu, with inline topic naming instead of a dialog.

- **Group-Level Sticky Status**: a topic group crosses between `Running` and `Idle` as one
  unit instead of session by session.

- **Inbox** supports follow-ups, settling read items and a compact view of the latest conversation.
  Unread results stay until you read or settle them.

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

- Hover over the topic name for waiting, running and unread counts, plus the most recently
  updated conversation and its relative timestamp. The summary uses local data.

- Stickiness has no toggle. Standalone conversations without a topic do not get it.

- Stickiness applies while status is the outer dimension (`Status + Topics`). With
  `Topics` outer and `Status` inner, rows are sub-sectioned by status inside each group,
  so no cross-section stickiness applies there.

- The per-row `Done · held` badge is visible once the group tail is expanded; while collapsed,
  the group header states the held count instead (`{n} done · held`).

## Right-Click Topic Actions

Antigravity already gives every conversation row a context menu. The plugin injects its
topic actions into that menu and reuses the native
`conversation-<action>-menu-item` / `conversation-<action>-submenu` naming family, so the
entries sit inside the native menu.

**Menu items**

- `New topic & assign`: always present, on a grouped or a standalone row alike

- `Move to topic`: a submenu of existing topics, most recently used first, capped at
  8 entries with a trailing `More…` item, shown only once at least one topic exists

- `More…`: opens the remaining topics in a plugin-drawn popover (`agy-move-topic-popover`),
  the only surface this feature renders outside the native menu

- `Pin in topic` / `Unpin from topic`: keeps key chats at the top of a topic, exempt from smart-fold

- `Remove from topic`: deletes the row's explicit override, offers undo, and appears only
  when such an override exists

**Inline naming instead of a dialog**

- Picking `New topic & assign` turns the group header into an edit field, and adds
  `Topics` to the current `Group By` selection when it is missing

- `Enter` commits; `Esc` restores whatever topic and `Group By` selection the row had before

- A name that matches an existing topic assigns to it rather than creating a duplicate

**Deliberate boundaries**

- No multi-select batch move in the menu; batching stays in the CLI (`preview-grouping.mjs apply`)

- The menu introduces no new storage: it writes the same `topicOverrides` entries the CLI writes

- Nothing is written while the inline field is open: the pending name lives in memory only

- If the Sidecar write bridge is missing, the action is refused with a `Topic write unavailable` toast

## Inbox actions

- **Settle read** is the shortcut on the Inbox header. Right-click the header for action counts, including items hidden in compact mode. **Settle all (including unread)** also moves eligible unread conversations to Idle.

- Both actions keep follow-ups and due reminders. Use **Undo** to restore the conversations you just moved. To clear unread indicators, choose **Mark group as read**.

- **Auto-retire read items** defaults to 24 hours after the last update. The sidebar menu also offers 12, 48 and 168 hours. Reading an older result makes it eligible immediately. Upgrades preserve unread items in Inbox and leave previously retired results in history.

## Session priority and reminders

- Press `Option + Shift + J` on macOS or `Alt + Shift + J` on Windows and Linux to visit waiting requests, due reminders and unread results in order. Each root conversation appears once per cycle. The shortcut pauses in text fields, menus and dialogs.

- Choose **Next item needing me** in the sidebar menu to record a letter with at least two modifier keys. Press Backspace to disable the shortcut or Esc to cancel.

- Locating a conversation temporarily expands its section and topic. Leaving restores the previous folds and scroll position, keeping any groups you adjusted manually.

- When AGY identifies the request, the row shows **Approval needed** or **Reply needed**. Hover for the question and elapsed time when available. Unknown requests show **Blocked**.

- In Status and Status + Topics, the sections below pinned items follow a fixed order. Blocked comes first, then In Progress, Inbox, Remind later and Idle. Reading a result or receiving a reminder keeps Inbox in place. Click the unread count at the top to open an unread conversation.

- Streaming updates preserve the order of running rows. The list defers moves while pressed. Expanding or collapsing a section does not animate row positions.

- The tree button shows active and total subtasks. Open it to inspect waiting, running and finished work. Nested requests count once per root conversation. Handle approval in the original conversation.

- With Inbox enabled, right-click an idle, unpinned conversation and choose **Remind later**. Choose 30 minutes, two hours, tomorrow at 09:00 local time or a custom time. Right-click the conversation in Remind later to reschedule or cancel.

- Reminders stay on this device. Due conversations return to Inbox unless they belong to a pinned or active topic. Click the **due count** beside the section name to open each reminder in turn, even in compact mode or when the section is collapsed. Read reminders keep their read status. Approval requests cancel deferral.

## Conversation assets

Click **Assets** in the conversation title bar to toggle the right panel. Open the gallery under **Images** to filter by uploader.

- **Type** groups inputs, HTML, Brain documents, and images. Expand a group or search across inputs and filenames to find older items.
- **Turns** connects prompts with their attachments and results. Click a turn number or input to load and highlight its message using the native navigator. **Recent** orders items by message step.
- Brain uses the Markdown renderer bundled with AGY for headings, tables, code blocks and collapsible details. It disables external images and document scripts. Text files and hosts without the renderer show plain text.
- The local conversation’s Brain folder supplies top-level HTML, Markdown, and plain text files, plus nested files explicitly linked in replies. Each file appears once, linked to the latest matching response or file edit. Files without a known message appear under **Unlinked**.
- HTML previews are sandboxed and static. Scripts and remote resources stay disabled. Return to the original message for interactive embeds. Click images to zoom or browse. **Add to chat** appends a file link to the draft without sending it.

The panel follows conversation updates while open. Refresh to pick up external file changes. The original gallery can still show loaded images if history is unavailable.

### Draft clipboard

Open the clipboard button next to the composer or choose **Assets → Clips**. The badge counts saved drafts in this chat. **Save input text** copies the current text and leaves the original intact.

- Type, paste a screenshot or choose a file, then click **Save** or press Cmd/Ctrl + Enter. Edit or delete cards and drag their bottom-left handles to reorder them.
- **Insert** and **Insert all** append to the composer and keep the saved drafts. You decide when to send.
- Drafts default to the current conversation. **Shared locally** makes them available to other conversations on this device. Only explicit saves are stored. The plugin does not collect clipboard history.
- Drafts are stored as local plaintext under `panel/drafts/` in the plugin data directory. PNG, JPEG, GIF and WebP images are stored as copies, with limits of 8 MB per image and 16 MB per stored list. Other files are inserted as local file URLs. Select a file again after moving it.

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

- `source.dir` and `source.head` — which checkout was copied

- `status: installed` plus `copied: 6` — the checkout was complete and matched `origin/main`

- `status: installed-unverified-source` — that checkout cannot be compared to the published history

- `runtimeActivation` — how the panel picked up this build (`bootstrap-started`, `host-sidecar-restarted`, `host-sidecar-hot`, or `host-sidecar`)

- `restartRequired: true` — files are on disk but the running host sidecar was not restarted; quit and reopen Antigravity to activate the new build

- `copied: 0` — running `install` from the installed copy raises `RuntimeError` and exits with code 1

### Relaunching the host

```bash
python3 ./manage.py launch --relaunch   # quits the running instance, then relaunches with a debug port
python3 ./manage.py launch --dry-run    # prints what it would do and touches nothing
```

Unattended recovery is opt-in via `manage.py set-auto-relaunch on` (`off` disables it).

## Run Tests

```bash
ELECTRON_RUN_AS_NODE=1 "/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper" --test tests/*.test.mjs
```
