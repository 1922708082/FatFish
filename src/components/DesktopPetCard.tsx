import { Badge, Box, Button, HStack, Icon, Image, Text, VStack, useColorModeValue, useDisclosure } from "@chakra-ui/react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, Play, RefreshCw, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { DesktopPetSettingsModal } from "@/components/desktop-pet/DesktopPetSettingsModal";
import { useThemeColor } from "@/contexts/theme-color-context";
import { loadPetHiddenPreference, savePetHiddenPreference } from "@/lib/pet/runtime-config";
import {
  getPetConsoleUrl,
  getPetRuntimeStatus,
  getPetRuntimeInstallState,
  getPetRuntimeInstalledVersion,
  startPetRuntime,
  stopPetRuntime,
} from "@/lib/pet/runtime";

/** 运行时不存在时优雅回退为未连接。 */
export const SHOW_DESKTOP_PET_CARD = true;

export function DesktopPetCard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const mutedText = useColorModeValue("gray.500", "gray.400");
  const arrowColor = useColorModeValue("gray.400", "#6b7280");
  const { getActiveColor } = useThemeColor();
  const [connected, setConnected] = useState(false);
  const [version, setVersion] = useState("");
  const [prefHidden, setPrefHidden] = useState(loadPetHiddenPreference);
  const [runtimeMissing, setRuntimeMissing] = useState(false);
  const [consoleUrl, setConsoleUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // 桌宠右键菜单里的「桌面宠物设置」由 Rust 转发到这里打开
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen("pet-open-settings", () => onOpen()).then((fn) => {
        unlisten = fn;
      })
    );
    // 从桌宠右键「设置」冷启动进来时，参数只读一次
    void invoke<boolean>("pet_settings_requested")
      .then((requested) => {
        if (requested) onOpen();
      })
      .catch(() => undefined);
    return () => unlisten?.();
  }, [onOpen]);

  useEffect(() => {
    let cancelled = false;
    let startTried = false;

    const tick = async () => {
      const hiddenPref = loadPetHiddenPreference();
      if (!cancelled) setPrefHidden(hiddenPref);

      // 默认隐藏 / 游戏模式生效时不启动运行时，避免常驻内存
      if (hiddenPref) {
        if (!cancelled) {
          setConnected(false);
          setVersion("");
        }
        return;
      }

      try {
        const installedVersion = await getPetRuntimeInstalledVersion().catch(() => null);
        if (!cancelled && installedVersion) setVersion(installedVersion);
        const runtime = await getPetRuntimeStatus();
        if (runtime.running) {
          if (cancelled) return;
          setConnected(true);
          setRuntimeMissing(false);
          const installedVersion = await getPetRuntimeInstalledVersion().catch(() => null);
          if (!cancelled) setVersion(installedVersion || "");
          const url = await getPetConsoleUrl().catch(() => null);
          if (!cancelled) setConsoleUrl(url);
          return;
        }
        if (!cancelled) setConsoleUrl(null);

        if (startTried) {
          if (!cancelled) setConnected(false);
          return;
        }
        startTried = true;

        // 运行时不再内置在安装包里，未安装时提示用户下载，避免反复启动失败
        const install = await getPetRuntimeInstallState().catch(() => null);
        if (install && !install.installed) {
          if (!cancelled) {
            setRuntimeMissing(true);
            setConnected(false);
          }
          return;
        }
        // 游戏模式下不自动拉起桌宠
        const gameStatus = await invoke<{ active?: boolean }>("game_mode_get_status").catch(
          () => null
        );
        if (gameStatus?.active) return;
        const started = await startPetRuntime().catch(() => null);
        if (cancelled) return;
        setConnected(started?.running === true);
        if (started?.running) {
          const installedVersion = await getPetRuntimeInstalledVersion().catch(() => null);
          if (!cancelled) setVersion(installedVersion || "");
        }
      } catch {
        if (!cancelled) setConnected(false);
      }
    };

    void tick();
    const timer = window.setInterval(tick, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const subtitle = runtimeMissing && !connected
    ? t("desktopPet.card.runtimeMissing")
    : connected
      ? t("desktopPet.card.subtitleConnected", { version: version || "?" })
      : prefHidden
        ? t("desktopPet.card.subtitleDisabled")
        : t("desktopPet.card.subtitleDisconnected");

  const handleCardClick = async () => {
    // 没连上时先确认运行时是否已安装；没装就直接带去「设置 → 高级」下载
    if (!connected) {
      const install = await getPetRuntimeInstallState().catch(() => null);
      if (install && !install.installed) {
        navigate("/settings?section=advanced");
        return;
      }
    }
    onOpen();
  };

  const handleStart = async () => {
    setBusy(true);
    try {
      savePetHiddenPreference(false);
      await startPetRuntime();
    } catch {
      /* 启动失败时保持未连接状态 */
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      savePetHiddenPreference(true);
      await stopPetRuntime();
      setConnected(false);
      setConsoleUrl(null);
    } catch {
      /* 忽略停止失败 */
    } finally {
      setBusy(false);
    }
  };

  const handleRestart = async () => {
    setBusy(true);
    try {
      await stopPetRuntime();
      savePetHiddenPreference(false);
      await startPetRuntime();
    } catch {
      /* 忽略重启失败 */
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <LiquidGlassCard
        className="no-bounce"
        role="group"
        py={2.5}
        px={3}
        w="260px"
        cursor="pointer"
        onClick={handleCardClick}
        transition="border-color 0.2s"
        _hover={{ borderColor: getActiveColor() }}
      >
        <HStack spacing={3}>
          <Box w="34px" h="34px" borderRadius="lg" overflow="hidden" flexShrink={0}>
            <Image
              src="/icons/big-blue-fish.png"
              alt={t("desktopPet.title")}
              w="100%"
              h="100%"
              objectFit="cover"
              draggable={false}
            />
          </Box>
          <VStack spacing={0} align="start" flex={1} minW={0}>
            <HStack spacing={1.5} minW={0}>
              <Text fontSize="sm" fontWeight="bold" noOfLines={1}>
                {t("desktopPet.title")}
              </Text>
              <Badge
                fontSize="0.55rem"
                colorScheme="orange"
                variant="subtle"
                borderRadius="full"
                px={1.5}
                flexShrink={0}
                data-corner="round"
              >
                BETA
              </Badge>
            </HStack>
            <Text fontSize="xs" color={connected ? getActiveColor() : mutedText} noOfLines={1}>
              {subtitle}
            </Text>
            {version && (
              <Text fontSize="xs" color={mutedText} noOfLines={1}>
                运行时 v{version}
              </Text>
            )}
          </VStack>
          <Box ml="auto" color={arrowColor} _groupHover={{ color: getActiveColor() }} flexShrink={0}>
            <Text fontSize="lg" lineHeight="1">
              ›
            </Text>
          </Box>
        </HStack>
      </LiquidGlassCard>

      {!prefHidden && !runtimeMissing && (
        <HStack mt={1.5} spacing={1} pl={1}>
          {connected ? (
            <>
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<Icon as={RefreshCw} boxSize={3} />}
                isDisabled={busy}
                onClick={() => void handleRestart()}
              >
                重启
              </Button>
              <Button
                size="xs"
                variant="ghost"
                colorScheme="red"
                leftIcon={<Icon as={Square} boxSize={3} />}
                isDisabled={busy}
                onClick={() => void handleStop()}
              >
                停止
              </Button>
              {consoleUrl && (
                <Button
                  size="xs"
                  variant="ghost"
                  leftIcon={<Icon as={ExternalLink} boxSize={3} />}
                  onClick={() => void openUrl(consoleUrl)}
                >
                  在浏览器打开
                </Button>
              )}
            </>
          ) : (
            <Button
              size="xs"
              variant="ghost"
              leftIcon={<Icon as={Play} boxSize={3} />}
              isDisabled={busy}
              onClick={() => void handleStart()}
            >
              启动桌宠
            </Button>
          )}
        </HStack>
      )}

      <DesktopPetSettingsModal isOpen={isOpen} onClose={onClose} />
    </>
  );
}
