import { invoke } from "@tauri-apps/api/core";

/** 桌宠 Core 的 JSON Schema 配置字段。 */
export interface PetConfigField {
  type?: string;
  title?: string;
  description?: string;
  enum?: unknown[];
  enumNames?: string[];
  minimum?: number;
  maximum?: number;
  "x-suffix"?: string;
  "x-scale"?: number;
  "x-hot"?: boolean;
  "x-options"?: string;
}

export interface PetConfigGroupEntry {
  group: {
    id: string;
    owner: string;
    schema: {
      title?: string;
      description?: string;
      properties?: Record<string, PetConfigField>;
    };
  };
  values: Record<string, unknown>;
}

export interface PetConfigResponse {
  groups: PetConfigGroupEntry[];
}

/** 通过 Rust 代理调用桌宠 WebUI（WebView 直连会跨域）。 */
export function petWebuiRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  return invoke<T>("pet_webui_request", { method, path, body: body ?? null });
}

export function getPetConfig(): Promise<PetConfigResponse> {
  return petWebuiRequest<PetConfigResponse>("GET", "/api/config");
}

export function savePetConfig(group: string, values: Record<string, unknown>): Promise<unknown> {
  return petWebuiRequest("POST", "/api/config", { group, values });
}

export function getPetConfigOptions(name: string): Promise<unknown> {
  return petWebuiRequest("GET", `/api/config/options/${encodeURIComponent(name)}`);
}
