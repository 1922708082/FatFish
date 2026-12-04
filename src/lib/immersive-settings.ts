import { store } from "@/lib/store";

/** 全局沉浸：进入全屏时隐藏任务栏，使用真正的窗口全屏 */
export const GLOBAL_IMMERSIVE_KEY = "nexbox_global_immersive";
/** 播放器沉浸：音乐页全屏时隐藏标题栏元素与窗口按钮 */
export const PLAYER_IMMERSIVE_KEY = "nexbox_music_player_immersive";
/** 设置变化广播事件（设置页写入后，正在播放的音乐页立即生效） */
export const IMMERSIVE_SETTINGS_EVENT = "ff-immersive-settings-changed";

export interface ImmersiveSettings {
  global: boolean;
  player: boolean;
}

export const DEFAULT_IMMERSIVE_SETTINGS: ImmersiveSettings = { global: true, player: true };

export async function readImmersiveSettings(): Promise<ImmersiveSettings> {
  const [global, player] = await Promise.all([
    store.get<boolean>(GLOBAL_IMMERSIVE_KEY),
    store.get<boolean>(PLAYER_IMMERSIVE_KEY),
  ]);
  // 未设置过时默认开启
  return { global: global !== false, player: player !== false };
}

export async function saveImmersiveSetting(key: string, value: boolean): Promise<void> {
  await store.set(key, value);
  await store.save();
  window.dispatchEvent(new CustomEvent(IMMERSIVE_SETTINGS_EVENT, { detail: { key, value } }));
}
