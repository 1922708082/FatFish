# 上游 IPC 扩展方案：模型安装与 Agent 配置统一

> 目标：FatFish 用统一风格的设置弹窗管理桌宠，包括模型安装、Agent 连接、工作区、人设、权限请求和右键菜单；桌宠本体继续使用原版程序，但**管理模式下不显示任何原版 WPF 窗口**。
> 上游：`Bai-Cute/big-blue-fish-desktop-pet` v1.1.5，Apache-2.0。
> 现状（0.0.9）：运行时 1.1.6 已发布，支持独立更新、卸载与安装前停止进程；本文保留 Phase 1–5 的原始设计与协议细节。

---

## 0. 结论

- 设置读写已经通过现有 MCP 命名管道暴露了 26 个字段，可以直接复用。
- 模型安装、Agent 连接、工作区、人设、权限请求都没有完整 IPC，需要新增一套**独立的管理管道**。
- 不能把这些能力加进现有 MCP 管道，否则任何连接到桌宠的 AI Agent 都能安装模型、连接其他 Agent、清空工作区，权限过大。
- 推荐新增 `BigBlueFish.Management` 项目，使用独立命名管道 + 启动令牌 + 逐行 JSON-RPC，与 MCP 管道隔离。
- 模型安装窗口、Agent 设置页、权限弹窗需要做一次「UI 与逻辑分离」重构：逻辑留在原版，界面全部由 FatFish 提供。
- **原版更新功能整体移除**：不显示更新窗口，不启动 `UpdateService`，`CheckUpdatesOnStartup` 强制关闭。上游有新版本时，由 FatFish 拉取上游仓库、重新构建运行时，再随 FatFish 版本发布。
- **桌宠右键菜单由 FatFish 渲染**：原版菜单在管理模式下不创建，只把右键位置通过事件发给 FatFish。
- 原版以 `--management-mode` 启动后，禁用设置、模型安装、更新、权限、托盘菜单等所有 WPF 窗口，只保留桌宠窗口与后端能力。

---

## 1. 现有能力盘点

### 1.1 已有 MCP 管道

- 管道名：`BigBlueFish.Control.` + `SHA256(用户目录)` 前 20 位十六进制
- 协议：逐行 JSON-RPC 2.0，UTF-8，换行分帧
- 握手：`initialize` → `notifications/initialized`
- 工具：`get_settings`、`update_settings`、`say`、`play_action`、`capture_*` 等
- 可读写设置：26 项，覆盖缩放、气泡、动作间隔、三餐、模型开关、GPU、读屏、天气、全屏隐藏、截图隐藏、开机启动、Agent 交互、提线木偶等
- 限制：`AgentEnabled` 只读；不能安装模型；不能连接 Agent；不能管理工作区/人设；权限请求仍走 WPF 弹窗

### 1.2 模型安装现状

`deployment/ModelInstallWindow.cs` 把 UI 和逻辑混在一起：

- 源：Hugging Face、ModelScope、手动
- 下载：`ArtifactDownload.Download`，支持 `.partial` 断点续传、SHA-256 校验
- 手动导入：`ModelStore.IsGguf`、`Hash`、`Expected`、`Import`
- 无模型启动：`ModelStore.Save(..., "none")`
- 状态：只在窗口内部，关闭后没有可查询的任务状态

### 1.3 Agent 配置现状

`CompanionAgentSettings.cs`、`CompanionAgentWorkspaceSettings.cs` 中的逻辑：

- 21 个 Harness：`HarnessCatalog.All` + `AgentAdapterStore.FindExecutable` 检测
- 启用/关闭：`preferences.AgentEnabled`、`InitializeMcp()`、`StopMcp()`
- 选择 Harness：`preferences.AgentHarnessId`、`ConfigureAgent()`
- 连接控制：`agent.Reconnect()`、`NewConversation()`、`Cancel()`
- 状态：`agent.Status`、`Detail`、`ExecutablePath`、`Version`、`CurrentModel`、`SessionId`、`NextWake`
- 工作区：`agent.Workspaces.Current`、`CreateWorkspace`、`OpenWorkspace`、`ClearWorkspace`、`ChangingWorkspace`
- 配置项：`agent.Configuration.Options`，通过 `agent.SetConfiguration(id, value)` 修改
- 人设：`agent.Skills.PersonaPath`，`AtomicText.Write`
- 权限请求：`RequestAgentPermission` 弹出 WPF 窗口，等待用户选择

这些逻辑都可以抽成服务，供管理管道调用。

