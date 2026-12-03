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
