import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  AlertIcon,
  Badge,
  Box,
  Button,
  Code,
  Divider,
  Flex,
  FormControl,
  FormLabel,
  HStack,
  Icon,
  IconButton,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Progress,
  Radio,
  RadioGroup,
  Stack,
  Tab,
  TabList,
  TabPanel,
  TabPanels,
  Tabs,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { FolderOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath } from "@tauri-apps/plugin-opener";
import { useDynamicIsland } from "@/components/ui/dynamic-island";
import { DesktopPetAgentTab } from "@/components/desktop-pet/DesktopPetAgentTab";
import { DesktopPetBasicTab } from "@/components/desktop-pet/DesktopPetBasicTab";
import { hexToRgba } from "@/lib/color-utils";
import { probePetManagement, callPetManagement } from "@/lib/pet/management";
import {
  cancelPetModelInstall,
  getPetModelStatus,
  importPetModel,
  selectPetModelFile,
  setPetModelNone,
  startPetModelInstall,
  type PetModelStatus,
} from "@/lib/pet/model";
import { applyPetPreferences, getPetModelDir, getPetPreferences } from "@/lib/pet/preferences";
import {
  loadPetHiddenPreference,
  loadPetRuntimeConfig,
  savePetHiddenPreference,
  savePetRuntimeConfig,
  type PetRuntimeConfig,
} from "@/lib/pet/runtime-config";
import { useThemeColor } from "@/contexts/theme-color-context";
import {
  getPetRuntimeDefaultPath,
  getPetRuntimeInstalledVersion,
  getPetRuntimeStatus,
  startPetRuntime,
  stopPetRuntime,
  type PetRuntimeStatus,
} from "@/lib/pet/runtime";

interface DesktopPetSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const STATE_KEYS: Record<string, string> = {
  idle: "desktopPet.state.idle",
  downloading: "desktopPet.state.downloading",
  verifying: "desktopPet.state.verifying",
  importing: "desktopPet.state.importing",
  ready: "desktopPet.state.ready",
  failed: "desktopPet.state.failed",
};

const STATE_COLORS: Record<string, string> = {
  idle: "gray",
  downloading: "blue",
  verifying: "orange",
  importing: "orange",
  ready: "green",
  failed: "red",
};

