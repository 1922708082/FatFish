import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Divider,
  Flex,
  HStack,
  Icon,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalHeader,
  ModalOverlay,
  Spinner,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, Play, RefreshCw, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PetRuntimeInstaller } from "@/components/desktop-pet/PetRuntimeInstaller";
import { PetAppearancePage } from "@/components/desktop-pet/native/PetAppearancePage";
import { PetChatPage } from "@/components/desktop-pet/native/PetChatPage";
import { PetConfigPage } from "@/components/desktop-pet/native/PetConfigPage";
import { PetDiagnosticsPage } from "@/components/desktop-pet/native/PetDiagnosticsPage";
import { PetPromptsPage } from "@/components/desktop-pet/native/PetPromptsPage";
import { PetUsagePage } from "@/components/desktop-pet/native/PetUsagePage";
import { PetVoicePage } from "@/components/desktop-pet/native/PetVoicePage";
import { PetWorldsPage } from "@/components/desktop-pet/native/PetWorldsPage";
import { useThemeColor } from "@/contexts/theme-color-context";
import { savePetHiddenPreference } from "@/lib/pet/runtime-config";
import {
  getPetConsoleUrl,
  getPetRuntimeInstallState,
  getPetRuntimeInstalledVersion,
  getPetRuntimeStatus,
  startPetRuntime,
  stopPetRuntime,
} from "@/lib/pet/runtime";
import { getPetConfig } from "@/lib/pet/webui";

interface DesktopPetSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/** 配置分组在原生面板里的显示名与顺序。 */
const GROUP_LABELS: Record<string, string> = {
  companion: "常用",
  "world:desktop-pet": "桌宠",
  "world:desktop-pet:sound": "音效",
  "world:desktop-pet:asr": "语音输入",
  "world:desktop-pet:cua": "电脑操作",
  cormini: "上下文",
  core: "高级",
  "world:console": "控制台",
};

const GROUP_ORDER = [
  "companion",
  "world:desktop-pet",
  "world:desktop-pet:sound",
  "world:desktop-pet:asr",
  "world:desktop-pet:cua",
  "cormini",
  "core",
  "world:console",
];

function labelOf(group: { id: string; schema: { title?: string } }): string {
  return GROUP_LABELS[group.id] ?? group.schema.title ?? group.id;
}

/**
 * 桌宠设置：运行时由 FatFish 管，参数页用 Core 给的 schema 原生渲染，
 * 不再内嵌网页；模型供应商等动态分组同样按 schema 显示。
 */
