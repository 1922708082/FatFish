import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Center,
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
  useColorModeValue,
} from "@chakra-ui/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, Play, RefreshCw, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PetRuntimeInstaller } from "@/components/desktop-pet/PetRuntimeInstaller";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { useThemeColor } from "@/contexts/theme-color-context";
import { savePetHiddenPreference } from "@/lib/pet/runtime-config";
import {
  getPetConsoleUrl,
  getPetRuntimeInstallState,
  getPetRuntimeStatus,
  startPetRuntime,
  stopPetRuntime,
} from "@/lib/pet/runtime";

interface DesktopPetSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * 桌宠设置：运行时安装/启停由 FatFish 管，页面本体直接内嵌桌宠自己的控制台（已换品牌），
 * 外观与交互和原软件完全一致；桌宠自己的窗口和托盘不再出现。
 */
export function DesktopPetSettingsModal({ isOpen, onClose }: DesktopPetSettingsModalProps) {
  const { t } = useTranslation();
  const { getActiveColor, getContrastTextColor, getHoverColor } = useThemeColor();
  const headerColor = useColorModeValue("gray.800", "gray.100");
  const hintColor = useColorModeValue("gray.500", "gray.400");

  const [installed, setInstalled] = useState(false);
  const [running, setRunning] = useState(false);
  const [consoleUrl, setConsoleUrl] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const refresh = useCallback(async () => {
    const install = await getPetRuntimeInstallState().catch(() => null);
    setInstalled(install?.installed === true);
    const status = await getPetRuntimeStatus().catch(() => null);
    setRunning(status?.running === true);
    if (!status?.running) {
      setConsoleUrl(null);
      return;
    }
    setConsoleUrl(await getPetConsoleUrl().catch(() => null));
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setError("");
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [isOpen, refresh]);

  const handleStart = async () => {
    setStarting(true);
    setError("");
    try {
      savePetHiddenPreference(false);
      await startPetRuntime();
      await refresh();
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
      await refresh();
      setReloadKey((key) => key + 1);
    } catch (cause) {
      setError(String(cause));
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside" isCentered>
      <ModalOverlay backdropFilter="blur(6px)" />
      <ModalContent bg="transparent" boxShadow="none" maxH="90vh" borderRadius="2xl">
        <ModalHeader pb={2} color={headerColor}>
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

        <ModalBody pb={4}>
          <LiquidGlassCard px={3} py={3} borderRadius="2xl">
            <HStack spacing={2} wrap="wrap" mb={consoleUrl ? 2 : 0}>
              {running ? (
                <>
                  <Button
                    size="xs"
                    variant="outline"
                    leftIcon={<Icon as={RefreshCw} boxSize={3.5} />}
                    onClick={() => void handleRestart()}
                  >
                    重启桌宠
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    colorScheme="red"
                    leftIcon={<Icon as={Square} boxSize={3.5} />}
                    onClick={() => void handleStop()}
                  >
                    {t("desktopPet.connection.stopRuntime")}
                  </Button>
                </>
              ) : (
                <Button
                  size="sm"
                  bg={getActiveColor()}
                  color={getContrastTextColor()}
                  _hover={{ bg: getHoverColor() }}
                  leftIcon={<Icon as={Play} boxSize={4} />}
                  isDisabled={!installed || starting}
                  isLoading={starting}
                  onClick={() => void handleStart()}
                >
                  {t("desktopPet.connection.startRuntime")}
                </Button>
              )}
              {consoleUrl && (
                <Button
                  size="xs"
                  variant="ghost"
                  leftIcon={<Icon as={ExternalLink} boxSize={3.5} />}
                  onClick={() => void openUrl(consoleUrl)}
                >
                  {t("desktopPet.panel.openExternal")}
                </Button>
              )}
            </HStack>

            {!running && <PetRuntimeInstaller onInstalled={() => void refresh()} />}

            {error && (
              <Text fontSize="xs" color="red.400" mt={2}>
                {error}
              </Text>
            )}
          </LiquidGlassCard>

          <Box mt={3} borderRadius="2xl" overflow="hidden" bg="transparent">
            {running && consoleUrl ? (
              <iframe
                key={reloadKey}
                src={consoleUrl}
                title={t("desktopPet.title")}
                style={{ width: "100%", height: "66vh", border: "none", borderRadius: "16px" }}
              />
            ) : (
              <Center h="40vh" flexDirection="column" gap={2}>
                {running ? (
                  <>
                    <Spinner size="md" color={getActiveColor()} />
                    <Text fontSize="sm" color={hintColor}>
                      {t("desktopPet.panel.loading")}
                    </Text>
                  </>
                ) : (
                  <Text fontSize="sm" color={hintColor}>
                    {installed
                      ? "桌宠还没启动，启动后设置面板会直接显示在这里。"
                      : "桌宠运行时还没安装，先在上方下载，下载完会自动解压。"}
                  </Text>
                )}
              </Center>
            )}
          </Box>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
