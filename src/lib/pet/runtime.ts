import { invoke } from "@tauri-apps/api/core";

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

export function startPetRuntime(runtimePath?: string): Promise<PetRuntimeStatus> {
  return invoke<PetRuntimeStatus>("pet_runtime_start", {
    runtimePath: runtimePath && runtimePath.trim() ? runtimePath.trim() : null,
  });
}

export function stopPetRuntime(): Promise<void> {
  return invoke<void>("pet_runtime_stop");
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

export function getPetRuntimeInstallState(): Promise<PetRuntimeInstallState> {
  return invoke<PetRuntimeInstallState>("pet_runtime_install_state");
}

export function downloadPetRuntime(): Promise<void> {
  return invoke<void>("pet_runtime_download");
}

export function cancelPetRuntimeDownload(): Promise<void> {
  return invoke<void>("pet_runtime_download_cancel");
}

export function importPetRuntimeZip(path: string): Promise<void> {
  return invoke<void>("pet_runtime_import_zip", { path });
}
