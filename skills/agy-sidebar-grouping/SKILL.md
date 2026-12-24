---
name: agy-sidebar-grouping
description: >-
  Read the full Antigravity sidebar inbox and organize, aggregate, or ungroup
  conversations into explicit sidebar Topics using agy-project-sidebar Sidecar
  topicOverrides. Use whenever the user asks to read/review their inbox,
  group/bundle sessions into a topic, attach a session to a topic, or
  ungroup/dissolve a topic.
---

# AGY Sidebar Inbox & Explicit Topic Grouping

Read all current Antigravity Inbox conversations and explicitly aggregate or
ungroup related sessions into sidebar **Topics** via Sidecar
`topicOverrides` (`preferences.json`) without mutating conversation
titles, SQLite DB, `.pbtxt` files, or `last_modified_time`.

## Terminology (UI vs Storage)

- **Topic** is the user-facing dimension name: the `话题 / Topic` row the plugin adds
  to the native `Group By` menu (native `2.43.1` alone only offers
  `Project / Status / None`).

- **`topicOverrides`** is the storage key for those topics in the Sidecar
  `preferences.json`, alongside `groupIdleAtMs`, which anchors the whole-group idle clock.

- `requirementOverrides` is legacy input only: older files are read and normalized into
  `topicOverrides`, and nothing new is ever written under the old key.

- A topic entry is `{ conversationId: { key, label } }`; topic keys use the
  `TOPIC:<name>` form, and legacy issue keys such as `COC-4` remain supported.

- `groupIdleAtMs` holds one idle-since timestamp per topic key. Entries are not reclaimed
  when a topic dissolves: they age out through the newest-1000 cap instead, so dissolving
  and recreating a topic can inherit a stale anchor until the group turns idle again.

## Explicit Opt-In Boundary (Default Standalone)

- **Default standalone**: every new conversation stays a flat standalone session in the
  Inbox view (`explicitTopicsOnly: true`). Never auto-create or silently merge topics
  unless the user explicitly asks to organize, aggregate, or clean up sessions.

- **Zero title / DB mutation**: write only to Sidecar `topicOverrides` via
  `preview-grouping.mjs` (or `/api/topic-overrides`). Never edit AGY SQLite,
  `.pbtxt` files, or `last_modified_time`.

- **Cross-project topics by default**: prefer `--topic "<话题名>"` (writes
  `TOPIC:<name>`), which spans workspaces cleanly without splitting across projects.

- **Grouping changes section behaviour**: conversations that share a topic are moved
  between `Running` and `Idle` as one unit, and the 24h inbox retirement clock starts
  when the whole group turns idle. Say so before bundling sessions the user still
  expects to see individually.

## Row Menu vs This CLI

Sidebar rows now carry topic actions in their native context menu: `New topic & assign`,
`Move to topic` (recency-sorted, 8 entries plus `More…`), and `Remove from topic`.

- The menu writes the same `topicOverrides` entries this CLI writes, so the two paths are
  interchangeable and neither adds storage.

- Aggregating many sessions at once stays CLI-only (`preview-grouping.mjs apply`); the menu
  never multi-selects.

- Dissolving a topic and renaming a topic are CLI-only (`dissolve`, or re-assign with
  `apply --topic`), because the menu has no such items.

## Script Path

Installed path (created by `manage.py install`, which copies `plugin.json`, `assets`,
`compat`, `sidecars` and `skills` into the plugin directory):

```bash
~/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs
```

That directory only exists once the plugin is installed. If it is missing, run the script
from the checkout instead (`<repo>/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs`)
or install first.

## Workflow

1. **Read the entire Inbox (and current topics)**:

   ```bash
   node ~/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs inbox
   ```

   Pass `--include-idle --limit 30` to also include recent `Idle` sessions, or `--json`
   for structured data. To list only existing topics:

   ```bash
   node ~/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs topics
   ```

2. **Search historical sessions by keyword (when aggregating older threads)**:

   ```bash
   node ~/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs search "<keyword>"
   ```

3. **Aggregate sessions into a topic (dry-run then apply)**:

   ```bash
   node ~/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs apply \
     --topic "AGY侧边栏重构" \
     <id1> <id2>
   ```

   Use `check` instead of `apply` for a dry-run preview first. Issue keys such as
   `--key "COC-4" --label "..."` remain supported.

4. **Ungroup specific sessions OR dissolve an entire topic**:

   - Restore selected sessions back to standalone:

     ```bash
     node ~/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs clear <id1> <id2>
     ```

   - Dissolve an entire topic back to standalone sessions:

     ```bash
     node ~/.gemini/config/plugins/agy-project-sidebar/skills/agy-sidebar-grouping/scripts/preview-grouping.mjs dissolve "AGY侧边栏重构"
     ```
