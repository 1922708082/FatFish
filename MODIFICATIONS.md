# 修改记录（MODIFICATIONS）

本文件按版本记录 FatFish（小肥鱼）相对上游 NexBox 的全部修改，用于满足
GPLv3 §5(a)「显著标注修改及日期」的要求。每个发布版本的修改须与本文件条目一一对应。

上游项目：NexBox（https://github.com/MuLiuSaMa/NexBox），GPL-3.0。
同步基线：v10.6.7。

---

## v10.6.7-fft.1 — 2026-12-01

本版本为 Fork 初始化版本，不含功能变更，仅完成许可、合规与品牌改造。

### 许可证与声明

- 新增 `LICENSE-AGPL`（AGPL-3.0 全文），覆盖 `nx-dl-engine` 与新增代码。
- 新增 `NOTICE`：声明本作品为 NexBox 衍生作品，并依 GPLv3 §13 / AGPLv3 §13 整体按 AGPL-3.0 分发。
- 新增 `THIRD-PARTY-NOTICES.md`：完整第三方组件清单与归属。
- 新增 `MODIFICATIONS.md`（本文件）。
- `package.json`、`src-tauri/Cargo.toml` 的 `license` 字段改为 `AGPL-3.0-or-later`。

### 品牌与标识

- 产品名：`NexBox` → `FatFish`；中文名：`新境盒` → `小肥鱼`（fft.4 起正式定名为「小肥鱼」）。
- 应用标识：`NexBox` → `com.fatfish.app`。
- 安装器标识：`com.nexbox.installer` → `com.fatfish.installer`。
- 卸载器标识：`com.nexbox.uninstaller` → `com.fatfish.uninstaller`。
- Rust crate：`nexbox` → `fatfish`，lib 名 `nexbox_lib` → `fatfish_lib`。
- 硬件监控子进程：`NexBoxMonitor.exe` → `FatFishMonitor.exe`（含工程文件 `monitor/FatFishMonitor.csproj`）。
- 卸载器 crate：`uninstnexbox` → `uninstfatfish`（lib 名 `uninstfatfish_lib`），安装器注册表 `Uninstall\NexBox`、`UninstallString`、卸载器目录校验中的 `nexbox.exe` 全部同步为 `FatFish` / `fatfish.exe`。
- CI：`.github/workflows/build-and-sign.yml` 的产物名与路径改为 `fatfish.exe`；工作流名称改为 FatFish。
- 数据目录与日志：`%LOCALAPPDATA%/NexBox`、`nexbox.log` → `FatFish`、`fatfish.log`。
- 开机自启项：计划任务 / 启动快捷方式 `NexBox` → `FatFish`。
- MSIX 清单：`IdentityName`、`Application Id`、`Executable`、`DisplayName` 全部更新；`Publisher` 改为占位符，发布前须替换为自有 Partner Center ID。
- 修复 `msix/build-msix.ps1` 中硬编码的 `$Root = "D:\NexBox"`，改为按脚本位置推导仓库根目录。

### 品牌资源与图标

- 以新 Logo 重新生成 `src-tauri/icons/` 全套图标（32/64/128/128@2x、`icon.png`、`icon.ico`、`icon.icns`、Windows Store 各尺寸 Square Logo 与 `StoreLogo.png`）。
- 同步替换 `installer/src-tauri/icons/`、`uninstaller/src-tauri/icons/`。
- 替换站点资源：`public/logo/FatFishB|W.webp`（图形标）、`public/logo/ChineseB|W.webp`（中文标准字）、`public/favicon.png`。
- 安装器/卸载器新增 `public/logo/` 资源（图形标 + 标准字 + 标语图），并更新引用路径。
- 替换 README 横幅 `docs/screenshots/banner.png`。
- 删除上游品牌图：`public/logo/Chinesew.webp`、`CNBB/CNBW.webp`、`NBB/NBW.webp`、`NexBoxB/W.webp`、`public/logo/logo/*.png`。

### 构建修复

- 补充开发依赖 `@types/three`：上游 `three@0.185` 不再内置类型声明，且项目未声明对应类型包，导致 `tsc` 报 `TS2307: Cannot find module 'three'`，`npm run build` 无法通过。补齐后类型检查与打包均通过。

### 安全与合规清理

- 移除 `community_tools.rs` 中硬编码的 GitCode OAuth `client_id` / `client_secret` 与个人访问令牌（PAT），改为环境变量 + 设置项读取，缺省为空并优雅降级。
- 移除 `update-checker.ts` 中硬编码的 GitCode PAT，改为空默认值、按需附加请求头。
- 公告、广告、致谢、赞助、社区工具、更新检查等上游服务地址改为可配置项，默认值为空（为空则不发起请求）。
- 未处理项（遗留风险，发布前必须解决）：`src-tauri/resources/qishui-auth/` 仍包含未授权的平台专有资产。

### 遗留待办（发布前必须完成）

