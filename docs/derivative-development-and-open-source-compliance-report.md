# NexBox Secondary Development Research and Open-Source Compliance Report

> Subject of research: NexBox (新境盒) v10.6.7, upstream repository `https://github.com/MuLiuSaMa/NexBox`
> Method: Static source-code audit + dependency inventory cross-check + license text verification + build/release pipeline inspection
> Report date: 2026-12-01

> Implementation note (2026-12-03): the repository now keeps `LICENSE` as the AGPL-3.0 text covering the combined work, and `LICENSE-GPL-3.0` as the upstream GPL-3.0 text. SPDX identifiers are unified to `AGPL-3.0-only`, so GitHub detects the repository as AGPL-3.0.

> Historical note: this report reflects the state as of audit (2026-12-01). The Soda/Qishui Music ("汽水音乐") module and its bundled proprietary assets (`src-tauri/resources/qishui-auth/`, `src-tauri/src/music_api/qishui.rs`) were fully removed in 0.3.3 (已于 0.3.3 移除); the references below are kept as history only.

---

## 0. Summary and Key Conclusions

### 0.1 One-Sentence Conclusion

The project is **engineering-wise suitable for secondary development** (clear layering, architecture documentation, CI, 281 Rust unit tests), but **license-wise it cannot be released under MIT as originally planned**: the upstream is GPL-3.0 and bundles an AGPL-3.0 download engine, so the derivative work as a whole must be distributed under AGPL-3.0 (or a stronger license).

### 0.2 Six Facts That Must Be Known

| No. | Fact | Evidence location | Impact |
| --- | --- | --- | --- |
| 1 | The main project license is **GPL-3.0** | `LICENSE:1`, `package.json:6`, `src-tauri/Cargo.toml:6`, `README.md:20` | Derivative works must be GPL-3.0 |
| 2 | The download engine `nx-dl-engine` is **AGPL-3.0** (core algorithm derived from FluxDown) | `src-tauri/nx-dl-engine/Cargo.toml:4-5` | The entire combined work is bound by AGPL-3.0 |
| 3 | `feature_flags.rs` is a **port of ViVe (GPL-3.0) code** | `src-tauri/src/feature_flags.rs:1-5` | This file cannot be separately closed-sourced or relicensed |
| 4 | The installer bundle includes **5 categories of native binaries under heterogeneous licenses + 1 set of platform-proprietary JS assets** | `src-tauri/tauri.conf.json:57-73`, `src-tauri/resources/qishui-auth/` | Distribution authorization must be obtained for each; FxSound and the Soda Music assets carry the highest risk |
| 5 | **Hard-coded third-party platform credentials** in source and frontend artifacts | `src-tauri/src/community_tools.rs:31-41`, `src/lib/update-checker.ts:9` | Must be removed in any derivative work, otherwise leaked credentials are inherited |
| 6 | The release pipeline **enforces administrator privileges + update packages have no signature verification** | `src-tauri/src/main.rs:5-13`, `src/lib/update-checker.ts:39-54` | Supply-chain attack surface; must be redesigned in a derivative work |

### 0.3 Conclusion Grading

| Dimension | Rating | Explanation |
| --- | --- | --- |
| Architectural readability | Good | Modules split by domain; `ARCHITECTURE.md` and an extension guide exist |
| Extensibility | Good | Plugin-style community tool mechanism, config-driven optimization items, standalone window templates |
| Test coverage | Fair | 281 Rust unit tests concentrated on peripheral logic; zero frontend unit tests |
| Type safety | Poor | `tsconfig.json:17` disables `strict` |
| Platform portability | Extremely poor | Deeply bound to Windows/WMI/NVAPI/drivers; cross-platform equals a rewrite |
| License freedom | Extremely poor | Dual copyleft of GPL-3.0 + AGPL-3.0; cannot be converted to a permissive license |
| Compliance completeness | Poor | No `NOTICE`/`THIRD-PARTY-NOTICES`; the EULA third-party list does not match reality |

---

## 1. Project Overview

### 1.1 Positioning and Form

A Windows desktop "game toolbox": it aggregates six capability categories—hardware monitoring, system optimization, display enhancement, game assistance, audio/video entertainment, and tool integration—into a single Tauri application, and provides in-game overlay via standalone floating windows (crosshair, overlay panel, dynamic island, desktop lyrics).

- Distribution channels: GitHub Releases / Gitee / GitCode / AtomGit / Microsoft Store (MSIX)
- Application identity: `productName = NexBox`, `identifier = "NexBox"` (`src-tauri/tauri.conf.json:3-5`; not in reverse-domain format, a packaging-specification flaw)
- Version cadence: currently `10.6.7`, 117 commits in the repository, commit messages in Chinese Conventional Commits

### 1.2 Scale Statistics (Measured)

| Metric | Value |
| --- | --- |
| Rust source files | 140 |
| Rust lines of code | 99,826 |
| Tauri IPC commands (`#[tauri::command]`) | 647 |
| Rust unit tests | 281 (README records 269, already drifted) |
| Frontend TS/TSX files | 194 |
| Feature page components | 62 |
| Route definitions | 56 |
| Language packs | 6 sets (zh / zh-TW / en / ja / fr / de) |
| Standalone WebviewWindow | 6 types |
| Sub-projects | Installer, uninstaller, .NET monitoring process, download engine crate, Android client |

### 1.3 Repository Composition

| Directory | Responsibility | Language / Technology |
| --- | --- | --- |
| `src/` | Main application frontend | React 19 + TS |
| `src-tauri/` | Main application backend and packaging | Rust + Tauri 2 |
| `src-tauri/nx-dl-engine/` | Multithreaded download engine (standalone crate) | Rust (edition 2024) |
| `monitor/` | Hardware sensor collection subprocess | C# / .NET Framework 4.8 |
| `installer/` | Installation program | React + Tauri |
| `uninstaller/` | Uninstallation program | React + Tauri |
| `msix/` | Store packaging scripts | PowerShell |
| `power-plans/` | Custom power plans | `.pow` binaries |
| `aq_registry/`, `aq_registry_restore/` | System optimization registry scripts and rollback | `.reg` |
| `R560-developer/` | NVIDIA NVAPI SDK | `nvapi64.lib` (proprietary) |
| `NexBox-Android/` | Android client (LAN interconnection peer) | Gradle / Kotlin |
| `docs/` | Feature documentation and screenshots | Markdown |
| `plans/` | Internal plan drafts | Markdown |

---

## 2. Technology Stack and Dependency Inventory

### 2.1 Frontend

| Category | Choice | Version |
| --- | --- | --- |
| Framework | React + React DOM | 19.x |
| Language | TypeScript | 5.8 |
| Build | Vite | 6.x |
| UI | Chakra UI 2 + Emotion 11 | 2.10 / 11.x |
| State | Zustand (runtime) + React Context (cross-page) | 5.x |
| Routing | React Router | 7.x |
| Internationalization | i18next + react-i18next | 26.x / 17.x |
| Animation | Framer Motion | 14.x |
| Drag and drop | DnD Kit (core/sortable/utilities) | 6.x / 10.x |
| 3D | three.js | 0.185 |
| Icons | lucide-react, react-icons | 1.x / 5.x |
| Others | qrcode.react, lunar-javascript (lunar calendar) | — |

There are 25 direct frontend dependencies and 17 development dependencies (`package.json:23-68`).

### 2.2 Desktop and Backend