---

## 2. 管理管道设计

### 2.1 进程启动

FatFish 启动桌宠时传入：

```text
BigBlueFish.exe --management-pipe BigBlueFish.Management.<hash> --management-token <random>
```

- 管道名固定为 `BigBlueFish.Management.` + 用户目录 SHA-256 前 20 位
- token 每次启动由 FatFish 生成（32 字节随机，base64url）
- 管道使用 `PipeOptions.CurrentUserOnly`，只允许当前 Windows 用户连接
- 只有带 `--management-pipe` 参数时才启动管理服务；正常双击原版 exe 不启动

### 2.2 握手

第一条请求必须是：

```json
{"jsonrpc":"2.0","id":1,"method":"management.hello","params":{"token":"<random>","client":"FatFish","protocol":1}}
```

返回：

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "ok": true,
    "protocolVersion": 1,
    "appVersion": "1.1.5",
    "edition": "standard",
    "capabilities": ["model", "agent", "workspace", "persona", "permission", "menu"]
  }
}
```

token 不匹配直接关闭连接；后续请求未握手返回 `-32002`。

### 2.3 帧格式

- UTF-8，`\n` 分帧，单行上限 1 MiB
- JSON-RPC 2.0
- 请求有 `id`，事件通知没有 `id`
- 错误结构：

```json
{"jsonrpc":"2.0","id":7,"error":{"code":409,"message":"已有模型任务在进行","data":{"jobId":"..."}}}
```

### 2.4 为什么不用 HTTP

- 命名管道无端口、无防火墙弹窗
- `CurrentUserOnly` 直接由 Windows ACL 限制
- 与现有 MCP 管道保持一致的分帧和调试方式
- 不会和用户本机其他 Web 服务冲突

### 2.5 管理模式：禁用原版窗口

启动参数增加：

```text
--management-mode
```

在该模式下，原版程序：

- 不创建设置窗口（`CompanionSettings`）
- 不创建模型安装窗口（`ModelInstallWindow`）
- 不创建更新窗口（`UpdateWindow`），不启动 `UpdateService`
- `CheckUpdatesOnStartup` 强制为 `false`，设置 UI 中隐藏该项
- 不创建权限/认证弹窗（`RequestAgentPermission` 改为发 `agent.permission.request` 事件）
- 不创建托盘菜单（托盘入口由 FatFish 卡片承担）
- 保留桌宠窗口、透明动画、气泡、AI/OCR/Agent 后端
- 右键菜单不创建，只发送 `pet.contextMenuRequested` 事件，由 FatFish 渲染统一菜单

这样 FatFish 内部不会出现任何原版 WPF 窗口。

### 2.6 版本同步策略

FatFish 固定桌宠运行时版本，不追每个上游版本：

| 上游更新类型 | 处理方式 |
| --- | --- |
| 大功能（新 Agent 体系、新 AI 能力、动画系统重构） | 整体升级运行时，重新适配 IPC 与 UI |
| 中等功能（新设置项、新动作规则、工作区变化） | 评估后升级，补齐 IPC 与 UI 字段 |
| 小修复（文案、个别 bug、兼容性微调） | 跳过，除非影响安全或启动稳定性 |
| 纯动画素材 | 可直接替换资源包，不改代码 |

版本信息写入 FatFish 的运行时清单：

```json
{
  "runtimeVersion": "1.1.5",
  "managementProtocol": 1,
  "capabilities": ["model", "agent", "workspace", "persona", "permission", "menu"]
}
```

FatFish 通过 `management.hello` 读取实际能力；缺失能力时隐藏对应 UI，不报错。安全漏洞、崩溃、无法启动这三类修复允许单独 cherry-pick。

---

## 3. 方法目录

### 3.1 应用状态

| 方法 | 参数 | 返回 |
| --- | --- | --- |
| `app.status` | `{}` | 版本、模型状态、Agent 状态、电池暂停、隐藏状态、提线木偶 |
| `app.show` / `app.hide` | `{}` | `{ok}` |
| `app.quit` | `{}` | 退出桌宠 |
| `app.resetPosition` | `{}` | 将桌宠移回主屏默认位置 |

### 3.2 模型

| 方法 | 参数 | 返回 / 事件 |
| --- | --- | --- |
| `model.status` | `{}` | `{state, selection, available, sources, partial, error}` |
| `model.sources` | `{}` | 两个自动源 + 手动源说明 |
| `model.install.start` | `{sourceId:"huggingface"|"domestic", resume?:true}` | `{jobId}` |
| `model.install.cancel` | `{jobId, discardPartial?:false}` | `{ok}` |
| `model.install.import` | `{path, allowUnverified?:false}` | `{jobId}` 或 `MODEL_UNVERIFIED` |
| `model.install.none` | `{}` | 保存「无模型」选择 |
| `model.verify` | `{}` | 重新检查模型可用性 |
| `model.revealFolder` | `{}` | 打开模型目录 |

事件：

```json
{"jsonrpc":"2.0","method":"model.progress","params":{
  "jobId":"m-1","phase":"download","received":734003200,"total":2708804480,
  "percent":27.1,"speedBytesPerSec":5242880
}}
{"jsonrpc":"2.0","method":"model.state","params":{
  "state":"ready","selection":{"id":"huggingface","fileName":"...gguf"}
}}
```

状态机：

```text
idle → downloading → verifying → ready
idle → importing   → verifying → ready
downloading → cancelled → idle（保留 .partial）
importing   → failed    → idle
```

规则：

- 同一时间只允许一个模型任务；重复 start 返回 `409`
- 取消下载默认保留 `.partial`，`discardPartial=true` 才删除
- 手动导入未知模型：先返回 `MODEL_UNVERIFIED` 和 SHA-256，FatFish 弹确认后带 `allowUnverified=true` 重试
- 模型文件选择由 FatFish 的 Tauri 文件对话框完成，上游只接收路径，不弹 WPF 对话框

### 3.3 Agent

| 方法 | 参数 | 说明 |
| --- | --- | --- |
| `agent.status` | `{}` | 启用状态、Harness、连接状态、模型、会话、工作区、配置项 |
| `agent.harnesses` | `{}` | 21 个 Harness 列表：id/name/website/detected/requiresSetup |
| `agent.detect` | `{}` | 重新检测本机 CLI，返回最新列表 |
| `agent.enable` | `{enabled, acceptPrivacy:true}` | 启用/关闭 Agent；隐私提示由 FatFish 弹 |
| `agent.selectHarness` | `{harnessId}` | 切换 Harness 并保存 |
| `agent.connect` | `{}` | 连接当前 Harness |
| `agent.reconnect` | `{}` | 重新连接 |
| `agent.disconnect` | `{}` | 断开 |
| `agent.newConversation` | `{}` | 开始新对话 |
| `agent.cancel` | `{}` | 取消当前请求 |
| `agent.config.get` | `{}` | `{revision, options:[...]}` |
| `agent.config.set` | `{optionId, value}` | 修改模型/权限/思考深度等 |
| `agent.workspace.get` | `{}` | 当前工作区路径 |
| `agent.workspace.create` | `{parentPath, name}` | 创建并切换 |
| `agent.workspace.open` | `{path}` | 打开已有工作区 |
| `agent.workspace.reveal` | `{}` | 在资源管理器打开 |
| `agent.workspace.clear` | `{path, confirm:true}` | 校验并清空 |
| `agent.persona.get` | `{}` | 人设全文与路径 |
| `agent.persona.set` | `{text}` | 保存人设 |
| `agent.permission.respond` | `{requestId, optionId|null}` | 回应权限/认证请求 |
| `agent.chatLog.get` | `{limit}` | 可选：读取最近聊天记录 |

事件：

```json
{"jsonrpc":"2.0","method":"agent.state","params":{
  "enabled":true,"harnessId":"claude","connected":true,"busy":false,
  "status":"已连接","currentModel":"...","sessionId":"...","nextWake":null
}}
{"jsonrpc":"2.0","method":"agent.permission.request","params":{
  "requestId":"perm-1","kind":"permission","title":"...","detail":"...",
  "options":[{"id":"allow","name":"允许"},{"id":"deny","name":"拒绝"}]
}}
```

规则：

- `AgentEnabled` 在 MCP 管道只读，在管理管道可写，但必须带 `acceptPrivacy:true`
- 权限/认证请求在管理模式下不再弹 WPF 窗口，改为事件；FatFish 弹统一风格对话框，超时（默认 120 秒）按拒绝处理
- `PuppetMode` 通过 `update_settings` 仍会触发桌面确认；统一 UI 建议新增 `agent.setPuppetMode {enabled, confirm:true}`，由 FatFish 负责确认文案
- 工作区清空、模型取消下载等破坏性操作必须带 `confirm:true`

### 3.4 桌宠菜单

管理模式下原版右键菜单不创建。用户在桌宠上右键时，原版只发送事件：

```json
{"jsonrpc":"2.0","method":"pet.contextMenuRequested","params":{
  "screenX":1280,"screenY":720
}}
```

FatFish 收到后在对应坐标弹出一个**自己的透明菜单窗口**（无边框、置顶、失焦自动关闭），样式与 FatFish 一致。菜单项：

| 菜单项 | 动作 |
| --- | --- |
| 互动 | `say` + `play_action` |
| 打开设置 | FatFish 设置弹窗 |
| 显示 / 隐藏桌宠 | `app.show` / `app.hide` |
| 重置位置 | `app.resetPosition` 或 `update_settings {Left:null, Top:null}` |
| 退出桌宠 | `app.quit` |

FatFish 菜单窗口只负责显示，不持有业务状态；所有动作仍通过管理管道下发。

### 3.5 更新：移除

- 管理模式下不启动原版 `UpdateService`，不创建 `UpdateWindow`
- `CheckUpdatesOnStartup` 强制关闭，设置 UI 中不显示
- 不提供 `update.*` IPC
- 上游出新版本时，由 FatFish 拉取上游仓库、重新构建运行时、适配 IPC/UI，再随 FatFish 客户端更新一起发布
- 运行时清单记录当前固定的上游版本，FatFish 自己的更新器负责整包升级

---

## 4. 上游改造清单

### 4.1 新增项目

```text
code/BigBlueFish.Management/
  ManagementServer.cs       命名管道、握手、JSON-RPC 分发
  ManagementProtocol.cs     请求/响应/事件 DTO、错误码
  ManagementState.cs        当前任务、连接、能力
  ModelManagement.cs        模型状态、下载、导入、取消
  AgentManagement.cs        Agent 状态、连接、配置、工作区、人设
  ManagementEvents.cs       事件推送
