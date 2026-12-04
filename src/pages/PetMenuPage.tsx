import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Box, HStack, Text, VStack, useColorMode, useColorModeValue } from "@chakra-ui/react";
import { CloudSun, EyeOff, MessageSquare, Move, Power, RotateCw, Settings, Volume2 } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useTranslation } from "react-i18next";
import { useDynamicIsland } from "@/components/ui/dynamic-island";
import { callPetManagement } from "@/lib/pet/management";
import { savePetHiddenPreference } from "@/lib/pet/runtime-config";
import { getPetRuntimeStatus } from "@/lib/pet/runtime";
import { useThemeColor } from "@/contexts/theme-color-context";

interface PetMenuItem {
  action: string;
  labelKey: string;
  icon: typeof Settings;
  danger?: boolean;
  needsAgent?: boolean;
}

const ITEMS: PetMenuItem[] = [
  { action: "settings", labelKey: "desktopPet.menu.settings", icon: Settings },
  { action: "weather", labelKey: "desktopPet.menu.weather", icon: CloudSun },
  { action: "speech-test", labelKey: "desktopPet.menu.speechTest", icon: Volume2 },
  { action: "hide-pet", labelKey: "desktopPet.menu.hidePet", icon: EyeOff },
  { action: "reset-position", labelKey: "desktopPet.menu.resetPosition", icon: Move },
  { action: "chat", labelKey: "desktopPet.menu.chat", icon: MessageSquare, needsAgent: true },
  { action: "restart", labelKey: "desktopPet.menu.restart", icon: RotateCw },
  { action: "quit", labelKey: "desktopPet.menu.quit", icon: Power, danger: true },
];