| Category | Choice |
| --- | --- |
| Desktop framework | Tauri 2.12 (with `protocol-asset`, `tray-icon`, `unstable` enabled) |
| Language | Rust 1.90, edition 2021; the download engine separately uses edition 2024 |
| Async runtime | Tokio (full) + tokio-stream / tokio-util |
| HTTP | reqwest 0.11 (main) / 0.12 (engine), tokio-tungstenite |
| Serialization | serde / serde_json (`preserve_order`) |
| Embedded services | axum 0.7 + tower + tower-http (LAN interconnection/callbacks) |
| Win32 | windows-sys 0.59, windows 0.58, winapi 0.3, winreg 0.52 |
| Hardware | nvml-wrapper 0.10, sysinfo 0.30, wmi 0.14, btleplug 0.12 |
| Audio/video | lofty (metadata), jpeg-encoder, image |
| Storage/scanning | walkdir, jwalk, glob, zip |
| Cryptography (music API) | md-5, aes, cbc, sha1, num-bigint |

There are 70 direct Rust dependencies (`src-tauri/Cargo.toml:25-186`, comprising 66 general dependencies and 4 Windows-specific dependencies), trimmed by target feature.

### 2.3 System Integration and Native Dependencies

- **Hardware sensors**: standalone `NexBoxMonitor.exe` (.NET Framework 4.8 + LibreHardwareMonitorLib 0.9.6), exchanging JSON over a stdin/stdout line protocol
- **Low-level driver**: bundled PawnIO installer (GPL-2.0-or-later + driver linking exception)
- **GPU capabilities**: NVML (monitoring) + NVAPI (`R560-developer/nvapi64.lib`, proprietary SDK)
- **Audio**: FxSound virtual audio driver (`fxvad.sys`, proprietary signed driver)
- **Color management**: 5 capture/apply tools under `icc-tools/` (`xcalib.exe`, `icc_gen.exe`, `GammaAdjust.exe`, `GammaApplier.exe`, `DVChange.exe`)
- **NVIDIA configuration**: `nvidiaProfileInspector.exe` (MIT, ©2025 Orbmu2k)
- **Privilege model**: the process self-checks for elevation at startup; if not elevated it restarts via `ShellExecuteW("runas")` (`src-tauri/src/main.rs:60-62`)

### 2.4 Build and Delivery

| Stage | Implementation |
| --- | --- |
| Frontend build | `node scripts/build.mjs`: `tsc -p tsconfig.json` and `vite build` in parallel (`scripts/build.mjs:41-44`) |
| Desktop packaging | `tauri build`, with `bundle.active = false` (bundling is delegated to the `installer/` project) |
| Store build | `tauri.build:store` + `src-tauri/tauri.store.conf.json` (overrides the frontend build mode) |
| Installer | Standalone React + Tauri installer project |
| Signing | GitHub Actions calls SignPath (`build-and-sign.yml:40-51`, depends on 4 secrets) |
| CI | `ci.yml`: frontend build → `cargo check` + `cargo test` on Windows |

### 2.5 Dependency Management Problems

| Problem | Explanation | Impact |
| --- | --- | --- |
| Dual lock files | Both `package-lock.json` and `bun.lock` exist | Non-deterministic dependency graph; a derivative must pin one (CI uses npm) |
| Dual `reqwest` versions | Main project 0.11, engine 0.12 | Compile size and duplicated TLS stack; intentional (comment at `nx-dl-engine/Cargo.toml:9-10`) |
| Build artifacts committed | 18 files under `dist/` are tracked by Git | Out of sync with source; stale artifacts easily misused |
| Debug symbols committed | `monitor/NexBoxMonitor.pdb` committed to the repository | Size and information leakage |
| Dependency version drift | The test count in `README` does not match reality (269 vs 281) | Reduced documentation credibility |

---

## 3. Architecture Design

### 3.1 Layered Structure

```
Presentation layer  React 19 + TS + Vite + Chakra UI (main window + 6 types of floating windows)
   │  Tauri IPC（invoke / event）
Bridge layer  Tauri 2.12 (647 command registrations, windows, tray, global hotkeys, plugins)
   │
Service layer  Rust domain modules (hardware / optimization / display / game / music / storage / application core)
   │                              │
Windows native interfaces       NexBoxMonitor.exe (.NET 4.8 + LHM)
Registry / WMI / NVML / NVAPI   JSON over stdin/stdout
Win32 API / PawnIO driver
```

Design principles (`ARCHITECTURE.md:30-35`): local-first, fault isolation, split by domain, native-first.

### 3.2 Module Division

The bridge layer declares 89 `mod`s in `src-tauri/src/lib.rs:1-89`, and all commands are registered into a single `invoke_handler`. Grouped by domain:

| Domain | Main modules | Notable characteristics |
| --- | --- | --- |
| Hardware and sensors | `hardware.rs`, `sensor.rs`, `sensor_monitor.rs`, `smart.rs`, `jedec.rs`, `nvapi.rs`, `wmi_query.rs`, `game_fps.rs`, `game_ping.rs` | Depends on subprocesses and drivers |
| System optimization | `optimization.rs`, `startup_manager.rs`, `service_manager.rs`, `power_settings.rs`, `network_optimize.rs`, `disk_optimize.rs`, `runtime_repair.rs`, `vtx_virtualization.rs`, `shader_cache.rs`, `pso_cache.rs`, `mouse_poll.rs` | Writes directly to registry/services |
| Display and overlay | `display_filter.rs`, `display_cache.rs`, `crosshair.rs`, `overlay_panel.rs`, `vertical_overlay.rs`, `island_window.rs`, `game_filter.rs` | Multiple windows + NVAPI |
| Games and community | `delta_force.rs`, `df_stats.rs`, `game_launcher.rs`, `steam.rs`, `anticheat.rs`, `cpu_scheduler.rs`, `game_process_optimize.rs` | Process injection/memory reading |
| Music and audio | `music.rs`, `music_api/`, `audio_engine.rs`, `audio_eq.rs`, `spectrum.rs`, `smtc.rs` | Reverse-engineered platform interfaces |
| Storage and download | `storage_scan/`, `storage_clean.rs`, `downloader.rs`, `download_accelerator.rs`, `nx-dl-engine` | Filesystem scanning |
| Application core | `main_window.rs`, `tray.rs`, `hotkey.rs`, `auto_start.rs`, `context_menu.rs`, `feature_flags.rs`, `announcement.rs` | Lifecycle and shell |
| Others | `community_tools.rs`, `uapi.rs`, `remote_access.rs`, `ads.rs`, `sponsor.rs`, `thirdparty_tools.rs` | External service coupling |

### 3.3 Key Data Flows

1. **Hardware monitoring**: page → `invoke("get_*")` → `hardware.rs` → `sensor.rs` → subprocess stdin → LHM → stdout JSON → state update. The Rust side implements timeouts, cooled-down restarts and a maximum retry count.
2. **System optimization**: page → `invoke("optimize_*")` → domain module → registry/WMI/services/Win32 → result returned. Permissions are validated before write operations, with rollback handled by `aq_registry_restore/`.
3. **Music playback**: page → `invoke("music_*")` → `music_api/*` → platform HTTP interfaces → playback URL → audio engine → desktop lyrics window (synchronized via events).
4. **Overlay windows**: the main window pushes metrics through Tauri events; the Rust side handles window creation, always-on-top, and mouse passthrough.

### 3.4 Process and Window Model

