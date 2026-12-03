import { callPetManagement } from "./management";

export interface PetAgentHarness {
  id: string;
  name: string;
  website: string;
  detected: boolean;
  requiresSetup: boolean;
}

export interface PetAgentChoice {
  name: string;
  value: string;
  group: string;
  description: string;
}

export interface PetAgentConfigOption {
  id: string;
  name: string;
  category: string;
  description: string;
  type: string;
  currentValue: string;
  choices: PetAgentChoice[];
  method: string;
}

export interface PetAgentConfiguration {
  revision: number;
  options: PetAgentConfigOption[];
}

export interface PetAgentStatus {
  enabled: boolean;
  harnessId: string;
  harnessName: string;
  connected: boolean;
  busy: boolean;
  changingWorkspace: boolean;
  status: string;
  detail: string;
  executablePath: string;
  version: string;
  currentModel: string;
  sessionId: string;
  nextWake: string | null;
  dailySpeech: boolean;
  puppetMode: boolean;
  respondToClick: boolean;
  respondToDrag: boolean;
  aiPausedOnBattery: boolean;
  workspace: string;
  configuration: PetAgentConfiguration;
}

export interface PetAgentPermission {
  requestId: string;
  kind: string;
  title: string;
  detail: string;
  options: Array<{ id: string; name: string }>;
}

export function getPetAgentStatus(pipeName: string, token: string): Promise<PetAgentStatus> {
  return callPetManagement(pipeName, token, "agent.status");
}

export function getPetAgentHarnesses(pipeName: string, token: string): Promise<PetAgentHarness[]> {
  return callPetManagement(pipeName, token, "agent.harnesses");
}

export function detectPetAgentHarnesses(pipeName: string, token: string): Promise<PetAgentHarness[]> {
  return callPetManagement(pipeName, token, "agent.detect");
}

export function setPetAgentEnabled(
  pipeName: string,
  token: string,
  enabled: boolean,
  acceptPrivacy: boolean
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.enable", { enabled, acceptPrivacy });
}

export function selectPetAgentHarness(
  pipeName: string,
  token: string,
  harnessId: string
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.selectHarness", { harnessId });
}

export function connectPetAgent(pipeName: string, token: string): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.connect");
}

export function reconnectPetAgent(pipeName: string, token: string): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.reconnect");
}

export function disconnectPetAgent(pipeName: string, token: string): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.disconnect");
}

export function newPetAgentConversation(pipeName: string, token: string): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.newConversation");
}

export function cancelPetAgent(pipeName: string, token: string): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.cancel");
}

export function setPetAgentPuppetMode(
  pipeName: string,
  token: string,
  enabled: boolean,
  confirm: boolean
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.puppetMode", { enabled, confirm });
}

export function getPetAgentConfiguration(
  pipeName: string,
  token: string
): Promise<PetAgentConfiguration> {
  return callPetManagement(pipeName, token, "agent.config.get");
}

export function setPetAgentConfiguration(
  pipeName: string,
  token: string,
  optionId: string,
  value: string
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.config.set", { optionId, value });
}

export function getPetAgentWorkspace(pipeName: string, token: string): Promise<{ path: string }> {
  return callPetManagement(pipeName, token, "agent.workspace.get");
}

export function createPetAgentWorkspace(
  pipeName: string,
  token: string,
  parentPath: string,
  name: string
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.workspace.create", { parentPath, name });
}

export function openPetAgentWorkspace(
  pipeName: string,
  token: string,
  path: string
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.workspace.open", { path });
}

export function clearPetAgentWorkspace(
  pipeName: string,
  token: string,
  path: string,
  confirm: boolean
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.workspace.clear", { path, confirm });
}

export function getPetAgentPersona(
  pipeName: string,
  token: string
): Promise<{ path: string; text: string }> {
  return callPetManagement(pipeName, token, "agent.persona.get");
}

export function setPetAgentPersona(
  pipeName: string,
  token: string,
  text: string
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.persona.set", { text });
}

export function getPendingPetAgentPermission(
  pipeName: string,
  token: string
): Promise<PetAgentPermission | null> {
  return callPetManagement<PetAgentPermission | null>(pipeName, token, "agent.permission.pending");
}

export function respondPetAgentPermission(
  pipeName: string,
  token: string,
  requestId: string,
  optionId: string | null
): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "agent.permission.respond", {
    requestId,
    optionId,
  });
}