/** 桌宠右键菜单：固定大小透明小窗口，Rust 在鼠标位置复用并显示，失焦即隐藏。 */
export function PetMenuPage() {
  const { t } = useTranslation();
  const { colorMode } = useColorMode();
  const { getActiveColor } = useThemeColor();
  // 菜单配色跟随主题色：以主色为底混入中性色，保证在亮/暗背景下都能读
  const accent = getActiveColor();
  const mixWith = (base: string, target: string, ratio: number) => {
    const parse = (hex: string) => {
      const value = hex.replace("#", "");
      return [0, 2, 4].map((offset) => parseInt(value.slice(offset, offset + 2), 16) || 0);
    };
    const [r1, g1, b1] = parse(base);
    const [r2, g2, b2] = parse(target);
    const blend = (a: number, b: number) => Math.round(a + (b - a) * ratio);
    return `rgb(${blend(r1, r2)}, ${blend(g1, g2)}, ${blend(b1, b2)})`;
  };
  const neutral = colorMode === "dark" ? "#1a1a1a" : "#ffffff";
  const menuBg = mixWith(neutral, accent, colorMode === "dark" ? 0.22 : 0.12);
  const borderColor = mixWith(neutral, accent, 0.45);
  const textColor = useColorModeValue("gray.800", "gray.100");
  const hoverBg = mixWith(neutral, accent, 0.24);
  const island = useDynamicIsland("settings");
  const [busy, setBusy] = useState(false);
  const [chatAvailable, setChatAvailable] = useState(false);
  const [modelAvailable, setModelAvailable] = useState(false);
  const [runtimePath, setRuntimePath] = useState("");
  const cardRef = useRef<HTMLDivElement | null>(null);

  // 「打开对话」依赖已连接的本机 Agent，未就绪时置灰而不是点了没反应
  const refreshChatAvailability = useCallback(async () => {
    try {
      const runtime = await getPetRuntimeStatus();
      if (!runtime.running) {
        setChatAvailable(false);
        setModelAvailable(false);
        setRuntimePath("");
        return;
      }
      setRuntimePath(runtime.runtimePath);
      const [agent, model] = await Promise.all([
        callPetManagement<{ enabled?: boolean; connected?: boolean }>(
          runtime.pipeName,
          runtime.token,
          "agent.status"
        ),
        callPetManagement<{ available?: boolean }>(
          runtime.pipeName,
          runtime.token,
          "model.status"
        ),
      ]);
      setChatAvailable(Boolean(agent?.enabled && agent?.connected));
      setModelAvailable(Boolean(model?.available));
    } catch {
      setChatAvailable(false);
      setModelAvailable(false);
      setRuntimePath("");
    }
  }, []);

  useEffect(() => {
    void refreshChatAvailability();
  }, [refreshChatAvailability]);

  // 窗口复用后 React 状态不会自动重置：每次重新弹出时恢复按钮并刷新 Agent 状态
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void listen("pet-menu-open", () => {
      setBusy(false);
      void refreshChatAvailability();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => unlisten?.();
  }, [refreshChatAvailability]);

  // 整个窗口必须透明，否则 index.css 的 :root 背景会把菜单撑成一块白/黑底。
  // 用 layoutEffect 在首帧绘制前就位，再通知 Rust 显示窗口，避免黑屏闪一下。
  useLayoutEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const root = document.getElementById("root");
    const prev = [html.style.background, body.style.background, root?.style.background ?? ""];
    html.style.background = "transparent";
    body.style.background = "transparent";
    if (root) root.style.background = "transparent";
    // 等首帧真正绘制完（透明背景生效）再让 Rust 显示窗口，避免黑屏闪一下
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        void invoke("pet_menu_ready").catch(() => {});
      });
    });
    return () => {
      html.style.background = prev[0];
      body.style.background = prev[1];
      if (root) root.style.background = prev[2];
    };
  }, []);

  // 失焦即关闭：点桌面、切到别的窗口都不该让菜单留在屏幕上
  useEffect(() => {
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    void win
      .onFocusChanged(({ payload: focused }) => {
        if (!focused) {
          void invoke("pet_menu_action", { action: "dismiss" }).catch(() => {});
        }
      })
      .then((fn) => {
        unlisten = fn;
      });
    return () => unlisten?.();
  }, []);

  // 菜单窗口比菜单卡片大，点击卡片外的透明区域不会触发失焦，这里补一层外点关闭
  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      if (!cardRef.current?.contains(event.target as Node)) {
        void invoke("pet_menu_action", { action: "dismiss" }).catch(() => {});
      }
    };
    document.addEventListener("mousedown", onMouseDown, true);
    return () => document.removeEventListener("mousedown", onMouseDown, true);
  }, []);

  const run = useCallback(
    async (action: string) => {
      if (busy) return;
      setBusy(true);
      // 隐藏/退出后桌宠不再运行，记住该状态，避免下次启动又自动拉起运行时
      if (action === "hide-pet" || action === "quit") {
        savePetHiddenPreference(true);
      }
      try {
        await invoke("pet_menu_action", { action, runtimePath: runtimePath || null });
      } catch (cause) {
        island({ title: String(cause), status: "error", duration: 4000 });
      } finally {
        // 菜单窗口复用，动作完成后必须复位，否则下次右键所有项都是灰的
        setBusy(false);
      }
    },
    [busy, island, runtimePath]
  );

  // 窗口重新获得焦点/从隐藏恢复时兜底复位，避免任何异常路径留下 busy=true
  useEffect(() => {
    const reset = () => {
      setBusy(false);
      void refreshChatAvailability();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") reset();
    };
    window.addEventListener("focus", reset);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", reset);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshChatAvailability]);

  return (
    <Box position="fixed" inset={0} bg="transparent" userSelect="none" p={2}>
      <VStack
        ref={cardRef}
        align="stretch"
        spacing={0}
        w="196px"
        p={1}
        bg={menuBg}
        borderWidth="1px"
        borderColor={borderColor}
        borderRadius="2xl"
        boxShadow="lg"
        overflow="hidden"
      >
        {ITEMS.map((item) => {
          const ItemIcon = item.icon;
          const disabled = busy || (item.needsAgent === true && !chatAvailable);
          const color = item.danger ? "red.400" : textColor;
          return (
            <HStack
              key={item.action}
              spacing={2.5}
              px={3}
              py={2}
              borderRadius="xl"
              cursor={disabled ? "default" : "pointer"}
              color={color}
              opacity={disabled ? 0.45 : 1}
              _hover={disabled ? undefined : { bg: hoverBg }}
              title={
                item.needsAgent && !chatAvailable
                  ? modelAvailable
                    ? t("desktopPet.menu.modelNoChatHint")
                    : t("desktopPet.menu.agentHint")
                  : undefined
              }
              onClick={() => {
                if (!disabled) void run(item.action);
              }}
            >
              <ItemIcon size={15} color={item.danger ? undefined : getActiveColor()} />
              <Text fontSize="sm">{t(item.labelKey)}</Text>
            </HStack>
          );
        })}
      </VStack>
    </Box>
  );
}