- Main process: Tauri (administrator privileges)
- Subprocess: `NexBoxMonitor.exe` (sensor collection, crash-isolated)
- Standalone programs: installer, uninstaller
- Windows: `main` + `desktop-lyrics`, `overlay-panel`, `vertical-overlay`, `crosshair`, `dynamic-island`, `sensor-monitor`, with permissions declared per-window as a whitelist in `src-tauri/capabilities/default.json:5-15`

---

## 4. Code Organization Conventions

### 4.1 Directory and Naming Conventions

| Convention | Content |
| --- | --- |
| Frontend directories | `pages/` (pages), `components/` (UI and business logic), `contexts/` (cross-page state), `hooks/`, `stores/` (Zustand), `lib/` (wrappers and utilities), `locales/`, `config/`, `types/` |
| Path alias | `@/*` → `src/*` (`vite.config.ts:14-18`, `tsconfig.json:19-21`) |
| Storage keys | kebab-case, e.g. `island-liquid-glass-enabled` (`ARCHITECTURE.md:200`, `CONTRIBUTING.md:52`) |
| Persistence | `tauri-plugin-store` writes to `settings.json`; the frontend accesses it uniformly via `LazyStore` in `src/lib/store.ts` |
| Copy/text | New user-visible copy must be synchronized across all 6 language packs (`CONTRIBUTING.md:53`) |
| Rust modules | One file per domain, registered in the `mod` list and `invoke_handler` in `lib.rs` |

### 4.2 Current State of Quality Gates

| Gate | Configuration | Actual strength |
| --- | --- | --- |
| Type checking | `tsc` runs in parallel inside `npm run build` | **Weak**: `tsconfig.json:17` sets `"strict": false`; `any` is unconstrained (measured explicit `any` count is 0, but implicit `any` is not caught) |
| Lint | ESLint 9 flat config, `no-explicit-any` is warn only | Fair |
| Formatting | Prettier: `printWidth 100`, double quotes, trailing commas | Strong (a `format` script exists) |
| Rust compilation | `cargo check` | Strong |
| Rust tests | 281 unit tests, executed in CI | Fair (concentrated on pure logic such as download/rule parsing/music API) |
| Frontend tests | None | None |

### 4.3 Commit and Collaboration Conventions

- Conventional Commits with Chinese descriptions (`CONTRIBUTING.md:56-66`)
- PRs are small and focused; CI must be fully green
- Contributing is deemed licensing under GPL-3.0 (`CONTRIBUTING.md:77-79`) — **this single point determines the licensing direction of any derivative work, see Chapter 5**

---

## 5. License and Copyright Analysis (Core Chapter)

### 5.1 Current Upstream Licensing

| Item | Declared value | Location |
| --- | --- | --- |
| Main project | GPL-3.0 | `LICENSE:1` (full GPLv3 text, 35,823 bytes), `package.json:6`, `Cargo.toml:6` |
| Download engine | AGPL-3.0 | `src-tauri/nx-dl-engine/Cargo.toml:4-5` |
| Copyright holder | `MuLiu_SaMa` + community contributors | `Cargo.toml:5`, `README.md:342` |
| Contribution licensing | GPL-3.0 (no CLA) | `CONTRIBUTING.md:77-79` |
| User agreement | EULA v5.2.0; Section 1.1 explicitly states GPL-3.0, Section 2.2 requires modified versions to be "released under the same GPL-3.0 license" (以相同的 GPL-3.0 协议发布) | `installer/src/locales/LICENSE_EULA_zh.md:18-52` |

