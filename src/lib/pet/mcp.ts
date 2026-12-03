import { invoke } from "@tauri-apps/api/core";

export interface PetMcpTool {
  name: string;
  description?: string;
}

export interface PetMcpProbe {
  connected: boolean;
  tools: PetMcpTool[];
}

export function probePetMcp(): Promise<PetMcpProbe> {
  return invoke<PetMcpProbe>("pet_mcp_probe");
}

export interface PetMcpSettings {
  settings?: Record<string, unknown>;
  state?: Record<string, unknown>;
}

export function getPetMcpSettings(): Promise<PetMcpSettings> {
  return invoke<PetMcpSettings>("pet_mcp_get_settings");
}

export function updatePetMcpSettings(
  settings: Record<string, unknown>
): Promise<PetMcpSettings> {
  return invoke<PetMcpSettings>("pet_mcp_update_settings", { settings });
}

export interface PetSpeechResult {
  generated?: boolean;
}

/** 让本地模型立即生成一句日常关心（需要 Agent 已启用以启动 MCP 服务）。 */
export function requestPetLocalSpeech(): Promise<PetSpeechResult> {
  return invoke<PetSpeechResult>("pet_mcp_request_speech");
}
