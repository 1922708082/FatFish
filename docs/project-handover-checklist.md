# FatFish Project Handover Checklist

> Handover date: 2026-12-03
> Code baseline: `main` @ v0.1.2 (2026-12-03, published), ahead of `upstream/main`
> Workspace state: clean; all three Chinese handover/plan documents have been translated into English
> Document purpose: the single entry point for the new owner to build a global picture, re-verify runtime state, and track outstanding items
> Maintenance requirement: update sections 4, 6, and 7 together after every release or major architectural change

> Historical note: this document reflects the state as of handover (v0.1.2). The Qishui Music ("汽水音乐") module, including `src-tauri/resources/qishui-auth/`, was fully removed in 0.3.3 (已于 0.3.3 移除); the references to it below are kept as history only.

---

## 0. One-Minute Summary

| Dimension | Conclusion |
| --- | --- |
| What the project is | A Windows desktop "game toolbox": hardware monitoring, system optimization, display enhancement, game assistance, music playback, and tools integrated into one Tauri client |
| Relationship to upstream | A derivative work of NexBox (GPL-3.0), baseline v10.6.7; this repository as a whole is distributed under AGPL-3.0 |
| Current version | `0.1.2` (main program / installer / uninstaller all consistent); published as GitHub `v0.1.2`; the desktop pet runtime 1.1.6 is downloaded on demand and can be updated independently |
| Can it be built | Yes. Frontend lint/build pass, 282 Rust unit tests pass, the Tauri release build has produced an exe |
| Can it run | Yes. On-machine logs confirm hardware monitoring, the desktop pet management pipe, the context menu, NVAPI, and shutdown cleanup all work |
| Biggest risks | ① Unlicensed Qishui Music ("汽水音乐") assets are still inside the package (release blocker) ② No code signing and no update package verification ③ The website has not yet been deployed at 0.1.0 ④ Phone remote control is still at the design stage |
| First thing after handover | Confirm the phone remote control requirements with the author, and design the protocol and UI following the `remote_access/` module |

---

## 1. Project Background and Business Goals

### 1.1 Basic Information

