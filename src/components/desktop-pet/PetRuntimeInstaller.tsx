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
import { open } from "@tauri-apps/plugin-dialog";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { useThemeColor } from "@/contexts/theme-color-context";
import {
  cancelPetRuntimeDownload,
  downloadPetRuntime,
  getPetRuntimeInstallState,
  getPetRuntimeTaskState,
  importPetRuntimeZip,
  subscribePetRuntimeTask,
  uninstallPetRuntime,
  type PetRuntimeInstallState,
} from "@/lib/pet/runtime";

/** 桌宠运行时安装卡片：运行时不随安装包分发，首次使用时按需下载或手动导入。 */
export function PetRuntimeInstaller({ onInstalled }: { onInstalled?: () => void }) {
  const { t } = useTranslation();
  const { getActiveColor, getContrastTextColor } = useThemeColor();
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const [state, setState] = useState<PetRuntimeInstallState | null>(null);
  // 任务状态在模块级维护，切换页面再回来仍能看到下载/解压进度
  const { busy, progress, error, finishedAt } = useSyncExternalStore(
    subscribePetRuntimeTask,
    getPetRuntimeTaskState
  );
  // null = 还没记录挂载时的基线；用它忽略挂载前遗留的完成事件，
  // 否则用户关掉桌宠后每次进「高级」都会被当成刚安装完而重新拉起
  const handledFinishedAt = useRef<number | null>(null);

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

  // 安装完成后刷新一次；即使完成时不在本页，返回后也会补刷。
  // 挂载时先把当前 finishedAt 记为基线，只响应该页停留期间新完成的安装。
  useEffect(() => {
    if (handledFinishedAt.current === null) {
      handledFinishedAt.current = finishedAt;
      return;
    }
    if (!finishedAt || handledFinishedAt.current === finishedAt) return;
    handledFinishedAt.current = finishedAt;
    void refresh();
    onInstalled?.();
  }, [finishedAt, refresh, onInstalled]);

  const handleDownload = () => {
    void downloadPetRuntime();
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
    await importPetRuntimeZip(picked);
  };

  const handleUninstall = async () => {
    if (!window.confirm(t("desktopPet.runtime.uninstallConfirm"))) return;
    await uninstallPetRuntime();
    await refresh();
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

        {busy && progress && (
          <Box>
            <Progress
              value={progress.stage === "downloading" ? progress.percent : 100}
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
          {installed && state?.source === "local" && (
            <Button
              size="xs"
              variant="ghost"
              colorScheme="red"
              onClick={() => void handleUninstall()}
              isDisabled={busy}
            >
              {t("desktopPet.runtime.uninstall")}
            </Button>
          )}
        </HStack>
      </VStack>
    </Box>
  );
}