| # | 事项 | 位置 |
| --- | --- | --- |
| 1 | 移除未授权的汽水音乐专有资产与签名桥 | `src-tauri/resources/qishui-auth/`、`src-tauri/src/music_api/qishui.rs` |
| 2 | 取得 FxSound VAD 再分发授权，或改为引导用户自行安装 | `src-tauri/resources/binaries/fxvad/` |
| 3 | 核实并补齐 `monitor/` 内未标注许可的 DLL | `monitor/DiskInfoToolkit.dll`、`RAMSPDToolkit-NDD.dll`、`BlackSharp.Core.dll` |
| 4 | 核实 `icc-tools/` 各工具许可证 | `src-tauri/resources/binaries/icc-tools/` |
| 5 | 核实 NVAPI 静态链接分发条款 | `R560-developer/` |
| 6 | 鸣谢页 8 个合作方 logo 仍指向上游 Gitee 仓库，需改指向自有托管 | `src-tauri/src/thanks.rs` |
| 7 | 更新签名链路：当前下载无签名校验 | `src/lib/update-checker.ts` 及安装器 |
| 8 | 替换 CI 签名密钥（上游 SignPath 密钥不可用） | `.github/workflows/build-and-sign.yml` |
| 9 | README 截图仍为上游界面，需重新截图 | `docs/screenshots/` |
| 10 | 清理残留的作者头像与上游社区资源 | `public/logo/MR.webp`、`MuLiuSaMa.webp`、`public/MuLiuSaMa.webp` |

### 验证结果

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| ESLint | `npm run lint` | 0 error / 0 warning |
| 类型检查 | `tsc -p tsconfig.json --noEmit` | 通过 |
| 前端构建 | `npm run build` | 通过 |
| Rust 编译 | `cargo check --manifest-path src-tauri/Cargo.toml` | 通过 |
| 卸载器编译 | `cargo check --manifest-path uninstaller/src-tauri/Cargo.toml` | 通过 |
| 单元测试 | `cargo test --workspace --manifest-path src-tauri/Cargo.toml` | 279 通过 / 0 失败 / 3 忽略 |

### 未改动

- 业务功能逻辑、UI 结构、数据模型均未修改。
- 上游代码中原有的版权头、许可声明全部保留。

---

## v10.6.7-fft.2 — 2026-12-01

本版本聚焦「软件主体可正常运行」，不涉及服务器与域名配置。

### 运行时修复

- **硬件监控子进程**：`monitor/FatFishMonitor.csproj` 已用 .NET SDK 构建，产出 `monitor/bin/Release/net48/FatFishMonitor.exe`；运行时配置同步重命名为 `FatFishMonitor.exe.config`；源码命名空间与日志前缀由 `NexBoxMonitor` 改为 `FatFishMonitor`。
- 实测子进程协议：输入 `{"cmd":"read"}` 可返回真实传感器 JSON（CPU 各核心负载等），说明 `sensor.rs` ↔ 子进程链路可用。

### 行为调整（未配置服务时不再报错）

- 公告服务未配置：返回空公告列表，而非 `Err`。
- 广告服务未配置：返回空广告配置。
- 鸣谢服务未配置：返回空列表。
- QQ 群未配置：内置兜底改为空列表，**不再内置上游社群**；首页与设置页的 QQ 群卡片在无数据时整块隐藏。

### 验证

| 检查 | 结果 |
| --- | --- |
| `dotnet build monitor/FatFishMonitor.csproj -c Release` | 成功，0 警告 0 错误 |
| 监控子进程 JSON 协议实测 | 返回真实传感器数据 |
| `tsc --noEmit` / `npm run lint` | 通过 |
| `cargo check` | 通过 |
| `npm run tauri -- build --no-bundle` | 成功，产出 `src-tauri/target/release/fatfish.exe`（83.7 MB） |
| 实机启动（用户手动验证） | 主窗口正常，运行 31 分钟后正常退出 |

### 启动日志复核后的补充修复

- `hardware.rs` 中残留的 `NexBoxMonitor` 日志与注释改为 `FatFishMonitor`。
- FPS 的 ETW 会话名由 `NexBox_FPS` 改为 `FatFish_FPS`。
- 修正误导性日志：用户主动关闭 FPS 监控时不再记为 `ERROR`，改为 `INFO`。
- 未配置 QQ 群 / 外设驱动时不再输出「fetch failed」告警，直接走内置数据。

> 运行验证说明：主程序入口 `ensure_elevation()` 在初始化日志之前就会请求管理员权限，非提权环境下 UAC 被拒绝即直接退出（不会产生日志）。需在交互桌面手动双击 exe 并同意 UAC 后才能完成首启验证。

---

## v10.6.7-fft.3 — 2026-12-02

本版本打通「安装 → 运行 → 卸载」闭环，为小范围测试提供可分发安装包。

### 安装载荷

- `installer/pack-payload.ps1` 重写：
  - 移除硬编码 `D:\NexBox`，改为按脚本位置推导仓库根目录；
  - 主程序改用 `fatfish.exe`；
  - 卸载器产物 `uninstfatfish.exe` 复制为安装器注册的 `Uninstfatfish.exe`；
  - 监控子进程缺失、主程序缺失、卸载器缺失时直接报错并给出构建命令；
  - 打包后校验 `fatfish.exe`、`Uninstfatfish.exe`、`monitor/FatFishMonitor.exe` 三个关键条目；
  - 兼容 .NET Framework 打包时使用反斜杠的条目命名。

### 安装器 / 卸载器

