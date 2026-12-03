# NexBox / FatFish 迁移交接文档

> 编写时间：2026-12-03
> 目的：项目从 `F:\NexBox` 迁移到 `D:\NexBox` 前的状态交接。
> **重要：F: 盘已出现硬件级 I/O 错误（见文末），请先备份、不要先删除旧目录。**

---

## 1. 本轮已完成的功能改动

### 1.1 桌宠下拉框样式（pet-select）
文件：`src/components/desktop-pet/pet-select.tsx`

- 收起态：去掉白/深色填充，`bg="transparent"`，只保留描边；悬停/展开时描边为主题色。
- 展开面板：描边为主题色（55% 透明度），阴影带主题色；选中项与悬停项使用主题色浅底；滚动条主题色。
- 不再使用 Chakra `Menu` + `Portal`（避免在 Modal 内点击被判为外部点击而关闭整个弹窗），改为文档流内绝对定位。

### 1.2 全局多语言补全
文件：`src/locales/{zh,en,ja,fr,de,zh-TW}.json`、`src/lib/i18n.ts`

- 6 个语言包现在**各 3525 条 key，完全对齐（缺 0 / 多 0）**。
- 回退语言为英文（`FALLBACK_LNG = "en"`），不会出现“切语言仍显示中文”。
- 本轮补齐的长尾模块：
  - `systemOptimizer`（221 条 × fr/de/zh-TW，3 条核对其余）
  - `networkOptimize`、`overlayPanel`、`peripheralOptimize`、`autoclicker`、`dlssQuality`
  - `builtinTools`、`resolutionConverter`、`displayFilter`、`sidebar`、`home`、`tools`、`settings`
  - ja 额外补齐：`bsodLog`、`screenTest`、`windowsUpdate`、`steam`、`vacRepair`、`nvidiaDriverDownload`
- 清理了各语言中 5~7 条废弃 key（`optimization.startupManager.delete*`、`home.gameWinKey.title/subtitle`、`optimization.aceOptimize.deltaBoost.*` 等）。

### 1.3 桌宠模块文案 i18n
新增命名空间 `desktopPet.*`（约 142 个引用，6 语言齐备）：

- `src/components/DesktopPetCard.tsx`
- `src/components/desktop-pet/DesktopPetSettingsModal.tsx`
- `src/components/desktop-pet/DesktopPetAgentTab.tsx`
- `src/components/desktop-pet/pet-select.tsx`
- `src/pages/PetMenuPage.tsx`

### 1.4 桌宠默认隐藏（省内存）
文件：`src/lib/pet/runtime-config.ts`、`src/components/DesktopPetCard.tsx`、`src/components/desktop-pet/DesktopPetSettingsModal.tsx`

- 新增偏好 `localStorage["fatfish_pet_hidden"]`，**缺省为 true（隐藏）**。
- 首页卡片不再自动拉起运行时；卡片副标题显示“桌宠已关闭 · 点击设置启动”。
- 打开设置弹窗也不会自动启动运行时。
- 设置里「显示桌宠」：必要时先 `pet_runtime_start`，再 `app.show`；成功后可记忆为可见。
- 设置里「隐藏桌宠」：先 `app.hide`，再 `pet_runtime_stop` **结束 BigBlueFish.exe 进程释放内存**。
- 「启动运行时 / 停止运行时」按钮也会同步隐藏偏好。

### 1.5 游戏模式适配
文件：`src-tauri/src/game_mode.rs`

- 生效档位从 `default` 切到 `regular/competitive`（游戏模式开启）时：
  - `pet::events::stop()` 停止事件通道；
  - `pet::runtime::stop()` 结束桌宠运行时进程，释放内存。
- 关闭游戏模式后**不会自动恢复**宠物，需在设置里手动点「显示桌宠」。
- 首页卡片在游戏模式生效时也不会自动拉起宠物。

### 1.6 桌宠右键菜单黑屏闪烁修复
文件：`src-tauri/src/pet/menu.rs`、`src/pages/PetMenuPage.tsx`、`src-tauri/src/lib.rs`

- 菜单窗口改为 `.visible(false)` 创建。
- 新增命令 `pet_menu_ready`：前端把 html/body/#root 背景铺成透明、并等待双 `requestAnimationFrame` 首帧绘制后再调用，Rust 收到后才 `show()` 窗口。
- Rust 侧增加 1.5 秒兜底：若前端异常未调用 ready，也会把菜单显示出来。
- 菜单动作 `hide-pet` / `quit` 现在也会结束运行时进程；前端对应写入 `fatfish_pet_hidden=true`。

---

## 2. 构建状态

- **最近一次成功构建**：`F:\NexBox\src-tauri\target\release\fatfish.exe`
  - 已包含：下拉修复、全部翻译、桌宠默认隐藏/隐藏即关闭、游戏模式适配、菜单“先隐藏后显示”的主体修复。
  - **不包含**最后两个微调：`PetMenuPage` 的双 rAF、`menu.rs` 的 1.5 秒兜底（源码已改，迁移后重新构建即可）。
- 之后的重构建失败于 F: 盘 I/O 错误：
  - `src-tauri\target\release\build\fatfish-8a746877bd305407\out\tauri-codegen-assets\0faf...webp`
  - `src-tauri\gen\schemas`（目录读取失败）
  - 报错：`由于 I/O 设备错误，无法运行此项请求。 (os error 1117)`

---

## 3. 迁移步骤建议

