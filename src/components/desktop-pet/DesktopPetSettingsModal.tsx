import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Box,
  Center,
  HStack,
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
import { useTranslation } from "react-i18next";
import { PetRuntimeInstaller } from "@/components/desktop-pet/PetRuntimeInstaller";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { useThemeColor } from "@/contexts/theme-color-context";
import { getPetConsoleUrl, getPetRuntimeInstallState, getPetRuntimeStatus } from "@/lib/pet/runtime";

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
  const { getActiveColor } = useThemeColor();
  const headerColor = useColorModeValue("gray.800", "gray.100");
  const hintColor = useColorModeValue("gray.500", "gray.400");

  const [installed, setInstalled] = useState(false);
  const [running, setRunning] = useState(false);
  const [consoleUrl, setConsoleUrl] = useState<string | null>(null);
  const [error, setError] = useState("");
  const reloadKey = 0;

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

  return (
    <Modal isOpen={isOpen} onClose={onClose} size="6xl" scrollBehavior="inside" isCentered>
      <ModalOverlay backdropFilter="blur(6px)" />
      <ModalContent bg="transparent" boxShadow="none" maxH="94vh" maxW="94vw" w="94vw" borderRadius="2xl">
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
          {(!running || error || !consoleUrl) && (
            <LiquidGlassCard px={3} py={2} borderRadius="2xl" mb={3}>
              {!running && <PetRuntimeInstaller onInstalled={() => void refresh()} />}
              {running && !consoleUrl && (
                <HStack spacing={2} py={1}>
                  <Spinner size="sm" color={getActiveColor()} />
                  <Text fontSize="sm" color={hintColor}>
                    {t("desktopPet.panel.loading")}
                  </Text>
                </HStack>
              )}
              {error && (
                <Text fontSize="xs" color="red.400" mt={2}>
                  {error}
                </Text>
              )}
            </LiquidGlassCard>
          )}

          <Box borderRadius="2xl" overflow="hidden" bg="transparent">
            {running && consoleUrl ? (
              <iframe
                key={reloadKey}
                src={consoleUrl}
                title={t("desktopPet.title")}
                style={{ width: "100%", height: "78vh", border: "none", borderRadius: "16px" }}
              />
            ) : (
              <Center h="34vh" flexDirection="column" gap={2}>
                <Text fontSize="sm" color={hintColor}>
                  {installed
                    ? "桌宠还没启动，用桌面宠物卡片下方的按钮启动后，设置面板会显示在这里。"
                    : "桌宠运行时还没安装，先在上方下载，下载完会自动解压。"}
                </Text>
              </Center>
            )}
          </Box>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
