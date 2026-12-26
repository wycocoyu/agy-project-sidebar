# AGY Project Sidebar

[English](README.en.md)

面向 Antigravity 官方 `Display Options -> Group By` 菜单与会话行右键菜单、不另起侧栏的 **多选组合分组 + 话题（Topics）** 扩展插件，基于 **AGY 原生 Sidecar（`restart_policy: "always"`）+ 本机回环 CDP 运行时注入**（`DevToolsActivePort`）实现。

<div align="center">

<img src="docs/assets/hero-zh.png" width="100%" alt="AGY Project Sidebar 总览：原生侧栏就地增强、Group By 顺序多选与话题单段聚合" />

<sub>由 `tools/render-assets.mjs` 根据当前设计直接渲染的界面与交互示意。</sub>

</div>

<table>
<tr><th width="50%">组级粘性状态 + 原生 Inbox 叠加动作</th><th width="50%">会话右键菜单话题动作 + 组头内联命名</th></tr>
<tr>
<td width="50%" valign="top"><img src="docs/assets/sticky-and-inbox-zh.png" width="100%" alt="组级粘性状态流转与原生 Inbox 叠加动作" /></td>
<td width="50%" valign="top"><img src="docs/assets/context-menu-zh.png" width="100%" alt="会话行右键菜单话题动作、组头内联命名与话题头快捷菜单" /></td>
</tr>
</table>

## 为什么重启与升级后再也不会消失

旧方案改的是 `/Applications/Antigravity.app` 内的二进制，并向混淆后的 `main.js` 注入正则替换，每次应用自动更新都会覆盖改动并打乱混淆标识符。

