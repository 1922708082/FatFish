import { invoke } from "@tauri-apps/api/core";

export interface RemoteControlInfo {
  installed: boolean;
  running: boolean;
  id: string | null;
  password: string | null;
  server: string;
  key: string;
  qrPayload: string | null;
  error: string | null;
}

export function getRemoteControlInfo(): Promise<RemoteControlInfo> {
  return invoke<RemoteControlInfo>("rustdesk_remote_info");
}

export function enableRemoteControl(): Promise<RemoteControlInfo> {
  return invoke<RemoteControlInfo>("rustdesk_remote_enable");
}

export function resetRemoteControlPassword(): Promise<RemoteControlInfo> {
  return invoke<RemoteControlInfo>("rustdesk_remote_reset_password");
}
