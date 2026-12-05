import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface PetRuntimeStatus {
  running: boolean;
  pipeName: string;
  token: string;
  runtimePath: string;
  pid: number | null;
}

export function getPetRuntimeStatus(): Promise<PetRuntimeStatus> {
  return invoke<PetRuntimeStatus>("pet_runtime_status");
}

export function getPetRuntimeDefaultPath(): Promise<string> {
  return invoke<string>("pet_runtime_default_path");
}

/** 已安装运行时的版本（读本地 runtime.json，不走网络） */
export function getPetRuntimeInstalledVersion(): Promise<string | null> {
  return invoke<string | null>("pet_runtime_installed_version");
}

export function startPetRuntime(runtimePath?: string): Promise<PetRuntimeStatus> {
  return invoke<PetRuntimeStatus>("pet_runtime_start", {
    runtimePath: runtimePath && runtimePath.trim() ? runtimePath.trim() : null,
  });
}

export function stopPetRuntime(): Promise<void> {
  return invoke<void>("pet_runtime_stop");
}

/** 桌宠控制台地址；桌宠没起来或控制台未就绪时返回 null。 */
export function getPetConsoleUrl(): Promise<string | null> {
  return invoke<string | null>("pet_console_url");
}

export interface PetRuntimeInstallState {
  installed: boolean;
  /** local = 已下载到用户目录；bundled = 旧版安装包自带；missing = 未安装 */
  source: "local" | "bundled" | "missing";
  version: string | null;
  path: string;
  downloadUrl: string;
  archiveSize: number;
  /** 运行时清单里的最新版本 */
  latestVersion: string;
  /** 已安装但不是最新版本 → 可单独更新运行时 */
  updateAvailable: boolean;
}

export interface PetRuntimeProgress {
  /** downloading | verifying | extracting | done | error */
  stage: "downloading" | "verifying" | "extracting" | "done" | "error";
  downloaded: number;
  total: number;
  percent: number;
}

export interface PetRuntimeTaskState {
  busy: boolean;
  progress: PetRuntimeProgress | null;
  error: string | null;
  /** 最近一次安装完成的时间戳，界面切换回来后可据此刷新状态 */
  finishedAt: number;
}

const idleTask: PetRuntimeTaskState = {
  busy: false,
  progress: null,
  error: null,
  finishedAt: 0,
};

// 任务状态放在模块级：下载/解压过程中切换页面、组件卸载也不会丢失进度
let taskState: PetRuntimeTaskState = idleTask;
const taskListeners = new Set<() => void>();
let progressListenerReady = false;

function setTaskState(patch: Partial<PetRuntimeTaskState>) {
  taskState = { ...taskState, ...patch };
  taskListeners.forEach((listener) => listener());
}

export function getPetRuntimeTaskState(): PetRuntimeTaskState {
  return taskState;
}

export function subscribePetRuntimeTask(listener: () => void): () => void {
  ensureProgressListener();
  taskListeners.add(listener);
  return () => {
    taskListeners.delete(listener);
  };
}

function ensureProgressListener() {
  if (progressListenerReady) return;
  progressListenerReady = true;
  void listen<PetRuntimeProgress>("pet-runtime-progress", (event) => {
    const { payload } = event;
    if (payload.stage === "done") {
      setTaskState({ busy: false, progress: payload, error: null, finishedAt: Date.now() });
    } else if (payload.stage === "error") {
      setTaskState({ busy: false, progress: payload });
    } else {
      setTaskState({ busy: true, progress: payload });
    }
  });
}

/** 统一记录运行时任务的进行/失败状态，组件只负责展示 */
async function runRuntimeTask(
  progress: PetRuntimeProgress | null,
  action: () => Promise<void>
): Promise<void> {
  ensureProgressListener();
  setTaskState({ busy: true, progress, error: null });
  try {
    await action();
  } catch (err) {
    setTaskState({ busy: false, error: String(err) });
  }
}

export function getPetRuntimeInstallState(): Promise<PetRuntimeInstallState> {
  return invoke<PetRuntimeInstallState>("pet_runtime_install_state");
}

export function downloadPetRuntime(): Promise<void> {
  return runRuntimeTask(
    { stage: "downloading", downloaded: 0, total: 0, percent: 0 },
    () => invoke<void>("pet_runtime_download")
  );
}

export function cancelPetRuntimeDownload(): Promise<void> {
  return invoke<void>("pet_runtime_download_cancel");
}

export function importPetRuntimeZip(path: string): Promise<void> {
  return runRuntimeTask(
    { stage: "extracting", downloaded: 0, total: 0, percent: 0 },
    () => invoke<void>("pet_runtime_import_zip", { path })
  );
}

export function uninstallPetRuntime(): Promise<void> {
  return runRuntimeTask(null, () => invoke<void>("pet_runtime_uninstall"));
}