- 安装器 crate：`nexbox-installer` → `fatfish-setup`，lib 名 `fatfish_setup_lib`；窗口标题改为「小肥鱼 安装程序」（fft.4 更正为「小肥鱼 安装程序」）。
- 卸载器快捷方式与显示名：`新境盒` → `小肥鱼`（fft.4 更名为「小肥鱼」；此前会导致安装后卸载残留桌面/开始菜单快捷方式）。
- 子工程依赖安装需 `npm install --legacy-peer-deps`：React 19 与 framer-motion 11 的 peer 约束冲突（上游同样存在）。

### 产物

| 产物 | 路径 |
| --- | --- |
| 主程序 | `src-tauri/target/release/fatfish.exe` |
| 监控子进程 | `monitor/bin/Release/net48/FatFishMonitor.exe` |
| 卸载器 | `uninstaller/src-tauri/target/release/uninstfatfish.exe` |
| 安装载荷 | `installer/src-tauri/payload.zip`（512 个文件，56 MB） |
| 安装器 | `installer/src-tauri/target/release/fatfish-setup.exe` |

---

## v10.6.7-fft.4 — 2026-12-02

中文名正式定名为「小肥鱼」（英文标识仍为 FatFish），并清理安装/卸载界面残留的上游名称。

### 品牌定名

- 中文名：`小肥鱼` → `小肥鱼`；全仓用户可见文案、窗口标题、快捷方式、注册表显示名、MSIX 清单、许可协议同步更新。
- 安卓端（`NexBox-Android/`）界面文案与 README 中的「新境盒」同步替换为「小肥鱼」。

### 安装器 / 卸载器

- 安装器与卸载器的中文文案全部重写，修复安装时仍显示「正在安装新境盒」「欢迎安装 新境盒」的问题。
- 安装器与卸载器的英文文案：`NexBox` → `FatFish`。
- 安装器许可页重写：许可改为 AGPL-3.0、补充衍生作品与第三方组件说明、移除上游仓库与官网链接（改为安装目录许可文件与发布页说明）。
- 安装器自定义安装路径：资源管理器选择目录后的默认子目录 `NexBox` → `FatFish`，输入框占位符同步修正。
- 安装时清理品牌更名前遗留的「小肥鱼」「新境盒」快捷方式，避免覆盖安装后出现重复图标。
- 修复 `installer/src/App.tsx` 中 `setError` 未定义导致的安装失败提示异常（上游遗留缺陷）。
- `installer/build-installer.ps1`：移除硬编码 `D:\NexBox`，改为按脚本位置推导仓库根目录；产物名改为 `fatfish-setup.exe` / `FatFish_<版本>_Windows_x86_64.exe`。

### 界面资源

- 显示滤镜页「小肥鱼」预设分组图标由上游六边形 Logo 替换为新品牌图标（`src/assets/fatfish-b.webp`），删除 `src/assets/nexbox-b.webp`。

### 产物

| 产物 | 路径 | 大小 |
| --- | --- | --- |
| 主程序 | `src-tauri/target/release/fatfish.exe` | 83.69 MB |
| 卸载器 | `uninstaller/src-tauri/target/release/uninstfatfish.exe` | 11.29 MB |
| 安装载荷 | `installer/src-tauri/payload.zip` | 55.97 MB |
| 安装器 | `installer/src-tauri/target/release/fatfish-setup.exe` | 60.48 MB |

### 验证

| 检查 | 结果 |
| --- | --- |
| 主前端 `npm run build` | 通过 |
| 主程序 `tauri build --no-bundle` | 成功 |
| 卸载器 `tauri build` | 成功 |
| 安装器前端 `tsc --noEmit` | 通过 |
| 安装器 `tauri build` | 成功 |
| 安装载荷关键条目校验 | `fatfish.exe`、`Uninstfatfish.exe`、`monitor/FatFishMonitor.exe` 齐全 |
| 界面文案残留检索 | 仅许可条款中的上游商标说明与变更记录保留「新境盒」 |

---

## v10.6.7-fft.5 — 2026-12-02

中文名由「小肥鱼缸」正式简化为「小肥鱼」，英文标识由 `FatFishTank` 统一改为 `FatFish`。

### 品牌定名

- 中文名：`小肥鱼缸` → `小肥鱼`；此前遗漏的**图片内文字**（标准字、README 横幅、官网站点标准字与横幅）已重新生成。
- 英文标识：`FatFishTank` → `FatFish`，覆盖全部大小写变体（`FatFishTank` / `fatfishtank` / `FATFISHTANK`）。

### 标识迁移

- Rust crate：`fatfishtank` → `fatfish`，lib 名 `fatfish_lib`；`main.rs` 同步。
- 安装器 crate：`fatfishtank-setup` → `fatfish-setup`；卸载器 crate：`uninstfatfishtank` → `uninstfatfish`。
- 可执行文件：`fatfishtank.exe` → `fatfish.exe`；`uninstfatfishtank.exe` → `uninstfatfish.exe`；安装器 `fatfish-setup.exe`。
- 应用标识：`com.fatfishtank.app` → `com.fatfish.app`；安装器 / 卸载器标识符同步。
- 默认安装目录：`Program Files\FatFish`；注册表 `Uninstall\FatFish`；数据目录 `%LOCALAPPDATA%\FatFish`；日志 `fatfish.log`。
- 硬件监控子进程：`FatFishTankMonitor.exe` → `FatFishMonitor.exe`（工程文件 `monitor/FatFishMonitor.csproj`、命名空间、配置、日志前缀、`sensor.rs` 全部同步）。
- MSIX 清单、CI 工作流、打包脚本、安装载荷校验条目同步更新。
- 品牌资源文件重命名：`FatFishB/W.webp`、`src/assets/fatfish-b.webp`。
- 安装器新增旧品牌清理：删除旧快捷方式（小肥鱼缸 / 新境盒）、`HKLM\...\Uninstall\NexBox` 与 `Uninstall\FatFishTank` 注册表项、`Program Files\FatFishTank` 与 `Program Files\NexBox` 旧目录，并结束旧版进程。