| Item | Content |
| --- | --- |
| Chinese name / English name | 小肥鱼 (Little Fat Fish) / FatFish |
| Product positioning | A local game toolbox for PC gamers that folds seven or eight scattered tools into a single client |
| Target users | Windows gamers, especially FPS / Delta Force players |
| Upstream project | [NexBox](https://github.com/MuLiuSaMa/NexBox), GPL-3.0, © MuLiu_SaMa and contributors |
| Sync baseline | Upstream `v10.6.7` (forked 2026-12-01) |
| This repository | `https://github.com/1922708082/FatFish` |
| Website | `https://www.muyaa.top` (ICP filing: 蜀ICP备2026026909号) |
| License | AGPL-3.0 as a whole; `LICENSE` (AGPL-3.0 text) + `LICENSE-GPL-3.0` (upstream GPL text) + `NOTICE` |
| Distribution forms | GitHub Releases installer, build from source, MSIX (unpublished), Android app (local companion) |

### 1.2 Business Goals and Design Principles

- **One box**: a single entry point for hardware monitoring, system optimization, display filters, crosshair, overlay panels, music, Steam library, and game assistance.
- **Local-first**: core features do not depend on the cloud; hardware information, game records, and clipboard contents are never uploaded.
- **Low interference**: Tauri + Rust for a low footprint while gaming; hardware collection is isolated in a separate .NET subprocess.
- **Recoverable**: registry-based optimizations are paired with restore scripts in `aq_registry_restore/`, and write operations require confirmation first.
- **Compliant open source**: upstream copyright headers are retained, and modifications are logged per version in `MODIFICATIONS.md`.

### 1.3 Hard Product Constraints

| Constraint | Description |
| --- | --- |
| Operating system | Windows 10 22H2+, 64-bit only |
| Privileges | Administrator privileges are checked at startup; without elevation the app restarts through UAC; declining UAC exits immediately |
| Dependencies | WebView2, .NET Framework 4.8 (monitoring subprocess), PawnIO driver (some low-level reads and writes) |
| Data directory | `%LOCALAPPDATA%\FatFish`, log file `fatfish.log` |

---

## 2. Tech Stack and Engineering Structure

### 2.1 Tech Stack (measured on this machine)

| Layer | Choice | Version |
| --- | --- | --- |
| Desktop framework | Tauri | CLI 2.12.4 / crate 2.12 |
| Frontend | React + TypeScript + Vite | React 19.3.1 / TS 5.8 / Vite 6 |
| UI / state | Chakra UI 2, Emotion, Zustand 5, React Router 7, i18next 26 | — |
| Backend | Rust (2021 edition, workspace includes `nx-dl-engine`) | rustc 1.99.1 (requires ≥1.90) |
| Hardware monitoring | C# / .NET Framework 4.8 + LibreHardwareMonitorLib 0.9.6 | `monitor/` |
| Website backend | Python standard library HTTP server + SQLite | `website/server/server.py` |
| Toolchain | Node 22.20.0 / npm 10.9.3 / .NET SDK 11.0.100 | — |

> Note: `docs/derivative-development-and-open-source-compliance-report.md` records the upstream scale as 647 commands and 281 tests; the actual current figures are **655 Tauri commands** and **282 passing tests** (these numbers change with iterations; cite the actual values when referencing them).

### 2.2 Directory Responsibilities

| Directory | Responsibility | Notes |
| --- | --- | --- |
| `src/` | React frontend: 63 page files (including embedded panels), components, Context, Zustand, 6 locale bundles | Entry point `src/App.tsx` |
| `src-tauri/` | Rust backend, Tauri configuration, bundled resources | Commands are registered in `src-tauri/src/lib.rs` |
| `src-tauri/nx-dl-engine/` | Standalone download engine crate (edition 2024, derived from FluxDown/AGPL) | workspace member |
| `monitor/` | `FatFishMonitor.exe` hardware collection subprocess (stdin/stdout JSON) | `monitor/bin/Release/net48/` |
| `installer/` | Installer (React + Tauri), artifact `fatfish-setup.exe` | `pack-payload.ps1` generates the payload |
| `uninstaller/` | Uninstaller, artifact `uninstfatfish.exe` | Renamed to `Uninstfatfish.exe` at install time |
| `msix/` | Microsoft Store packaging scripts | Publisher is still a placeholder |
| `website/` | Marketing static site + feedback/admin backend | Production actually uses `server/server.py` |
| `power-plans/` | 6 custom power plans | Distributed with the package |
| `aq_registry/`, `aq_registry_restore/` | 205 / 203 registry optimization and restore scripts | Paired with write operations |
| `integrations/` | Desktop pet management pipe C# server and upstream patches (committed) | Desktop pet Phase 1-5 |
| `R560-developer/` | NVIDIA NVAPI SDK (proprietary, statically linked) | Must not be redistributed separately |
| `NexBox-Android/` | Android source (LAN interconnect peer) | applicationId is still `com.nexbox.app` |
| `docs/`, `plans/` | Feature docs, handover docs, historical plans | `plans/` holds 2026-11 historical drafts |

### 2.3 Runtime Architecture

```
React 19 frontend (main window / floating windows / desktop pet menu)
        │ Tauri IPC (655 commands) + events
Tauri 2.12 bridge layer (windows, tray, global hotkeys, single instance, Store)
        │
Rust service layer (hardware / optimization / display / games / music / storage / desktop pet)
        │                                   │
Native Windows capabilities             FatFishMonitor.exe (.NET 4.8)
Registry / WMI / NVML / NVAPI / Win32    stdin/stdout JSON, auto-restart on crash
```

### 2.4 Window Model

| Window label | Purpose | Characteristics |
| --- | --- | --- |
| `main` | Main window 1230×771, borderless | `visible=false` at startup, shown once the frontend is ready |
| `desktop-lyrics` | Desktop lyrics | Transparent, always on top, skipped from the taskbar |
| `overlay-panel` / `vertical-overlay` | In-game overlay / vertical panel | Transparent, always on top, mouse click-through |
| `crosshair` | Crosshair overlay | Transparent, always on top |
| `dynamic-island` | Dynamic island | Separate window |
| `sensor-monitor` | Full sensor monitoring | Separate window |
| `mood` | Mood page | Separate window (embedded iframe) |
| `pet-menu` | Desktop pet context menu | Full-screen transparent mask + card positioning, destroyed on blur/outside click |
| `netease-login` / `kugou-login` / `qqmusic-login` / `migu-login` | Music platform login | Separate WebView |

---

## 3. Feature Map and Usage Paths

### 3.1 Startup Path

1. Double-click `fatfish.exe` → `ensure_elevation()` checks privileges; if not elevated, `ShellExecuteW("runas")` restarts the app and exits the current instance.
2. Initialize file logging → change the working directory to the exe directory → set the MSIX AUMID (packaged builds only).
3. `fatfish_lib::run()` → single-instance check → create the main window (hidden first) → frontend splash screen → show the main window.
4. The tray stays resident; close behavior, launch at startup, and minimize-to-tray can be adjusted in settings.

### 3.2 Top-Level Navigation (sidebar, drag to reorder)

| Order | Path | Name | Description |
| --- | --- | --- | --- |
| 1 | `/` | Home | Hardware overview, quick launch, feature cards, announcements/ads |
| 2 | `/hardware` | Hardware Monitoring | Full hardware, sensor window, report export |
| 3 | `/tools` | Tools | Official/community/third-party tool entries (hidden in the Store build) |
| 4 | `/builtin-tools` | Built-in Tools | Detect install state and launch |
| 5 | `/optimization` | System Optimization | Entry point to 20+ optimization subpages |
| 6 | `/system-optimizer` | System Optimizer | 6 categories, 120 Windows tweaks |
| 7 | `/music` | Music | Five-platform player, lyrics, spectrum |
| 8 | `/delta-force` | Delta Force | Gun codes, streamers, passwords, gear, DLSS, etc. |
| 9 | `/steam` | Steam | Game library, account switching, launch |
| 10 | `/epic-free` | Epic Free Games | Free game list and claiming |
| 11 | `/custom` | Custom | User-defined entry pages |
| 12 | `/settings` | Settings | General/Appearance/Advanced/Hotkeys/Network/Sponsor/About |

### 3.3 Feature Domains and Page Inventory (63 page files)

| Feature domain | Main pages | Backend modules | Runtime status |
| --- | --- | --- | --- |
| Home | `HomePage` | Multi-module aggregation | Available |
| Hardware monitoring | `HardwarePage`, `SensorMonitorPage` | `hardware.rs`, `sensor.rs`, `sensor_monitor.rs`, `smart.rs`, `nvapi.rs` | Available (subprocess protocol measured) |
| Memory / process optimization | `MemoryCleanupPage`, `MemoryLimitPage`, `AntiCheatOptimizePage`, `GameProcessOptimizePage`, `CpuSchedulerPage`, `CpuIsolationPanel` | `optimization.rs`, `cpu_scheduler.rs`, `game_process_optimize.rs` | Available (write operations need manual regression) |
| Disk / cache | `DiskHealthPage`, `ShaderCachePage`, `PsoCachePage`, `StorageCleanPage` | `smart.rs`, `shader_cache.rs`, `pso_cache.rs`, `storage_clean.rs`, `storage_scan/` | Available |
| Power / startup items | `PowerManagementPage`, `StartupManagerPage`, `ServiceManager` | `power_settings.rs`, `startup_manager.rs`, `service_manager.rs` | Available |
| Network / peripherals | `NetworkOptimizerPage`, `PeripheralOptimizePage`, `MousePollingPage`, `SpeedTestPage` | `network_optimize.rs`, `peripheral_drivers.rs`, `mouse_poll.rs`, `speedtest.rs` | Available (depends on NIC/peripherals) |
| System tweaks | `SystemOptimizerPage`, `WindowsUpdatePage`, `VtxVirtualizationPage`, `RuntimeRepairPage`, `VacRepairPage`, `TimeSyncPage`, `ScreenTestPage`, `BsodLogPage`, `HiddenFeaturesPage` | `optimization.rs`, `runtime_repair.rs`, `vac_repair.rs`, `time_sync.rs`, `bsod_log.rs`, `feature_flags.rs` | Available (requires administrator) |
| Display enhancement | `DisplayFilterPage`, `CrosshairPage`, `OverlayPanelPage`, `VerticalOverlayPage`, `DynamicIslandWindowPage` | `display_filter.rs`, `display_cache.rs`, `crosshair.rs`, `overlay_panel.rs`, `vertical_overlay.rs`, `island_window.rs` | Available (needs multi-monitor regression on a real machine) |
| Delta Force section | `DeltaForcePage`, `DeltaStatsPage`, `DeltaForceRoulettePage`, `StreamerDirectoryPage`, `StreamerProfilePage`, `OtherGunCodePlatformsPage`, `DLSSPresetPage` | `delta_force.rs`, `df_stats.rs`, `game_filter.rs` | Available (depends on external services/game memory) |
| Game platforms | `SteamPage`, `EpicFreePage`, `AppManagerPage`, `AutoClickerPage` | `steam.rs`, `game_launcher.rs`, `autoclicker.rs` | Available (depends on platform clients) |
| Music / audio | `MusicPage`, `DesktopLyricsPage`, `AudioEqPage` | `music.rs`, `music_api/`, `audio_engine.rs`, `audio_eq.rs`, `spectrum.rs`, `smtc.rs` | Available (platform login depends on the internet; Qishui has compliance restrictions) |
| Tool integration | `ToolsPage`, `BuiltinToolsPage`, `DownloadAcceleratorPage`, `NvidiaDriverPage`, `NvidiaDriverDownloadPage`, `NvidiaRecordingPage`, `GpuRenamePage`, `CpuRenamePage`, `ResolutionConverterPage`, `ContextMenuManagerPage` | `thirdparty_tools.rs`, `downloader.rs`, `download_accelerator.rs`, `nvidia_driver_download.rs`, `gpu_rename.rs`, `cpu_rename.rs`, `context_menu.rs` | Available |
| Device interconnect | Home page "Phone Remote" ("手机远程") card | `remote_access/` (11 modules) | Not verified (needs joint debugging with the Android app on the same network) |
| Desktop pet | Home page card, `PetMenuPage`, settings dialog | `pet/` (management/runtime/events/menu) | Available (works on this machine; latest fixes pending regression) |
| Settings and infrastructure | `SettingsPage`, `AdvancedPage` | `announcement.rs`, `ads.rs`, `thanks.rs`, `sponsor.rs`, `tray.rs`, `hotkey.rs`, `auto_start.rs`, `audio_session.rs` | Available |

> Status basis: builds, unit tests, runtime logs, and static checks. "Available" does not mean every write operation has been clicked through on this machine; system optimization, display filters, disk operations, and similar features must be manually verified per the regression checklist in section 6.4.

### 3.4 Settings Sections

`General` (general/startup page/tray/close behavior), `Appearance` (theme color/background/font/acrylic blur/video wallpaper), `Advanced` (experimental items, data directory, logs), `Hotkeys` (global hotkeys), `Network` (proxy/network), `Sponsor` (sponsorship), `About` (version/update/license/feedback).

### 3.5 Desktop Pet Module (current iteration focus)

| Item | Current state |
| --- | --- |
| Upstream | `Bai-Cute/big-blue-fish-desktop-pet` (code Apache-2.0, animations MIT); the runtime currently released is 1.1.6 |
| Architecture | FatFish launches `BigBlueFish.exe --management-mode --management-pipe ... --management-token ...` and manages it over named-pipe JSON-RPC; the MCP pipe and the management pipe are isolated |
| Capabilities | `app.*` (state/show-hide/exit/reset position), `model.*` (model install/import/no-model), `agent.*` (21 harnesses, connections, config, workspace, persona, permissions), context menu events |
| Completed | Phase 1 protocol skeleton → Phase 5 context menu (see `docs/desktop-pet-ipc-extension.md` for details); 0.0.6–0.0.8 delivered independent runtime updates, uninstall, and install lock fixes |
| New in this round | On-demand runtime download (about 540 MB), resumable download and SHA-256 verification, standalone update, uninstall runtime, progress preserved across pages, model download percentage |
| Current limitations | ① New users must first download the runtime in "Settings → Advanced" ② The pet does not return automatically after game mode is turned off ③ Once hidden, it can only be restored from Settings ④ Local models are large and must be downloaded or imported manually |
| Key files | `src-tauri/src/pet/{mod,management,runtime,runtime_install,events,menu,preferences,weather}.rs`, `src/lib/pet/*`, `src/components/DesktopPetCard.tsx`, `src/components/desktop-pet/*`, `src/pages/PetMenuPage.tsx`, `integrations/big-blue-fish-management/` |

---

## 4. Deployed Environments and Delivery Chain

### 4.1 Code and Releases

| Item | Value |
| --- | --- |
| Main repository | `https://github.com/1922708082/FatFish` (origin) |
| Upstream repository | `https://github.com/MuLiuSaMa/NexBox` (upstream, sync reference only) |
| Current branch tracking | `main` → `upstream/main` (convenient for comparing against upstream; pushing requires an explicit `git push origin main`) |
| Latest published release | `v0.1.2` (2026-12-03); `v0.0.6` is retained and hosts the 1.1.6 runtime asset |
| Release assets | `v0.1.2`: `FatFish_0.1.2_Windows_X86_64.exe`; mobile APK `0.1.0` pending; `v0.0.6`: `pet-runtime-v1.1.6-win-x64.zip` (566,869,644 B) |
| Runtime version manifest | `pet-runtime.json` at the repository root (`version` / `url` / `sha256` / `size`); the app reads it from the raw URL, so editing it is enough to push a runtime-only update |
| Code signing | None. The former SignPath flow has been removed; CI only builds and uploads an unsigned exe |

### 4.2 Website

| Item | Value |
| --- | --- |
| Domain | `https://www.muyaa.top` |
| ICP filing | 蜀ICP备2026026909号 |
| Static site | `website/marketing/` (plain HTML/CSS/JS, no build step) |
| Backend | `website/server/server.py` (standard library HTTP + SQLite; feedback + admin console + notifications) |
| Reverse proxy | OpenResty/Nginx, sample config `website/deploy/openresty-api.conf` |
| Process supervision | `website/deploy/fatfish-site.service` (note: this file still points at `server.mjs`, which does not match the actual deployment) |
| Admin console | `/admin.html` + `/api/admin/*`, with password/session/CSRF/rate limiting; unauthenticated requests in production return 401 (verified) |
| Feedback data | Production uses `feedback.db` (SQLite); local `website/data/feedback.ndjson` is for preview only |

> Deployment verification (2026-12-03): the site is reachable and `/api/admin/feedback` returns 401, confirming the admin backend is online; however production is still the old `fatfishtank-site / 10.6.7` build while the repository has already been updated to `0.1.0`, so a redeployment is required — see P1-1.

### 4.3 Client Update Chain

- Update source: GitHub Releases API, defaulting to `1922708082/FatFish`, overridable via `VITE_UPDATE_OWNER/REPO/TOKEN`.
- Matching rule: prefer `FatFish_*_Windows_X86_64.exe`, with `fatfish-setup.exe` as a compatible fallback.
- Current gaps: no signature/hash verification after download; the anonymous GitHub API is rate limited to 60 requests per hour.

### 4.4 Build and Packaging Commands

| Target | Command | Artifact |
| --- | --- | --- |
| Frontend check | `npm run lint` | — |
| Frontend build (incl. tsc) | `npm run build` | `dist/` |
| Main program | `npm run tauri -- build --no-bundle` | `src-tauri/target/release/fatfish.exe` |
| Monitoring subprocess | `dotnet build monitor/FatFishMonitor.csproj -c Release` | `monitor/bin/Release/net48/FatFishMonitor.exe` |
| Uninstaller | `npm run tauri -- build --no-bundle` under `uninstaller/` | `uninstfatfish.exe` |
| Install payload | `powershell -File installer/pack-payload.ps1` | `installer/src-tauri/payload.zip` |
| Installer | `powershell -File installer/build-installer.ps1` | `installer/FatFish_<version>_Windows_X86_64.exe` |
| Rust tests | `cargo test --workspace --manifest-path src-tauri/Cargo.toml` | — |
| MSIX | `npm run msix` | artifacts under `msix/` (Publisher must be replaced) |
| Website local preview | `node website/server.mjs` (preview) or `python website/server/server.py` (full) | `http://127.0.0.1:8080` |

### 4.5 Current Artifact Status (v0.1.0 snapshot)

| Artifact | Path | Time | Size | Conclusion |
| --- | --- | --- | --- | --- |
| Main program (built from source) | `src-tauri/target/release/fatfish.exe` | 2026-12-03 | — | v0.1.2 build |
| Install payload | `installer/src-tauri/payload.zip` | 2026-12-03 | 83.6 MB | v0.1.2 payload (includes RustDesk, license and notice files) |
| Installer | `release/FatFish_0.1.2_Windows_X86_64.exe` | 2026-12-03 | 88.2 MB | Published as `v0.1.2` |
| Uninstaller | `uninstaller/src-tauri/target/release/uninstfatfish.exe` | 2026-12-03 | — | v0.1.2 build |
| Desktop pet runtime (release package) | `release/pet-runtime-v1.1.6-win-x64.zip` | 2026-12-03 | 566,869,644 B | Hosted on the v0.0.6 Release; the manifest points to this version |
| Desktop pet runtime (manifest) | `pet-runtime.json` | 2026-12-03 | — | version 1.1.6 / sha256 `425768bd…` |

### 4.6 Data, Log, and Config Locations

| Type | Location |
| --- | --- |
| Application data / settings | `%LOCALAPPDATA%\FatFish` (`tauri-plugin-store` JSON + WebView localStorage) |
| Runtime log | `%LOCALAPPDATA%\FatFish\fatfish.log` (auto-truncated above 5 MB) |
| Desktop pet runtime | `%LOCALAPPDATA%\FatFish\pet-runtime\` |
| Hardware data records | `%LOCALAPPDATA%\FatFish\hardware_data.jsonl` |
| Install directory | `C:\Program Files\FatFish` |
| Uninstall registry key | `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\FatFish` |
| Build-time config | `.env.template` (`FFT_*` for Rust compile time, `VITE_*` for frontend build time) |

---

## 5. Verification Record for This Handover (2026-12-03)

### 5.1 Passed

| Item | Method | Result |
| --- | --- | --- |
| ESLint | `npm run lint` | 0 errors / 0 warnings |
| Frontend build | `npm run build` (tsc + vite in parallel) | Passed; main bundle 3,411.47 kB (gzip 979.67 kB), with chunk size warnings |
| Full Rust test suite | `cargo test --workspace --manifest-path src-tauri/Cargo.toml` | 282 passed / 0 failed / 2 ignored (plus 1 ignored doctest) |
| Tauri release build | `npm run tauri -- build --no-bundle` | See "Build result" below |
| Hardware monitoring subprocess | Wrote `{"cmd":"read"}` to `FatFishMonitor.exe` | Returned real sensor JSON (per-core CPU load, etc.); the protocol works |
| Locale bundle consistency | Node script comparing keys one by one | 6 locale bundles with 3525 keys each; 0 missing / 0 extra |
| Website local preview | `node website/server.mjs` (PORT=8099) | Home/downloads/changelog/docs/feedback/privacy/admin/404 all returned 200; health normal |
| Production site | WebFetch `https://www.muyaa.top` | Home page and privacy policy reachable; the 401 auth check on the admin API is in effect |
| GitHub Release | GitHub API | Latest published release is `v0.0.9`; `v0.1.0` is not yet published |
| On-machine runtime evidence | Local `fatfish.log` (2026-12-03 11:30–11:40) | Desktop pet event listening/context-menu requests, hardware monitoring, NVAPI initialization, monitor/mainboard information, and subprocess cleanup on exit all normal |

**Build result**: `npm run tauri -- build --no-bundle` succeeded with all v0.1.2 changes; the installer `release/FatFish_0.1.2_Windows_X86_64.exe` (88.2 MB, SHA-256 `9D780C7A3D2646FAE99AF99C4439146336579B6BB49EA828DAA6CBBCFD896855`) is published as `v0.1.2`.

### 5.2 Not Covered / Needs Manual Regression

| Item | Reason | Recommendation |
| --- | --- | --- |
| Full GUI click-through regression | The automated environment cannot handle UAC and real desktop interaction | Work through the checklist in section 6.4 manually |
| Install → run → uninstall loop | Requires rebuilding the payload and installer, and would modify the local installation | Perform after packaging the new version |
| System optimization write operations | They modify the registry/power/services and are high risk | Verify on a test machine or a snapshot environment |
| Display filters / crosshair / overlay | Depend on multiple monitors and a game environment | Verify item by item on a real machine, feature page by feature page |
| Device interconnect (Android) | Requires same-network pairing with the Android app | Joint debugging on both ends |
| MSIX | Publisher is still a placeholder | Build after obtaining a Partner Center ID |
| Android build | The Android SDK/Gradle environment has not been verified on this machine | Build after setting up a separate environment |

### 5.3 Local Environment

| Item | Value |
| --- | --- |
| Operating system | Windows (x64), administrator privileges available |
| CPU / GPU | AMD Ryzen 7 9700X / NVIDIA RTX 3080 Ti |
| Node / npm | 22.20.0 / 10.9.3 |
| Rust | 1.99.1 |
| .NET SDK | 11.0.100 (can build the net48 subprocess) |
| Known environment warnings | `WmiMonitorID` query fails (falls back to EDID), WMI does not enumerate the GPU (falls back to LHML) — both have fallbacks and do not affect functionality |

---

## 6. Follow-up Items

> Priority definitions: P0 = release blocker or asset risk; P1 = consistency issue affecting delivery/maintenance; P2 = engineering quality and tidiness.

### 6.1 P0 (Must Be Handled First)

| ID | Item | Evidence | Impact | Suggested action | Acceptance criteria |
| --- | --- | --- | --- | --- | --- |
| P0-1 | ~~Desktop pet changes not committed~~ (done; 0.0.4–0.0.8 are all committed and released) | `git status`: 40+ changes have entered the staging area (`src-tauri/src/pet/`, `src/lib/pet/`, `src/components/desktop-pet/`, 6 locale bundles, `integrations/`, etc.); `integrations/**/bin\|obj` has been unstaged and added to `.gitignore` | Without a commit there is no way to recover from the remote, and a mistake would lose the work | Review the staged content and then commit (`feat: 桌宠管理管道与右键菜单`, i.e. "desktop pet management pipe and context menu") | `git status` is clean; changes are recoverable from the remote |
| P0-2 | ~~Installer package behind the source~~ (done; the 0.1.0 installer is built from the current source) | `payload.zip` 12-02 22:46 vs. the `fatfish.exe` rebuilt from source 12-03 13:50; installed exe 12-02 22:49 | Users install an old build and the desktop pet fixes do not take effect | Rebuild monitor/uninstaller/payload/installer and bump the version number | The exe inside the installer matches the source build; the About page shows the correct version after install |
| P0-3 | Unlicensed Qishui Music ("汽水音乐") assets shipped with the package | `src-tauri/resources/qishui-auth/` (bdms.js, security_host.html, etc.); `tauri.conf.json` `bundle.resources` still includes them | Copyright/compliance risk, release blocker | Remove the platform entry and resources, or require users to supply them and stop bundling them | Neither the installer nor the repository contains that directory; the music page no longer shows Qishui |
| P0-4 | No code signing and no update package verification | `.github/workflows/build-and-sign.yml` only uploads an unsigned exe; `update-checker.ts` performs no hash/signature verification | SmartScreen blocking, supply chain attack surface | Integrate trusted signing (own certificate or a fresh SignPath application); verify SHA-256 after download | The installer signature is valid; the hash is verified before installing an update |
| P0-5 | ~~Installer Publisher still the upstream author~~ (done; `fatfish` since 0.0.8) | `installer/src-tauri/src/installer.rs` | Control Panel shows the wrong publisher | Change it to `fatfish` | Publisher is correct in the uninstall list |
| P0-6 | ~~Desktop pet runtime distribution inconsistency~~ (done; runtime 1.1.6 is downloaded independently and supports standalone update and uninstall) | `pet-runtime.json` + the `%LOCALAPPDATA%` runtime | The desktop pet is unusable for new users; the release package rolls back to old code | Republish the runtime, update the zip; add a first-launch download | The desktop pet starts after a fresh install; the manifest and assets match |

### 6.2 P1 (Consistency and Delivery)

| ID | Item | Evidence | Suggested action |
| --- | --- | --- | --- |
| P1-1 | Website deployment drift | Production `/api/health` returns `fatfishtank-site / 10.6.7` and the home badge shows `v10.6.7`; the repository is already at `fatfish-site / 0.1.0` | Redeploy the static site and `server.py`, unify the health version; add deployment records |
| P1-2 | Website deployment files out of date | `website/deploy/fatfish-site.service` points at `server.mjs`; `openresty-api.conf` does not proxy `/api/admin/*` | Change it to `server.py`, add the admin reverse proxy and rate limiting |
| P1-3 | `website/server.mjs` is deprecated | health `10.6.7`, no admin console, duplicates `server.py` functionality | Delete it or clearly label it as local-preview only |
| P1-4 | Documentation drift (partially done) | `README.md` and `ARCHITECTURE.md` now cover the desktop pet and the latest version; the three Chinese handover documents have been translated into English | Keep updating with each version |
| P1-5 | Brand remnants | Android `applicationId = com.nexbox.app`; 8 logos in `thanks.rs` point at the upstream Gitee; item 10 (upstream avatar) remains in `MODIFICATIONS.md` | Replace them one by one with own assets/domains |
| P1-6 | ~~Desktop pet menu needs on-machine regression~~ (done; runtime 1.1.6 fixes the context menu) | Runtime 1.1.6 already forwards `contextMenuRequested` | Keep verifying later changes on a real machine |
| P1-7 | ~~Install directory and uninstall info~~ (done; Publisher changed to fatfish) | Since 0.0.8 the installer writes `Publisher = fatfish` | Reinstall to verify there is no uninstall residue |

### 6.3 P2 (Engineering Quality)

| ID | Item | Suggested action |
| --- | --- | --- |
| P2-1 | `dist/` has 18 build artifacts committed, dirtying the workspace on every build | Untrack them or adjust `.gitignore`, keeping only necessary static assets |
| P2-2 | Dual lockfiles `package-lock.json` + `bun.lock` | Standardize on npm; delete `bun.lock` or document its purpose |
| P2-3 | Leftover files in the source tree: `audio_eq_head.txt`, `optimization.txt`, `netease_lyrics.rs.bak` | Delete them after confirming there are no references |
| P2-4 | Legacy-brand artifacts `fatfishtank.exe`, `fatfishtank-setup.exe`, `uninstfatfishtank.exe` | Delete them to avoid accidental distribution |
| P2-5 | `tsconfig` does not enable `strict`; the frontend has zero unit tests; the main bundle is 3.4 MB | Gradually enable strict mode; add tests for key logic; route-level code splitting |
| P2-6 | CI does not cover installer/uninstaller/monitor builds | Add corresponding jobs and artifact verification |
| P2-7 | `.trae-html-share-packages/` is about 7 MB of share packages | Confirm whether it needs to be committed; otherwise clean it up |
| P2-8 | Compliance TODOs (non-blocking but must be closed out) | FxSound VAD licensing, licenses for the three DLLs in `monitor/`, `icc-tools` licensing, NVAPI terms |

### 6.4 Manual Regression Checklist (Before Release)

- [ ] First launch: after accepting UAC the main window displays correctly and the tray icon is present.
- [ ] Hardware page: CPU/GPU/memory/disk/mainboard/display/network data refresh correctly; the sensor window can be opened, searched, and grouped.
- [ ] System optimization: run and then revert memory cleanup, startup item scan, power plan import, and network DNS switching once each.
- [ ] Display: apply/revert filters, show/hide the crosshair, drag-reorder the overlay panel, dynamic island, vertical panel.
- [ ] Delta Force: gun code list, daily passwords, DLSS presets, map links.
- [ ] Music: platform login, search, playback, lyrics, desktop lyrics, EQ presets.
- [ ] Desktop pet: off by default → show from settings → context menu → hide → exit; auto-close in game mode.
- [ ] Settings: theme color, background, font, hotkeys, launch at startup, close behavior.
- [ ] Update check: the About page can fetch the `v0.1.0` release notes.
- [ ] Install/uninstall: install to a custom directory, desktop/Start menu shortcuts, Control Panel uninstall, no leftover processes.

---

## 7. Suggested Priorities for Future Iterations

| Stage | Goal | Key deliverables | Completion criteria |
| --- | --- | --- | --- |
| A. Stabilize the baseline | Turn the current workspace into a reproducible version | Commit the desktop pet changes; rebuild exe/monitor/uninstaller/payload/installer; update `MODIFICATIONS.md` and the version number | The new installer installs, the desktop pet works, `git status` is clean |
| B. Compliance and security | Eliminate release blockers | Remove Qishui assets; handle FxSound/DLL/icc/NVAPI; restore signing; add update package hash verification | The compliance checklist is all green; the installer is signed |
| C. Distribution and website | Keep the client and the site in sync | Redeploy the website (`server.py` + admin reverse proxy); first-launch download of the desktop pet runtime; brand the Android app | Production is still the old build (10.6.7); deploy 0.1.0 |
| D. Feature iteration | Schedule by requirements | Desktop pet Phase 6 (tray-shelter verification, Job Object fallback), display/optimization experience improvements | Accepted per requirements |

> Version numbering convention: currently `0.1.0`. When bumping the version, 8 places must be updated together: the root `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `installer/package.json`, `installer/src-tauri/Cargo.toml`, `installer/src-tauri/tauri.conf.json`, the three-piece `uninstaller/*` set, and the three `package-lock.json` files (top level and `packages[""]`), plus the health version in `website/server/server.py` and the version badges on the static pages. The frontend About page and update check read the version via `getVersion()` at runtime and no longer hardcode it.

---

## 8. Development Conventions and Collaboration Workflow (following existing conventions)

### 8.1 Must Run Before Committing

```bash
npm run lint
npm run build
cargo test --workspace --manifest-path src-tauri/Cargo.toml
```

After adding or modifying a Rust command, it must be registered in `invoke_handler` in `src-tauri/src/lib.rs`.

### 8.2 Commit Conventions

- Conventional Commits, with descriptions in Chinese: `feat:`, `fix:`, `docs:`, `refactor:`, `perf:`, `chore:`.
- One commit does one thing; release commits also update `MODIFICATIONS.md`.
- Do not modify upstream copyright headers or license statements.

### 8.3 Internationalization

- 6 locale bundles: `zh`, `zh-TW`, `en`, `ja`, `fr`, `de`, currently **3525 keys each**.
- New user-visible strings must be added to all six bundles at the same time; the fallback language is English (`FALLBACK_LNG = "en"`).
- After changes, compare key counts with a script to ensure 0 missing / 0 extra.

### 8.4 New Feature Checklist

- [ ] The Rust module declares `mod` in `lib.rs` and registers its commands
- [ ] The frontend route is added to `src/App.tsx`, and separate windows also update `capabilities/default.json`
- [ ] Settings keys use kebab-case and persist through `tauri-plugin-store`
- [ ] All six locale bundles are updated
- [ ] Command entry points that need administrator privileges check for them and return a clear error
- [ ] Write operations provide confirmation and a recovery path
- [ ] `ARCHITECTURE.md` / feature docs are updated

### 8.5 Release Checklist

- [ ] Version numbers consistent in 5 places
- [ ] A new version entry is added to `MODIFICATIONS.md`
- [ ] Frontend lint/build and Rust tests all green
- [ ] monitor, main program, uninstaller, payload, and installer rebuilt in order
- [ ] Installer named `FatFish_<version>_Windows_X86_64.exe`
- [ ] Uploaded to GitHub Release with download links verified
- [ ] Website download page/changelog synced
- [ ] Install → run → uninstall loop manually verified

---

## 9. Key Cautions and Risks

1. **Elevation is a hard gate**: `main.rs` requests UAC before logging is initialized; declining exits silently and leaves no log. When troubleshooting "double-click does nothing", check UAC first.
2. **Administrator privileges and anti-cheat**: ACE optimization, process suppression, and driver reads/writes all require administrator privileges; some operations may be misflagged by anti-cheat, so assess before changing things.
3. **Registry optimizations have restore scripts**: `aq_registry/` and `aq_registry_restore/` must be maintained as a pair; every new optimization entry must add a restore entry.
4. **PawnIO driver**: low-level hardware reads/writes depend on `PawnIO_setup.exe` inside the installer; without it some sensors become unavailable.
5. **WMI environment differences**: on some machines `WmiMonitorID` / GPU WMI queries fail; the code already falls back to EDID / LHML, so do not mistake this for a regression.
6. **Single instance and tray**: launching the app again wakes the existing instance; end `fatfish.exe` first when debugging.
7. **Desktop pet dual pipes**: the management pipe is very powerful, so never expose management methods on the MCP pipe; the token and `CurrentUserOnly` are mandatory.
8. **Data and privacy**: no hardware/game/clipboard uploads; any new networked feature must be registered in the privacy policy.
9. **Compliance assets**: Qishui assets, FxSound VAD, unlabeled DLLs, icc-tools, and NVAPI are known leftovers; section 4 of `THIRD-PARTY-NOTICES.md` must be reviewed before every release.
10. **Old copy on drive F:**: `F:\NexBox` once showed I/O errors (os error 1117). Confirm that the D: drive can build before deleting it, and back up `docs/`, `release/`, and any uncommitted changes first.

---

## 10. Assets and Credentials

### 10.1 Already in the Repository / on This Machine

| Asset | Location | Notes |
| --- | --- | --- |
| Source code and docs | `D:\NexBox` | Clean working tree, main up to date |
| Installer/payload | `installer/`, `release/` | See 4.5 |
| Desktop pet runtime | `%LOCALAPPDATA%\FatFish\pet-runtime\`, `release/pet-runtime*` | The two versions differ |
| Website source | `website/` | Static site + `server.py` + deployment samples |
| Screenshots | `docs/screenshots/` | Already replaced with the new UI |
| License texts | `LICENSE`, `LICENSE-GPL-3.0`, `NOTICE`, `THIRD-PARTY-NOTICES.md` | Shipped with releases |

### 10.2 Pending Handover from the Previous Owner (current information gaps)

| Item | Status | Purpose |
| --- | --- | --- |
| Server SSH / panel account | Not provided | Website deployment and rollback |
| Production deploy directory and service name | Only `/opt/fatfish-site` is known; the actual process name is unconfirmed | Restart/troubleshooting |
| `admin.env` configuration (admin password, Feishu/SMTP/Webhook) | Not provided | Feedback notifications and admin login |
| Domain registrar / DNS / ICP filing account | Not provided | Domain renewal and filing changes |
| GitHub repository write access / Release upload permission | Unconfirmed | Releases |
| Code signing certificate or SignPath account | None | Signing |
| Android signing keystore | Not provided | Android releases |
| MSIX Partner Center account | Not provided | Store publishing |
| Original sponsor payment QR code artwork | Finished versions exist in the repository | Future updates |

> Until the above information is available, the website can only be verified read-only and cannot be safely published; please prioritize filling these gaps.

### 10.3 Custody Requirements

- Do not commit `.env`, tokens, passwords, or certificates to the repository; build-time variables go through environment variables.
- The proprietary binaries under `src-tauri/resources/qishui-auth/` are excluded in `.gitignore` but are still distributed with the installer and must be handled per P0-3.
- Back up release artifacts and `release/pet-runtime` separately to avoid losing them when reinstalling the OS.

---

## 11. Handover Confirmation Checklist

- [x] Read through the root directory and the handover docs in `docs/`
- [x] Mapped the tech stack, directory responsibilities, and module map
- [x] Verified frontend lint / build
- [x] Verified Rust unit tests (282 passed)
- [x] Verified the Tauri release build
- [x] Verified the hardware monitoring subprocess protocol
- [x] Verified website local preview and production accessibility
- [x] Verified GitHub Release assets
- [x] Produced this handover checklist
- [x] Desktop pet changes committed (P0-1, landed across 0.0.3–0.0.8)
- [x] Rebuilt and verified the installer (P0-2, v0.0.8)
- [ ] Complete compliance cleanup (P0-3)
- [ ] Restore code signing (P0-4)
- [ ] Fill in the credentials and deployment information from 10.2
- [ ] Complete the manual regression in 6.4

---

> This checklist was written based on the repository state and actual verification results as of 2026-12-03; update sections 4.5, 6, and 7 with each release to avoid information gaps.

---

## 12. Latest Progress on 2026-12-03

Completed:

- [x] P0-1 Desktop pet changes committed and pushed to GitHub (`main`, remote `80bbce2`; the subsequent 0.0.3 commits are local).
- [x] Desktop pet context menu: small-window reuse, native transparent background, hide on blur/outside click, state reset after actions, reset position.
- [x] Desktop pet basic settings page: scale, bubbles, action interval/duration, speech interval, three meals, hide in fullscreen/screenshot, model/battery/update, agent daily speech, weather region; reads and writes `data/preferences.json`, takes effect after saving and restarting.
- [x] The desktop pet now shows at app startup by default, with a new "show automatically at startup" switch.
- [x] Windows Job Object fallback: the desktop pet process is terminated automatically when FatFish exits or crashes.
- [x] Added `BigBlueFish.Mcp.exe` (Agent/MCP bridge), fixing "installer is missing internal MCP components".
- [x] New MCP Control client: settings read/write, `request_local_speech` test speech, weather cache announcements.
- [x] Context menu now includes the original "Weather" (天气) and "Speech test" (吐字测试) entries; the basic settings add 10/15/20-second quick speech tests.
- [x] Sponsor list updated to 6 entries (center position: 大大大怪将军阁下).
- [x] Bluetooth device dialog and community tools had their hardcoded Chinese cleaned up (six languages).
- [x] 0.0.3 main program, install payload, and installer built: `release/FatFish_0.0.3_Windows_X86_64.exe` (633.4 MB, SHA-256 `C0441DC33D62BD424B44E445F2EEC519A760D3D9AB26FEB283ED3B3B12E5A0B6`).
- [x] Code committed and pushed to GitHub (`main`, `451640b`).
- [x] Website static fallback synced to 0.0.3; the changelog and download version are in fact auto-synced from GitHub Releases.
- [x] Desktop pet runtime synced to `release/pet-runtime` (about 2.49 GB) and written into the install payload verification.
- [x] Dropdown theme unified: upper box neutral, lower box theme color; fixed `{{hour}}` / `{{name}}` interpolation; basic settings controls use `xl` rounded corners.
- [x] Version unified to `0.0.3`; installer Publisher changed to `nihao`.
- [x] Full zh-TW conversion to Traditional Chinese (436 entries).
- [x] README test counts and distribution notes updated.

In progress / pending:

- [ ] The user creates the GitHub Release v0.0.3 and uploads the installer themselves (confirmed: ship the unsigned version first, keep compliance assets as they are).
- [ ] Install → run → uninstall regression (requires exiting the current installed version before running the new installer).
- [ ] Restore signing once a code signing certificate is available; update package hash verification is already complete.
- [ ] Full-page i18n for the music page (the page itself still has hardcoded Chinese).
- [ ] Compliance licensing items (FxSound VAD, monitor DLL, icc-tools, NVAPI, Qishui assets); the current decision is to release as-is and add licenses or replacements later.

### v0.0.4 – v0.0.9 Release Record (2026-12-03)

- [x] v0.0.4: the desktop pet runtime is now downloaded on demand, cutting the installer from about 633 MB to about 66 MB; fixed payload extraction error os error 267.
- [x] v0.0.5: version numbers unified to be read via `getVersion()`; desktop pet settings UI theme adaptation.
- [x] v0.0.6: added the `pet-runtime.json` runtime manifest, enabling runtime-only updates without upgrading the client; removed the local model download block from the Advanced page; runtime 1.1.6 baseline.
- [x] v0.0.7: runtime 1.1.6 fixes the context menu; merged the duplicate "Enable local model" switches.
- [x] v0.0.8: Publisher changed to `fatfish`; added "Uninstall runtime"; the home page desktop pet card jumps to "Settings → Advanced" when the runtime is not installed; model download shows a percentage; runtime progress is preserved across pages; fixed file locking when updating the runtime.
- [x] v0.0.9: the expanded dynamic island shows the current lyric line plus the next line/translation; the Windows volume mixer now shows the app icon for the "小肥鱼" audio session (`SetIconPath`, scoped to WebView2 processes owned by FatFish); the author avatar in Settings → About follows the QQ avatar of 1922708082; the installer payload now ships `LICENSE`, `LICENSE-GPL-3.0`, `NOTICE`, and `THIRD-PARTY-NOTICES.md`.
- [ ] v0.1.0 (pending): RustDesk 1.5.3 is bundled and silently installed on first enable; hbbs is deployed on `193.112.75.202` (P2P-only, no hbbr); Settings → Advanced shows the RustDesk ID, permanent password and QR payload.
- [x] Docs: the three Chinese documents in `docs/` translated into English; README, ARCHITECTURE, the website, and the GitHub description now cover the desktop pet.

Next steps:

- [ ] Phone remote control: waiting for requirements input from the author; design the protocol, authentication, and mobile UI based on `remote_access/`.
- [ ] Deploy the website at 0.1.0 (health and static page versions).
- [ ] Compliance asset cleanup (P0-3) and code signing (P0-4).