export function DesktopPetSettingsModal({ isOpen, onClose }: DesktopPetSettingsModalProps) {
  const { t } = useTranslation();
  const { getActiveColor, getContrastTextColor, getHoverColor } = useThemeColor();
  const modalBg = useColorModeValue("white", "#1a1a1a");
  const modalBorderColor = useColorModeValue("gray.200", "#333333");
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const railBg = useColorModeValue("gray.50", "#141414");

  const [installed, setInstalled] = useState(false);
  const [running, setRunning] = useState(false);
  const [version, setVersion] = useState("");
  const [consoleUrl, setConsoleUrl] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState("overview");
  const [groups, setGroups] = useState<{ id: string; label: string }[]>([]);
  const [configError, setConfigError] = useState("");

  const refreshRuntime = useCallback(async () => {
    const install = await getPetRuntimeInstallState().catch(() => null);
    setInstalled(install?.installed === true);
    const status = await getPetRuntimeStatus().catch(() => null);
    setRunning(status?.running === true);
    if (status?.running) {
      const installedVersion = await getPetRuntimeInstalledVersion().catch(() => null);
      setVersion(installedVersion ?? "");
      const url = await getPetConsoleUrl().catch(() => null);
      setConsoleUrl(url);
    } else {
      setConsoleUrl(null);
    }
  }, []);

  const refreshGroups = useCallback(async () => {
    try {
      const config = await getPetConfig();
      const entries = config.groups
        .filter((item) => !item.group.id.startsWith("llm.") || item.group.id.includes("connection"))
        .map((item) => ({ id: item.group.id, label: labelOf(item.group) }));
      const dynamicProviders = config.groups
        .filter((item) => item.group.id.startsWith("llm.") && item.group.id.includes("connection"))
        .map((item) => ({ id: item.group.id, label: item.group.schema.title ?? "模型" }));
      const ordered = [
        ...GROUP_ORDER.map((id) => entries.find((entry) => entry.id === id)).filter(
          (entry): entry is { id: string; label: string } => Boolean(entry)
        ),
        ...dynamicProviders,
        ...entries.filter((entry) => !GROUP_ORDER.includes(entry.id) && !entry.id.startsWith("llm.")),
      ];
      setGroups(ordered);
      setConfigError("");
    } catch (cause) {
      setGroups([]);
      setConfigError(String(cause));
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setError("");
    void refreshRuntime();
    void refreshGroups();
    const timer = window.setInterval(() => void refreshRuntime(), 3000);
    return () => window.clearInterval(timer);
  }, [isOpen, refreshRuntime, refreshGroups]);

  // 桌宠刚起来时面板数据可能还没就绪，重试几次
  useEffect(() => {
    if (!isOpen || !running || groups.length > 0) return;
    const timer = window.setInterval(() => void refreshGroups(), 2000);
    return () => window.clearInterval(timer);
  }, [isOpen, running, groups.length, refreshGroups]);

  const handleStart = async () => {
    setStarting(true);
    setError("");
    try {
      savePetHiddenPreference(false);
      await startPetRuntime();
      await refreshRuntime();
      void refreshGroups();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setStarting(false);
    }
  };

  const handleStop = async () => {
    setError("");
    try {
      savePetHiddenPreference(true);
      await stopPetRuntime();
      setRunning(false);
      setConsoleUrl(null);
    } catch (cause) {
      setError(String(cause));
    }
  };

  const handleRestart = async () => {
    setError("");
    try {
      await stopPetRuntime();
      savePetHiddenPreference(false);
      await startPetRuntime();
      await refreshRuntime();
      void refreshGroups();
    } catch (cause) {
      setError(String(cause));
    }
  };

  const navItems = useMemo(
    () => [
      { id: "overview", label: "概览" },
      { id: "appearance", label: "外观" },
      { id: "chat", label: "对话" },
      ...groups,
      { id: "voice", label: "语音状态" },
      { id: "usage", label: "用量" },
      { id: "prompts", label: "提示词" },
      { id: "diagnostics", label: "诊断" },
      { id: "worlds", label: "世界" },
    ],
    [groups]
  );

  const accentButtonProps = {
    bg: getActiveColor(),
    color: getContrastTextColor(),
    _hover: { bg: getHoverColor() },
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside" isCentered>
      <ModalOverlay backdropFilter="blur(6px)" />
      <ModalContent bg={modalBg} borderWidth="1px" borderColor={modalBorderColor} borderRadius="2xl" maxH="88vh">
        <ModalHeader pb={2}>
          <HStack spacing={2}>
            <Text>{t("desktopPet.title")}</Text>
            {running ? (
              <Badge colorScheme="green" variant="subtle" borderRadius="full" px={2}>
                {t("desktopPet.connection.running")}
              </Badge>
            ) : (
              <Badge colorScheme="gray" variant="subtle" borderRadius="full" px={2}>
                {t("desktopPet.connection.stopped")}
              </Badge>
            )}
          </HStack>
        </ModalHeader>
        <ModalCloseButton />

        <ModalBody pb={4} display="flex" gap={4} minH="62vh">
          <Box
            w="168px"
            flexShrink={0}
            bg={railBg}
            borderRadius="xl"
            p={2}
            overflowY="auto"
            maxH="70vh"
          >
            <VStack align="stretch" spacing={0.5}>
              {navItems.map((item) => {
                const active = page === item.id;
                return (
                  <Button
                    key={item.id}
                    size="sm"
                    variant="ghost"
                    justifyContent="flex-start"
                    fontWeight={active ? "semibold" : "normal"}
                    color={active ? getContrastTextColor() : undefined}
                    bg={active ? getActiveColor() : undefined}
                    _hover={{ bg: active ? getHoverColor() : undefined }}
                    isDisabled={item.id !== "overview" && !running}
                    onClick={() => setPage(item.id)}
                  >
                    {item.label}
                  </Button>
                );
              })}
            </VStack>
          </Box>

          <Box flex={1} minW={0} overflowY="auto" maxH="70vh" pr={1}>
            {page === "overview" ? (
              <VStack align="stretch" spacing={3}>
                <Box borderWidth="1px" borderColor={modalBorderColor} borderRadius="xl" px={3} py={2}>
                  <PetRuntimeInstaller onInstalled={() => void refreshRuntime()} />
                </Box>

                <HStack spacing={2} wrap="wrap">
                  {running ? (
                    <>
                      <Button size="xs" variant="outline" leftIcon={<Icon as={RefreshCw} boxSize={3.5} />} onClick={() => void handleRestart()}>
                        重启桌宠
                      </Button>
                      <Button size="xs" variant="ghost" colorScheme="red" leftIcon={<Icon as={Square} boxSize={3.5} />} onClick={() => void handleStop()}>
                        {t("desktopPet.connection.stopRuntime")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      {...accentButtonProps}
                      leftIcon={<Icon as={Play} boxSize={4} />}
                      isDisabled={!installed || starting}
                      isLoading={starting}
                      onClick={() => void handleStart()}
                    >
                      {t("desktopPet.connection.startRuntime")}
                    </Button>
                  )}
                  {consoleUrl && (
                    <Button size="xs" variant="ghost" leftIcon={<Icon as={ExternalLink} boxSize={3.5} />} onClick={() => void openUrl(consoleUrl)}>
                      {t("desktopPet.panel.openExternal")}
                    </Button>
                  )}
                  {running && version && (
                    <Text fontSize="xs" color={hintColor}>
                      版本 {version}
                    </Text>
                  )}
                </HStack>

                {error && (
                  <Text fontSize="xs" color="red.400">
                    {error}
                  </Text>
                )}

                {running ? (
                  <Text fontSize="sm" color={hintColor}>
                    左侧是桌宠的全部设置：模型 API Key、人格、外观、音效、语音输入、电脑操作等，改完立即生效。
                  </Text>
                ) : (
                  <Text fontSize="sm" color={hintColor}>
                    {installed
                      ? "桌宠还没启动，启动后就能在这里直接调整全部设置。"
                      : "桌宠运行时还没安装，先在上方下载，下载完会自动解压。"}
                  </Text>
                )}
                <Divider />
                <Text fontSize="xs" color={hintColor}>
                  外观、语音、提示词、对话、用量等页面会继续补成原生界面；当前先把配置项全部接到 FatFish 里。
                </Text>
              </VStack>
            ) : page === "appearance" ? (
              <PetAppearancePage />
            ) : page === "chat" ? (
              <PetChatPage />
            ) : page === "voice" ? (
              <PetVoicePage />
            ) : page === "usage" ? (
              <PetUsagePage />
            ) : page === "prompts" ? (
              <PetPromptsPage />
            ) : page === "diagnostics" ? (
              <PetDiagnosticsPage />
            ) : page === "worlds" ? (
              <PetWorldsPage onOpenGroup={(groupId) => setPage(groupId)} onOpenPrompts={() => setPage("prompts")} />
            ) : configError ? (
              <VStack align="start" spacing={2}>
                <Text fontSize="sm" color="red.400">
                  {configError}
                </Text>
                <Button size="xs" variant="outline" onClick={() => void refreshGroups()}>
                  重试
                </Button>
              </VStack>
            ) : groups.length === 0 ? (
              <HStack spacing={2}>
                <Spinner size="sm" />
                <Text fontSize="sm" color={hintColor}>
                  正在读取桌宠设置…
                </Text>
              </HStack>
            ) : (
              <PetConfigPage groupId={page} />
            )}
          </Box>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
