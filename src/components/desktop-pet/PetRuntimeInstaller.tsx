import {
  Alert,
  AlertDescription,
  Badge,
  Box,
  Button,
  HStack,
  Progress,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useThemeColor } from "@/contexts/theme-color-context";
import {
  cancelPetRuntimeDownload,
  downloadPetRuntime,
  getPetRuntimeInstallState,
  importPetRuntimeZip,
  type PetRuntimeInstallState,
  type PetRuntimeProgress,
} from "@/lib/pet/runtime";

/** 桌宠运行时安装卡片：运行时不随安装包分发，首次使用时按需下载或手动导入。 */
export function PetRuntimeInstaller({ onInstalled }: { onInstalled?: () => void }) {
  const { t } = useTranslation();
  const { getActiveColor, getContrastTextColor } = useThemeColor();
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const [state, setState] = useState<PetRuntimeInstallState | null>(null);
  const [progress, setProgress] = useState<PetRuntimeProgress | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setState(await getPetRuntimeInstallState());
    } catch {
      setState(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen<PetRuntimeProgress>("pet-runtime-progress", (event) => {
      setProgress(event.payload);
      if (event.payload.stage === "done") {
        setBusy(false);
        setError(null);
        void refresh();
        onInstalled?.();
      } else if (event.payload.stage === "error") {
        setBusy(false);
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [onInstalled, refresh]);

  const handleDownload = async () => {
    setBusy(true);
    setError(null);
    setProgress({ stage: "downloading", downloaded: 0, total: 0, percent: 0 });
    try {
      await downloadPetRuntime();
      await refresh();
      onInstalled?.();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    await cancelPetRuntimeDownload().catch(() => undefined);
  };

  const handleImport = async () => {
    const picked = await open({
      multiple: false,
      filters: [{ name: "ZIP", extensions: ["zip"] }],
    });
    if (typeof picked !== "string") return;
    setBusy(true);
    setError(null);
    setProgress({ stage: "extracting", downloaded: 0, total: 0, percent: 0 });
    try {
      await importPetRuntimeZip(picked);
      await refresh();
      onInstalled?.();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const installed = state?.installed === true;
  const sizeText = state ? `${Math.round(state.archiveSize / 1024 / 1024)} MB` : "510 MB";

  const stageText = (() => {
    if (!progress) return "";
    switch (progress.stage) {
      case "downloading":
        return t("desktopPet.runtime.stageDownloading", {
          percent: progress.percent.toFixed(1),
        });
      case "verifying":
        return t("desktopPet.runtime.stageVerifying");
      case "extracting":
        return t("desktopPet.runtime.stageExtracting");
      case "done":
        return t("desktopPet.runtime.done");
      default:
        return "";
    }
  })();

  return (
    <Box>
      <VStack align="stretch" spacing={2}>
        <HStack justify="space-between" align="center">
          <HStack spacing={2}>
            <Text fontWeight="semibold" fontSize="sm">
              {t("desktopPet.runtime.title")}
            </Text>
            {installed ? (
              state?.updateAvailable ? (
                <Badge colorScheme="blue" variant="subtle" borderRadius="full" px={2}>
                  {t("desktopPet.runtime.updateAvailable", { version: state.latestVersion })}
                </Badge>
              ) : (
                <Badge colorScheme="green" variant="subtle" borderRadius="full" px={2}>
                  {t("desktopPet.runtime.installed")}
                </Badge>
              )
            ) : (
              <Badge colorScheme="orange" variant="subtle" borderRadius="full" px={2}>
                {t("desktopPet.runtime.notInstalled")}
              </Badge>
            )}
          </HStack>
          {installed && (
            <Text fontSize="xs" color={hintColor} noOfLines={1} maxW="40%">
              {t("desktopPet.runtime.version", { version: state?.version ?? "?" })}
            </Text>
          )}
        </HStack>

        {installed ? (
          <Text fontSize="xs" color={hintColor} noOfLines={1}>
            {state?.path}
          </Text>
        ) : (
          <Text fontSize="xs" color={hintColor}>
            {t("desktopPet.runtime.missingHint", { size: sizeText })}
          </Text>
        )}

        {busy && (
          <Box>
            <Progress
              value={progress?.stage === "downloading" ? progress.percent : 100}
              size="sm"
              borderRadius="full"
              colorScheme="blue"
            />
            <Text fontSize="xs" color={hintColor} mt={1}>
              {stageText}
            </Text>
          </Box>
        )}

        {error && (
          <Alert status="error" borderRadius="lg" py={2}>
            <AlertDescription fontSize="xs">
              {t("desktopPet.runtime.failed", { error })}
            </AlertDescription>
          </Alert>
        )}

        <HStack spacing={2}>
          {busy ? (
            <Button size="xs" variant="outline" onClick={() => void handleCancel()}>
              {t("desktopPet.runtime.cancel")}
            </Button>
          ) : (
            <Button
              size="xs"
              bg={getActiveColor()}
              color={getContrastTextColor()}
              onClick={() => void handleDownload()}
            >
              {installed
                ? state?.updateAvailable
                  ? t("desktopPet.runtime.update")
                  : t("desktopPet.runtime.redownload")
                : t("desktopPet.runtime.download")}
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={() => void handleImport()} isDisabled={busy}>
            {t("desktopPet.runtime.importZip")}
          </Button>
        </HStack>
      </VStack>
    </Box>
  );
}