```

Windows 项目引用该工程；Safe 版不引用（没有 Agent，也没有 MCP）。

### 4.2 重构点

| 文件 | 改造 |
| --- | --- |
| `deployment/ModelInstallWindow.cs` | 抽出 `ModelInstallService`：状态机、下载、导入、取消、进度；窗口只负责渲染 |
| `Companion/CompanionAgentSettings.cs` | 抽出 `AgentSettingsController`：Harness 检测、启用、选择、连接、配置项、人设 |
| `Companion/CompanionAgentWorkspaceSettings.cs` | 抽出 `AgentWorkspaceController`：当前路径、创建、打开、清空 |
| `Companion/CompanionMcp.cs` | 暴露连接状态与事件；权限请求改为可注入的 `IPermissionPrompt` |
| `Companion/CompanionWindow.cs` | 解析 `--management-pipe` / `--management-token`，启动管理服务 |
| `App.xaml.cs` | 保存启动参数，初始化管理服务 |
| `BigBlueFish.Windows.csproj` | 引用 `BigBlueFish.Management` |

### 4.3 兼容策略

- 管理管道协议版本 `1`，能力列表协商
- 上游新版本增加字段时，旧 FatFish 忽略未知字段；新增方法返回 `-32601`
- 补丁保持「新增文件 + 小范围抽取」，避免大改上游核心逻辑，方便每次上游发版后 rebase
- 固定上游 commit；每次同步记录补丁文件清单

### 4.4 上游同步原则

- 不跟随每个上游版本，按「大功能才升级」策略执行
- 补丁集中在 `BigBlueFish.Management` 新项目与少量抽取文件，减少 rebase 冲突
- 每次升级先跑管理管道协议回归，再跑 UI 回归
- 小版本差异允许存在，但必须在 FatFish 运行时清单中记录当前固定的上游版本

---

## 5. FatFish 侧实现

### 5.1 Rust

```text
src-tauri/src/pet/mod.rs
src-tauri/src/pet/management.rs   命名管道客户端、token、JSON-RPC、事件循环
src-tauri/src/pet/commands.rs     Tauri commands
```

Tauri commands：

```text
pet_management_status
pet_management_call(method, params)
pet_start / pet_stop / pet_show / pet_hide
```

事件转发到前端：

```text
pet://model-progress
pet://model-state
pet://agent-state
pet://agent-permission-request
```

### 5.2 React 设置弹窗

统一使用 FatFish 的卡片/弹窗风格，分组：

| Tab | 内容 | 数据来源 |
| --- | --- | --- |
| 基础 | 缩放、气泡大小、动作间隔、三餐、全屏隐藏、截图隐藏、开机启动 | `get_settings` / `update_settings` |
| 模型 | 当前模型、可用性、源选择、下载进度、取消、手动导入、无模型 | `model.*` |
| Agent | 启用、Harness 选择/检测、连接/重连/新对话/取消、模型与权限选项 | `agent.*` |
| 工作区 | 当前路径、新建、打开、在资源管理器显示、清空 | `agent.workspace.*` |
| 人设 | 人设编辑、保存、恢复默认 | `agent.persona.*` |
| 关于 | 版本、模型状态、运行时版本 | `app.status` |

交互要求：

- 模型下载显示百分比、速度、已下载/总量、取消按钮
- 手动导入用 Tauri 文件对话框选 `.gguf`，未知模型二次确认
- Agent 权限请求用统一 Modal，展示选项，超时自动拒绝
- 所有破坏性操作二次确认
- 设置保存后重新拉取实际值，不做纯前端乐观更新

---

## 6. 安全设计

| 风险 | 措施 |
| --- | --- |
| 其他用户连接管道 | `PipeOptions.CurrentUserOnly` |
| 同用户其他程序伪造控制 | 启动 token + `management.hello` 校验 |
| MCP Agent 越权安装模型/连接 Agent | 管理管道与 MCP 管道完全分离 |
| 权限请求被静默忽略 | 超时自动拒绝；事件带 requestId，响应幂等 |
| 清空工作区误操作 | `confirm:true` + FatFish 二次确认 + 上游路径校验 |
| 模型文件被替换 | 下载后 SHA-256 校验；手动导入显示哈希 |
| 管道消息过大 | 单行 1 MiB 上限，超限断开 |
| 日志泄露隐私 | 管理日志只记录方法名、耗时、错误码，不记录人设/聊天/路径正文 |

---

## 7. 实施顺序

### Phase 1：协议骨架

- 新增 `BigBlueFish.Management` 项目
- `management.hello`、`app.status`、能力协商
- FatFish Rust 客户端与握手
- 用假数据打通请求/响应/事件

### Phase 2：模型

- 抽出 `ModelInstallService`
- `model.status` / `start` / `cancel` / `import` / `none`
- 进度与状态事件
- FatFish 模型 Tab 与文件选择

### Phase 3：Agent 基础

- 抽出 `AgentSettingsController`
- `agent.status` / `harnesses` / `detect` / `enable` / `selectHarness` / `connect` / `reconnect` / `newConversation` / `cancel`
- FatFish Agent Tab

### Phase 4：Agent 高级

- 工作区、人设、动态配置项
- 权限/认证事件与响应
- 提线木偶确认
- FatFish 工作区/人设/权限 Modal

### Phase 5：菜单与收尾

- FatFish 桌宠右键菜单窗口
- 能力降级与版本兼容
- 上游同步脚本与补丁清单

---

## 8. 验证标准

### 模型

- [ ] 无模型状态正确显示
- [ ] 两个源下载进度、速度、剩余时间正确
- [ ] 取消后 `.partial` 保留，再次开始可续传
- [ ] 放弃自动安装会清理 partial 并切手动
- [ ] 手动导入有效 GGUF 成功，未知模型弹出确认
- [ ] 下载断网/磁盘满/校验失败有明确错误
- [ ] 同一时间只允许一个任务

### Agent

- [ ] 21 个 Harness 正确检测（已安装/未安装/需准备组件）
- [ ] 启用前显示隐私提示，取消则不启用
- [ ] 连接、重连、新对话、取消请求正常
- [ ] 动态配置项（模型/权限/思考深度）正确渲染与保存
- [ ] 工作区新建/打开/清空正常，清空需确认
- [ ] 人设读取/保存/清空正常
- [ ] 权限/认证请求弹统一 Modal，允许/拒绝/超时都正确
- [ ] 提线木偶模式确认流程正确

### 安全与兼容

- [ ] 错误 token 被拒绝
- [ ] 其他 Windows 用户无法连接管道
- [ ] MCP 管道无法调用管理方法
- [ ] 上游版本升级后，未知方法/字段优雅降级
- [ ] 桌宠重启后 FatFish 能重新握手
- [ ] FatFish 退出时桌宠按设置退出或保留

---

## 9. 风险

1. **上游重构成本**：`ModelInstallWindow` 和 Agent 设置页逻辑与 UI 耦合，需要先抽取服务；这是本方案最大工作量。
2. **上游更新漂移**：每次上游发版要 rebase 补丁；补丁越集中越好。
3. **权限请求异步化**：原版是同步 WPF 对话框，改成事件后要处理超时、取消、重复响应、连接断开。
4. **模型下载体积**：2.7 GB，下载/校验/断点续传都要在桌宠进程里完成，FatFish 只做展示。
5. **双管道维护**：MCP 管道给 Agent，管理管道给宿主，职责必须严格分离。
6. **安全边界**：管理管道能力很强，token 和 ACL 不能省；不要把管理方法暴露到 MCP。

---

## 10. Phase 1 实现状态

已落地：

| 位置 | 内容 |
| --- | --- |
| `src-tauri/src/pet/management.rs` | 命名管道客户端、token 握手、`app.status`、通用 `call_once` |
| `src-tauri/src/lib.rs` | 注册 `pet_management_probe` / `pet_management_call` |
| `src/lib/pet/management.ts` | 前端类型与 invoke 封装 |
| `integrations/big-blue-fish-management/` | C# 管理服务端骨架、`IManagementApp`、握手与 `app.*` |
| 测试 | Rust 本地管道握手测试；Rust 客户端 ↔ C# 服务端跨语言 `app.status` 测试 |

Phase 1 的 C# 能力声明只包含 `app`，模型/Agent 能力在后续阶段实现后再追加，避免 FatFish 误判。

尚未实现：

- FatFish 首页卡片与设置弹窗 UI（Phase 2 已加入模型 Tab 与开发联调连接页）
- Agent、工作区、人设、权限、菜单方法
- `--management-mode` 下原版窗口屏蔽的完整补丁
- 桌宠运行时打包与启动管理

### Phase 2 补充说明

已完成：

- `BigBlueFish.Management/ModelInstallService.cs`：与上游 `ModelStore` 兼容的模型目录、`model-selection.json`、GGUF 校验、SHA-256、断点续传、导入、无模型切换
- 管理管道方法：`model.status`、`model.sources`、`model.install.start`、`model.install.cancel`、`model.install.import`、`model.install.none`、`model.verify`
- 能力声明更新为 `["app", "model"]`
- FatFish 新增 `DesktopPetCard` 与 `DesktopPetSettingsModal`，模型 Tab 支持源选择、进度、取消、导入 GGUF、切换无模型
- 连接页暂为开发联调入口；运行时自动启动在 Phase 3 接入

验证：

- C# 模型服务导入：未知模型先要求确认，确认后写入 `model-selection.json`，`available=true`
- 无模型切换：写入 `{"Source":"none"}`，`available=false`
- 命名管道跨语言：握手能力 `["app","model"]`，`model.install.import`、`model.status`、`model.install.none` 全部正常

### Phase 3 补充说明

已完成运行时启动管理：

- `src-tauri/src/pet/runtime.rs`
  - 默认运行时路径：`%LOCALAPPDATA%\FatFish\pet-runtime\BigBlueFish.exe`
  - 回退安装包资源目录：`resources/pet-runtime/BigBlueFish.exe`
  - 随机生成管理管道名与 token
  - 以 `--management-mode --management-pipe ... --management-token ...` 启动
  - 最多等待 20 秒完成握手；失败时结束进程树并报错
  - `pet_runtime_status` / `pet_runtime_start` / `pet_runtime_stop` / `pet_runtime_default_path`
  - FatFish 退出时在 `RunEvent::Exit` 中结束运行时进程树
- FatFish 前端：
  - 首页桌宠卡片首次加载自动尝试启动运行时
  - 设置弹窗「连接」页支持查看路径、启动、停止、手动覆盖路径
  - 模型 Tab 自动使用运行时生成的管道与 token
- 验证：Rust 启动 mock 运行时 → 握手 → 读取 `app.status` → 停止，测试通过

### Phase 3 运行时打包

已产出可用的自包含运行时：

- 上游源码：稀疏检出 `code`、`deployment`、`tools`
- 合入 `BigBlueFish.Management`、`CompanionManagement.cs` 与三个上游补丁
- 构建命令：
  `dotnet publish ... -c Release -r win-x64 --self-contained true -p:CompanionInputMode=Ocr`
- 产物约 650 MB，包含 .NET 运行时、GStreamer 与 212 个透明动画
- 已安装到 `%LOCALAPPDATA%\FatFish\pet-runtime\`
- 已生成发布包 `release/pet-runtime-v1.1.5-win-x64.zip`（约 535 MB）
- 实测：Rust 启动真实 `BigBlueFish.exe` → 管理管道握手成功 → `app.status` 返回 → 停止进程树

尚未完成：

- 将运行时压缩包接入 FatFish 安装包或首次启动下载
- 设置窗口、托盘菜单、右键菜单的完整屏蔽
- Windows Job Object 兜底（FatFish 崩溃时自动结束子进程）
- Agent、工作区、人设、权限、菜单方法

### Phase 4 补充说明

已完成 Agent 管理接口与原版界面屏蔽：

- C# 侧新增 `BigBlueFish.Management/AgentManagement.cs`，定义 `IAgentController` 与权限请求模型
- `IManagementApp` 增加 `IAgentController? Agent`，握手能力按需追加 `agent`，实测返回 `["app","model","agent"]`
- 管理方法 21 个：
  `agent.status`、`agent.harnesses`、`agent.detect`、`agent.enable`、`agent.selectHarness`、
  `agent.connect`、`agent.reconnect`、`agent.disconnect`、`agent.newConversation`、`agent.cancel`、`agent.puppetMode`、
  `agent.config.get`、`agent.config.set`、`agent.workspace.get`、`agent.workspace.create`、`agent.workspace.open`、`agent.workspace.clear`、
  `agent.persona.get`、`agent.persona.set`、`agent.permission.pending`、`agent.permission.respond`
- 上游 `CompanionManagement.cs` 实现全部适配：Harness 检测、工作区切换、人设读写、权限 waiter 字典
- `RequestAgentPermission` 在管理模式下转 `RequestManagementPermissionAsync`，由 FatFish 轮询 `agent.permission.pending` 后应答
- 原版界面屏蔽（补丁见 `integrations/big-blue-fish-management/upstream-changes.patch`）：
  `OpenCompanionSettings`、`OpenModelInstaller`、`CheckForUpdates`、`OpenUpdateWindow`、`BuildCompanionTray`、`BuildCompanionContextMenu` 在管理模式下直接返回；
  右键事件直接 return；`ShutdownCompanion` 对 null 的 `companionContextMenu` 做保护
- FatFish 前端：
  - `src/lib/pet/agent.ts`：Agent 类型与 21 个 IPC 封装
  - `src/components/desktop-pet/DesktopPetAgentTab.tsx`：启用/隐私确认、Harness 选择与重检、连接/重连/断开、新对话/取消、提线木偶、模型与权限配置、工作区新建/打开/清空、人设编辑、权限弹窗
  - 设置弹窗改为「模型 / Agent / 连接」三个 Tab，2 秒轮询状态与待处理权限

验证：

- 真实运行时握手 `capabilities=["app","model","agent"]`
- `agent.status`、`agent.harnesses`、`agent.detect`、`agent.config.get`、`agent.workspace.get` 正常返回
- `agent.persona.get` 未连接时返回 409「Agent 尚未连接。」，`agent.permission.pending` 返回 `null`
- 管理模式下顶层可见窗口只有「蓝色大肥鱼」；`app.hide` 后无可见窗口，`app.show` 恢复
- `app.quit` 正常退出，退出码 0
- 运行时已重新发布并安装，`release/pet-runtime-v1.1.5-win-x64.zip` 更新为含 Phase 4 代码的版本

尚未完成：

- FatFish 自己的桌宠右键菜单（当前右键无反应），需要新增右键事件或由 FatFish 自建菜单
- 托盘图标仅做了代码层屏蔽，未在通知区域人工核对
- Windows Job Object 兜底（FatFish 崩溃时自动结束子进程）
- 运行时压缩包接入 FatFish 安装包或首次启动下载

### Phase 5 补充说明

已完成桌宠右键菜单（FatFish 自建，替代原版菜单）：

- 管理协议新增服务端主动通知（JSON-RPC 无 `id` 消息），`ManagementServer.Broadcast(method, payload)`；
  已握手连接登记为 `ClientEndpoint`，写失败自动移出广播列表
- 新事件 `app.contextMenuRequested`（参数 `screenX` / `screenY`），管理模式下右键桌宠时广播
- 新方法 `app.openInput`：打开 Agent 对话输入框，返回 `{ ok }`
- Rust 侧新增常驻事件连接：`pet/events.rs` 负责代数号与重连，`management::run_event_loop` 负责读写；
  运行时重启/停止时递增代数号取消旧监听，断线后退避 1 秒重连
- Rust 侧新增透明菜单窗口 `pet-menu`（196×246，无边框、置顶、跳过任务栏、失焦销毁），
  按屏幕边界自动修正弹出位置；每次右键重建，保证主题与主题色最新
- 菜单动作命令 `pet_menu_action`：`hide-pet` / `settings` / `chat` / `restart` / `quit` / `dismiss`
- 前端 `PetMenuPage`：隐藏桌宠、桌面宠物设置、打开对话、重启桌宠、退出桌宠；
  「打开对话」在 Agent 未启用或未连接时置灰并给出提示
- 设置弹窗「连接」页新增「桌宠窗口」区块，可显示/隐藏桌宠并显示当前状态
- 首页卡片在桌宠被隐藏时显示「桌宠已隐藏 · 点击设置恢复」

验证：

- 右键桌宠可弹出 FatFish 菜单（用户实测）
- 菜单窗口与主窗口共享 WebView2 存储，主题与主题色自动一致

已知限制：

- 隐藏桌宠后桌宠不再接收右键，只能从 FatFish 设置弹窗恢复显示
- 「打开对话」需要先启用并连接 Agent，否则菜单项为禁用态
- Rust 侧保留了事件通道的连接/右键日志，便于后续排查

### Phase 6 补充说明（2026-12-03）

已完成：

- **菜单窗口复用**：固定大小透明小窗口，原生透明背景；重复右键只移动/显示，不再重建 WebView，修复黑屏闪烁和全屏层遮挡桌宠。
- **菜单状态复位**：动作结束、窗口重新聚焦/可见时复位按钮；修复重置位置等动作后菜单全灰。
- **首次外部点击**：首次显示延迟抢焦点，并用鼠标按键轮询兜底，修复第一次右键点空白不隐藏。
- **基础设置页**：直接读写运行时 `data/preferences.json`，覆盖缩放、气泡、动作间隔、气泡时长、说话间隔、三餐、全屏/截图隐藏、模型/电池/更新、Agent 日常说话与天气地区；保存时停止运行时、写入并重启。
- **默认自动显示**：`fatfish_pet_hidden` 缺省为 false，基础设置提供「启动时自动显示」开关。
- **重置位置 / 模型目录**：右键菜单新增 `app.resetPosition`；模型页新增打开 `data/models`。
- **Job Object 兜底**：桌宠进程加入带 `KILL_ON_JOB_CLOSE` 的 Job Object，FatFish 崩溃或退出时系统连带结束桌宠。
- **MCP 桥补齐**：运行时缺少 `BigBlueFish.Mcp.exe` 时 Agent 会报「安装包缺少内部 MCP 组件」；现从上游源码构建并随运行时/安装包分发。
- **运行体内置**：安装载荷包含完整 `pet-runtime`（约 2.5 GB），并在打包时强校验 `BigBlueFish.exe` 与 `BigBlueFish.Mcp.exe`。

已知限制：

- 隐藏桌宠后仍只能从 FatFish 设置或首页卡片恢复。
- Agent 的 Harness 需要本机安装对应 CLI；Antigravity 桌面版不提供 `antigravity` CLI 时无法连接。
- 代码签名证书未到位，本版本安装包仍未签名。

### Phase 7 补充说明（2026-12-03）

已完成：

- **右键菜单对齐原版**：原版右键只有「设置、天气、吐字测试、隐藏桌宠」；补齐 `天气` 与 `吐字测试`，保留重置位置、打开对话、重启、退出。
- **MCP Control 客户端**：新增 `pet/mcp.rs`，枚举 `\\.\pipe\BigBlueFish.Control.*`，完成 `initialize` / `notifications/initialized` 握手，支持 `get_settings`、`update_settings`、`request_local_speech`、`say`。
- **吐字测试**：模型页/右键菜单均可触发本地模型立即说一句；`generated=false` 表示模型仍在加载，设置页的循环试说会自动重试。
- **天气播报**：读取运行时 `data/cache/weather.json` 中对应 `WeatherRegionCode` 的上下文，压缩成短句后通过 `say` 显示，不额外请求网络。
- **10–20 秒试说**：基础设置「主动说话间隔」下新增 10/15/20 秒测试模式，循环调用本地模型，便于快速验证模型是否生效。

已知限制：

- 天气与吐字测试依赖运行时 MCP Control 管道，即需要先启用 Agent；关闭 Agent 时菜单会给出提示。
- `request_local_speech` 要求 `AgentDailySpeech=false`，且模型可用、桌宠未隐藏、未在电池暂停状态。
- 天气数据来自运行时缓存；若已超过刷新周期，播报的仍是缓存中的最近一次资料。
