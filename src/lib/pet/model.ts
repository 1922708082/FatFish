import { callPetManagement } from "./management";

export interface PetModelSource {
  id: string;
  label: string;
  fileName: string;
  url: string;
  page: string;
  sha256: string;
  knownSizeBytes: number;
}

export interface PetModelSelection {
  source: string;
  fileName: string | null;
  sha256: string | null;
}

export interface PetModelPartial {
  sourceId: string;
  received: number;
  total: number;
  percent: number;
}

export interface PetModelStatus {
  state: string;
  selection: PetModelSelection | null;
  available: boolean;
  sources: PetModelSource[];
  partial: PetModelPartial | null;
  error: string | null;
  jobId: string | null;
}

export function getPetModelStatus(pipeName: string, token: string): Promise<PetModelStatus> {
  return callPetManagement<PetModelStatus>(pipeName, token, "model.status");
}

export function getPetModelSources(pipeName: string, token: string): Promise<PetModelSource[]> {
  return callPetManagement<PetModelSource[]>(pipeName, token, "model.sources");
}

export function startPetModelInstall(
  pipeName: string,
  token: string,
  sourceId: string
): Promise<{ ok: boolean; jobId: string }> {
  return callPetManagement(pipeName, token, "model.install.start", { sourceId });
}

export function cancelPetModelInstall(
  pipeName: string,
  token: string,
  discardPartial = false
): Promise<{ ok: boolean; cancelled: boolean }> {
  return callPetManagement(pipeName, token, "model.install.cancel", { discardPartial });
}

export function importPetModel(
  pipeName: string,
  token: string,
  path: string,
  allowUnverified = false
): Promise<{ ok: boolean; requiresConfirmation: boolean; hash: string | null }> {
  return callPetManagement(pipeName, token, "model.install.import", {
    path,
    allowUnverified,
  });
}

export function setPetModelNone(pipeName: string, token: string): Promise<{ ok: boolean }> {
  return callPetManagement(pipeName, token, "model.install.none");
}
