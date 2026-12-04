import { invoke } from "@tauri-apps/api/core";

/** 桌宠身体窗口状态（坐标与尺寸均为物理像素/逻辑缩放） */
export interface PetBodyStatus {
  running: boolean;
  x: number;
  y: number;
  scale: number;
}

export function openPetBody(): Promise<PetBodyStatus> {
  return invoke<PetBodyStatus>("pet_body_open");
}

export function closePetBody(): Promise<void> {
  return invoke<void>("pet_body_close");
}

export function getPetBodyStatus(): Promise<PetBodyStatus> {
  return invoke<PetBodyStatus>("pet_body_status");
}

/** 按物理像素平移（前端已乘 devicePixelRatio） */
export function movePetBody(dx: number, dy: number): Promise<PetBodyStatus> {
  return invoke<PetBodyStatus>("pet_body_move", { dx, dy });
}

export function scalePetBody(scale: number): Promise<PetBodyStatus> {
  return invoke<PetBodyStatus>("pet_body_set_scale", { scale });
}

/**
 * 皮肤状态：身体只负责演，状态由上层（行为状态机 / 语音）下发。
 * 当前视频皮肤按状态挑片段播放。
 */
export type PetSkinState =
  | "idle"
  | "walk"
  | "react"
  | "speak"
  | "listen"
  | "sleep"
  | "work";

/** 视频皮肤片段清单里的条目 */
export interface PetSkinClip {
  id: string;
  file: string;
  state: PetSkinState;
  weight?: number;
}

export interface PetSkinManifest {
  version: number;
  source?: string;
  clips: PetSkinClip[];
}
