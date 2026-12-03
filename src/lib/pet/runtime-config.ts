export interface PetRuntimeConfig {
  pipeName: string;
  token: string;
}

const STORAGE_KEY = "fatfish_pet_runtime";
const HIDDEN_KEY = "fatfish_pet_hidden";

/**
 * 桌宠是否处于关闭/隐藏状态。
 * 默认 true：首次使用不自动启动运行时，避免常驻内存；用户主动「显示桌宠」后才持久化为 false。
 */
export function loadPetHiddenPreference(): boolean {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

export function savePetHiddenPreference(hidden: boolean): void {
  try {
    localStorage.setItem(HIDDEN_KEY, String(hidden));
  } catch {
    /* localStorage 不可用时仅本次会话生效 */
  }
}

export function loadPetRuntimeConfig(): PetRuntimeConfig | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PetRuntimeConfig>;
    if (!parsed.pipeName || !parsed.token) return null;
    return { pipeName: parsed.pipeName, token: parsed.token };
  } catch {
    return null;
  }
}

export function savePetRuntimeConfig(config: PetRuntimeConfig | null): void {
  try {
    if (!config || !config.pipeName || !config.token) {
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* localStorage 不可用时仅本次会话生效 */
  }
}