### 构建产物

| 产物 | 路径 |
| --- | --- |
| 主程序 | `src-tauri/target/release/fatfish.exe` |
| 监控子进程 | `monitor/bin/Release/net48/FatFishMonitor.exe` |
| 卸载器 | `uninstaller/src-tauri/target/release/uninstfatfish.exe` |
| 安装载荷 | `installer/src-tauri/payload.zip` |
| 安装器 | `installer/src-tauri/target/release/fatfish-setup.exe` |

> 注意：英文标识变更后，旧版（`FatFishTank`）与新版的注册表键、安装目录、数据目录均不同，属于全新安装；旧版本需手动卸载并删除 `Program Files\FatFishTank` 与 `%LOCALAPPDATA%\FatFishTank`。

---

## v0.0.1-fft.6 — 2026-12-02

版本线切换为 `0.0.1`，补齐作者、鸣谢、赞助与默认背景等品牌内容。

### 版本

- 主程序、安装器、卸载器的 `package.json` / `Cargo.toml` / `tauri.conf.json` 版本统一为 `0.0.1`。
- 关于页版本号与更新检查基准版本同步为 `V0.0.1`。

### 品牌内容

- 作者：显示名改为「小小小怪将军阁下」，头像替换为 `public/logo/author.webp`；移除上游旧平台链接，仅保留 B 站（`https://bili2233.cn/z986CI7`）。
- 特别鸣谢：恢复原有 8 个第三方项目（AtomGit、SJMC Launcher、图吧工具箱CE、Pyisland、Watt Toolkit、MCTier、MineRadio、小哆啦工具箱）。
- 赞助者名单：标题去掉括号内名字，默认名单仅「大大大怪将军阁下」。
- 赞助收款码：从原始截图中裁剪出二维码区域，二维码中间头像替换为作者头像，输出 `public/sponsor/wechat.png` 与 `public/sponsor/alipay.webp`。

### 默认背景

- 用新的 4 张壁纸替换默认背景 `preset1-4.webp`；额外 9 张 `bg1-9.webp` 保留在目录中暂未启用。

### QQ 群与安装器标语

- 首页 QQ 群默认列表改为：4 群（主推，置顶）1135438973、2 群 274949893、3 群 1083891667，点击打开对应的 qun.qq.com 分享链接。
- 群头像使用 `p.qlogo.cn/gh/<群号>/<群号>/640/` 公开接口，由后端下载缓存后显示。
- 安装器 / 卸载器标语图 `tagline.png` 还原为原版「享受每一场游戏」。
- 安装器不再删除旧品牌（NexBox / FatFishTank）的目录、注册表与快捷方式，也不再结束这些进程。

### 功能与站点

- 心境页默认内嵌原版 `https://www.nexbox.top/love`，仍可通过 `VITE_MOOD_URL` 覆盖为自有页面。
- 首页恢复「问题反馈」「使用文档」卡片，关于页恢复「开源仓库」与问题反馈卡片，链接指向官网与 GitHub 仓库。
- 官网进入正式版：页脚备案号「蜀ICP备2026026909号」，下载页主按钮改为 GitHub Releases 资产。
- 仓库：`https://github.com/1922708082/FatFish`，Release `v0.0.1` 上传 `fatfish-setup.exe`。

### 工具页

- 移除「官方产品」区块中的 MeowCode、OpenMD 两张卡片，保留区块位置作为后续扩展入口。
- 清理对应的打开逻辑与未使用导入。

### 工程

- ESLint 忽略 `website/**`（官网为独立静态站点，不参与主工程 lint）。

### 验证

| 检查 | 结果 |
| --- | --- |
| `npm run lint` | 通过 |
| `tsc --noEmit` | 通过 |
| `cargo check` | 通过 |

### 其他

- 首页随机语录署名：`木流` → `小小小怪将军阁下`（PC 端 `RandomQuote.tsx` 与安卓端 `Quotes.kt`）。

### 产物

| 产物 | 路径 | 大小 | 版本 |
| --- | --- | --- | --- |
| 主程序 | `src-tauri/target/release/fatfish.exe` | 84.77 MB | 0.0.1 |
| 卸载器 | `uninstaller/src-tauri/target/release/uninstfatfish.exe` | 11.30 MB | 0.0.1 |
| 安装载荷 | `installer/src-tauri/payload.zip` | 57.0 MB | — |
| 安装器 | `installer/src-tauri/target/release/fatfish-setup.exe` | 61.6 MB | 0.0.1 |

---

## v0.0.2 — 2026-12-02

本版本聚焦官网独立化与客户端更新、数据、音频能力修复。

### 客户端

