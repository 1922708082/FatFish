# 第三方组件声明（THIRD-PARTY NOTICES）

本文件列出 FatFish（小肥鱼）分发包中包含的第三方组件、许可证与归属。
本作品是 NexBox 的衍生作品，整体以 AGPL-3.0 分发，详见 `NOTICE`、`LICENSE`、`LICENSE-GPL-3.0`。

> 状态说明：`已确认` = 已核对许可证文本；`待授权` = 分发前必须取得权利人许可；`待核实` = 分发前必须确认许可证。

## 1. 源码衍生组件

| 组件 | 许可证 | 版权人 | 在本项目中的位置 | 状态 |
| --- | --- | --- | --- | --- |
| NexBox | GPL-3.0 | MuLiu_SaMa 及 NexBox 贡献者 | 全项目基础 | 已确认 |
| FluxDown（nx-dl-engine 核心算法） | AGPL-3.0 | FluxDown 作者 | `src-tauri/nx-dl-engine/` | 已确认 |
| ViVe | GPL-3.0 | Copyright (C) 2019-2025 @thebookisclosed | `src-tauri/src/feature_flags.rs`、`src-tauri/resources/vive/` | 已确认 |

## 2. 随包分发的二进制组件

| 组件 | 许可证 | 版权人 | 位置 | 状态 |
| --- | --- | --- | --- | --- |
| LibreHardwareMonitorLib 0.9.6 | MPL-2.0 | LibreHardwareMonitor 项目 | `monitor/` | 已确认 |
| NVIDIA Profile Inspector | MIT | Copyright (C) 2025 Orbmu2k | `nvidiaProfileInspector.exe` | 已确认 |
| PawnIO | GPL-2.0-or-later（含设备驱动链接例外） | Copyright (C) namazso | `src-tauri/resources/binaries/PawnIO_setup.exe` | 已确认 |
| FxSound 虚拟音频驱动（fxvad） | 专有 | Copyright (C) FxSound LLC | `src-tauri/resources/binaries/fxvad/` | **待授权** |
| HidSharp | MIT | HidSharp 项目 | `monitor/HidSharp.dll` | 待核实版本归属 |
| DiskInfoToolkit | 未标注 | 未标注 | `monitor/DiskInfoToolkit.dll` | **待核实** |
| RAMSPDToolkit-NDD | 未标注 | 未标注 | `monitor/RAMSPDToolkit-NDD.dll` | **待核实** |
| BlackSharp.Core | 未标注 | 未标注 | `monitor/BlackSharp.Core.dll` | **待核实** |
| icc-tools（xcalib / icc_gen / GammaAdjust / GammaApplier / DVChange） | 未标注（上游 xcalib 为 GPL-2.0） | 未标注 | `src-tauri/resources/binaries/icc-tools/` | **待核实** |
| 汽水音乐客户端资产（bdms.js / sdk-glue.js / security_host.html 等） | 无授权（专有） | 字节跳动 | `src-tauri/resources/qishui-auth/` | **不合规，发布前必须移除** |

## 3. 美术与动画素材

| 素材 | 许可证 | 版权人 | 位置 | 状态 |
| --- | --- | --- | --- | --- |
| 大肥鱼桌宠动画片段（webm，VP9-alpha） | MIT | Copyright (c) 2026 PC2005-cloud | `public/pet/*.webm`、`public/pet/animations.json` | 已确认 |

## 4. 编译期依赖（不随包单独分发）

| 组件 | 许可证 | 说明 |
| --- | --- | --- |
| NVIDIA NVAPI SDK | NVIDIA 专有许可 | `R560-developer/`，静态链接进产物；禁止单独再分发 SDK 文件 |
| Tauri 2 | MIT / Apache-2.0 | 桌面框架 |
| React 19、React Router、Zustand、Chakra UI、Emotion、Framer Motion、DnD Kit、i18next、three.js 等 | MIT / Apache-2.0 / ISC | 前端依赖，见 `package.json` |
| Rust crates（tokio、serde、reqwest、axum、windows-sys 等） | MIT / Apache-2.0 为主 | 完整清单见 `src-tauri/Cargo.toml` 与 `Cargo.lock` |

## 5. 发布前必须完成的清理项

1. **移除 `src-tauri/resources/qishui-auth/`** —— 内含无授权的平台专有资产，并涉及规避平台技术措施。
2. **取得 FxSound VAD 再分发授权**，或改为引导用户自行安装。
3. **核实 `monitor/` 内未标注许可的 DLL**，补齐归属或替换。
4. **核实 `icc-tools/` 各可执行文件的许可证**，补齐归属或替换。
5. **核实 NVAPI 使用条款**，确认静态链接分发的合规性。
6. 在安装包与关于页中同时提供 `LICENSE`、`LICENSE-GPL-3.0`、`NOTICE`、本文件。

## 6. 许可证全文获取

- AGPL-3.0：本仓库 `LICENSE`（组合工作整体）
- GPL-3.0：本仓库 `LICENSE-GPL-3.0`（源自 NexBox 的部分）
- MPL-2.0：https://www.mozilla.org/MPL/2.0/
- MIT：随对应组件分发
- PawnIO（GPL-2.0-or-later + 链接例外）：https://github.com/namazso/PawnIO
- ViVe：https://github.com/thebookisclosed/ViVe
