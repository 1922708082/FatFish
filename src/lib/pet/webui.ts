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

/** 控制台桥端口；前端用它直连桌宠的 WebSocket。 */
export function getPetBridgePort(): Promise<number | null> {
  return invoke<number | null>("pet_bridge_port");
}

export interface PetLamp {
  label?: string;
  state?: string;
  hint?: string;
}

export interface PetWorldProvider {
  id: string;
  kind?: string;
  label?: string;
  availability?: string;
  lamps?: PetLamp[];
  badges?: { label?: string; value?: string; tone?: string }[];
  configGroups?: string[];
  panels?: { id: string; title?: string; description?: string }[];
  prompts?: { key: string; title?: string; description?: string }[];
}

export interface PetManifest {
  protocolVersion?: number;
  providers?: PetWorldProvider[];
}

export async function getPetManifest(): Promise<PetWorldProvider[]> {
  const data = await petWebuiRequest<PetManifest>("GET", "/api/webui/manifest");
  return data.providers ?? [];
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

/** 调用桌宠世界自己的 HTTP 服务（装扮页用）。 */
export function petWorldRequest<T>(origin: string, method: string, path: string, body?: unknown): Promise<T> {
  return invoke<T>("pet_world_request", { origin, method, path, body: body ?? null });
}

export type PetLocalized = string | Record<string, string>;

export interface PetFigureOption {
  id: string;
  name?: PetLocalized;
}

export interface PetFigureAxis {
  id: string;
  name?: PetLocalized;
  options: PetFigureOption[];
}

export interface PetFigure {
  id: string;
  base?: string;
  name?: PetLocalized;
}

export interface PetSkin {
  figure: string;
  scheme: string;
  palette: string;
  head: string;
  side: string;
  glasses: string;
  neck: string;
  colors?: Record<string, { main: string; acc: string }>;
}

export interface PetWorldState {
  skin: PetSkin;
}

export function getPetFigures(origin: string): Promise<PetFigure[]> {
  return petWorldRequest<PetFigure[]>(origin, "GET", "/api/figures");
}

export async function getPetFigureAxes(origin: string, base: string): Promise<PetFigureAxis[]> {
  const data = await petWorldRequest<{ axes?: PetFigureAxis[] }>(origin, "GET", `${base}figure.json`);
  return data.axes ?? [];
}

export async function getPetWorldState(origin: string): Promise<PetWorldState> {
  return petWorldRequest<PetWorldState>(origin, "GET", "/api/state");
}

export function setPetSkin(origin: string, skin: PetSkin): Promise<unknown> {
  return petWorldRequest(origin, "POST", "/api/skin", { skin });
}

export interface PetLook {
  id: string;
  name: string;
  skin: PetSkin;
}

export function getPetLooks(origin: string): Promise<PetLook[]> {
  return petWorldRequest<PetLook[]>(origin, "GET", "/api/looks");
}

export function savePetLooks(origin: string, looks: PetLook[]): Promise<unknown> {
  return petWorldRequest(origin, "POST", "/api/looks", { looks });
}

/** 名字统一取中文，缺省退回英文或 id。 */
export function localized(value: PetLocalized | undefined, fallback: string): string {
  if (!value) return fallback;
  if (typeof value === "string") return value;
  return value.zh ?? value["zh-Hant"] ?? value.en ?? fallback;
}