- 更新检查由 GitCode 切换为 GitHub Releases，默认仓库 `1922708082/FatFish`，关于页自动拉取当前版本的 Release 说明。
- 三角洲数据页恢复默认数据服务地址，可通过 `VITE_DF_API_BASE` 覆盖。
- 关于页问题反馈链接改为只显示路径，避免撑出卡片宽度。
- 新增音频会话注册模块 `audio_session.rs`：把 WebView2 音频会话重命名为「小肥鱼」，可在系统音量合成器中单独调节。
- 移除上游统计上报（`nexbox.cn`），客户端不再发送版本号与系统类型遥测。
- 主程序、安装器、卸载器版本统一为 `0.0.2`。

### 官网

- 下载、更新日志、使用文档与关于页移除全部旧项目内容，改为独立项目表述。
- 新增隐私政策页 `privacy.html`，下载页补充 SignPath Foundation 代码签名说明。
- 更新日志改为自动同步 GitHub Releases：页面打开时拉取最新 Release 说明并渲染，失败时回退本地缓存与内置记录，无需手动维护页面。
- 修复下载页重复文案与过时说明，下载按钮指向 GitHub Releases 最新资产。
- 服务器端反馈服务标识更新为 `fatfish-site` / `0.0.2`；限流改为校验通过后计数，无效请求不再消耗配额。
- 反馈接口 13 项验证通过，测试数据已清理。
- README 截图替换为新版客户端界面。

### 日志与包名规范

- 启动日志与统计日志中的版本号统一加 `V` 前缀（如 `FatFish V0.0.2 启动`），构建脚本输出同步为 `Main app version: V0.0.2`。
- 安装包命名统一为 `FatFish_<版本>_Windows_X86_64.exe`；MSIX 统一为 `FatFish_<版本>_Windows_X86_64[后缀].msix`。
- 客户端更新检查优先匹配 `FatFish_*_Windows_X86_64.exe`，兼容旧的 `fatfish-setup.exe`。
- 官网下载页自动解析最新 Release 资产，同步更新下载按钮链接与版本标识。

### 反馈管理后台

- 反馈数据由 `data/feedback.ndjson` 迁移到 SQLite（`data/feedback.db`），首次启动自动导入旧数据并备份原文件。
- 新增密码登录的管理后台 `/admin.html` 与 `/api/admin/*` 接口：会话 Cookie、CSRF 校验、登录失败限流。
- 支持按类型、状态、关键词、日期筛选，按提交/更新时间排序，分页浏览。
- 支持状态标记（待处理/处理中/已解决）、处理备注、删除单条反馈、按当前筛选导出 CSV。
- 新增新反馈通知：飞书机器人 / 通用 Webhook / SMTP 邮件，通过 `/opt/fatfishtank-site/admin.env` 配置，未配置时仅写日志。
- 反馈 IP 识别改为优先使用 nginx 覆盖的 `X-Real-IP`，避免伪造 `X-Forwarded-For` 绕过限流。

### 验证

| 检查 | 结果 |
| --- | --- |
| 线上页面（首页/下载/更新日志/文档/反馈/404） | 全部 200 |
| 同域静态资源 | 27 项全部 200，无 404 |
| 反馈接口 | health、校验、限流、405、404 全部通过 |
| 浏览器渲染 | 首页、下载、更新日志无控制台报错、无失败请求 |
| TypeScript / ESLint | 通过 |
| 安装包命名 | 构建生成 `installer/FatFish_0.0.2_Windows_X86_64.exe`（63.0 MB） |
| 日志版本号 | 构建输出 `Main app version: V0.0.2`；启动日志格式为 `FatFish V{}` |
| 下载页自动解析 | 按钮指向 `releases/download/v0.0.2/FatFish_0.0.2_Windows_X86_64.exe` |
| 管理后台接口 | 登录、未授权、CSRF、筛选、更新、导出、删除共 15 项全部通过 |
| 管理后台页面 | 浏览器登录、状态标记保存、控制台无报错 |

---

## v0.0.3 — 2026-12-03

本版本完成桌宠模块的主体功能与安装闭环，并统一下拉框主题样式。

### 桌面宠物

- 右键菜单改为固定大小透明小窗口并复用：不再每次右键创建全屏窗口，修复黑屏闪烁、遮挡桌宠、动作后按钮卡灰。
- 首次显示延迟抢焦点，并增加鼠标点击外部兜底，修复首次右键点空白不关闭。
- 新增「基础」设置页：角色/气泡大小、动作间隔、气泡时长、说话间隔、三餐、全屏/截图隐藏、模型/电池/更新、Agent 日常说话、天气地区。
- 设置直接读写 `data/preferences.json`，保存时重启桌宠生效；新增参数校验与读写回环单测。
- 桌宠默认随 FatFish 启动显示，基础设置新增「启动时自动显示」开关。
- 菜单新增「重置位置」；模型页新增「打开模型目录」。
- 新增 Windows Job Object 兜底：FatFish 退出或崩溃时自动结束桌宠进程。
- 补齐缺失的 `BigBlueFish.Mcp.exe`（Agent/MCP 桥），并在安装载荷中强制校验。
- 桌宠运行时内置进安装包（完整动画、.NET 运行时与 MCP 桥）。
- 右键菜单补齐原版「天气」「吐字测试」：吐字测试走 MCP `request_local_speech`，天气读取运行时 `data/cache/weather.json` 后用 `say` 播报。
- 新增 MCP Control 管道客户端（`pet/mcp.rs`）：枚举 `BigBlueFish.Control.*`、完成 MCP 握手、调用设置读取/写入与说话工具。
- 基础设置「主动说话间隔」下新增 10/15/20 秒快速试说，自动循环触发本地模型，方便验证模型是否生效。
- 赞助者名单更新为 6 位，「大大大怪将军阁下」单独居中作为 C 位展示。
- 右键菜单补齐原版入口：「天气」「吐字测试」；天气读取运行时 `data/cache/weather.json` 缓存并整理成气泡短句，吐字测试通过 MCP `request_local_speech` 立即调用本地模型。
- 基础设置「主动说话间隔」下方新增 10/15/20 秒快速试说：首次调用成功后按所选间隔重复触发，关闭设置弹窗自动停止。

