import { store } from "@/lib/store";

/** 播放器沉浸：音乐页进入全屏时隐藏任务栏、标题栏与窗口按钮，并隐藏灵动岛 */
export const PLAYER_IMMERSIVE_KEY = "nexbox_music_player_immersive";
/** 设置变化广播事件（音乐页设置里写入后，正在播放的音乐页立即生效） */
export const IMMERSIVE_SETTINGS_EVENT = "ff-immersive-settings-changed";

export interface ImmersiveSettings {
  player: boolean;
}

export const DEFAULT_IMMERSIVE_SETTINGS: ImmersiveSettings = { player: true };

export async function readImmersiveSettings(): Promise<ImmersiveSettings> {
  const player = await store.get<boolean>(PLAYER_IMMERSIVE_KEY);
  // 未设置过时默认开启
  return { player: player !== false };
}

export async function saveImmersiveSetting(key: string, value: boolean): Promise<void> {
  await store.set(key, value);
  await store.save();
  window.dispatchEvent(new CustomEvent(IMMERSIVE_SETTINGS_EVENT, { detail: { key, value } }));
}