function formatBytes(bytes: number, unknownLabel: string): string {
  if (!bytes || bytes <= 0) return unknownLabel;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function DesktopPetSettingsModal({ isOpen, onClose }: DesktopPetSettingsModalProps) {
  const { t } = useTranslation();
  const island = useDynamicIsland("settings");
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmText?: string;
    onConfirm: () => void;
    onCancel: () => void;
  } | null>(null);
  const askConfirm = (options: { title: string; message: string; confirmText?: string }) =>
    new Promise<boolean>((resolve) => {
      setConfirmState({
        ...options,
        onConfirm: () => {
          setConfirmState(null);
          resolve(true);
        },
        onCancel: () => {
          setConfirmState(null);
          resolve(false);
        },
      });
    });
  const modalBg = useColorModeValue("white", "#1a1a1a");
  const modalBorderColor = useColorModeValue("gray.200", "#333333");
  const hintColor = useColorModeValue("gray.500", "whiteAlpha.700");
  const { getActiveColor, getHoverColor, getContrastTextColor, config: themeConfig } = useThemeColor();
  const accentButtonProps = {
    bg: getActiveColor(),
    color: getContrastTextColor(),
    _hover: { bg: getHoverColor() },
  };
  const [config, setConfig] = useState<PetRuntimeConfig | null>(loadPetRuntimeConfig());
  const [pipeName, setPipeName] = useState(config?.pipeName ?? "");
  const [token, setToken] = useState(config?.token ?? "");
  const [connected, setConnected] = useState(false);
  const [appVersion, setAppVersion] = useState("");
  const [petHidden, setPetHidden] = useState(false);
  const [model, setModel] = useState<PetModelStatus | null>(null);
  const [sourceId, setSourceId] = useState("huggingface");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [runtimePath, setRuntimePath] = useState("");
  const [runtimeRunning, setRuntimeRunning] = useState(false);
  const [runtimeMessage, setRuntimeMessage] = useState("");
  const [modelEnabled, setModelEnabled] = useState(true);

  const refreshModel = useCallback(
    async (runtime: PetRuntimeConfig) => {
      const status = await getPetModelStatus(runtime.pipeName, runtime.token);
      setModel(status);
      return status;
    },
    []
  );

  const connect = useCallback(
    async (runtime: PetRuntimeConfig) => {
      setError("");
      try {
        const hello = await probePetManagement(runtime.pipeName, runtime.token);
        setConnected(true);
        // 与桌宠卡片一致：本地安装记录的版本优先，运行时自报版本仅作兜底
        const installedVersion = await getPetRuntimeInstalledVersion().catch(() => null);
        setAppVersion(installedVersion || hello.appVersion);
        setPetHidden(hello.status?.hidden === true);
        setConfig(runtime);
        const status = await refreshModel(runtime);
        // 单选默认落在当前生效的模型源上
        if (status.selection?.source) setSourceId(status.selection.source);
        return true;
      } catch (cause) {
        setConnected(false);
        setModel(null);
        setError(String(cause));
        return false;
      }
    },
    [refreshModel]
  );

  const applyRuntime = useCallback(
    async (status: PetRuntimeStatus) => {
      setRuntimeRunning(status.running);
      setRuntimePath(status.runtimePath);
      if (!status.running) return;
      const runtime = { pipeName: status.pipeName, token: status.token };
      setConfig(runtime);
      setPipeName(runtime.pipeName);
      setToken(runtime.token);
      await connect(runtime);
    },
    [connect]
  );

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const prepare = async () => {
      setError("");
      setRuntimeMessage("");

      try {
        const defaultPath = await getPetRuntimeDefaultPath();
        const customPath = localStorage.getItem("fatfish_pet_runtime_path");
        if (!cancelled) setRuntimePath(customPath || defaultPath);
      } catch {
        /* 路径查询失败时保留手动输入 */
      }

      const saved = loadPetRuntimeConfig();
      if (saved) {
        setPipeName(saved.pipeName);
        setToken(saved.token);
      }

      const hiddenPref = loadPetHiddenPreference();
      if (!cancelled) setPetHidden(hiddenPref);

      try {
        const status = await getPetRuntimeStatus();
        if (status.running) {
          if (!cancelled) await applyRuntime(status);
          return;
        }
        if (!cancelled) setRuntimeRunning(false);

        // 默认隐藏：打开设置不自动拉起运行时，只有用户点「显示桌宠」才启动
        if (hiddenPref) {
          if (!cancelled) {
            setConnected(false);
            setModel(null);
            setConfig(null);
          }
          return;
        }

        try {
          const started = await startPetRuntime();
          if (!cancelled) await applyRuntime(started);
          return;
        } catch (cause) {
          if (!cancelled) setRuntimeMessage(String(cause));
        }
      } catch {
        /* 运行时状态查询失败，走手动配置 */
      }

      if (cancelled) return;
      if (saved) {
        setConfig(saved);
        await connect(saved);
      } else {
        setConnected(false);
        setModel(null);
      }
    };

    void prepare();
    return () => {
      cancelled = true;
    };
  }, [isOpen, connect, applyRuntime]);

  // 模型页也需要一个明确的启用开关：settings.json 里的 ModelEnabled 决定运行时是否加载本地模型
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void (async () => {
      try {
        const prefs = await getPetPreferences(runtimePath);
        if (!cancelled) setModelEnabled(prefs.ModelEnabled !== false);
      } catch {
        /* 读取失败保留当前值 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, runtimePath]);

  useEffect(() => {
    if (!isOpen || !connected || !config) return;
    let cancelled = false;

    const tick = async () => {
      try {
        const status = await refreshModel(config);
        if (!cancelled) setModel(status);
      } catch {
        /* 单次轮询失败忽略，下次继续 */
      }
    };

    void tick();
    const timer = window.setInterval(
      tick,
      model?.state === "downloading" || model?.state === "verifying" ? 1000 : 3000
    );

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isOpen, connected, config, model?.state, refreshModel]);

  const handleConnect = async () => {
    const runtime = { pipeName: pipeName.trim(), token: token.trim() };
    if (!runtime.pipeName || !runtime.token) {
      setError(t("desktopPet.connection.missingCredentials"));
      return;
    }
    savePetRuntimeConfig(runtime);
    setBusy(true);
    try {
      const ok = await connect(runtime);
      island({
        title: ok ? t("desktopPet.connection.connectedToast") : t("desktopPet.connection.connectFailed"),
        status: ok ? "success" : "error",
        duration: 1800,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleModelEnabled = async (enabled: boolean) => {
    setBusy(true);
    try {
      const result = await applyPetPreferences({ ModelEnabled: enabled }, runtimePath);
      setModelEnabled(enabled);
      if (result.runtime) {
        await applyRuntime(result.runtime);
      }
      island({
        title: t(
          enabled ? "desktopPet.model.modelEnabledToast" : "desktopPet.model.modelDisabledToast"
        ),
        status: "success",
        duration: 2000,
      });
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    } finally {
      setBusy(false);
    }
  };

  const handleInstall = async () => {
    if (!config) return;
    setBusy(true);
    try {
      await startPetModelInstall(config.pipeName, config.token, sourceId);
      const status = await refreshModel(config);
      setModel(status);
      // 安装完成后自动启用，避免“模型已装好但没生效”
      if (status.available && !modelEnabled) {
        await handleToggleModelEnabled(true);
      }
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!config) return;
    setBusy(true);
    try {
      await cancelPetModelInstall(config.pipeName, config.token, false);
      setModel(await refreshModel(config));
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!config) return;
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [{ name: t("desktopPet.model.ggufFilter"), extensions: ["gguf"] }],
    });
    if (typeof picked !== "string") return;

    setBusy(true);
    try {
      try {
        await importPetModel(config.pipeName, config.token, picked, false);
      } catch (cause) {
        const message = String(cause);
        if (
          message.includes("4090") ||
          message.includes("未经验证") ||
          message.toLowerCase().includes("unverified")
        ) {
          const accepted = await askConfirm({
            title: t("desktopPet.model.confirmUnverifiedTitle"),
            message: t("desktopPet.model.confirmUnverifiedMessage"),
            confirmText: t("desktopPet.model.confirmUnverifiedConfirm"),
          });
          if (!accepted) {
            return;
          }
          await importPetModel(config.pipeName, config.token, picked, true);
        } else {
          throw cause;
        }
      }
      const status = await refreshModel(config);
      setModel(status);
      if (status.available && !modelEnabled) {
        await handleToggleModelEnabled(true);
      }
      island({ title: t("desktopPet.model.imported"), status: "success", duration: 2000 });
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 5000 });
    } finally {
      setBusy(false);
    }
  };

  const handleOpenModelFolder = async () => {
    try {
      const dir = await getPetModelDir(runtimePath);
      await openPath(dir);
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    }
  };

  const handleNone = async () => {
    if (!config) return;
    const accepted = await askConfirm({
      title: t("desktopPet.model.confirmNoneTitle"),
      message: t("desktopPet.model.confirmNoneMessage"),
      confirmText: t("desktopPet.model.confirmNoneConfirm"),
    });
    if (!accepted) return;
    setBusy(true);
    try {
      await setPetModelNone(config.pipeName, config.token);
      setModel(await refreshModel(config));
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    } finally {
      setBusy(false);
    }
  };

  /**
   * 选择模型源：如果该模型已经下载，直接切换并重启运行时生效；
   * 还没下载则只作为下载目标，保持原有下载安装流程。
   */
  const handleSourceChange = async (nextId: string) => {
    setSourceId(nextId);
    const source = model?.sources.find((item) => item.id === nextId);
    if (!source || model?.selection?.source === nextId) return;
    if (model?.state === "downloading" || model?.state === "verifying") return;

    setBusy(true);
    try {
      const switched = await selectPetModelFile(source.id, source.fileName, source.sha256);
      if (!switched) return;
      if (runtimeRunning) {
        await stopPetRuntime();
        const status = await startPetRuntime(runtimePath.trim() || undefined);
        await applyRuntime(status);
        savePetHiddenPreference(false);
      } else if (config) {
        setModel(await refreshModel(config));
      }
      setRuntimeMessage(t("desktopPet.model.switched", "已切换到所选模型"));
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    } finally {
      setBusy(false);
    }
  };

  const handleStartRuntime = async () => {
    setBusy(true);
    setRuntimeMessage("");
    try {
      if (runtimePath.trim()) {
        localStorage.setItem("fatfish_pet_runtime_path", runtimePath.trim());
      }
      const status = await startPetRuntime(runtimePath.trim() || undefined);
      await applyRuntime(status);
      savePetHiddenPreference(false);
      island({ title: t("desktopPet.connection.runtimeStarted"), status: "success", duration: 2000 });
    } catch (cause) {
      setRuntimeMessage(String(cause));
      island({ title: String(cause), status: "error", duration: 5000 });
    } finally {
      setBusy(false);
    }
  };

  const handleStopRuntime = async () => {
    setBusy(true);
    try {
      await stopPetRuntime();
      setRuntimeRunning(false);
      setConnected(false);
      setModel(null);
      setConfig(null);
      setPetHidden(true);
      savePetHiddenPreference(true);
      setRuntimeMessage(t("desktopPet.connection.runtimeStoppedMessage"));
      island({ title: t("desktopPet.connection.runtimeStopped"), status: "info", duration: 2000 });
    } catch (cause) {
      setRuntimeMessage(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const handlePickRuntime = async () => {
    const picked = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "BigBlueFish", extensions: ["exe"] }],
    });
    if (typeof picked === "string") {
      setRuntimePath(picked);
    }
  };

  const handlePetVisibility = async (visible: boolean) => {
    setBusy(true);
    try {
      savePetHiddenPreference(!visible);

      if (visible) {
        let runtime = config;
        if (!runtime || !runtimeRunning) {
          const started = await startPetRuntime(runtimePath.trim() || undefined);
          runtime = { pipeName: started.pipeName, token: started.token };
          await applyRuntime(started);
        }
        await callPetManagement(runtime.pipeName, runtime.token, "app.show");
        // 运行时的 Show/Hide 走 Dispatcher，稍等一帧再回读状态
        await new Promise((resolve) => setTimeout(resolve, 350));
        const hello = await probePetManagement(runtime.pipeName, runtime.token);
        setPetHidden(hello.status?.hidden === true);
        island({ title: t("desktopPet.connection.runtimeStarted"), status: "success", duration: 2000 });
      } else {
        // 隐藏即结束运行时进程，释放内存；下次显示时再重新拉起
        if (config) {
          await callPetManagement(config.pipeName, config.token, "app.hide").catch(() => {});
        }
        await stopPetRuntime();
        setRuntimeRunning(false);
        setConnected(false);
        setModel(null);
        setConfig(null);
        setPetHidden(true);
        setRuntimeMessage(t("desktopPet.connection.runtimeStoppedMessage"));
        island({ title: t("desktopPet.connection.closedToast"), status: "info", duration: 2000 });
      }
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    } finally {
      setBusy(false);
    }
  };

  const progress = model?.partial;
  const percent = progress ? Math.min(100, Math.max(0, progress.percent)) : 0;

  return (
    <>
      <Modal isOpen={isOpen} onClose={onClose} size="3xl" isCentered scrollBehavior="inside">
      <ModalOverlay />
      <ModalContent bg={modalBg} borderWidth="1px" borderColor={modalBorderColor} borderRadius="3xl">
        <ModalHeader>{t("desktopPet.title")}</ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={6}>
          <Tabs variant="soft-rounded" isFitted>
            <TabList mb={4}>
              <Tab _selected={{ bg: getActiveColor(), color: getContrastTextColor() }}>
                {t("desktopPet.tabs.basic")}
              </Tab>
              <Tab _selected={{ bg: getActiveColor(), color: getContrastTextColor() }}>
                {t("desktopPet.tabs.model")}
              </Tab>
              <Tab _selected={{ bg: getActiveColor(), color: getContrastTextColor() }}>
                {t("desktopPet.tabs.agent")}
              </Tab>
              <Tab _selected={{ bg: getActiveColor(), color: getContrastTextColor() }}>
                {t("desktopPet.tabs.connection")}
              </Tab>
            </TabList>
            <TabPanels>
              <TabPanel px={0}>
                <DesktopPetBasicTab
                  connected={connected}
                  runtimePath={runtimePath}
                  confirm={askConfirm}
                  onRuntimeRestarted={(status) => {
                    void applyRuntime(status);
                  }}
                />
              </TabPanel>

              <TabPanel px={0}>
                {!connected ? (
                  <Box
                    borderRadius="lg"
                    borderWidth="1px"
                    borderColor={hexToRgba(themeConfig.primaryColor, 0.35)}
                    bg={hexToRgba(themeConfig.primaryColor, 0.1)}
                    px={4}
                    py={3}
                  >
                    <Text fontSize="sm">{t("desktopPet.model.notConnectedHint")}</Text>
                  </Box>
                ) : (
                  <VStack align="stretch" spacing={4}>
                    <HStack justify="space-between" align="center">
                      <Box>
                        <Text fontWeight="semibold">{t("desktopPet.model.localModel")}</Text>
                        <Text fontSize="sm" color={hintColor}>
                          {t("desktopPet.model.runtimeVersion", {
                            version: appVersion || t("desktopPet.unknown"),
                          })}
                        </Text>
                      </Box>
                      <HStack>
                        <Badge colorScheme={STATE_COLORS[model?.state ?? "idle"] ?? "gray"}>
                          {model?.state
                            ? t(STATE_KEYS[model.state] ?? "desktopPet.unknown")
                            : t("desktopPet.state.idle")}
                        </Badge>
                        <Badge colorScheme={model?.available ? "green" : "gray"}>
                          {model?.available
                            ? t("desktopPet.model.available")
                            : t("desktopPet.model.notReady")}
                        </Badge>
                      </HStack>
                    </HStack>

                    {model?.selection ? (
                      <Text fontSize="sm" color={hintColor}>
                        {t("desktopPet.model.currentSelection")}
                        <Code>{model.selection.source}</Code>
                        {model.selection.fileName ? ` · ${model.selection.fileName}` : ""}
                      </Text>
                    ) : (
                      <Text fontSize="sm" color={hintColor}>
                        {t("desktopPet.model.noneSelected")}
                      </Text>
                    )}

                    {(model?.state === "downloading" || model?.state === "verifying") && (
                      <Box>
                        <Progress
                          value={percent}
                          size="sm"
                          borderRadius="full"
                          sx={{ "& > div": { bg: getActiveColor() } }}
                        />
                        <HStack justify="space-between" mt={2} fontSize="xs" color={hintColor}>
                          <Text>
                            {formatBytes(progress?.received ?? 0, t("desktopPet.unknown"))} /{" "}
                            {formatBytes(progress?.total ?? 0, t("desktopPet.unknown"))}
                          </Text>
                          <Text>{percent.toFixed(1)}%</Text>
                        </HStack>
                        <Button mt={3} size="sm" variant="outline" onClick={handleCancel} isLoading={busy}>
                          {t("desktopPet.model.cancelTask")}
                        </Button>
                      </Box>
                    )}

                    {model?.error && (
                      <Alert status="error" borderRadius="lg">
                        <AlertIcon />
                        {model.error}
                      </Alert>
                    )}

                    <Divider />

                    <Box>
                      <Text fontWeight="semibold" mb={2}>
                        {t("desktopPet.model.selectSource")}
                      </Text>
                      <RadioGroup
                        value={sourceId}
                        onChange={(value) => {
                          void handleSourceChange(value);
                        }}
                      >
                        <Stack
                          spacing={3}
                          sx={{
                            "& .chakra-radio__control[data-checked]": {
                              bg: getActiveColor(),
                              borderColor: getActiveColor(),
                            },
                          }}
                        >
                          {(model?.sources ?? []).map((source) => (
                            <Box
                              key={source.id}
                              borderWidth="1px"
                              borderColor={modalBorderColor}
                              borderRadius="lg"
                              p={3}
                            >
                              <Radio value={source.id}>
                                <Text fontWeight="medium">{source.label}</Text>
                                <Text fontSize="xs" color={hintColor}>
                                  {source.fileName} · {t("desktopPet.model.approx")}{" "}
                                  {source.knownSizeBytes
                                    ? formatBytes(source.knownSizeBytes, t("desktopPet.unknown"))
                                    : "2.7 GB"}
                                </Text>
                              </Radio>
                            </Box>
                          ))}
                        </Stack>
                      </RadioGroup>
                      <HStack mt={4} wrap="wrap">
                        <Button
                          {...accentButtonProps}
                          onClick={handleInstall}
                          isLoading={busy}
                          isDisabled={model?.state === "downloading" || model?.state === "verifying"}
                        >
                          {t("desktopPet.model.downloadInstall")}
                        </Button>
                        <Button variant="outline" onClick={handleImport} isLoading={busy}>
                          {t("desktopPet.model.importGguf")}
                        </Button>
                        <Button variant="ghost" onClick={handleNone} isLoading={busy}>
                          {t("desktopPet.model.switchNone")}
                        </Button>
                        <Button variant="ghost" onClick={handleOpenModelFolder}>
                          {t("desktopPet.model.openFolder")}
                        </Button>
                      </HStack>
                    </Box>
                  </VStack>
                )}
              </TabPanel>

              <TabPanel px={0}>
                <DesktopPetAgentTab
                  connected={connected}
                  pipeName={config?.pipeName ?? pipeName}
                  token={config?.token ?? token}
                />
              </TabPanel>

              <TabPanel px={0}>
                <VStack align="stretch" spacing={4}>
                  <HStack justify="space-between" align="center">
                    <Text fontWeight="semibold">{t("desktopPet.connection.runtimeProcess")}</Text>
                    <Badge colorScheme={runtimeRunning ? "green" : "gray"}>
                      {runtimeRunning
                        ? t("desktopPet.connection.running")
                        : t("desktopPet.connection.stopped")}
                    </Badge>
                  </HStack>
                  <Text fontSize="sm" color={hintColor}>
                    {t("desktopPet.connection.runtimeDescription")}
                  </Text>
                  <FormControl>
                    <FormLabel>{t("desktopPet.connection.runtimePath")}</FormLabel>
                    <Flex gap={2}>
                      <Input
                        value={runtimePath}
                        onChange={(event) => setRuntimePath(event.target.value)}
                        placeholder="%LOCALAPPDATA%\FatFish\pet-runtime\BigBlueFish.exe"
                        flex={1}
                      />
                      <IconButton
                        aria-label={t("desktopPet.connection.pickRuntime")}
                        icon={<Icon as={FolderOpen} />}
                        variant="outline"
                        border="1px solid"
                        borderColor={modalBorderColor}
                        onClick={handlePickRuntime}
                      />
                    </Flex>
                  </FormControl>
                  <HStack wrap="wrap">
                    <Button {...accentButtonProps} onClick={handleStartRuntime} isLoading={busy}>
                      {t("desktopPet.connection.startRuntime")}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={handleStopRuntime}
                      isLoading={busy}
                      isDisabled={!runtimeRunning}
                    >
                      {t("desktopPet.connection.stopRuntime")}
                    </Button>
                  </HStack>
                  {runtimeMessage && (
                    <Text fontSize="sm" color={hintColor}>
                      {runtimeMessage}
                    </Text>
                  )}

                  <Divider />
                  <HStack justify="space-between" align="center">
                    <Text fontWeight="semibold">{t("desktopPet.connection.petWindow")}</Text>
                    <Badge colorScheme={runtimeRunning ? (petHidden ? "gray" : "green") : "gray"}>
                      {!runtimeRunning
                        ? t("desktopPet.connection.closed")
                        : petHidden
                          ? t("desktopPet.connection.hidden")
                          : t("desktopPet.connection.visible")}
                    </Badge>
                  </HStack>
                  <Text fontSize="sm" color={hintColor}>
                    {t("desktopPet.connection.hideHint")}
                  </Text>
                  <HStack wrap="wrap">
                    <Button
                      {...accentButtonProps}
                      onClick={() => void handlePetVisibility(true)}
                      isLoading={busy}
                      isDisabled={busy}
                    >
                      {t("desktopPet.connection.showPet")}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => void handlePetVisibility(false)}
                      isLoading={busy}
                      isDisabled={busy || !runtimeRunning}
                    >
                      {t("desktopPet.connection.hidePet")}
                    </Button>
                  </HStack>

                  {error && (
                    <Alert status="error" borderRadius="lg">
                      <AlertIcon />
                      {error}
                    </Alert>
                  )}

                  <Divider />
                  <Text fontWeight="semibold">{t("desktopPet.connection.manualConnection")}</Text>
                  <FormControl>
                    <FormLabel>{t("desktopPet.connection.pipeName")}</FormLabel>
                    <Input
                      value={pipeName}
                      onChange={(event) => setPipeName(event.target.value)}
                      placeholder="BigBlueFish.Management.xxxx"
                    />
                  </FormControl>
                  <FormControl>
                    <FormLabel>{t("desktopPet.connection.token")}</FormLabel>
                    <Input
                      value={token}
                      onChange={(event) => setToken(event.target.value)}
                      placeholder={t("desktopPet.connection.tokenPlaceholder")}
                      type="password"
                    />
                  </FormControl>
                  <HStack>
                    <Button {...accentButtonProps} onClick={handleConnect} isLoading={busy}>
                      {t("desktopPet.connection.saveConnect")}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        savePetRuntimeConfig(null);
                        setConfig(null);
                        setConnected(false);
                        setModel(null);
                        setPipeName("");
                        setToken("");
                      }}
                    >
                      {t("desktopPet.connection.clearConnection")}
                    </Button>
                  </HStack>
                </VStack>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </ModalBody>
      </ModalContent>
    </Modal>

      <AlertDialog
        isOpen={Boolean(confirmState)}
        leastDestructiveRef={cancelRef}
        onClose={() => confirmState?.onCancel()}
        isCentered
      >
        <AlertDialogOverlay>
          <AlertDialogContent
            bg={modalBg}
            borderWidth="1px"
            borderColor={modalBorderColor}
            borderRadius="3xl"
          >
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              {confirmState?.title}
            </AlertDialogHeader>
            <AlertDialogBody whiteSpace="pre-wrap">{confirmState?.message}</AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelRef} variant="ghost" onClick={() => confirmState?.onCancel()}>
                {t("common.cancel")}
              </Button>
              <Button {...accentButtonProps} ml={3} onClick={() => confirmState?.onConfirm()}>
                {confirmState?.confirmText ?? t("desktopPet.common.confirm")}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>
    </>
  );
}