### 界面

- 随机图片、三角洲、音频均衡器、社区工具、电源高级设置、桌宠设置的下拉统一：收起态中性描边，展开面板与选中项跟随主题色。
- 桌宠基础设置控件圆角调整为 `xl`。

### 国际化

- 补齐 15 个代码在用但语言包缺失的 key。
- 修复 `{{hour}}`、`{{name}}` 插值错误。
- zh-TW 全量转繁体（436 条）。
- 蓝牙设备弹窗、社区工具卡片/详情/提示完成 i18n，硬编码中文改为六语言 key。

### 构建与发布

- 主程序、安装器、卸载器版本统一为 `0.0.3`。
- 安装器 Publisher 由 `MuLiu` 改为 `nihao`。
- 安装载荷新增 `pet-runtime/BigBlueFish.exe`、`pet-runtime/BigBlueFish.Mcp.exe` 强校验。

### 验证

| 检查 | 结果 |
| --- | --- |
| ESLint | 通过 |
| TypeScript / Vite 构建 | 通过 |
| `cargo check` | 通过 |
| 宠物基础设置单测 | 3 通过 |
| 宠物天气解析单测 | 3 通过（`cargo test pet::weather`） |
| 工作区单测总数 | 291 |
| 主程序构建 | 0.0.3 构建通过（91.28 MB） |
| 安装器构建 | `release/FatFish_0.0.3_Windows_X86_64.exe`（633.4 MB） |
| 载荷校验 | `fatfish.exe`、`Uninstfatfish.exe`、`monitor/FatFishMonitor.exe`、`pet-runtime/BigBlueFish.exe`、`pet-runtime/BigBlueFish.Mcp.exe` 齐全 |
| 安装包 | 本次待安装回归（需先退出当前安装版） |

---

## v0.0.4 — 2026-12-03

修复 0.0.3 安装包解压中断的问题，并把桌宠运行时从安装包中拆出，安装包体积从 633 MB 降到约 64 MB。

### 安装器

