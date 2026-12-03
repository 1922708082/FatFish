import {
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
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useThemeColor } from "@/contexts/theme-color-context";
import {
  cancelPetModelInstall,
  getPetModelStatus,
  importPetModel,
  startPetModelInstall,
  type PetModelStatus,
} from "@/lib/pet/model";
import { getPetRuntimeStatus, startPetRuntime } from "@/lib/pet/runtime";

/** 桌宠本地模型下载/导入：依赖桌宠运行时（走管理管道），运行时未启动时先提示。 */
export function PetModelInstaller() {
  const { t } = useTranslation();
  const { getActiveColor, getContrastTextColor } = useThemeColor();
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const [model, setModel] = useState<PetModelStatus | null>(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const runtime = await getPetRuntimeStatus();
      setRunning(runtime.running);
      if (!runtime.running) {
        setModel(null);
        return;
      }
      setModel(await getPetModelStatus(runtime.pipeName, runtime.token));
    } catch {
      setModel(null);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const withRuntime = async (task: (pipe: string, token: string) => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      let runtime = await getPetRuntimeStatus();
      if (!runtime.running) {
        runtime = await startPetRuntime();
      }
      if (!runtime.running) throw new Error(t("desktopPet.model.notConnectedHint"));
      await task(runtime.pipeName, runtime.token);
      await refresh();
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = () => {
    const sourceId = model?.sources?.[0]?.id;
    if (!sourceId) {
      setError(t("desktopPet.model.noSource"));
      return;
    }
    void withRuntime(async (pipe, token) => {
      await startPetModelInstall(pipe, token, sourceId);
    });
  };

  const handleCancel = () => {
    void withRuntime(async (pipe, token) => {
      await cancelPetModelInstall(pipe, token, false);
    });
  };

  const handleImport = async () => {
    const picked = await open({
      multiple: false,
      filters: [{ name: "Model", extensions: ["gguf", "bin", "zip"] }],
    });
    if (typeof picked !== "string") return;
    void withRuntime(async (pipe, token) => {
      await importPetModel(pipe, token, picked, false);
    });
  };

  const percent = model?.partial?.percent ?? 0;
  const stateText = model?.available
    ? t("desktopPet.card.modelReady")
    : model?.state === "downloading"
      ? t("desktopPet.runtime.stageDownloading", { percent: percent.toFixed(1) })
      : model?.state === "verifying"
        ? t("desktopPet.runtime.stageVerifying")
        : model?.state === "importing"
          ? t("desktopPet.runtime.stageExtracting")
          : t("desktopPet.card.modelNotInstalled");

  return (
    <Box borderTopWidth="1px" pt={4}>
      <VStack align="stretch" spacing={2}>
        <HStack justify="space-between" align="center">
          <HStack spacing={2}>
            <Text fontWeight="semibold" fontSize="sm">
              {t("desktopPet.model.localModel")}
            </Text>
            {model?.available ? (
              <Badge colorScheme="green" variant="subtle" borderRadius="full" px={2}>
                {t("desktopPet.model.available")}
              </Badge>
            ) : (
              <Badge colorScheme="gray" variant="subtle" borderRadius="full" px={2}>
                {t("desktopPet.model.notReady")}
              </Badge>
            )}
          </HStack>
          <Text fontSize="xs" color={hintColor}>
            {running ? stateText : t("desktopPet.model.notConnectedHint")}
          </Text>
        </HStack>

        {model?.state === "downloading" && (
          <Progress value={percent} size="sm" borderRadius="full" colorScheme="blue" />
        )}

        {error && (
          <Text fontSize="xs" color="red.400">
            {error}
          </Text>
        )}

        <HStack spacing={2}>
          <Button
            size="xs"
            bg={getActiveColor()}
            color={getContrastTextColor()}
            onClick={handleDownload}
            isDisabled={busy || model?.available}
          >
            {t("desktopPet.runtime.download")}
          </Button>
          {model?.state === "downloading" && (
            <Button size="xs" variant="outline" onClick={handleCancel} isDisabled={busy}>
              {t("desktopPet.runtime.cancel")}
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
