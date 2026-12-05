import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Box,
  Button,
  Center,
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
  useColorModeValue,
} from "@chakra-ui/react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, Play, RefreshCw, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PetRuntimeInstaller } from "@/components/desktop-pet/PetRuntimeInstaller";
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
 * 桌宠设置：运行时安装/启动由 FatFish 负责，模型与人格等设置直接内嵌桌宠自己的控制台面板，
 * 不再维护一套和桌宠重复的配置界面。
 */
export function DesktopPetSettingsModal({ isOpen, onClose }: DesktopPetSettingsModalProps) {
  const { t } = useTranslation();
  const { getActiveColor, getContrastTextColor, getHoverColor } = useThemeColor();
  const modalBg = useColorModeValue("white", "#1a1a1a");
  const modalBorderColor = useColorModeValue("gray.200", "#333333");
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const panelBg = useColorModeValue("gray.50", "#111111");

  const [installed, setInstalled] = useState(false);
  const [running, setRunning] = useState(false);
  const [consoleUrl, setConsoleUrl] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const accentButtonProps = {
    bg: getActiveColor(),
    color: getContrastTextColor(),
    _hover: { bg: getHoverColor() },
  };

  const refresh = useCallback(async () => {
    const install = await getPetRuntimeInstallState().catch(() => null);
    setInstalled(install?.installed === true);

    const status = await getPetRuntimeStatus().catch(() => null);
    setRunning(status?.running === true);

    if (!status?.running) {
      setConsoleUrl(null);
      return;
    }
    const url = await getPetConsoleUrl().catch(() => null);
    setConsoleUrl(url);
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
      setReloadKey((key) => key + 1);
      await refresh();
    } catch (cause) {
      setError(String(cause));
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside" isCentered>
      <ModalOverlay backdropFilter="blur(6px)" />
      <ModalContent bg={modalBg} borderWidth="1px" borderColor={modalBorderColor} borderRadius="2xl">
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

        <ModalBody pb={4} display="flex" flexDirection="column" gap={3}>
          <Box
            borderWidth="1px"
            borderColor={modalBorderColor}
            borderRadius="xl"
            px={3}
            py={2}
            flexShrink={0}
          >
            <PetRuntimeInstaller onInstalled={() => void refresh()} />
          </Box>

          <Flex gap={2} flexShrink={0} wrap="wrap">
            {running ? (
              <>
                <Button size="xs" variant="outline" leftIcon={<Icon as={RefreshCw} boxSize={3.5} />} onClick={() => void handleRestart()}>
                  {t("desktopPet.panel.restart")}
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
              <>
                <Button size="xs" variant="ghost" leftIcon={<Icon as={ExternalLink} boxSize={3.5} />} onClick={() => void openUrl(consoleUrl)}>
                  {t("desktopPet.panel.openExternal")}
                </Button>
                <Button size="xs" variant="ghost" leftIcon={<Icon as={RefreshCw} boxSize={3.5} />} onClick={() => setReloadKey((key) => key + 1)}>
                  {t("desktopPet.panel.reload")}
                </Button>
              </>
            )}
          </Flex>

          {error && (
            <Text fontSize="xs" color="red.400" flexShrink={0}>
              {error}
            </Text>
          )}

          <Box
            flex={1}
            minH="56vh"
            borderWidth="1px"
            borderColor={modalBorderColor}
            borderRadius="xl"
            overflow="hidden"
            bg={panelBg}
          >
            {running && consoleUrl ? (
              <iframe
                key={reloadKey}
                src={consoleUrl}
                title={t("desktopPet.title")}
                style={{ width: "100%", height: "100%", minHeight: "56vh", border: "none" }}
              />
            ) : (
              <Center h="56vh" flexDirection="column" gap={3} px={6} textAlign="center">
                {running ? (
                  <>
                    <Spinner size="md" color={getActiveColor()} />
                    <Text fontSize="sm" color={hintColor}>
                      {t("desktopPet.panel.loading")}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text fontSize="sm" color={hintColor}>
                      {installed
                        ? t("desktopPet.panel.startHint")
                        : t("desktopPet.runtime.missingHint", {
                            size: "243 MB",
                          })}
                    </Text>
                  </>
                )}
              </Center>
            )}
          </Box>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