- 修复解压载荷时把目录条目当成文件创建：.NET Framework 的 `CreateFromDirectory` 用反斜杠写条目名，目录条目也以 `\` 结尾，而解压逻辑只识别 `/` 结尾，导致安装到 70% 时报 `无法创建文件 ...\pet-runtime\data\: 目录名称无效 (os error 267)`。
- 解压前统一把条目名中的 `\` 归一为 `/`，目录判断同时依据结尾分隔符与 zip 目录属性。
- 载荷改为构建后追加到安装器 exe 末尾（`zip + u64 长度 + FFPAYLD1` 魔数），运行时按偏移读取；不再把 600MB+ 数据交给 LLVM 编译，构建时间与内存占用大幅下降。
- 安装器库只产出 rlib，避免 staticlib/cdylib 重复代码生成触发 LLVM 内存耗尽。

### 桌宠运行时拆分

- 安装载荷不再包含 `pet-runtime`（约 540 MB 压缩后），安装包由 633 MB 降至约 64 MB。
- 新增 `pet/runtime_install.rs`：从 GitHub Release 下载运行时，支持断点续传、SHA-256 校验、取消、进度事件与手动导入 zip。
- 运行时解压到 `%LOCALAPPDATA%\FatFish\pet-runtime`，并写入 `runtime.json` 记录版本。
- 桌面宠物设置新增「桌宠运行时」卡片：显示安装状态、下载进度、重新下载与导入 zip。
- 桌面宠物卡片在运行时缺失时显示「运行时未安装 · 点击安装」，不再反复尝试启动。
- 旧版安装包自带的运行时仍会被识别（`source=bundled`），不会重复下载。

### 界面与运营

- 桌宠运行时与本地模型下载入口移到「设置 → 高级」的驱动卡片内；模型下载需运行时先就绪，缺少运行时会自动拉起。
- 求 Star 弹窗改为按启动次数触发：阈值在 1–10 之间随机，标题显示「你已经第 N 次打开小肥鱼啦」；点「下次再说」后再随机 5–15 次启动后重试，点「去点 Star」永久不再弹。

### 版本

- 关于页与更新检查改为运行时 `getVersion()` 读取版本号，移除 `SettingsPage.tsx` 与 `update-context.tsx` 中写死的 `0.0.2`，避免升级后仍显示旧版本。
- 三个 `package-lock.json`（根、安装器、卸载器）版本同步为 `0.0.4`。
- 官网 `server.py` 的 health 版本更新为 `0.0.4`。

- 主程序、安装器、卸载器的 `package.json` / `Cargo.toml` / `tauri.conf.json` 版本统一为 `0.0.4`。

### 说明

- 0.0.3 除安装器解压缺陷外功能与 0.0.4 一致；已安装 0.0.3 的用户无需重装。

---

## v0.0.5 — 2026-12-03

修复版本号显示错误与桌宠设置界面的主题适配问题，功能与 0.0.4 一致。

### 版本号显示

- 根因：关于页 `SettingsPage.tsx` 与更新检查 `update-context.tsx` 中把版本号写死为 `0.0.2`，未随 `tauri.conf.json` / `Cargo.toml` 升级，导致界面一直显示 `0.0.2`，并把已是最新的版本误判为有更新。
- 两处改为运行时调用 Tauri `getVersion()` 读取，版本号只保留 `package.json` / `Cargo.toml` / `tauri.conf.json` 三处定义。
- 三个 `package-lock.json` 与应用版本同步（此前停留在 `0.0.2`）。

### 界面

- 桌宠「模型」「Agent」未连接时的黄色提示框改为跟随主题色（描边与浅色底取自主题色），不再使用默认 warning 配色。
- 「设置 → 高级」中的桌宠运行时、本地模型两块改为与 PawnIO 驱动区一致的分隔线结构，去掉这两块自带的边框，避免出现重复的框。

### 版本

- 主程序、安装器、卸载器版本统一为 `0.0.5`。

### 说明

- 桌宠运行时下载地址仍指向 `v0.0.4` 的资产（`pet-runtime-v1.1.5-win-x64.zip`），升级版本无需重新上传运行时。

---

## v0.0.6 — 2026-12-03

支持单独更新桌宠运行时，并精简高级设置。

### 运行时独立更新

- 新增运行时版本清单 `pet-runtime.json`（仓库根目录，通过 GitHub raw 地址读取），字段为 `version` / `url` / `sha256` / `size`。
- 打开「设置 → 高级」的运行时卡片时拉取清单，与本地 `runtime.json` 记录的版本比较；有新版本时显示「有新版本 vX」并提供「更新运行时」，不升级客户端也能单独更新运行时。
- 清单拉取失败（断网 / 被墙）时回退到内置的 v0.0.4 资产参数，不阻塞正常使用。
- 下载与手动导入的版本号写入 `runtime.json`，作为后续版本比较依据。
- 更新运行时只需上传新 zip 并修改 `pet-runtime.json`，无需重新发版。

### 界面

- 移除「设置 → 高级」中的本地模型下载块；模型下载统一在桌宠设置 → 模型页完成。

### 版本

- 主程序、安装器、卸载器版本统一为 `0.0.6`。

---

## v0.0.7 — 2026-12-03

修复桌宠右键菜单失效，并合并重复的模型开关。

### 桌宠右键菜单

- 根因：0.0.4 起运行时改为从 Release 下载，而下载包里 `BigBlueFish.dll` 是旧构建，不含 `contextMenuRequested` 转发；0.0.3 内置进安装包的才是带菜单转发的新构建，所以换成分离运行时后右键不再弹菜单。
- 重新打包运行时为 `1.1.6`，随 `v0.0.6` Release 提供；`pet-runtime.json` 指向新版本，已安装客户端可直接「更新运行时」，无需重装软件。
- 应用内置兜底参数同步为 1.1.6（版本、URL、SHA-256、大小）。

### 界面

- 移除模型页重复的「启用本地模型」开关，统一使用基础设置里的「启用内置模型」。

### 版本

- 主程序、安装器、卸载器版本统一为 `0.0.7`。

---

## v0.0.8 — 2026-12-03

补全运行时卸载入口，安装进度切换页面不丢失。

### 安装信息

- Windows 卸载注册表项 `Publisher` 由 `nihao` 改为 `fatfish`。

### 运行时管理

- 「设置 → 高级」运行时卡片新增「卸载运行时」：先停止桌宠进程，再删除 `%LOCALAPPDATA%\FatFish\pet-runtime` 与未完成的下载包。
- 首页桌宠卡片在运行时未安装时，点击直接跳转到「设置 → 高级」的运行时下载位置，不再打开桌宠设置弹窗。
- 运行时下载 / 校验 / 解压进度改为模块级状态维护，切换到其他页面再返回仍能看到进行中的进度。

### 界面

- 首页桌宠卡片的模型状态显示下载百分比，不再停留在「模型下载中」。

### 版本

- 主程序、安装器、卸载器版本统一为 `0.0.8`。

---

## v0.1.2 — 2026-12-03

### 更新内容

- 远程控制区域不再单独显示二维码，统一使用首页「手机远程」弹窗里的共用二维码。
- 共用二维码下方新增「复制二维码内容」按钮，复制后灵动岛提示。

### 修复内容

- 修复软件内「版本更新内容」同时显示更新内容和修复内容的问题，现在只显示更新内容。
- 修复远程控制区域重复出现二维码的问题。

---

## v0.1.1 — 2026-12-03

### 更新内容

- 远程控制入口从「设置 → 高级」移到首页「手机远程」弹窗，与配对设备、文件互传放在一起。
- 手机远程二维码同时携带小肥鱼远控的 ID 与密码，旧版安卓端与小肥鱼远控共用一张码。
- 手机端扫码同时支持 `fatfish-remote://` 链接和共用 JSON 二维码。

