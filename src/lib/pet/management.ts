import { invoke } from "@tauri-apps/api/core";

/** 桌宠管理管道握手与 app.status 的返回结构（Phase 1）。 */
export interface PetManagementStatus {
  protocolVersion: number;
  appVersion: string;
  edition: string;
  capabilities: string[];
  status: Record<string, unknown>;
}

/** 连接桌宠运行时并读取 app.status。 */
export function probePetManagement(pipeName: string, token: string): Promise<PetManagementStatus> {
  return invoke<PetManagementStatus>("pet_management_probe", { pipeName, token });
}

/** 调用一个管理方法；Phase 1 仅用于调试与后续阶段扩展。 */
export function callPetManagement<T = unknown>(
  pipeName: string,
  token: string,
  method: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  return invoke<T>("pet_management_call", { pipeName, token, method, params });
}
