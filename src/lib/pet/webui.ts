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

/** 调用桌宠世界面板的方法（POST `{ args }`）。 */
export function invokePetPanel<T>(
  pageId: string,
  panelId: string,
  method: string,
  args: unknown[] = []
): Promise<T> {
  const route = `/api/webui/providers/${encodeURIComponent(pageId)}/panels/${encodeURIComponent(panelId)}/${encodeURIComponent(method)}`;
  return petWebuiRequest<T>("POST", route, { args });
}

export interface PetUsageTotals {
  calls?: number;
  promptTokens?: number;
  completionTokens?: number;
  cost?: number;
  cacheHitTokens?: number;
  cacheMissTokens?: number;
}

export interface PetUsageResponse {
  currency?: string;
  bucket?: string;
  successful?: PetUsageTotals;
  byModel?: Array<{ key: string; label?: string } & PetUsageTotals>;
  byWorld?: Array<{ key: string; label?: string } & PetUsageTotals>;
}

export function getPetUsage(days = 7): Promise<PetUsageResponse> {
  return petWebuiRequest<PetUsageResponse>("GET", `/api/usage?days=${days}`);
}

export interface PetPromptDoc {
  key: string;
  title: string;
  scope?: string;
  description?: string;
  content: string;
  revision?: string;
}

export async function getPetPrompts(): Promise<PetPromptDoc[]> {
  const data = await petWebuiRequest<{ prompts?: PetPromptDoc[] }>("GET", "/api/prompts");
  return data.prompts ?? [];
}

export function savePetPrompt(key: string, content: string, baseRevision?: string): Promise<unknown> {
  return petWebuiRequest("POST", "/api/prompts", { key, content, baseRevision });
}

export function resetPetPrompt(key: string): Promise<unknown> {
  return petWebuiRequest("POST", "/api/prompts/reset", { key });
}
