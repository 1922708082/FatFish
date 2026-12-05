import { Badge, Box, HStack, Image, Text, VStack, useColorModeValue, useDisclosure } from "@chakra-ui/react";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { DesktopPetSettingsModal } from "@/components/desktop-pet/DesktopPetSettingsModal";
import { useThemeColor } from "@/contexts/theme-color-context";
import { loadPetHiddenPreference } from "@/lib/pet/runtime-config";
import {
  getPetRuntimeStatus,
  getPetRuntimeInstallState,
  getPetRuntimeInstalledVersion,
  startPetRuntime,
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
        const runtime = await getPetRuntimeStatus();
        if (runtime.running) {
          if (cancelled) return;
          setConnected(true);
          setRuntimeMissing(false);
          const installedVersion = await getPetRuntimeInstalledVersion().catch(() => null);
          if (!cancelled) setVersion(installedVersion || "");
          return;
        }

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

  const handleCardClick = () => {
    // 运行时未安装时直接带去「设置 → 高级」下载，而不是打开桌宠设置
    if (runtimeMissing && !connected) {
      navigate("/settings?section=advanced");
      return;
    }
    onOpen();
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
          </VStack>
          <Box ml="auto" color={arrowColor} _groupHover={{ color: getActiveColor() }} flexShrink={0}>
            <Text fontSize="lg" lineHeight="1">
              ›
            </Text>
          </Box>
        </HStack>
      </LiquidGlassCard>

      <DesktopPetSettingsModal isOpen={isOpen} onClose={onClose} />
    </>
  );
}
