import { Badge, Box, HStack, Image, Text, VStack, useColorModeValue, useDisclosure } from "@chakra-ui/react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { DesktopPetSettingsModal } from "@/components/desktop-pet/DesktopPetSettingsModal";
import { useThemeColor } from "@/contexts/theme-color-context";
import { probePetManagement } from "@/lib/pet/management";
import { getPetModelStatus, type PetModelStatus } from "@/lib/pet/model";
import {
  loadPetHiddenPreference,
  loadPetRuntimeConfig,
  type PetRuntimeConfig,
} from "@/lib/pet/runtime-config";
import { getPetRuntimeStatus, getPetRuntimeInstallState, getPetRuntimeInstalledVersion, startPetRuntime } from "@/lib/pet/runtime";

/** Phase 3 起自动启动运行时；运行时不存在时优雅回退为未连接。 */
export const SHOW_DESKTOP_PET_CARD = true;

const MODEL_STATE_KEYS: Record<string, string> = {
  downloading: "desktopPet.card.modelDownloading",
  verifying: "desktopPet.card.modelVerifying",
  importing: "desktopPet.card.modelImporting",
  ready: "desktopPet.card.modelReady",
  failed: "desktopPet.card.modelFailed",
};

export function DesktopPetCard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isOpen, onOpen, onClose } = useDisclosure();
  const mutedText = useColorModeValue("gray.500", "gray.400");
  const secondaryText = useColorModeValue("gray.600", "gray.500");
  const arrowColor = useColorModeValue("gray.400", "#6b7280");
  const { getActiveColor } = useThemeColor();
  const [config, setConfig] = useState<PetRuntimeConfig | null>(null);
  const configRef = useRef<PetRuntimeConfig | null>(null);
  const [connected, setConnected] = useState(false);
  const [version, setVersion] = useState("");
  const [hidden, setHidden] = useState(false);
  const [prefHidden, setPrefHidden] = useState(loadPetHiddenPreference);
  const [model, setModel] = useState<PetModelStatus | null>(null);
  const [runtimeMissing, setRuntimeMissing] = useState(false);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  // 桌宠右键菜单里的「桌面宠物设置」由 Rust 转发到这里打开
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen("pet-open-settings", () => onOpen()).then((fn) => {
      unlisten = fn;
    });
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
        configRef.current = null;
        if (!cancelled) {
          setConnected(false);
          setVersion("");
          setHidden(true);
          setModel(null);
        }
        return;
      }

      let active = configRef.current;

      if (!active) {
        try {
          const runtime = await getPetRuntimeStatus();
          if (runtime.running) {
            active = { pipeName: runtime.pipeName, token: runtime.token };
          } else if (!startTried) {
            startTried = true;
            // 运行时不再内置在安装包里，未安装时提示用户下载，避免反复启动失败
            const install = await getPetRuntimeInstallState().catch(() => null);
            if (install && !install.installed) {
              if (!cancelled) setRuntimeMissing(true);
              return;
            }
            // 游戏模式下不自动拉起桌宠
            const gameStatus = await invoke<{ active?: boolean }>("game_mode_get_status").catch(
              () => null
            );
            if (gameStatus?.active) return;
            try {
              const started = await startPetRuntime();
              if (started.running) {
                active = { pipeName: started.pipeName, token: started.token };
              }
            } catch {
              /* 运行时未安装或启动失败，继续使用手动配置 */
            }
          }
        } catch {
          /* 忽略状态查询失败 */
        }

        if (!active) {
          active = loadPetRuntimeConfig();
        }

        if (active && !cancelled) {
          setConfig(active);
          configRef.current = active;
        }
      }

      if (!active) {
        if (!cancelled) {
          setConnected(false);
          setVersion("");
          setModel(null);
        }
        return;
      }

      try {
        const hello = await probePetManagement(active.pipeName, active.token);
        if (cancelled) return;
        setConnected(true);
        setRuntimeMissing(false);
        // 优先用本地安装记录里的版本：运行时报的 appVersion 可能停留在旧常量
        const installedVersion = await getPetRuntimeInstalledVersion().catch(() => null);
        if (!cancelled) setVersion(installedVersion || hello.appVersion);
        setHidden(hello.status?.hidden === true);
        const status = await getPetModelStatus(active.pipeName, active.token);
        if (!cancelled) setModel(status);
      } catch {
        if (!cancelled) {
          setConnected(false);
          setVersion("");
          setHidden(false);
          setModel(null);
          setConfig(null);
          configRef.current = null;
        }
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
      ? hidden
        ? t("desktopPet.card.subtitleHidden")
        : t("desktopPet.card.subtitleConnected", { version: version || "?" })
      : prefHidden
        ? t("desktopPet.card.subtitleDisabled")
        : t("desktopPet.card.subtitleDisconnected");

  let modelText = t("desktopPet.card.modelNotInstalled");
  if (model?.available) {
    modelText = t("desktopPet.card.modelReady");
  } else if (model?.state === "downloading" && model.partial) {
    modelText = t("desktopPet.card.modelPercent", {
      percent: model.partial.percent.toFixed(0),
    });
  } else if (model?.state && MODEL_STATE_KEYS[model.state]) {
    modelText = t(MODEL_STATE_KEYS[model.state]);
  } else if (model?.partial) {
    modelText = t("desktopPet.card.modelPercent", { percent: model.partial.percent.toFixed(0) });
  }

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
            {connected && (
              <Text fontSize="xs" color={secondaryText} noOfLines={1}>
                {modelText}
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

      <DesktopPetSettingsModal isOpen={isOpen} onClose={onClose} />
    </>
  );
}