### 3.1 复制（先不要删除 F:）
建议排除可再生且 F: 上有坏块的目录：

```powershell
robocopy F:\NexBox D:\NexBox /E `
  /XD "F:\NexBox\src-tauri\target" "F:\NexBox\src-tauri\gen" "F:\NexBox\node_modules" `
  /R:0 /W:0 /MT:8
```

- `src-tauri\target`：编译产物，重建即可；F: 上此目录已损坏。
- `src-tauri\gen`：Tauri 构建时自动生成（`gen/schemas`），F: 上不可读。
- `node_modules`：迁移后执行 `npm install`（或 `npm ci`）重建，避免复制十万级小文件时再次触发 F: 坏道。
- 若网络不便，也可单独再执行一次 `robocopy F:\NexBox\node_modules D:\NexBox\node_modules /E /R:0 /W:0`。

复制完成后至少核对存在：

- `package.json`、`package-lock.json`、`src\`、`src-tauri\src\`、`src-tauri\Cargo.toml`、`src-tauri\Cargo.lock`、`public\`、`scripts\`、`docs\`、`release\`、`integrations\`

### 3.2 清理 F: 盘
1. 重启 Windows：清理卡死的 I/O 与残留的 cargo 僵尸进程（PID 27692 用 `Stop-Process` / `taskkill` 均无法结束）。
2. 管理员执行 `chkdsk F: /f`，确认坏道情况；建议用 CrystalDiskInfo 等检查磁盘健康。
3. **确认 D: 项目可正常构建运行后**，再删除 `F:\NexBox`。

### 3.3 在新目录构建
```powershell
cd D:\NexBox
npm install
npm run tauri:build
```

- 产物：`D:\NexBox\src-tauri\target\release\fatfish.exe`
- 若 cargo 报 `Blocking waiting for file lock on build directory`，说明是重启前残留的锁，重启后重试。
- 迁移后先把 Trae / 编辑器工作区切到 `D:\NexBox`。
- 检查 `git status`，确认本轮未提交改动还在，然后提交。

---

## 4. 验证清单

- [ ] 启动后首页桌宠卡片显示「桌宠已关闭 · 点击设置启动」，任务管理器无 `BigBlueFish.exe`。
- [ ] 设置 → 连接 → 「显示桌宠」：`BigBlueFish.exe` 出现且宠物显示。
- [ ] 「隐藏桌宠」：`BigBlueFish.exe` 消失、内存释放；首页卡片 5 秒内变为已关闭。
- [ ] 右键桌宠菜单：不再有黑块闪烁；「隐藏桌宠 / 退出桌宠」后进程结束。
- [ ] 顶栏游戏模式切到常规/竞技：桌宠自动关闭；关闭游戏模式后不自动恢复。
- [ ] 桌宠设置里的下拉框：收起态无填充、仅描边；展开面板为主题色描边/阴影。
- [ ] 切换 zh / en / ja / fr / de / zh-TW：桌宠卡片、设置弹窗、右键菜单文案跟随变化。

---

## 5. 其他待办

1. **桌宠运行时发布包未同步**：
   - `F:\NexBox\release\pet-runtime` 与 `release\pet-runtime-v1.1.5-win-x64.zip` 仍是旧版 C#；
   - 本机 `%LOCALAPPDATA%\FatFish\pet-runtime` 已是最新（含 `app.contextMenuRequested` 广播与 `app.openInput`）。
   - 迁移后需要重新 publish 并更新 release 包。
2. `docs/desktop-pet-ipc-extension.md` 只记录到 Phase 5，本轮下拉样式、默认隐藏、游戏模式、菜单防闪屏尚未写入。
3. i18n 审计/合并脚本在 `%TEMP%`（`i18n-audit.mjs`、`i18n-apply.mjs` 等），重启后可能被清理；不影响项目运行，需要时可重写。

---

## 6. 关键改动文件清单

### 前端
- `src/components/desktop-pet/pet-select.tsx`
- `src/components/DesktopPetCard.tsx`
- `src/components/desktop-pet/DesktopPetSettingsModal.tsx`
- `src/components/desktop-pet/DesktopPetAgentTab.tsx`
- `src/pages/PetMenuPage.tsx`
- `src/lib/pet/runtime-config.ts`
- `src/lib/i18n.ts`
- `src/locales/zh.json` / `en.json` / `ja.json` / `fr.json` / `de.json` / `zh-TW.json`

### Rust
- `src-tauri/src/pet/menu.rs`（隐藏建窗、`pet_menu_ready`、hide/quit 停运行时）
- `src-tauri/src/game_mode.rs`（游戏模式开启时停桌宠）
- `src-tauri/src/lib.rs`（注册 `pet_menu_ready`）

### 资源
- `public/icons/big-blue-fish.png`（桌宠卡片图标）

---

## 7. F: 盘故障记录（供排查）

- 现象：部分目录/文件读取卡死或报 `os error 1117`；文件夹枚举会长时间挂起；文件读取间歇可用。
- 已知损坏位置：
  - `src-tauri\target\release\build\fatfish-8a746877bd305407\out\tauri-codegen-assets\*.webp`
  - `src-tauri\gen\schemas`
- 残留进程：`cargo.exe` PID 27692（僵尸，无法终止）、若干卡住的 PowerShell 枚举进程。
- 建议：重启 → `chkdsk F: /f` → 检查 SMART；不要在此盘上继续做大量编译/遍历。
