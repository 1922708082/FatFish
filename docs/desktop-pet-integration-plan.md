# 桌面宠物嵌入 FatFish 首页技术方案

> 调研对象：`https://github.com/Bai-Cute/big-blue-fish-desktop-pet`（蓝色大肥鱼，v1.1.5）
> 目标：将桌宠作为卡片组件嵌入 FatFish 首页「手机远程」下方，在软件内部运行，不通过快捷方式启动外部程序。
> 本文所有结论均基于仓库源码、资源清单与实际浏览器验证。
> 现状（0.0.8）：方案已落地，运行时改为按需下载（约 540 MB），支持单独更新与卸载；详见 `docs/project-handover-checklist.md`。

---

## 最终架构修订（2026-12-03）

以下决策取代前文“卡片内 Web 化渲染”的推荐：

- 桌宠保持独立桌面置顶窗口，由 FatFish 作为宿主启动与管理，**不把宠物缩进首页卡片**。
- 首页「手机远程」下方卡片仅作为状态与控制入口（启动、停止、显示/隐藏、打开设置）。
- **所有设置、模型安装、Agent 配置、权限请求、桌宠右键菜单均由 FatFish 提供**，管理模式下不显示任何原版 WPF 窗口。
- **原版更新功能整体移除**：不显示更新窗口、不启动原版更新器；上游有新版本时拉取仓库重新构建运行时，随 FatFish 客户端更新一起发布。
- 原版运行时只保留桌宠窗口、透明动画、气泡、AI/OCR/Agent 后端。
- 上游采用**选择性同步**：大功能升级才整体跟进，小修复不追；固定运行时版本并记录能力清单。
- 详细 IPC 契约见 [desktop-pet-ipc-extension.md](file:///f:/NexBox/docs/desktop-pet-ipc-extension.md)。

前文的技术调研、资源数据和 Web 渲染可行性验证继续有效；实施以本节为准。

---

## 0. 结论摘要

1. 上游是 **C# / .NET 10 / WPF 桌面程序**，不是 Web 组件，也不是可以简单 iframe 嵌入的网页。
2. 直接把它现有的 WPF 透明窗口用 `SetParent` 塞进 FatFish 窗口 **不可行**：WPF 使用 `AllowsTransparency=true` 的分层窗口，不能作为 `WS_CHILD` 子窗口；WebView2 还有 airspace 问题，无法稳定裁剪到卡片区域。
3. **推荐方案：把动画播放与宠物交互层移植为 React 组件，运行在 FatFish 现有 WebView2 中**。这是真正意义上的「软件内部运行」，不产生第二个可见进程，也不创建快捷方式。
4. 关键可行性已验证：上游动画是带 Alpha 的 VP9 WebM。用 Chromium 实测，透明区域正常保留（角落 alpha≈0，中心 alpha=255），可以直接用 `<video>` 播放。
5. 资源体量需要分级：共 **106 个动作 / 212 个 WebM（标准+兼容两套）/ 约 423 MB**。不能全部塞进安装包，采用「内置核心包 + 完整包按需下载」。
6. AI 能力（本地 4B 模型、OCR 读屏、天气新闻、ACP/MCP）与视觉交互是两层能力。第一阶段先做完整的宠物动画与鼠标交互；AI 作为第二阶段，用 Rust 原生移植或受管辅助进程实现。**「所有原有交互功能」中的视觉交互可以在第一阶段全覆盖；AI/OCR/ACP 需要单独确认范围。**

---

## 1. 上游项目技术调研

### 1.1 技术栈

| 维度 | 结论 |
| --- | --- |
| 语言/框架 | C#，.NET 10，WPF + WinForms 互操作 |
| 目标框架 | `net10.0-windows10.0.26100.0`（OCR 版），x64 |
| 窗口 | WPF 无边框透明窗口，`AllowsTransparency=true`、`WindowStyle=None`、`ShowInTaskbar=False` |
| 动画 | 212 个透明 WebM（VP9 + Alpha，`ALPHA_MODE=1`），106 个逻辑动作 |
| 动画元数据 | `assets/fish/animations.json`：Idle / Click / Drag / Greeting / Daily / Event 等池与权重 |
| 视频解码 | GStreamer 1.29.2 透明视频播放，自绘 alpha 阈值合成 |
| AI | Qwen3.5-4B Q4_K_M GGUF（约 2.7 GB），llama.cpp b10809，本地推理 |
| 读屏 | Windows OCR / Tesseract / Apple Vision，按平台分支 |
| 扩展 | ACP 连接 21 款 CLI Agent；MCP stdio 桥接；本地命名管道 JSON-RPC |
| 许可 | 代码 Apache-2.0；动画资源 MIT（Copyright PC2005-cloud） |

关键源码位置：

| 文件 | 作用 |
| --- | --- |
| `code/BigBlueFish.Windows/Companion/CompanionWindow.cs` | 窗口生命周期、透明窗口、点击/拖动、托盘、电源事件 |
| `Companion/CompanionAnimations.cs` | 动画池、播放、点击/拖动反应 |
| `Companion/CompanionAnimationPolicy.cs` | 权重、节日、饭点、季节、夜间等选择策略 |
| `Companion/CompanionVideoPlayer.cs` | 透明视频帧解码与 Alpha 合成 |
| `Companion/CompanionBubble.cs`、`CompanionSpeech.cs` | 气泡窗口、逐字显示 |
| `Companion/CompanionMenus.cs` | 右键菜单、天气/地点菜单 |
| `Companion/CompanionBrain.cs` | 本地模型、推理、电池策略、提示词 |
| `Companion/CompanionOcr.cs`、`CompanionScreenCapture.cs` | 前台窗口捕获与 OCR |
| `BigBlueFish.Control/ControlServer.cs` | 命名管道 JSON-RPC，MCP 桥接使用 |

### 1.2 动画资源实测

| 指标 | 数值 |
| --- | --- |
| 逻辑动作数（`animations.json`） | 106 |
| WebM 文件数 | 212（标准/兼容两套同名文件） |
| 总大小 | 约 422.9 MB |
| 单个大小 | 约 194 KB – 8.5 MB |
| 分辨率/帧率（抽样） | 640×360，24 fps，VP9，Alpha |
| 池分布 | Event 91、Click 5、Disabled 4、Idle 3、Greeting 1、Daily 1、Drag 1 |

Alpha 验证方式：把其中一个 WebM 放到洋红色背景上，用 Chromium 播放并读取 canvas 像素，结果：

```text
readyState=4 cornerAlpha=1 cornerRGBA=0,0,0,1 centerAlpha=255
```

说明透明区域保留，中心人物不透明，可直接用于卡片内叠加。

### 1.3 可嵌入性判断

| 方案 | 可行性 | 结论 |
| --- | --- | --- |
| iframe 嵌入原程序 | 无 | WPF 不是网页，没有可嵌入 URL |
| `SetParent` 把 WPF 窗口塞进 Tauri 窗口 | 低 | 分层透明窗口不能作为子窗口；WebView2 airspace 会导致盖住网页、无法裁剪、DPI/输入异常；仍然是独立进程 |
| 截屏 + 图像识别转发 | 低 | 延迟、输入映射、性能都不可接受 |
| 把动画与交互移植成 React/WebView2 组件 | 高 | 推荐；真正内嵌、可控、可打包 |
| 保留原程序做 AI 辅助进程 | 中 | 仅第二阶段可选；需要进程管理与 IPC，且不是「零外部进程」 |

**因此，第一阶段的正确路径是 Web 化移植，而不是窗口嵌入。**

---

## 2. FatFish 侧接入点

### 2.1 首页插入位置

[HomePage.tsx](file:///f:/NexBox/src/pages/HomePage.tsx) 右侧栏当前结构：

```tsx
<Box pt={6}>
  <VStack spacing={2} align="stretch">
    <HStack spacing={2} justify="flex-end">
      {feedback...}
      {docs...}
      {qqGroup...}
    </HStack>
    {SHOW_REMOTE_ACCESS_CARD && remoteAccessCardReady && remoteAccessCardEnabled && <RemoteAccessCard />}
    {homeAds.length > 0 && <HomeAdCards ads={homeAds} />}
  </VStack>
</Box>
```

「手机远程」卡片宽度为 `260px`（[QqFeedbackCards.tsx](file:///f:/NexBox/src/components/QqFeedbackCards.tsx)）。桌宠卡片应插在 `RemoteAccessCard` 之后、广告卡之前：

```tsx
{SHOW_REMOTE_ACCESS_CARD && remoteAccessCardReady && remoteAccessCardEnabled && <RemoteAccessCard />}
{petCardReady && petCardEnabled && <DesktopPetCard />}
{homeAds.length > 0 && <HomeAdCards ads={homeAds} />}
```

这样卡片天然位于「手机远程」正下方，不改变现有网格与广告位置。

### 2.2 现有能力

- Tauri 2 + React 19 + Chakra UI，已有 `LiquidGlassCard` 卡片样式。
- `assetProtocol.enable=true`、`scope=["**"]`，可直接加载 `src-tauri/resources` 下的资源。
- `csp: null`，无额外媒体源限制。
- WebView2 启动参数已带 `--autoplay-policy=no-user-gesture-required`，`<video muted autoplay>` 不会被拦截。
- 已有设置页开关模式（`useRemoteAccessCardEnabled` 等）可以复用。

---

## 3. 总体方案

### 3.1 架构

```text
HomePage
  └─ DesktopPetCard (260px 宽卡片)
       ├─ PetStage          <video> 透明 WebM 播放
       ├─ PetBubble         气泡文字（逐字显示）
       ├─ PetMenu           右键菜单（互动/换动作/设置/隐藏）
       └─ PetSettingsModal  缩放、间隔、气泡时长
            │
            ├─ usePetEngine        调度器：Idle/Event/Click/Drag/Greeting
            ├─ animation-policy    权重、节日、饭点、季节、夜间
            ├─ pet-store           Zustand + Tauri store 持久化
            └─ pet-assets          本地资源清单 / 按需下载 / 校验
```

第一阶段不访问网络，不上传任何数据，不使用 OCR，不启动外部进程。

### 3.2 新增文件建议

```text
src/components/home/DesktopPetCard.tsx
src/components/home/pet/PetStage.tsx
src/components/home/pet/PetBubble.tsx
src/components/home/pet/PetMenu.tsx
src/components/home/pet/PetSettingsModal.tsx
src/hooks/usePetEngine.ts
src/lib/pet/animation-policy.ts
src/lib/pet/animation-types.ts
src/lib/pet/asset-provider.ts
src/stores/pet-store.ts
src-tauri/resources/pet/animations.json
src-tauri/resources/pet/core/*.webm
```

### 3.3 数据模型

```ts
export interface PetAnimation {
  Id: string;
  File: string;
  Pool: "Idle" | "Click" | "Drag" | "Greeting" | "Daily" | "Event" | "Disabled";
  Weight: number;
  Festival?: string;
  RadiusDays?: number;
  FestivalMode?: "Triangle" | "Flat";
  FestivalWeight?: number;
  Meal?: "Breakfast" | "Lunch" | "Dinner" | "Any";
  MealBoost?: number;
  SeasonOnly?: "Spring" | "Summer" | "Autumn" | "Winter";
  NightOnly?: boolean;
  WorkKind?: string;
  WorkWeight?: number;
  MoveKind?: string;
  HourParity?: number;
}

export interface PetSettings {
  enabled: boolean;
  scale: number;          // 0.5 - 2.0
  eventIntervalSec: number; // 30 - 300
  bubbleDurationSec: number;
  animationPack: "core" | "full";
}
```

---

## 4. 动画引擎实现

### 4.1 播放器

- 只保留 **一个** `<video>` 元素，切换 `src`，避免 106 个视频同时占用解码器。
- 每个动作播放结束后再切下一个；Idle 类可以 `loop`。
- 预加载下一个动作：创建隐藏的 `new Audio()` 不适用于视频；用第二个 `<video preload="auto">` 或将下一个 WebM 以 `fetch` 预热到缓存。
- 透明背景：`video { background: transparent; }`，卡片背景保留在视频下方。
- 暂停策略：`document.visibilityState === "hidden"`、窗口最小化、用户关闭卡片时暂停；恢复时继续 Idle。
- 性能保护：低电量/省电模式下降级为静态首帧或降低帧率。

### 4.2 调度策略（移植 `CompanionAnimationPolicy`）

1. 加载 `animations.json`，按 `Pool` 分组。
2. 过滤：
   - `Disabled` 永不选；
   - `NightOnly` 仅在 23:00–08:00；
   - `SeasonOnly` 按当前季节；
   - `Festival` 按节日及 `RadiusDays` 计算三角权重；
   - `Meal` 按用户设置的饭点前后一小时加权；
   - `HourParity` 按小时奇偶过滤。
3. 加权随机，避免连续重复同一动作。
4. 默认调度：
   - 首次进入 3–5 秒后播 Greeting；
   - 之后按 `eventIntervalSec`（默认 40 秒）在 Event/Idle 池中选；
   - 用户点击 → Click 池（5 个）；
   - 拖动开始 → Drag 池（1 个），松手回到 Idle；
   - 每 30 分钟可插入一次 Daily。

### 4.3 交互映射

| 用户操作 | 行为 |
| --- | --- |
| 单击宠物 | 播放 Click 池随机动作，气泡说一句短句 |
| 双击宠物 | 打开放大弹窗（640×360）或 AI 对话入口（第二阶段） |
| 按住拖动 | `setPointerCapture`，播放 Drag 动作；限制在卡片内，松手回位 |
| 右键 | 菜单：换一个动作 / 互动 / 设置 / 隐藏卡片 |
| 悬停 | 轻微放大 1.03，不触发动画 |
| 键盘 | 卡片可聚焦，Enter 触发互动，Esc 关闭菜单 |

不做桌面级拖拽、贴边、点击穿透、托盘，这些属于原桌面窗口能力，卡片内不需要。

### 4.4 气泡

- 绝对定位在宠物上方，半透明奶油色背景，圆角，阴影。
- 逐字显示，支持取消/替换；默认 4 秒后淡出。
- 文本来源第一阶段使用内置短句池（问候、点击回应、饭点、节日），不需要模型。
- 第二阶段可接 AI 回复，沿用同一气泡组件。

### 4.5 卡片布局

建议尺寸（与「手机远程」同宽）：

```text
卡片宽 260px
├─ 顶部 28px：标题「桌面宠物」+ 设置/隐藏按钮
├─ 舞台 260×200px：透明视频 object-fit: contain，宠物居中
├─ 气泡：叠在舞台上方
└─ 底部 24px：当前动作名 / 互动提示
```

- 舞台高度 200px，视频 640×360 按宽度 260 缩放到 146px 高，宠物本体略小；可在舞台上用 `transform: scale(1.15)` 并裁掉透明边，或提供「放大」按钮查看 640×360。
- 卡片使用 `LiquidGlassCard`，`overflow: hidden`，`border-radius` 裁切。
- 卡片隐藏时不卸载引擎状态，仅暂停视频与计时器。

---

## 5. 资源加载与打包

### 5.1 分级资源

| 包 | 内容 | 体积（估算） | 分发方式 |
| --- | --- | --- | --- |
| 核心包 | Idle 3 + Click 5 + Drag 1 + Greeting 1 + Daily 1 + 常用 Event 19 | 约 50–70 MB | 随安装包内置 |
| 完整包 | 其余 Event 与节日/季节动作，共 106 个动作 | 约 423 MB | 首次启用完整包时下载 |
| 可选高清包 | 如后续转码 480p/720p | 待定 | 按需 |

核心包必须覆盖：待机、点击、拖动、问候、日常、吃饭、睡觉、节日代表动作，保证不下载完整包也有完整的基础体验。

### 5.2 资源存放

- 内置：`src-tauri/resources/pet/`，在 `tauri.conf.json` 的 `bundle.resources` 增加 `"resources/pet/*"`。
- 运行时通过 `convertFileSrc()` 转成 `asset://` URL，交给 `<video src>`。
- 完整包：下载到 `%LOCALAPPDATA%\FatFish\pet\full\`，用 manifest 校验，不写入安装目录，卸载可保留或清理。
- 中文文件名在 URL 中必须 `encodeURIComponent`；manifest 使用 ASCII ID 映射到文件，避免路径编码问题。

### 5.3 下载与校验

```text
GET https://github.com/1922708082/FatFish/releases/download/pet-assets-v1/pet-full.zip
  → 断点续传（Range）
  → SHA-256 校验
  → 解压到缓存目录
  → 校验 animations.json 与每个文件的大小/哈希
  → 写入 completed 标记
```

失败时保留核心包，卡片继续可用，不阻塞首页。

### 5.4 许可与归属

- 动画资源为 MIT，必须保留 `assets/fish/LICENSE.txt`，并在 `THIRD-PARTY-NOTICES.md` 增加：
  - Big Blue Fish Desktop Pet：Apache-2.0（代码）、MIT（动画资源，Copyright PC2005-cloud）。
- 角色形象是对 DeepSeek 的二创虚拟形象。**公开分发前需要确认角色 IP 授权**；如果仅个人/小范围使用，风险较低，但商业分发需要单独评估。
- 上游代码 Apache-2.0 与本项目 AGPL-3.0 兼容，但必须保留 NOTICE/许可文本。

---

## 6. AI / OCR / ACP 的第二阶段方案

第一阶段的卡片不包含以下能力：

- 本地 4B 模型对话；
- 前台窗口 OCR 读屏；
- 天气、科技新闻；
- ACP/MCP 连接 CLI Agent。

这些能力与「动画卡片」是解耦的。第二阶段有两种路径：

### 方案 A：Rust 原生移植（推荐，零外部进程）

- 用 Rust `llama-cpp-2` 或 `llama-cpp-sys` 加载 GGUF；
- Windows OCR 通过 `windows` crate 调 `Windows.Media.Ocr`；
- 天气/新闻用 `reqwest` + RSS；
- ACP/MCP 用 Rust 实现客户端，或保留本地命名管道协议。
- 优点：完全在 FatFish 进程内，符合「不启动外部程序」；
- 缺点：工作量大，模型 2.7 GB 需要单独下载与显存策略。

### 方案 B：受管辅助进程（快速复用上游 AI）

- 从上游抽出无 UI 的 `CompanionBrain` / `CompanionOcr` / `CompanionWeather` / `CompanionNews` 为 .NET 控制台服务；
- 通过命名管道 JSON-RPC 与 FatFish 通信（上游 `ControlServer` 已是命名管道 + JSON-RPC）；
- Tauri 负责启动、退出、崩溃重启，不创建快捷方式，不显示窗口；
- 优点：AI 行为与上游一致；
- 缺点：仍是辅助进程，若严格要求「零外部进程」则不适用。

### IPC 契约（若采用方案 B）

```json
{ "jsonrpc": "2.0", "id": 1, "method": "pet.status", "params": {} }
{ "jsonrpc": "2.0", "id": 2, "method": "pet.say", "params": { "text": "..." } }
{ "jsonrpc": "2.0", "id": 3, "method": "pet.animate", "params": { "id": "Click" } }
{ "jsonrpc": "2.0", "id": 4, "method": "pet.ocr", "params": { "window": "foreground" } }
```

隐私要求：OCR 内容只在本机内存中使用，不上传、不落盘；默认关闭，首次开启需要明确授权；电池供电时暂停推理。

---

## 7. 分步实施流程

### Phase 0：许可与资源审计

- 确认角色形象授权范围；
- 保留上游 LICENSE、THIRD-PARTY、动画 LICENSE；
- 确定核心包动作清单与完整包清单；
- 固化上游 commit，避免后续漂移。

### Phase 1：资源与类型

- 复制 `animations.json` 与核心 WebM 到 `src-tauri/resources/pet/`；
- 生成 `animation-types.ts`；
- 编写 `asset-provider.ts`，支持内置路径与下载缓存两种来源；
- 增加 `bundle.resources` 配置与 `THIRD-PARTY-NOTICES.md` 条目。

### Phase 2：动画引擎

- 实现 `usePetEngine`：加载、池选择、定时器、播放结束回调；
- 移植节日/饭点/季节/夜间权重；
- 实现 `<video>` 播放器与预加载；
- 实现暂停/恢复、可见性监听、低电量降级。

### Phase 3：卡片与交互

- 新建 `DesktopPetCard`，在 `HomePage.tsx` 的 `RemoteAccessCard` 后插入；
- 实现点击、双击、拖动、右键菜单、气泡；
- 复用 `LiquidGlassCard` 样式，适配 260px 宽；
- 增加设置页开关、缩放、间隔、气泡时长；
- 持久化到 Tauri store/localStorage。

### Phase 4：完整包下载

- 制作 `pet-full.zip` 与 manifest；
- 上传到 FatFish Releases（独立 tag 或资产）；
- 实现断点续传、SHA-256、失败回退；
- 设置页显示下载进度与占用空间。

### Phase 5：AI（可选）

- 先做方案 A 的 Rust 移植最小闭环：模型加载 + 文本生成；
- 再做 OCR/天气/新闻；
- 最后接 ACP/MCP；
- 全部默认关闭，按需启用。

### Phase 6：验收

- 功能、视觉、性能、兼容性、隐私、许可六类检查；
- 打包安装包，验证冷启动、切换页面、窗口最小化、休眠恢复；
- 低配机器与高 DPI 屏幕测试。

---

## 8. 关键技术难点与解决方案

| 难点 | 解决方案 |
| --- | --- |
| WPF 透明窗口无法子窗口化 | 放弃 HWND 嵌入，改用 Web 渲染层 |
| 透明视频黑底 | 实测 Chromium 支持 VP9 Alpha；若个别设备硬解丢 Alpha，强制软件解码或转码为 VP9 Alpha/APNG |
| 423 MB 资源过大 | 核心包内置 + 完整包按需下载；可选 480p 转码 |
| 106 个视频内存/解码压力 | 单 `<video>` 播放，预加载 1 个，页面隐藏暂停 |
| 中文文件名 URL 编码 | manifest 用 ASCII ID，运行时 `encodeURIComponent` |
| 卡片宽度仅 260px | 舞台 260×200，`object-fit: contain`，提供放大弹窗 |
| 拖动与卡片滚动冲突 | `pointer capture` + `touch-action: none`，限制在舞台内 |
| 首页布局位移 | 卡片固定高度，加载前占位 skeleton，避免 CLS |
| 角色 IP 风险 | 公开分发前确认授权；保留 MIT/Apache 许可文本 |
| AI 全量对齐 | 分阶段；先视觉交互，再 Rust 移植或受管辅助进程 |
| 上游后续更新 | 固定 commit；资源清单版本化，保留迁移脚本 |

---

## 9. 功能验证标准

### 9.1 功能

- [ ] 首页「手机远程」下方出现桌宠卡片，位置、宽度与现有卡片对齐；
- [ ] 冷启动后 5 秒内出现 Greeting，之后按间隔播放 Idle/Event；
- [ ] 单击宠物播放 Click 动作并出现气泡；
- [ ] 拖动宠物播放 Drag 动作，松手回位且不越界；
- [ ] 右键菜单可换动作、打开设置、隐藏卡片；
- [ ] 设置中的开关、缩放、间隔、气泡时长立即生效并持久化；
- [ ] 关闭卡片后视频与定时器停止，重新开启恢复；
- [ ] 切换页面、最小化、休眠恢复后不出现黑屏/双实例。

### 9.2 视觉

- [ ] 透明区域显示卡片背景，无黑底/绿底/白底；
- [ ] 气泡不遮挡宠物脸部，长文本可换行；
- [ ] 深色/浅色主题下卡片与文字对比度正常；
- [ ] 100%/125%/150%/200% DPI 下不模糊、不溢出。

### 9.3 性能

- [ ] 卡片静止时 CPU 占用可接受，播放时无明显掉帧；
- [ ] 页面隐藏时视频暂停，无后台解码；
- [ ] 内存不随动作切换持续增长（无 video 泄漏）；
- [ ] 首页首屏加载时间增量在可接受范围（核心包懒加载）。

### 9.4 兼容与隐私

- [ ] Windows 10 22H2 / Windows 11 正常；
- [ ] WebView2 当前稳定版正常；
- [ ] 第一阶段无任何网络请求、无 OCR、无外部进程；
- [ ] 完整包下载失败时核心包仍可用；
- [ ] 许可与第三方声明随安装包分发。

---

## 10. 风险与待确认

1. **「所有原有交互功能」的范围**：如果包含本地 4B 模型、OCR 读屏、天气新闻、ACP/MCP，则第一阶段无法全部覆盖，需要接受分阶段或采用受管辅助进程。
2. **角色 IP**：动画资源 MIT，但角色是对 DeepSeek 的二创形象，公开分发前建议确认授权。
3. **完整包体积**：423 MB 下载对部分用户较重，建议默认核心包，完整包由用户主动下载。
4. **上游演进**：上游版本更新频繁（1.1.5），需要固定 commit 与资源清单，避免行为漂移。
5. **透明视频兼容性**：当前 Chromium 实测通过；仍需在目标 WebView2 版本、集显/独显、远程桌面场景下复测。

---

## 11. 参考

- 上游仓库：https://github.com/Bai-Cute/big-blue-fish-desktop-pet
- 动画资源许可：`code/BigBlueFish.Windows/assets/fish/LICENSE.txt`（MIT）
- 代码许可：Apache-2.0
- 目标首页：[HomePage.tsx](file:///f:/NexBox/src/pages/HomePage.tsx)
- 目标卡片样式：[QqFeedbackCards.tsx](file:///f:/NexBox/src/components/QqFeedbackCards.tsx)
- Tauri 配置：[tauri.conf.json](file:///f:/NexBox/src-tauri/tauri.conf.json)