**Compliance flaw (upstream's own)**: the `LICENSE` file contains only the generic GPLv3 text and does not fill in the project's copyright holder information (`LICENSE:635` and `LICENSE:655` still read `<program> Copyright (C) <year> <name of author>` placeholders). Copyright ownership can only be inferred from `README` and package metadata. A derivative must complete its own `NOTICE` and cannot reuse this blank one.

**Historical version check (the possibility that "older versions were permissively licensed" has been ruled out)**: the earliest commit `8cdf51f` (2026-05-05) had a `package.json` that **declared no license at all**; the early `LICENSE.EXTRA` was merely a duplicated GPL-3.0 text and was cleaned up in `a95a9d1`; from `v10.0.0` onward `GPL-3.0` was explicitly stated. Therefore **there is no historical MIT version that can be retroactively exploited** — an early commit without a declared license is legally "all rights reserved", which is only more restrictive.

### 5.2 Key Clauses and the Practical Constraints on Derivative Work

| Clause | Key points | Impact on derivative work |
| --- | --- | --- |
| GPLv3 §2 | Permits copying, modification, propagation | The derivative work itself is lawful and requires no authorization |
| GPLv3 §5(a) | Propagating modified versions must prominently mark the changes and their dates | Every modified file needs a change marker |
| GPLv3 §5(b) | The modified version as a whole must be licensed under GPL-3.0 to anyone who receives a copy | **Cannot be switched to MIT** |
| GPLv3 §5(c) | If the program has an interactive interface, appropriate legal notices must be retained | The About page must display the license and the no-warranty notice |
| GPLv3 §6 | Distributing in binary form requires providing the corresponding source | The release page must include the complete source or instructions to obtain it |
| GPLv3 §10 | No additional restrictions may be imposed on recipients exercising their rights | Cannot add additional terms such as "no commercial use" (禁止商用) |
| GPLv3 §11 | Patent grant | The derivative automatically receives the contributors' patent license |
| GPLv3 §13 | Permits linking and combining with AGPLv3 works, but the combined work as a whole is governed by AGPLv3 | **This project is exactly that case** |
| AGPLv3 §13 | If a modified version provides a service over a network, the corresponding source must be offered to all users | Normally not triggered for a desktop app; triggered if cloud gaming/remote streaming is offered |

### 5.3 Why "Releasing the Derivative Work under MIT" Is Not Feasible

This is the most important conclusion of this research; the chain of reasoning is as follows:

1. **MIT is not an "additional permission" on top of the GPL, but a "different and more permissive" set of terms.** Releasing GPL-3.0 code under MIT amounts to allowing downstream closed-source redistribution, directly depriving recipients of the rights granted by the GPL, violating §5(b) and §10.
2. **Dual copyleft stacking**: even if the main project were stripped out, `nx-dl-engine` is AGPL-3.0, and once compiled into the same executable as the main project, per GPLv3 §13 / AGPLv3 §13, **the combined work as a whole is governed by AGPL-3.0**. AGPL is stronger than GPL, so MIT is even less conceivable.
3. **There is also a third copyleft source**: `feature_flags.rs` is a port of ViVe (GPL-3.0) (the file header already states `Copyright (C) 2019-2025 @thebookisclosed, GPL-3.0`).
4. **Standing to relicense**: only **all copyright holders** can grant additional licenses (dual licensing) for the same code. This project accepts contributions without a CLA, and `CONTRIBUTING.md:77-79` explicitly states that contributions are licensed under GPL-3.0; therefore **even the original author alone would need every contributor's consent**, and a derivative party certainly has no such right.
5. Conclusion: **releasing this derivative work under MIT = copyright infringement**, and would simultaneously violate GPL-3.0 and AGPL-3.0.

### 5.4 Third-Party Component License Matrix

| Component | License | Distribution form | Obligations | Risk |
| --- | --- | --- | --- | --- |
| LibreHardwareMonitorLib 0.9.6 | MPL-2.0 | NuGet package / copied DLL (`monitor/`) | Retain notices; modifications to that library's files require publishing their source | Low |
| PawnIO (`PawnIO_setup.exe`) | GPL-2.0-or-later + driver linking exception | Redistributed as-is | Include the license and how to obtain the source | Medium (the GPL's virality is covered by the exception) |
| nvidiaProfileInspector.exe | MIT (©2025 Orbmu2k) | Redistributed as-is | Retain copyright and license notices | Low (**currently missing notice**) |
| NVIDIA NVAPI (`R560-developer/nvapi64.lib`) | NVIDIA proprietary license | Compile-time SDK, statically linked into the artifact, not distributed with the package | Permitted to call within the application; redistribution of SDK files separately is prohibited; NVIDIA notices must be retained | Medium-high |
| FxSound VAD (`fxvad.sys/.inf/.cat`) | Proprietary (©FxSound LLC) | Signed driver, distributed with the package | Redistribution requires authorization from FxSound | **High** |
| Soda Music client assets (`qishui-auth/bdms.js`, `sdk-glue.js`, `security_host.html`, `react*.js`) | Proprietary (ByteDance), **no authorization at all** | Copied as-is into the installer | Must not be redistributed; `qishui-signer.js` also calls the local client's signing DLL | **Extremely high** |
| `DiskInfoToolkit.dll`, `RAMSPDToolkit-NDD.dll`, `HidSharp.dll`, `BlackSharp.Core.dll` | Not labeled | Binaries | Must be verified one by one (HidSharp is MIT, the rest to be confirmed) | Medium |
| `icc-tools/*.exe` | Not labeled | Binaries | Must be verified (the upstream of `xcalib` is GPL-2.0) | Medium |
| ViVe (code port + `resources/vive/FeatureDictionary.pfs`) | GPL-3.0 | Source + data file | Retain copyright, license and attribution | Low |
| FluxDown (algorithm source) | AGPL-3.0 | Source | AGPL as a whole | Medium (determines the overall license) |
| Tauri / React / Rust ecosystem | MIT / Apache-2.0 | Dependencies | Retain notices | Low |

**EULA does not match reality**: the third-party component table listed in `LICENSE_EULA_zh.md:88-96` **omits** PawnIO, FxSound, nvidiaProfileInspector, FluxDown, ViVe, DiskInfoToolkit, etc.; meanwhile the listed **WinDivert (LGPL-3.0) and Wintun (GPL-2.0) cannot be found anywhere in the source** (`grep -i wintun|windivert` returns no results). This table must be rewritten in a derivative work.

### 5.5 Trademarks and Branding Are Outside the License Scope

GPL-3.0 §7 allows the licensor to withhold trademark rights. The following assets **are not covered by the code license**, and a derivative work must not adopt them or imply official endorsement:

- The names "NexBox" and "新境盒"
- The logo (`icons/`, `docs/screenshots/banner.png`)
- The domains `nexbox.cn`, `nexbox.top`
- The Microsoft Store listing and the GitHub/Gitee/GitCode repository identity
- The announcement server, the community tools repository `MuLiuSaMa/NexBox-Tools`, and the update channel

---

## 6. Extension Points and Change-Cost Assessment

Ordered from "low coupling → high" for the derivative work's scheduling reference.

| # | Extension point | Location | Cost | Risk | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | **Community tool plugin mechanism** | `src-tauri/src/community_tools.rs:1-4` | Low | Medium | The convention `plugins/{category}/{tool id}/{plugin.json\|*.zip\|icon}` already exists; replacing the data source is enough to build your own plugin marketplace, but delivering binaries remotely carries security responsibility |
| 2 | System optimization items | `src/config/system-optimizer.ts` (60.6 KB, 6 categories, 120 items) + `aq_registry/` | Low | **High** | Purely config-driven and easy to extend, but each item writes into the system registry, so rollback must be paired |
| 3 | Theme and appearance | `src/contexts/theme-mode-context.tsx`, `theme-color-context.tsx`, `background-context.tsx`, `src/lib/theme.ts` | Low | Low | The shortest path to reskinning and changing brand colors |
| 4 | Internationalization | `src/locales/*.json` (6 sets) | Low | Low | Adding a language requires synchronizing keys in 6 places and registering in `i18n.ts` |
| 5 | Adding pages | `src/pages/*.tsx` + `src/App.tsx` (56 routes) + locale | Low | Low | Standard procedure |
| 6 | Adding IPC commands | `src-tauri/src/<domain>.rs` + the `mod` and `invoke_handler` in `lib.rs` | Medium | Low | The registry of 647 commands is already large; new features should use separate files per domain |
| 7 | Adding standalone windows | See `lib.rs:118-140` `ensure_vertical_overlay` | Medium | Medium | Must reuse `MAIN_BROWSER_ARGS` verbatim, otherwise WebView2 environment conflicts occur (there is an explicit warning at `lib.rs:104-116`) |
| 8 | Built-in third-party tool integration | `thirdparty_tools.rs` | Medium | Low | Detects installation state and launches; the pattern is mature |
| 9 | Music platform adaptation | `src-tauri/src/music_api/*.rs` + `mod.rs` | Medium | **High** | Depends on reverse-engineered interfaces and hard-coded EAPI keys; interfaces can break at any time |
| 10 | Hardware collection backend replacement | `sensor.rs` ↔ `monitor/Program.cs` (JSON line protocol) | Medium-high | Medium | Can be replaced with e.g. HWiNFO shared memory; good isolation |
| 11 | Download engine | `src-tauri/nx-dl-engine/` (`segment_coordinator.rs` alone is 328 KB) | **High** | High | AGPL origin + oversized single file; low benefit and high risk for a derivative work |
| 12 | Cross-platform porting | Entire repository | **Extremely high** | Extremely high | 70 direct dependencies, WMI/NVAPI/drivers/registry; equivalent to a rewrite |

---

## 7. Technical Debt, Compatibility Limits and Risk Inventory

### 7.1 Security (P0, must be addressed before derivative work begins)

| # | Problem | Evidence | Disposition |
| --- | --- | --- | --- |
| S1 | **Hard-coded GitCode OAuth `client_secret`** | `community_tools.rs:31-32` | The fork must delete it and use its own OAuth application; upstream should rotate that secret |
| S2 | **Hard-coded GitCode personal access token (PAT)**, with the same token also written into frontend artifacts | `community_tools.rs:41`, `src/lib/update-checker.ts:9` | Remove immediately; replace with runtime user configuration or anonymous requests |
| S3 | **No signature verification in the update chain**: reads the GitCode Release JSON directly and downloads the exe | `update-checker.ts:39-54` | Switch to `tauri-plugin-updater` + minisign public key, or verify SHA-256 + code signature |
| S4 | **S1/S2 + S3 + enforced administrator privileges form a remote code execution chain** | `main.rs:5-13`, `main.rs:60-62` | Change elevation to on-demand (only the optimization module), or use a separate high-privilege helper process |
| S5 | `CSP: null` and `assetProtocol.scope: ["**"]` | `tauri.conf.json:44-52` | Define a CSP whitelist and narrow the asset protocol scope |
| S6 | Oversized permission surface (`fs:default`, `shell:allow-open`, `opener:allow-open-path`, `core:webview:allow-create-webview-window`) | `capabilities/default.json:38-47` | Trim per window / on demand |
| S7 | Reverse-engineered platform interfaces (hard-coded NetEase EAPI key, QQ/Kugou/Migu/Soda signing algorithms) | `netease_lyrics.rs:82`, `music_api/*` | ToS and breakage risk; a derivative should implement pluggable degradation |
| S8 | Reading game memory (Delta Force daily password), manipulating anti-cheat processes (ACE), renaming GPU/CPU via registry spoofing | `delta_force.rs`, `anticheat.rs`, `gpu_rename.rs`, `cpu_rename.rs` | May violate game terms of service; public distribution requires assessing legal and reputational risk |
| S9 | **Bundling proprietary assets of the official Soda Music client and reusing its signing DLL to generate risk-control signatures** | `src-tauri/resources/qishui-auth/` (`bdms.js`, `sdk-glue.js`, `security_host.html`); `qishui-signer.js:1-5` explicitly calls the local SodaMusic's `bdms.node` + `metasecml.dll` to generate `X-Helios/X-Medusa` | Unauthorized copying of proprietary code, and it constitutes circumvention of platform technical measures; **the whole module must be removed before any public release** |

### 7.2 Engineering Quality (P1)

| # | Problem | Evidence | Impact |
| --- | --- | --- | --- |
| Q1 | `strict: false` | `tsconfig.json:17` | Type checking exists in name only; refactoring easily introduces latent bugs |
| Q2 | 580 occurrences of `unsafe` | Repository-wide count (including `nx-dl-engine`) | FFI-dense area; memory safety must be assured manually |
| Q3 | 663 occurrences of `unwrap()/expect()` | Repository-wide count (including `nx-dl-engine`) | Sensor/driver error paths may panic |
| Q4 | Oversized single files | `display_filter.rs` 291 KB, `optimization.rs` 225 KB, `segment_coordinator.rs` 328 KB, `MusicPage.tsx` 272 KB | High cognitive load, difficult review |
| Q5 | 647 commands registered centrally in `lib.rs` | `lib.rs` | Startup and maintenance costs grow linearly |
| Q6 | Zero frontend unit tests | — | Regression testing is entirely manual |
| Q7 | Dual lock files, `dist/` and `.pdb` committed | `bun.lock`, `package-lock.json`, `dist/`, `monitor/` | Builds are not reproducible |
| Q8 | Store configuration only overrides the frontend build mode | `tauri.store.conf.json` | Differences between store and regular builds rely on implicit conventions |
| Q9 | `identifier = "NexBox"` is not a reverse domain name | `tauri.conf.json:5` | MSIX/update identity migration is difficult |

### 7.3 Compatibility and Runtime Environment Limits

| Limit | Content | Notes for derivative work |
| --- | --- | --- |
| Operating system | Windows 10 22H2+, x64 only | Other platforms require a rewrite |
| Runtime | WebView2 (shipped with Edge), .NET Framework 4.8 | May be missing on stripped-down systems |
| Privileges | Requests administrator (UAC) at startup | Deployment in enterprise environments faces resistance; elevation inside MSIX packages is policy-restricted |
| Drivers | Installation of PawnIO and FxSound VAD | Antivirus false positives, reboot required, conflicts with enterprise endpoint management |
| Anti-cheat | Overlay windows + process manipulation | May be flagged as abnormal by ACE/EAC/BattlEye |
| Build toolchain | Node 18+ (20/22 recommended), Rust ≥1.90, VS C++ Build Tools, Windows SDK | The download engine requires ≥1.85 |
| Signing | 4 SignPath secrets | A fork has no secrets, CI will fail, must be replaced |
| External services | Announcements, community tools, updates, daily popularity, Hitokoto, Epic freebies, speed test nodes | If a fork does not repoint them, it will pull upstream content and expose upstream credentials |

### 7.4 Legal and Compliance Risks

| # | Risk | Explanation |
| --- | --- | --- |
| L1 | **License conflict (highest)** | GPL-3.0 + AGPL-3.0; MIT release is not feasible (see Chapter 5) |
| L2 | Redistribution of proprietary SDKs | No authorization documents are seen for NVAPI and the FxSound VAD; public distribution carries infringement risk |
| L3 | Missing third-party notices | No `NOTICE`, no `THIRD-PARTY-NOTICES`; the EULA table is incomplete and includes unused components |
| L4 | Trademarks | Names, logo and domains cannot be licensed together with the code |
| L5 | Game ToS | Features such as memory reading and changing anti-cheat priority may be judged as violations |
| L6 | Music platform ToS | Reverse-engineered interfaces + hard-coded keys; platforms can block them at any time |
| L7 | Credential leakage | The hard-coded OAuth secret/PAT is an upstream security problem; a fork must not inherit it |
| L8 | **Redistribution of proprietary assets** | `qishui-auth/` copies Soda Music client JS and a signing bridge with no license whatsoever; it may also constitute circumvention of technical measures |
| L9 | Upstream service dependency | Announcements, community tools, updates and statistics all point to the author's own servers; a fork that does not change this endorses and is controlled by someone else |

---

## 8. Secondary Development Implementation Path

### 8.1 Preconditions (Gate 0; work must not start until passed)

| # | Precondition | Acceptance criteria |
| --- | --- | --- |
| G0-1 | License route decided | Explicitly choose one of options A/B/C/D in Chapter 9 and keep a written record |
| G0-2 | Brand assets determined | New name, new logo, new package identifier (reverse domain), new repository address |
| G0-3 | Credential cleanup completed | No upstream secret/PAT in `community_tools.rs` or `update-checker.ts` |
| G0-4 | External endpoints repointed or disabled | Announcements, community tools, updates, statistics, Epic, speed tests all point to your own endpoints or are disabled |
| G0-5 | Build chain reproducible | `npm ci && npm run tauri:build` succeeds on a clean machine |
| G0-6 | Test baseline passes | `cargo test --workspace` fully green (281 items), `npm run build` passes |

### 8.2 Branching and Upstream Synchronization Strategy

```
upstream  https://github.com/MuLiuSaMa/NexBox.git   (read-only, never pushed to)
origin    your own fork
main      release branch (protected)
dev       integration branch
feature/* feature branches (small and focused, one PR each)
```

- First time: `git clone` your fork, `git remote add upstream <upstream>`, `git fetch upstream --tags`
- Synchronize: `git switch main && git merge upstream/main` (**do not use rebase**, to avoid rewriting published history and to make merge commits mark upstream sync points)
- Conflict-prone areas: `lib.rs` (command registration), `App.tsx` (routing), the 6 locale files, `tauri.conf.json`, `Cargo.toml`
- Recommendation: keep your own features in **new files + single-point registration** as much as possible to minimize the conflict surface

### 8.3 Code Modification Conventions

1. **Retain the original copyright headers**; do not delete any existing copyright or license notices.
2. Append a marker to the header of every modified file (satisfying GPLv3 §5(a)):

```rust
// Modified by <Fork name> <contact address>
// Changes: 2026-12-01 removed hard-coded GitCode credentials; added plugin source config item
```

3. Add SPDX identifiers to new files (consistent with the overall license):

```rust
// SPDX-License-Identifier: AGPL-3.0-only
// Copyright (C) 2026 <Fork name>
```

4. Maintain `MODIFICATIONS.md`: record modified files and summaries per version, corresponding to release tags.
5. Do not introduce dependencies that conflict with the overall license; check licenses before adding dependencies (reject new copyleft beyond AGPL unless necessary; proprietary libraries are forbidden).

### 8.4 Suggested Feature Iteration Directions

| Priority | Direction | Basis |
| --- | --- | --- |
| P0 | Security and compliance overhaul (credentials, update signing, CSP, permission trimming, brand replacement) | Sections 7.1, 7.4 |
| P1 | Plugin ecosystem (turn the `community_tools` self-hosted source into a proper plugin marketplace) | Lowest cost, weakest coupling |
| P1 | Pluggable hardware monitoring backend (LHM / HWiNFO dual implementations) | Isolates driver risk and reduces antivirus false positives |
| P2 | Theming and branding (own design language, removal of upstream visual assets) | Required for independent distribution |
| P2 | Risk grading and enhanced rollback for optimization items (snapshot + diff comparison + one-click restore) | The existing `aq_registry_restore` can be extended |
| P3 | Frontend test coverage (Vitest + Testing Library) | Currently zero coverage |
| P3 | Split oversized modules (`display_filter.rs`, `optimization.rs`, `MusicPage.tsx`) | Long-term maintainability |

### 8.5 Testing and Verification Requirements

**Automation (must run on every PR)**

```bash
npm run build                                   # tsc type check + vite bundling
npm run lint
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --workspace --manifest-path src-tauri/Cargo.toml
cargo fmt --check --manifest-path src-tauri/Cargo.toml   # recommended addition
```

**Manual smoke matrix (must run on every release)**

| Scenario | Acceptance points |
| --- | --- |
| Cold start / elevation | UAC flow, tray, single-instance wake-up |
| Hardware monitoring | CPU/GPU/memory/disk/motherboard/display/FPS all report values; automatic recovery after killing `NexBoxMonitor.exe` |
| System optimization | System remains usable after each item; `aq_registry_restore` can fully roll back |
| Display enhancement | Filters, crosshair and overlay panel visible and click-through in-game; correct positioning on multiple monitors |
| Music | Login, playlists, playback, lyric sync, desktop lyrics |
| Update | Upgrade path, rollback on failure, signature verification |
| Install/uninstall | Installer and uninstaller clean up registry, services, drivers |
| Store version | Launch after MSIX installation, AUMID, icons |

**Regression red line**: any change involving the registry, services, drivers or elevation must be verified under a VM snapshot with rollback steps recorded.

---

## 9. Open-Source Release Compliance Options

### 9.1 Restatement of Hard Constraints

- Upstream code: GPL-3.0
- Engine combined in: AGPL-3.0
- Effective license of the combined work: **AGPL-3.0**
- Conclusion: **MIT is only feasible for works created entirely independently and containing no upstream code**

### 9.2 Comparison of Four Options

| Option | Approach | Compliance | Effort | Applicability |
| --- | --- | --- | --- | --- |
| **A (recommended)** | Distribute the combined work as a whole under **AGPL-3.0** (retain GPL-3.0 files + add AGPL files + explain in NOTICE) | Compliant | Small | Want to open-source legally as soon as possible |
| B | Obtain written authorization from **all rights holders** and switch to MIT | Compliant (if complete) | Extremely large (uncontrollable) | Have a cooperative relationship with the upstream author |
| C | Main program AGPL-3.0 + **independently created modules** under MIT separately | Compliant | Medium | Want to use MIT to attract an ecosystem, but require strict isolation |
| D | Complete rewrite, inheriting no upstream code | Compliant | Extremely large | Strong commercial closed-source requirement |

**List of rights holders who must sign for Option B** (all are indispensable):
1. `MuLiu_SaMa` (copyright holder of the main project)
2. All code contributors (enumerable via `git shortlog -sne`; no CLA, so individual consent is required)
3. The FluxDown author (`nx-dl-engine` is AGPL-3.0)
4. `@thebookisclosed` (ViVe, `feature_flags.rs`)
5. Authors of the other ported code (e.g. authors of third-party components inside `monitor/`)

Realistic assessment: items 2 and 3 are nearly impossible to complete; **Option B is not recommended for investment**.

### 9.3 Option A Implementation Checklist (Recommended Path)

**File-level changes**

| File | Action |
| --- | --- |
| `LICENSE` | Full **AGPL-3.0** text, covering the combined work; this is the file GitHub detects as the repository license |
| `LICENSE-GPL-3.0` | **Retain the full GPL-3.0 text**, covering the original upstream code (third parties have no right to relicense that code as AGPL) |
| `NOTICE` (new) | Statement: this work is modified based on NexBox (© MuLiu_SaMa, GPL-3.0); includes the FluxDown-derived engine (AGPL-3.0); includes code ported from ViVe (© thebookisclosed, GPL-3.0); and declares that "the combined work is distributed as a whole under AGPL-3.0 pursuant to GPLv3 §13 / AGPLv3 §13"; list the modification dates and scope |
| `THIRD-PARTY-NOTICES.md` (new) | List item by item per the matrix in Section 5.4: component, version, license, copyright holder, source URL |
| `README.md` | Add a prominent statement at the top: "This is a modified version of NexBox. Original project: … (GPL-3.0). Modifications © 2026 …"; replace all upstream badges, links and sponsorship entries |
| `package.json` | `"license": "AGPL-3.0-only"`, change `name` to the new name |
| `src-tauri/Cargo.toml` | `license = "AGPL-3.0-only"`; update `authors`, `description`, `repository` |
| `installer/src/locales/LICENSE_EULA_zh.md` | Rewrite the third-party component table (add PawnIO/FxSound/nvidiaProfileInspector/FluxDown/ViVe, remove the unused WinDivert/Wintun); change Sections 1.1/2.2 to AGPL-3.0 |
| About page / Settings page | Display the license, the no-warranty notice, and where to obtain the source (satisfying §5(c)) |
| `src-tauri/tauri.conf.json` | Change `identifier` to a reverse domain; change `productName` to the new name; update the brand resources in `resources` |

**Code-level changes**

> Note on license structure: do not simply replace the GPL text with AGPL-3.0 and drop the GPL file. The copyright in the upstream GPL-3.0 code does not belong to the derivative party; the derivative party may only distribute the combined work via the "combined license" mechanism of GPLv3 §13. The implementation retains both texts (`LICENSE` = AGPL-3.0, `LICENSE-GPL-3.0` = GPL-3.0) and explains in `NOTICE` that AGPL-3.0 applies to the work as a whole. A per-file declaration alone is easily misread as an unauthorized sublicense.

| Action | Location |
| --- | --- |
| Remove hard-coded OAuth secret and PAT | `community_tools.rs:31-41`, `update-checker.ts:9` |
| Remove/replace upstream service endpoints | `announcement.rs`, `community_tools.rs`, `ads.rs`, `thanks.rs`, `update-checker.ts`, `uapi.rs` |
| Update signature verification | Introduce `tauri-plugin-updater` + your own key pair, or dual validation of downloaded packages with SHA-256 + Authenticode |
| Brand replacement | Globally search for `NexBox`, `新境盒`, `nexbox.cn`, `nexbox.top`, `MuLiuSaMa`; replace `icons/`, `docs/screenshots/`, `public/` |
| Adjust the elevation model | Change `main.rs:60-62` to on-demand elevation or a separate high-privilege helper process |
| Narrow CSP and permissions | `tauri.conf.json:44-52`, `capabilities/default.json` |

**Release-level requirements**

- The Release page must include: a complete source tarball (matching the tag), build instructions, `NOTICE`, `THIRD-PARTY-NOTICES.md`
- Binaries and source must correspond one-to-one; tags must not be moved
- If any network service is provided (e.g. a self-hosted announcement service/plugin marketplace), the server source must also be provided (AGPL §13)

### 9.4 Option C Key Points (If the MIT Ecosystem Must Be Retained)

MIT is lawful only when **all of the following conditions are met**:

1. The MIT repository contains **no** NexBox source code, does not contain `nx-dl-engine`, does not contain ViVe ported code, and does not link GPL libraries
2. It interacts with the main program through a **process boundary + stable protocol** (e.g. a standalone executable plugin, HTTP/stdio communication) rather than dynamic linking or in-process calls
3. The module can be compiled and used independently of NexBox and has independent value
4. The MIT repository README explicitly states "this module is an independent original work and has no code-derivation relationship with NexBox" (本模块为独立原创作品，与 NexBox 无代码派生关系)

> Note: the boundary between GPL "aggregation" and "derivative" is disputed in judicial practice, and the FSF's position leans strict. If a plugin cooperates with the GPL main program via IPC and shares complex data structures, there is still a risk of being deemed a single combined work. It is recommended to obtain a legal opinion before any formal commercial use.

### 9.5 Ready-to-Use NOTICE Template (Option A)

```markdown
# NOTICE

This product is a modified version of NexBox (https://github.com/MuLiuSaMa/NexBox),
Copyright (C) MuLiu_SaMa and NexBox contributors, licensed under GPL-3.0.

Modifications Copyright (C) 2026 <Your Name / Org>.
A list of modifications is maintained in MODIFICATIONS.md.

This product includes software developed as part of the FluxDown project
(AGPL-3.0), used by the nx-dl-engine crate.

Pursuant to GPLv3 section 13 and AGPLv3 section 13, the combined work is
distributed as a whole under the GNU Affero General Public License v3.0.
The portions originating from NexBox remain licensed under GPL-3.0; the
nx-dl-engine portions and new modifications are licensed under AGPL-3.0.
See LICENSE (AGPL-3.0) and LICENSE-GPL-3.0 (upstream GPL-3.0 portions).

This product includes code ported from ViVe (https://github.com/thebookisclosed/ViVe),
Copyright (C) 2019-2025 @thebookisclosed, licensed under GPL-3.0.

This product includes LibreHardwareMonitorLib (MPL-2.0),
NVIDIA Profile Inspector (MIT, Copyright (C) 2025 Orbmu2k),
and PawnIO (GPL-2.0-or-later with device-driver linking exception),
redistributed unmodified. See THIRD-PARTY-NOTICES.md for details.

This program is distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.
```

---

## 10. Pre-Release Compliance Checklist

### 10.1 Licenses and Notices

- [ ] `LICENSE` (AGPL-3.0, covering the combined work) and `LICENSE-GPL-3.0` (GPL-3.0, covering upstream code) coexist
- [ ] `NOTICE` has been created, containing the upstream project, copyright holder, modification statement, and the overall distribution license explanation
- [ ] `THIRD-PARTY-NOTICES.md` has been created, covering all components in Section 5.4
- [ ] The license fields in `package.json` / `Cargo.toml` / the installer EULA are consistent
- [ ] The README has a prominent "modified version" (修改版) statement at the top
- [ ] The About page displays the license, the no-warranty notice, and the source URL
- [ ] Copyright headers of all retained upstream files have not been deleted

### 10.2 Code and Assets

- [ ] No hard-coded credentials (globally search for `client_secret`, `Bearer `, long hex strings)
- [ ] No residual upstream service endpoints (announcements / community / updates / statistics / sponsorship)
- [ ] Brand assets replaced (name, logo, icons, screenshots, domains)
- [ ] `identifier` changed to your own reverse domain name
- [ ] The update chain has signature verification
- [ ] CSP and capabilities have been narrowed
- [ ] `src-tauri/resources/qishui-auth/` has been removed entirely (it contains unauthorized platform-proprietary assets)

### 10.3 Third-Party Binaries

- [ ] NVAPI distribution has been authorized by NVIDIA, or the related features have been removed
- [ ] FxSound VAD distribution has been authorized, or changed so that users install it themselves
- [ ] Notices for PawnIO, nvidiaProfileInspector and LHM are complete
- [ ] The unlabeled DLLs inside `monitor/` have been verified one by one
- [ ] The licenses of each tool under `icc-tools/` have been verified

### 10.4 Release Artifacts

- [ ] The source tarball matches the binary tag
- [ ] `MODIFICATIONS.md` corresponds to the version
- [ ] Reproducible-build documentation (toolchain versions, commands, environment variables)
- [ ] Both the installer and the MSIX contain `LICENSE` and `NOTICE`
- [ ] If a network service is included, the server source is open-sourced in parallel

---

## Appendix A: Key File Index

| File | Purpose |
| --- | --- |
| `LICENSE` | Full AGPL-3.0 text covering the combined work |
| `LICENSE-GPL-3.0` | Full GPLv3 text covering the upstream portions (no project copyright holder; the NOTICE supplies attribution) |
| `package.json` | Frontend dependencies and scripts, `license: AGPL-3.0-only` |
| `src-tauri/Cargo.toml` | Rust dependencies, workspace, license declaration |
| `src-tauri/nx-dl-engine/Cargo.toml` | **AGPL-3.0 origin declaration** |
| `src-tauri/src/lib.rs` | Module declarations, command registration, window construction, WebView2 arguments |
| `src-tauri/src/main.rs` | Entry point, elevation logic, logging and AUMID |
| `src-tauri/src/feature_flags.rs` | ViVe port (GPL-3.0 attribution) |
| `src-tauri/src/community_tools.rs` | Plugin mechanism + **hard-coded credentials** |
| `src-tauri/tauri.conf.json` | Windows, CSP, bundled resource manifest |
| `src-tauri/capabilities/default.json` | Permission declarations |
| `src/App.tsx` | 56 routes |
| `src/lib/update-checker.ts` | Update checking + **hard-coded PAT** |
| `src/config/system-optimizer.ts` | 120 system optimization configurations |
| `tsconfig.json` | `strict: false` |
| `scripts/build.mjs` | Parallel build script |
| `.github/workflows/ci.yml` | Basic CI |
| `.github/workflows/build-and-sign.yml` | Signed releases (SignPath secrets) |
| `monitor/NexBoxMonitor.csproj` | .NET 4.8 + LHM 0.9.6 |
| `installer/src/locales/LICENSE_EULA_zh.md` | EULA, includes the third-party component table (must be rewritten) |
| `ARCHITECTURE.md` | Architecture and extension guide |
| `CONTRIBUTING.md` | Contribution conventions and GPL-3.0 contribution licensing |

## Appendix B: Common Commands

```bash
# Dependencies and development
npm ci
npm run tauri:dev

# Build
npm run build
npm run tauri:build
npm run tauri:build:store
npm run msix

# Quality
npm run lint
npm run format
cargo check --manifest-path src-tauri/Cargo.toml
cargo test --workspace --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings   # recommended for CI
```

## Appendix C: Items Pending Manual Confirmation

| # | Item | Who needs to confirm |
| --- | --- | --- |
| 1 | Whether AGPL-3.0 release is accepted (determines all subsequent work) | Project owner |
| 2 | Whether NVAPI redistribution has been authorized by NVIDIA | Upstream author / legal counsel |
| 3 | FxSound VAD redistribution authorization | Upstream author / FxSound |
| 4 | Licenses of `DiskInfoToolkit.dll`, `RAMSPDToolkit-NDD.dll`, `icc-tools/*` | Upstream author |
| 5 | Full contributor list and willingness to relicense (if pursuing Option B) | `git shortlog -sne` + individual outreach |
| 6 | Whether game memory reading features are retained (ToS risk) | Product decision |
| 7 | Long-term availability and legal stance of music platform interfaces | Product decision |

## Appendix D: Complete Dependency Inventory

### D.1 npm Runtime Dependencies (25)

```
@chakra-ui/react@^2.10.9 @dnd-kit/core@^6.3.1 @dnd-kit/sortable@^10.0.0
@dnd-kit/utilities@^3.2.2 @emotion/react@^11.14.0 @emotion/styled@^11.14.1
@tauri-apps/api@^2.12.0 @tauri-apps/plugin-clipboard-manager@^2.3.2
@tauri-apps/plugin-dialog@^2.7.1 @tauri-apps/plugin-opener@^2
@tauri-apps/plugin-shell@^2.3.5 @tauri-apps/plugin-store@^2.4.3
framer-motion@^14.10.1 i18next@^26.0.5 i18next-browser-languagedetector@^8.2.1
lucide-react@^1.70.0 lunar-javascript@^1.7.7 qrcode.react@^4.2.0
react@^19.0.0 react-dom@^19.0.0 react-i18next@^17.0.4 react-icons@^5.6.0
react-router-dom@^7.1.5 three@^0.185.1 zustand@^5.0.2
```

### D.2 npm Development Dependencies (17)

```
@emotion/babel-plugin@^11.13.5 @eslint/eslintrc@^3.3.0 @eslint/js@^9.39.5
@tauri-apps/cli@^2.12.0 @types/node@^22.13.10 @types/react@^19.0.10
@types/react-dom@^19.0.4 @vitejs/plugin-react@^5.2.0 eslint@^9.39.4
eslint-plugin-react-hooks@^5.2.0 globals@^15.15.0 husky@^9.1.7
prettier@^3.5.3 sharp@^0.35.4 typescript@^5.8.2 typescript-eslint@^8.72.2
vite@^6.0.11
```

### D.3 Rust Dependencies (66 general + 4 Windows-specific)

| Group | Dependencies |
| --- | --- |
| Desktop framework | `tauri@2.12`, `tauri-plugin-log`, `-shell`, `-fs`, `-store`, `-http`, `-os`, `-single-instance`, `-global-shortcut`, `-dialog`, `-opener`, `-clipboard-manager` (all @2), `webview2-com@0.39`, `windows-core@0.62` |
| Async and networking | `tokio@1`, `tokio-stream@0.1`, `tokio-util@0.7`, `tokio-tungstenite@0.24`, `futures-util@0.3`, `async-stream@0.3`, `reqwest@0.11`, `axum@0.7`, `tower@0.4`, `tower-http@0.5`, `url@2`, `urlencoding@2.1`, `spin_sleep@1.3` |
| Serialization and basics | `serde@1`, `serde_json@1`, `thiserror@2`, `log@0.4`, `env_logger@0.11`, `regex@1`, `uuid@1`, `rand@0.8`, `chrono@0.4`, `dirs@5`, `base64@0.22`, `bytes@1`, `dashmap@6`, `parking_lot@0.12`, `filetime@0.2` |
| Files and scanning | `walkdir@2`, `jwalk@0.8`, `glob@0.3`, `zip@2`, `flate2@1` |
| Hardware and system | `wmi@0.14`, `nvml-wrapper@0.10`, `sysinfo@0.30`, `btleplug@0.12`, `libloading@0.8`, `rfd@0.15` |
| Media | `lofty@0.21`, `image@0.25`, `jpeg-encoder@0.6` |
| Music interface cryptography | `md-5@0.10`, `aes@0.8`, `cipher@0.4`, `cbc@0.1`, `num-bigint@0.4`, `num-traits@0.2`, `hex@0.4`, `sha1@0.10`, `encoding_rs@0.8` |
| Workspace | `nx-dl-engine` (path, AGPL-3.0) |
| Windows-specific | `windows-sys@0.59` (28 features), `windows@0.58` (40+ features), `winapi@0.3`, `winreg@0.52` |

### D.4 Engine Crate Dependencies

`nx-dl-engine` (`src-tauri/nx-dl-engine/Cargo.toml`): `reqwest@0.12` (stream/cookies/socks), `tokio@1`, `tokio-util@0.7`, `futures-util@0.3`, `async-compression@0.4` (gzip/brotli/deflate/zstd), `bytes@1`, `serde@1`, `serde_json@1`, `thiserror@2`, `base64@0.22`, `encoding_rs@0.8`, `urlencoding@2.1`, `url@2`, `log@0.4`.

---

## Appendix E: Execution Record of This Round (2026-12-01)

This appendix records the actual changes made after the conclusions of this report were adopted; the detailed item-by-item list is in `MODIFICATIONS.md` at the repository root.

### E.1 Completed

| Category | Content |
| --- | --- |
| License files | `LICENSE` (full AGPL-3.0 text covering the combined work) + `LICENSE-GPL-3.0` (upstream GPL-3.0 text), `NOTICE`, `THIRD-PARTY-NOTICES.md`, `MODIFICATIONS.md`; `package.json` / `src-tauri/Cargo.toml` use `AGPL-3.0-only` |
| Brand identity | `NexBox` → `FatFish`, `新境盒` → `小肥鱼`; crate `fatfish` / lib `fatfish_lib`; identifier `com.fatfish.app`; monitoring subprocess `FatFishMonitor.exe`; uninstaller crate `uninstfatfish` |
| Icon assets | Generated a full set of `src-tauri/icons` from the new logo (including ico / icns / Store Square series); synchronized the installer and uninstaller; replaced the site logo, favicon and README banner |
| Security cleanup | Removed the hard-coded GitCode `client_secret` and two PATs; blanked the update-checker PAT and attach the request header only when needed |
| Endpoint configuration | Announcements, ads, acknowledgements, sponsorship, contributors, peripheral drivers, QQ group, ICC tool downloads, community tools, update checking, feedback/docs/mood page/tool entries/data services — all converted to build-time environment variables, disabled by default when empty |
| Build fix | Added `@types/three` (upstream `three@0.185` ships no built-in types, which makes `tsc` fail unconditionally) |
| Script fix | Replaced the hard-coded path `D:\NexBox` in `msix/*.ps1` with a value derived from the script location; synchronized the CI artifact paths to the new exe name |

### E.2 Verification Results

| Check | Command | Result |
| --- | --- | --- |
| ESLint | `npm run lint` | 0 error / 0 warning |
| Type checking | `tsc -p tsconfig.json --noEmit` | Passed |
| Frontend build | `npm run build` | Passed (tsc + vite) |
| Rust compilation | `cargo check --manifest-path src-tauri/Cargo.toml` | Passed |
| Uninstaller compilation | `cargo check --manifest-path uninstaller/src-tauri/Cargo.toml` | Passed |
| Unit tests | `cargo test --workspace --manifest-path src-tauri/Cargo.toml` | 279 passed / 0 failed / 3 ignored |

### E.3 Not Completed (Must Be Handled Before Release)

1. `src-tauri/resources/qishui-auth/` unauthorized platform-proprietary assets and signing bridge (deferred this round as requested).
2. FxSound VAD redistribution authorization; verification of licenses for the unlabeled DLLs in `monitor/` and for `icc-tools/`; verification of NVAPI distribution terms.
3. Update-chain signature verification and replacement of the CI signing secrets (the upstream SignPath secrets are unavailable).
4. The partner logos on the acknowledgements page still point to the upstream Gitee; README screenshots still show the upstream UI.
5. Residual upstream author avatar assets (`public/logo/MR.webp`, `MuLiuSaMa.webp`).
