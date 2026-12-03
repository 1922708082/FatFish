import { invoke } from "@tauri-apps/api/core";
import type { PetRuntimeStatus } from "./runtime";

/** 与运行时 data/preferences.json 的 PascalCase 字段保持一致。 */
export interface PetPreferences {
  ModelEnabled: boolean;
  GpuEnabled: boolean;
  PublicInfo: boolean;
  ForegroundEnabled: boolean;
  StopModelOnBattery: boolean;
  HideOnFullscreen: boolean;
  HideFromCapture: boolean;
  CheckUpdatesOnStartup: boolean;
  ChatLogShowAll: boolean;
  WeatherRegionCode: string;
  Scale: number;
  BubbleScale: number;
  SpeechMinMinutes: number;
  BubbleDurationIndex: number;
  AnimationIntervalSeconds: number;
  BreakfastHour: number;
  LunchHour: number;
  DinnerHour: number;
  AgentDailySpeech: boolean;
  AgentRespondToClick: boolean;
  AgentRespondToDrag: boolean;
}

export const DEFAULT_PET_PREFERENCES: PetPreferences = {
  ModelEnabled: true,
  GpuEnabled: true,
  PublicInfo: true,
  ForegroundEnabled: true,
  StopModelOnBattery: true,
  HideOnFullscreen: true,
  HideFromCapture: false,
  CheckUpdatesOnStartup: true,
  ChatLogShowAll: false,
  WeatherRegionCode: "340104",
  Scale: 1,
  BubbleScale: 1,
  SpeechMinMinutes: 10,
  BubbleDurationIndex: 3,
  AnimationIntervalSeconds: 40,
  BreakfastHour: 8,
  LunchHour: 12,
  DinnerHour: 18,
  AgentDailySpeech: false,
  AgentRespondToClick: false,
  AgentRespondToDrag: false,
};

export function mergePetPreferences(raw: Partial<PetPreferences>): PetPreferences {
  return { ...DEFAULT_PET_PREFERENCES, ...raw };
}

export async function getPetPreferences(runtimePath?: string): Promise<Partial<PetPreferences>> {
  return invoke<Partial<PetPreferences>>("pet_preferences_get", {
    runtimePath: runtimePath && runtimePath.trim() ? runtimePath.trim() : null,
  });
}

export async function getPetModelDir(runtimePath?: string): Promise<string> {
  return invoke<string>("pet_model_dir", {
    runtimePath: runtimePath && runtimePath.trim() ? runtimePath.trim() : null,
  });
}

export interface ApplyPetPreferencesResult {
  settings: Partial<PetPreferences>;
  runtime: PetRuntimeStatus | null;
}

export async function applyPetPreferences(
  patch: Partial<PetPreferences>,
  runtimePath?: string
): Promise<ApplyPetPreferencesResult> {
  return invoke<ApplyPetPreferencesResult>("pet_preferences_apply", {
    patch,
    runtimePath: runtimePath && runtimePath.trim() ? runtimePath.trim() : null,
  });
}