### 修复内容

- 修复远程控制密码显示为空的问题；已安装但没有本地密码记录时，自动补生成永久密码并写入 RustDesk。
- 修复复制 ID、密码、二维码内容后灵动岛没有提示的问题。
- 修复软件内「版本更新内容」仍显示「修复内容」的问题，现在只显示「更新内容」。

---

## v0.1.0 — 2026-12-03

### 更新内容

- 设置 → 高级新增「远程控制」卡片：安装包内置 RustDesk 1.5.3（`installer/vendor/rustdesk/rustdesk.exe`，构建时校验 SHA-256），首次启用会静默安装、写入自建服务器配置、安装服务并生成永久密码。
- 显示本机 RustDesk ID、永久密码与配对二维码（`fatfish-remote://connect?...`）。
- 只走 P2P：服务器只部署 hbbs（`193.112.75.202`），不部署 hbbr、不开放 21117。
- 主程序、安装器、卸载器版本统一为 `0.1.0`。

### 修复内容

- 「设置 → 关于 → 当前版本更新内容」只显示 Release 正文的「更新内容」，不再混入「安装说明」等章节。

---

## v0.0.9 — 2026-12-03

修复系统音量合成器图标，并让安装包携带许可证文件。

### 作者头像

- 「设置 → 关于」的作者头像改为实时拉取 QQ 头像（QQ 1922708082），不再使用固定 `author.webp`。
- 新增 `get_qq_avatar` 命令：后端下载并按内容哈希缓存，头像变化后路径变化以绕过 WebView 缓存；下载失败时回退到历史缓存，再回退到内置图片。

### 灵动岛歌词

- 桌面灵动岛展开后显示歌词：当前行主题色高亮，下方显示翻译或下一行。
- 主窗口换曲时把歌词精简载荷随 `island:music-track` 下发，岛窗口本地解析时间轴并跟随进度选中当前行。
- 展开高度由 150 调整到 190，窗口高度同步到 216。

### 音量合成器

- 为「小肥鱼」音频会话调用 `IAudioSessionControl::SetIconPath`，图标写入 `%LOCALAPPDATA%\FatFish\app-icon.ico`，音量合成器不再显示通用图标。
- 只处理父进程链属于 `fatfish.exe` 的 `msedgewebview2.exe` 会话，避免误改其它应用的 WebView2 音频会话。
- 主窗口启动时显式设置窗口图标，任务栏与 Alt-Tab 同步使用应用图标。

### 许可证

- 安装载荷加入 `LICENSE`、`LICENSE-GPL-3.0`、`NOTICE`、`THIRD-PARTY-NOTICES.md`，安装目录内可直接查看。
- `LICENSE` 为 AGPL-3.0 全文（覆盖组合工作整体），上游 GPL-3.0 全文保留为 `LICENSE-GPL-3.0`；SPDX 统一为 `AGPL-3.0-only`。
- 同步 `NOTICE`、`README`、`CONTRIBUTING`、`THIRD-PARTY-NOTICES`、安装器许可证页与 EULA 中的文件名和协议名。

### 文档

- 将 `docs/` 下三份中文文档翻译为英文：`derivative-development-and-open-source-compliance-report.md`、`website-implementation-and-local-deployment-guide.md`、`project-handover-checklist.md`。
- README、ARCHITECTURE、官网首页/文档/下载/隐私页补充桌面宠物与运行时下载说明，移除已失效的 SignPath 签名描述。
- GitHub 仓库描述与 Release 标题统一为 `小肥鱼 FatFish vX.Y.Z（YYYY-MM-DD）`。

### 版本

- 主程序、安装器、卸载器版本统一为 `0.0.9`。

---

## v0.3.3 — 2026-12-05

### 合规清理：移除汽水音乐模块

- 删除 `src-tauri/src/music_api/qishui.rs`，并从 `music_api/mod.rs` 移除 `pub mod qishui;`、登录状态聚合、`get_provider_cookie` / `set_provider_cookie` 与启动期 cookie 加载中的汽水分支。
- 删除整个 `src-tauri/resources/qishui-auth/`（8 个文件，含无授权的字节跳动专有客户端资产 `bdms.js`、`sdk-glue.js`、`security_host.html` 等），并同步移除 `tauri.conf.json` 的 `bundle.resources` 打包项。
- 从 `src-tauri/src/lib.rs` 移除 18 个 `music_api::qishui::*` 命令注册；`external_player.rs` 媒体会话白名单与 `audio_proxy.rs` 的 Referer 映射同时去掉汽水条目。
- 前端移除汽水音乐相关状态、action、搜索/歌单/歌手/红心/歌词/推荐分支、扫码登录弹窗与签名依赖下载引导；平台列表由五家调整为四家（网易云、酷狗、QQ 音乐、咪咕），`MusicProvider` 联合类型同步收窄。
- 删除 `public/music-providers/qishui.webp` 图标，`THIRD-PARTY-NOTICES.md` 删除对应资产行与清理项。
- 其余四家平台功能逻辑未改动，`npm run typecheck` 与 `cargo check` 均通过。






