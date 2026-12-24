# AGY Project Sidebar

[English](README.md)

面向 Antigravity 官方 `Display Options -> Group By` 菜单的零额外控件
**多选组合分组 + 话题（Topics）** 扩展插件，基于
**AGY 原生 Sidecar（`restart_policy: "always"`）+ 本机回环 CDP 运行时注入**（`DevToolsActivePort`）实现。

## 为什么重启与升级后再也不会消失

旧方案改的是 `/Applications/Antigravity.app` 内的二进制，并向混淆后的 `main.js`
注入正则替换，每次应用自动更新都会覆盖改动并打乱混淆标识符。

本插件彻底不碰 `/Applications/Antigravity.app` 安装包，安装在
`~/.gemini/config/plugins/agy-project-sidebar/`，直接扩展官方 `Group By`
菜单，与 [`wycocoyu/agy-context-dashboard`](https://github.com/wycocoyu/agy-context-dashboard)
零冲突共存且跨升级永久保留。

Antigravity `2.43.1` 把 `Group By` 的菜单锚点 `data-testid` 从 `group-by-option-*`
改名为 `customize-group-by-option-*`，插件同时匹配两种命名，2.43.x
与此前已适配的版本都能命中注入的 `Topic` 项。

## 哪些是原生、哪些是插件补的

以本机 AGY 桌面端 `2.43.1`、`agy` CLI `1.6.4` 实测为准。

**原生已有，插件不改：**

- 原生 `Group By` 仅提供 `Project`、`Status`、`None`

- 原生 `Sort By`（`Last Updated`）、`Filters`、`Archived Only` 开关与 `Advanced` 折叠区

- 原生 `sidebar-inbox-mode`，以及侧栏分组段拖拽排序
  （`sidebar-section-id`、`sidebar-section-drop-id`）

**插件新增：**

- 原生 `Group By` 子菜单内的 `话题（Topics）` 项

- 该原生菜单上的顺序多选（`状态 + 话题`、`项目 + 话题`，菜单内显示 `1 ✓`、`2 ✓`）

- 按所选维度顺序渲染的多级可折叠分组树

- 组级粘性状态，以及叠加在原生 Inbox 之上的 Inbox 动作

点击 `None` 会清空多选，把渲染直接交还原生 Antigravity。

## 核心能力

- **界面零额外控件**：不添加任何自建顶栏、搜索框或悬浮胶囊，平时 100% 保持官方原生外观。

- **官方 `Display Options -> Group By` 多选组合**：向原生 `Group By`
  子菜单（原生只有 `Project / Status / None`）追加 `话题（Topics）`
  项，并把菜单改成按点击顺序的多选（`1 ✓`、`2 ✓`）。`Sort By`、`Filters`、`Archived Only`、
  `Advanced` 全部保持原生不变。

- **多级可折叠树与全库 SQLite 聚合**：基于全量 SQLite 会话与 `language_server`
  项目信息按所选维度顺序生成多级分组树（如 `In Progress -> MUL-797`、
  `Idle -> #2814 / Q137 / Standalone`），同时保留上方 `Pinned Conversations`
  与 `Conversations` 操作头原生可用。

- **组级粘性状态**：话题组作为整体在 `Running` 与 `Idle` 之间迁移，不再逐个会话跨区，详见下文。

- **叠加在原生 Inbox 之上的动作**：`Follow-up` 钉住、`Snooze`、`Settle all` 与 24h
  自动退场，都是补在原生 `sidebar-inbox-mode` 之上，不是自建 Inbox，详见下文。

- **内置 `agy-sidebar-grouping` 收纳技能**：随插件同步安装
  `skills/agy-sidebar-grouping` 及只读预检脚本，让 AGY Agent
  能检索历史会话、校验跨项目前缀 token（`COC-4` 与 `Issue 4`），并把同主题会话归成一个话题。

- **零第三方依赖**：直接跑在 Antigravity Helper 内置 Node v24（`node:sqlite`、全局
  `WebSocket`）+ Python 3 标准库上。

## 组级粘性状态

会话状态按话题组聚合，成员不再各自跨区迁移。

- 组内只要还有 1 个会话在 `Running`，整组留在 `Running` 区。

- 跑完的成员不单独沉到 `Idle`：留在组内，标记为「已完成 · 留组」，排序沉到组尾。

- 组内全部会话都 idle 时，整组作为原子单元一次性迁到 `Idle`。

- 新会话加入一个已经 idle 的组，整组回升到 `Running`。

- 退场计时锚点为整组转 idle 的时刻，复用现有的 24h 自动退场。

- 粘性不提供开关；没有话题的独立会话不享受粘性。

- 粘性只在状态为外层维度（`状态 + 话题`）时生效；外层话题、内层状态的组合会在组内按状态再切子标题，不做跨区粘性。

- 「已完成 · 留组」徽标在展开组尾后可见；收起时组头直接给出留组条数（「整组保持 N 条」）。

## 叠加在原生之上的 Inbox 动作

原生 `2.43.1` 已自带 `sidebar-inbox-mode` 与分组段拖拽，插件不再重造 Inbox，只在原生列表上补这些动作：

- **`Follow-up` 钉住**：把已 settle 的会话钉在组内，且不受 `Settle all` 影响。

- **`Snooze`**：按所选时间隐藏条目，期间有新输出或新用户输入则提前取消。

- **`Settle all`**：一键整组 settle，支持撤销，并跳过 `Follow-up` 保护的条目。

- **24h 自动退场**：条目 settle 后 24h 自动退场；话题组的计时从整组转 idle 开始。

## 兼容性

| 项目 | 取值 |
| :--- | :--- |
| 桌面端实测 | 2.43.1 |
| CLI 实测 | 1.6.4 |
| 菜单锚点 | 双命名兼容 |
| 安装包改动 | 0 处 |

## 存储键与历史拼写

`话题（Topics）` 是面向用户的维度名，Sidecar 侧统一存在 `topicOverrides` 下。

- `preferences.json` 当前键：`topicOverrides` 与 `groupIdleAtMs`

- `requirementOverrides`，以及写成 `requirement` 的 `groupByDimensions` 条目，
  只在读取时作为历史输入兼容，读入即归一化

- Sidecar 端点：`/api/topic-overrides`

- 命名话题写入的 topic key 形如 `TOPIC:<name>`

- `collapsedGroupKeys` 里的 `req:` 是不透明持久化路径前缀，不对外可见，
  本次维度改名刻意不动它

- 两种锚点命名走同一个 helper 解析：插件前缀匹配 `group-by-option-*` 与
  `customize-group-by-option-*`，自己注入的那一项固定为 `customize-group-by-option-topic`

## 安装与管理

```bash
git clone https://github.com/wycocoyu/agy-project-sidebar.git /Users/mac/Code/agy-project-sidebar
python3 /Users/mac/Code/agy-project-sidebar/manage.py install
```

随时管理生命周期：

```bash
python3 /Users/mac/Code/agy-project-sidebar/manage.py status
python3 /Users/mac/Code/agy-project-sidebar/manage.py disable
python3 /Users/mac/Code/agy-project-sidebar/manage.py enable
python3 /Users/mac/Code/agy-project-sidebar/manage.py uninstall
```

## 运行测试

```bash
ELECTRON_RUN_AS_NODE=1 "/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper" --test tests/*.test.mjs
```
