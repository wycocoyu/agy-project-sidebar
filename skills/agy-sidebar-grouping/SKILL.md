---
name: agy-sidebar-grouping
description: >-
  Manage Antigravity sidebar Topics via CLI and Sidecar topicOverrides/pinnedTopics:
  read recent N-day or inbox conversations, create topics, move sessions into a topic,
  remove sessions from a topic, rename, pin/unpin, or dissolve/delete topics. Use
  whenever the user asks to 创建分组, 移动会话到分组, 移出分组, 重命名分组, 置顶分组,
  删除/取消话题, 整理收件箱, or aggregate recent sessions into sidebar Topics.
---

# AGY Sidebar Topic & Inbox Grouping CLI

Control Antigravity sidebar **Topics** (`话题`) programmatically through Sidecar
`topicOverrides` and `pinnedTopics` (`preferences.json`) without mutating conversation
titles, SQLite DB, `.pbtxt` files, or `last_modified_time`.

## Terminology (UI vs Storage)

- **Topic (`话题`)**: The user-facing grouping dimension added to Antigravity's native
  `Group By` menu (`Project / Topics / Status / None`).

- **`topicOverrides`**: Map of `{ conversationId: { key, label } }` stored in Sidecar
  `preferences.json`. Cross-project topics use `TOPIC:<name>` (legacy issue keys like
  `COC-4` remain supported).

- **`pinnedTopics`**: Ordered list of pinned topic keys stored in `preferences.json`.
  Pinned topics sort to the top of their section (and display a `置顶 / Pinned` badge).

- **`groupIdleAtMs`**: Whole-group idle anchor timestamp per topic key used for sticky
  Running status and the 24h inbox retirement clock.

## Explicit Opt-In Boundary

- **Default standalone**: New conversations stay flat in the Inbox (`explicitTopicsOnly: true`).
  Only create, move, rename, pin, or dissolve topics when the user asks.

- **Zero DB mutation**: Always operate through `preview-grouping.mjs` (or the `agy-topic`
  symlink if linked on `PATH`). Never edit AGY SQLite or `.pbtxt` files directly.

- **Sticky group behavior**: Conversations sharing a topic stay together in `Running`
  until every member is idle, then move to `Idle` atomically.

## UI Menu vs CLI Parity

Both the sidebar UI (native row right-click / `···` menu + 4-action topic header menu)
and this CLI read and write the exact same `preferences.json` state (`topicOverrides` +
`pinnedTopics`):

- Use the **UI** for single-session right-click moves or quick header Pin / Complete / Rename / Ungroup.
- Use this **CLI** for multi-session batch aggregation (e.g., scanning the last 7 days and
  grouping dozens of sessions across projects in one pass) or agent-driven automation.

## CLI Entrypoint

Installed plugin path (populated by `manage.py install`):

```bash
CLI="$HOME/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs"
```

If `agy-topic` is symlinked into `~/.local/bin/agy-topic`, you can call `agy-topic <subcommand>` directly.

## Commands Reference

### 1. Inspect Conversations & Current Topics

```bash
# List all conversations from the last 7 days (active + inbox + idle)
node "$CLI" recent --days 7 --limit 200

# Read active + inbox summary (pass --include-idle to include idle rows)
node "$CLI" inbox --include-idle --limit 30

# List current explicit topics (pinned first) and their members
node "$CLI" topics

# Search conversations by OR keywords (add --all for strict AND)
node "$CLI" search "OV" "OpenViking" --limit 30
```

### 2. Create Topic / Move Sessions Into Topic

```bash
# Preview before writing (checks cross-project splits and validation)
node "$CLI" check --topic "AGY 长任务机制" <id1> <id2>

# Create a topic or move sessions into an existing topic (shorthand)
node "$CLI" create "AGY 长任务机制" <id1> <id2>
node "$CLI" move "AGY 长任务机制" <id3>

# Canonical apply form (supports --topic or legacy --key / --label)
node ~/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs apply --topic "AGY 长任务机制" <id1> <id2>
```

### 3. Remove Sessions, Rename, Pin / Unpin, Dissolve (Delete Topic)

```bash
# Remove specific sessions back to standalone (aliases: remove / clear / ungroup)
node "$CLI" remove <id1> <id2>

# Rename an existing topic across all members (merges cleanly on name collision)
node "$CLI" rename "旧话题名" "新话题名"

# Pin or unpin a topic to the top of its section
node "$CLI" pin "AGY 长任务机制"
node "$CLI" unpin "AGY 长任务机制"

# Dissolve / delete a topic completely (keeps all conversations intact)
node "$CLI" dissolve "旧话题名"
node "$CLI" delete "旧话题名"

# Verify that a set of sessions resolves to one unified topic
node "$CLI" verify <id1> <id2>
```

Append `--json` to any command for machine-readable output.

## Recommended Batch Workflow (e.g. Last 7 Days Auto-Aggregation)

1. Run `node "$CLI" recent --days 7 --limit 200 --json` to pull every conversation updated in the last 7 days.
2. Run `node "$CLI" topics` to inspect existing topics and avoid duplicating names.
3. Classify matching conversation IDs per topic, dry-run with `check --topic "<name>" <ids...>`, then execute `apply --topic "<name>" <ids...>`.
4. Confirm final state with `node "$CLI" topics` and report each topic's member count and list.