本插件彻底不碰 `/Applications/Antigravity.app` 安装包，安装在 `~/.gemini/config/plugins/agy-project-sidebar/`，直接扩展官方 `Group By` 菜单，与 [`wycocoyu/agy-context-dashboard`](https://github.com/wycocoyu/agy-context-dashboard) 零冲突共存且跨升级永久保留。

Antigravity `2.43.1` 把 `Group By` 的菜单锚点 `data-testid` 从 `group-by-option-*` 改名为 `customize-group-by-option-*`，插件同时匹配两种命名，2.43.x 与此前已适配的版本都能命中注入的 `话题（Topics）` 项。

<div align="center">

<img src="docs/assets/architecture-zh.png" width="100%" alt="AGY Project Sidebar 零侵入三层运行架构图" />

</div>

## 哪些是原生、哪些是插件补的

以本机 AGY 桌面端 `2.43.1`、`agy` CLI `1.6.4` 实测为准。

**原生已有，插件不改：**

- 原生 `Group By` 仅提供 `Project`、`Status`、`None`

- 原生 `Sort By`（`Last Updated`）、`Filters`、`Archived Only` 开关与 `Advanced` 折叠区

- 原生 `sidebar-inbox-mode`，以及侧栏分组段拖拽排序（`sidebar-section-id`、`sidebar-section-drop-id`）

- 会话行右键菜单本身：`Rename`、`Pin`、`Mark Unread`、`Copy`、`Split`、`Archive`、`Delete`

**插件新增：**

- 原生 `Group By` 子菜单内的 `话题（Topics）` 项

- 该原生菜单上的顺序多选（`状态 + 话题`、`项目 + 话题`，菜单内显示 `1 ✓`、`2 ✓`）

- 按所选维度顺序渲染的多级可折叠分组树，支持话题单段聚合、置顶话题与话题内置顶

- 组级粘性状态，以及叠加在原生 Inbox 之上的收件箱工作流动作

- 注入到同一个会话行右键菜单里的话题与收件箱动作，沿用原生菜单项命名族

点击 `None` 会清空多选，把渲染直接交还原生 Antigravity。

## 核心能力

- **不挂第二条侧栏**：插件不自建面板、搜索框或第二条侧栏。它就地包住原生会话列表的渲染组件（未启用自定义分组时直接交还原生，卸载时还原原组件），保留原生操作头与置顶段可用，再加两个用应用自带按钮样式渲染的头部按钮（话题 / 收件箱视图切换、在侧栏中定位），其余动作都在原生行内控件与右键菜单里。

- **官方 `Display Options -> Group By` 多选组合**：向原生 `Group By` 子菜单（原生只有 `Project / Status / None`）追加 `话题（Topics）` 项，并把菜单改成按点击顺序的多选（`1 ✓`、`2 ✓`）。`Sort By`、`Filters`、`Archived Only`、`Advanced` 全部保持原生不变。

- **多级可折叠树、单段聚合与话题内置顶**：基于全量 SQLite 会话与 `language_server` 项目信息按所选维度顺序生成多级分组树（如 `In Progress -> MUL-797`、`Idle -> #2814 / Q137 / 独立会话`）。每个话题保持落在单一分组段内，支持置顶话题、话题内单条会话置顶（排在未读/空闲之上且不被智能折叠）与组头 `···` 快捷菜单。

- **会话行右键菜单的话题与收件箱动作**：在会话自己的右键菜单里新建并归入、移动、话题内置顶、移出话题，以及直接执行收件箱「已完成 / 待续保留」动作；新建话题走组头内联输入而不是弹窗，详见下文。

- **组级粘性状态**：话题组作为整体在 `Running` 与 `Idle` 之间迁移，不再逐个会话跨区，详见下文。

- **收件箱** 支持待续保留、收起已读和仅显示最新一条的精简模式。未读结果会保留到你查看或主动完成。

- **内置 `agy-sidebar-grouping` 收纳技能**：随插件同步安装 `skills/agy-sidebar-grouping` 及只读预检脚本，让 AGY Agent 能检索历史会话、校验跨项目前缀 token（`COC-4` 与 `Issue 4`），并把相关会话归成一个话题。

- **零 npm 依赖**：sidecar 只跑在 Antigravity Helper 内置 Node v24（`node:sqlite`、全局 `WebSocket`）与 Python 3 标准库上。面板绑的是 Antigravity 自带的 `SidecarApp` SDK，宿主模块能解析到就直接用，解析不到就从已安装的 agent 二进制里抽出来缓存复用。

## 组级粘性状态

会话状态按话题组聚合，成员不再各自跨区迁移。

- 组内只要还有 1 个会话在 `Running`，整组留在 `Running` 区。

- 跑完的成员不单独沉到 `Idle`：留在组内，标记为「已完成 · 留组」，排序沉到组尾。

- 组内全部会话都 idle 时，整组作为原子单元一次性迁到 `Idle`。

- 新会话加入一个已经 idle 的组，整组回升到 `Running`。

- 悬停在话题名上，可查看待处理、处理中和未读数量，以及最近更新的会话名和相对时间。摘要使用本机已有信息。

- 粘性不提供开关，没有话题的独立会话不享受粘性。

- 粘性只在状态为外层维度（`状态 + 话题`）时生效；外层话题、内层状态的组合会在组内按状态再切子标题，不做跨区粘性。

- 「已完成 · 留组」徽标在展开组尾后可见，收起时组头直接给出留组条数（「整组保持 N 条」）。

## 会话行右键菜单的话题动作

原生已给每个会话行配了右键菜单，插件只往这个菜单里注入话题动作，并沿用原生 `conversation-<action>-menu-item` / `conversation-<action>-submenu` 命名族，所以这几项就在原生菜单里面。

注入的节点包括 `conversation-new-topic-menu-item`、`conversation-move-topic-submenu`、`conversation-remove-topic-menu-item`、`conversation-move-topic-more-menu-item` 以及话题内置顶与收件箱动作项。

**菜单项**

- `新建话题并归入`：始终出现，分组会话和独立会话都有

- `移动到话题`：二级子菜单，按最近使用排序，上限 8 条并附一条 `更多…`，仅在已有至少 1 个话题时出现

- `更多…`：把剩下的话题开在插件自绘的浮层里（`agy-move-topic-popover`），这是该功能唯一在原生菜单之外自绘的面

- `话题内置顶` / `取消话题内置顶`：把重要会话固定在话题顶部，不受智能折叠影响

- `移出本话题`：一级条目，紧接在 `移动到话题` 之后，话题目录为空、子菜单缺席时它同样在。它删掉该会话的显式覆盖并带撤销，仅在确实存在显式覆盖时才出现

**内联命名，不弹对话框**

- 选 `新建话题并归入` 后，组头就地变成输入态；若当前 `Group By` 不含话题，会顺手加上 `Topics`，因为承载输入框的正是组头

- `Enter` 提交，`Esc` 回到该会话命名前原本所在的话题（本来就独立的仍独立，已在某话题里的回到原话题）

- `Esc` 同时还原之前的 `Group By` 选择，`Enter` 提交后 `Topics` 就留在选择里

- 名字命中已有同名话题时直接归入，不重复建一个

**刻意不做的事**

- 菜单不支持多选批量移动，批量仍走 CLI（`preview-grouping.mjs apply`）

- 菜单不新增存储字段，写的就是 CLI 写的同一份 `topicOverrides`，两边可互相替代

- 输入框打开期间不写盘：未定稿的话题名只在内存里，中途关掉、崩掉或重载都不会在盘上留出一个半成品话题

- 写盘桥缺失（渲染层与 sidecar 版本错位）时直接拒写并提示「话题写入通道不可用」，不会把整张话题表回灌覆盖

- 移动会改变组成员，而成员正是粘性状态的输入：被移动的会话随后按目标话题所在组的规则跨区

## 收件箱操作

- **收起已读** 是收件箱标题旁的快捷操作。右键标题可查看各项操作影响的条数，包括精简模式下隐藏的会话。选择 **全部完成（含未读）** 会把符合条件的未读会话也移入历史。

- 两种批量完成操作都保留待续和到期提醒。点提示中的 **撤销** 可恢复刚移走的会话。只想消除蓝点可选 **本组全部标为已读**。

- **已读自动收起** 默认按最近更新后 24 小时计算，可在侧栏菜单切换为 12、48 或 168 小时。超过时限才查看的会话，读完后即可收起。升级时保留原收件箱中的未读，已移入历史的旧未读不会集体回流。

## 会话优先级和提醒

- 按 `Option + Shift + J`（Windows 和 Linux 为 `Alt + Shift + J`），依次打开待处理、已到期和未读会话。同一轮每个根会话只打开一次。编辑文字、打开菜单或对话框时暂停响应。

- 在侧栏菜单选择 **下一条需要我**，按住至少两个修饰键再按一个字母即可改键。按退格键停用，按 `Esc` 取消。

- 定位时临时展开目标所在的分区与话题。离开后恢复原先的收展状态和滚动位置，保留你手动调整过的分组。

- AGY 提供请求类型时，会话行显示 **等你审批** 或 **等你回答**。悬停可查看宿主提供的问题和等待时长。类型不明时显示 **待处理**。

- 按状态或「状态 + 话题」分组时，置顶区下方依次显示待处理、处理中、收件箱、稍后提醒和历史会话。新结果、标为已读和提醒到期都不会让收件箱换位。点击顶部的未读数可直接打开未读会话。

- 运行中的输出更新保留原顺序。按住列表时暂缓移动，收展分区时会话行不做平移动画。

- 会话右侧的树形按钮显示活跃子任务数和总数。点开可查看待处理、处理中和已结束的子任务。多层子任务需要确认时，顶部只计一次根会话。审批仍在原会话进行。

- 开启收件箱工作流后，右键空闲的非置顶会话，选择 **稍后提醒**。可选 30 分钟、2 小时、次日当地时间 09:00 或自定义时间。到期前在稍后提醒分区内右键可改期或取消。

- 提醒保存在本机。到期后会话回到收件箱，置顶或仍在处理中的话题保留成员。所在分区标题旁的 **到期数** 在折叠和精简模式下仍可点击，连续点击可逐条打开。已读提醒不加蓝点。出现待确认请求会解除提醒。

## 会话资产区

在会话标题栏点击「资产」，右侧会显示当前会话的资料。再次点击可收起。相册位于「图片」分类内，可按「我上传的」「助手发的」筛选。

- 分类视图按我的输入、HTML、Brain 和图片分组。长对话先显示最近几项，可以展开或搜索输入和文件名。
- 回合视图按用户原话串起附件和产物。点击轮次或输入，使用 AGY 原生导航加载并高亮对应消息。最近视图按消息步骤倒序排列。
- Brain 的 Markdown 预览复用 AGY 的渲染器，支持标题、表格、代码块和折叠详情。预览不会加载外部图片或运行文档脚本。纯文本文件与缺少渲染组件的宿主显示原文。
- HTML 和 Brain 包括本机会话 Brain 根目录的 HTML、Markdown 和纯文本文件，以及助手回复明确链接的子目录文件。同一文件只列一次，关联最近一次能匹配到的回复或写入步骤。没有匹配消息的文件单列在「未关联回合」。
- HTML 在隔离框内静态显示，不运行文件脚本或加载外部资源。依赖脚本的页面可回到原消息查看。图片可点开、缩放和切换。引用只向当前草稿追加文件链接，不发送消息。

面板打开时跟随会话更新。会话外改动可点刷新。历史接口不可用时，相册仍能查看已加载的图片。

### 剪贴板

从输入框旁的剪贴板按钮或「资产 → 剪贴板」打开。角标显示当前会话已保存的条数。「暂存输入框文字」复制当前文字，保留原草稿。

- 输入文字、粘贴截图或选取文件，点击「暂存」或按 Cmd/Ctrl + Enter。可以编辑、删除，拖动卡片左下角的手柄排序。
- 「插入对话」和「全部插入」将内容追加到输入框，保留剪贴板中的副本。发送由你决定。
- 默认只显示当前会话。切换到「本机共享」可在同一台设备的不同会话间复用。插件只保存手动暂存的内容，不采集系统剪贴板历史。
- 草稿以本机明文文件保存在插件数据目录的 `panel/drafts/`。PNG、JPEG、GIF、WebP 保存图片副本，单张上限 8 MB，每个列表存储上限 16 MB。其他文件插入本地文件地址，移动原文件后需重新选择。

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

- `requirementOverrides`，以及写成 `requirement` 的 `groupByDimensions` 条目，只在读取时作为历史输入兼容，读入即归一化

- Sidecar 端点：`/api/topic-overrides`

- 命名话题写入的 topic key 形如 `TOPIC:<name>`

- `collapsedGroupKeys` 里的 `req:` 是不透明持久化路径前缀，不对外可见，维度改名刻意不动它

- 两种锚点命名走同一个 helper 解析：插件前缀匹配 `group-by-option-*` 与 `customize-group-by-option-*`，自己注入的那一项固定为 `customize-group-by-option-topic`

## 安装与管理

始终在同一个检出目录里操作，并从该目录里跑 `manage.py`：`install` 拷的是脚本自身所在的那棵树，旧检出就会装出旧代码。

```bash
git clone https://github.com/wycocoyu/agy-project-sidebar.git
cd agy-project-sidebar
python3 ./manage.py install
```

随时管理生命周期（同一目录下）：

```bash
python3 ./manage.py status
python3 ./manage.py disable
python3 ./manage.py enable
python3 ./manage.py uninstall
```

### 读装机输出

`install` 打的是 JSON，几个字段值得看一眼：

- `source.dir` 与 `source.head`：拷的是哪棵树、哪个提交，更新看似生效实则无变化时先看这里

- `status: installed` 且 `copied: 6`：检出完整，并与 `origin/main` 对得上

- `status: installed-unverified-source`：这份检出无法与已发布历史比对，`source.reason` 会是 `not-a-git-checkout` 或 `missing-origin-main`，同时 stderr 多一行告警

- `runtimeActivation`：这次面板实际是怎么拿到新代码的，取值为 `bootstrap-started`、`host-sidecar-restarted`、`host-sidecar-hot` 或 `host-sidecar`

- `restartRequired: true`：文件已落盘，但正在跑的第 2 层侧车没有重启，侧边栏仍执行旧代码。原因看 `runtimeActivation` 的取值（`ls-token-unavailable`、`ls-unavailable`、`host-sidecar-restart-failed`），真重启 Antigravity 才会生效

- `copied: 0` 不再是一次无害的自装：拿安装副本那份脚本装它自己会在拷贝前抛 `RuntimeError`，不打 JSON，退出码 1，请回仓库检出目录重跑

### 关于重启宿主

插件不会自己重启 Antigravity。装完之后 `manage.py status` 里 `autoRelaunchDebug` 默认是 `false`，调试端口只有在以下两种情况下才会回来：

```bash
python3 ./manage.py launch --relaunch   # 先退出正在跑的实例，再带调试端口重开
python3 ./manage.py launch --dry-run    # 只打印会做什么，不碰任何进程
```

想让 sidecar 在端口消失后自动重开，需要显式 `manage.py set-auto-relaunch on`（`off` 关回去）。自动重开失败时，`manage.py status` 的 `inlineIntegration.relaunchFault` 会带出脚本路径与原因（`spawn-failed` 或 `script-missing`），而不是默默吃掉 60 秒冷却还报「已安排」。

## 运行测试与重新生成配图

```bash
# 运行完整自动化单测
ELECTRON_RUN_AS_NODE=1 "/Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper" --test tests/*.test.mjs

# 重新渲染 README 配图（macOS）
node tools/render-assets.mjs
```
