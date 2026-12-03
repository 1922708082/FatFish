import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Box, HStack, Text, VStack, useColorModeValue } from "@chakra-ui/react";
import { EyeOff, MessageSquare, Power, RotateCw, Settings } from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useTranslation } from "react-i18next";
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
  { action: "hide-pet", labelKey: "desktopPet.menu.hidePet", icon: EyeOff },
  { action: "settings", labelKey: "desktopPet.menu.settings", icon: Settings },
  { action: "chat", labelKey: "desktopPet.menu.chat", icon: MessageSquare, needsAgent: true },
  { action: "restart", labelKey: "desktopPet.menu.restart", icon: RotateCw },
  { action: "quit", labelKey: "desktopPet.menu.quit", icon: Power, danger: true },
];

/** 桌宠右键菜单：独立透明窗口，由 Rust 在鼠标位置创建，失焦即销毁。 */
export function PetMenuPage() {
  const { t } = useTranslation();
  const menuBg = useColorModeValue("white", "#1a1a1a");
  const borderColor = useColorModeValue("gray.200", "#333333");
  const textColor = useColorModeValue("gray.800", "gray.100");
  const hoverBg = useColorModeValue("gray.100", "whiteAlpha.200");
  const { getActiveColor } = useThemeColor();
  const [busy, setBusy] = useState(false);
  const [chatAvailable, setChatAvailable] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);

  // 「打开对话」依赖已连接的本机 Agent，未就绪时置灰而不是点了没反应
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const runtime = await getPetRuntimeStatus();
        if (!runtime.running) return;
        const agent = await callPetManagement<{ enabled?: boolean; connected?: boolean }>(
          runtime.pipeName,
          runtime.token,
          "agent.status"
        );
        if (!cancelled) setChatAvailable(Boolean(agent?.enabled && agent?.connected));
      } catch {
        /* 查询失败保持禁用 */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
        await invoke("pet_menu_action", { action });
      } catch {
        setBusy(false);
      }
    },
    [busy]
  );

  // 菜单窗口铺满显示器，卡片按右键位置绝对定位（坐标由 Rust 注入）
  const [cardPosition] = useState(() => {
    const point = (window as unknown as { __petMenuPoint?: { x: number; y: number } })
      .__petMenuPoint;
    const width = 196;
    const height = 204;
    return {
      left: Math.max(0, Math.min(point?.x ?? 0, window.innerWidth - width)),
      top: Math.max(0, Math.min(point?.y ?? 0, window.innerHeight - height)),
    };
  });

  return (
    <Box position="fixed" inset={0} bg="transparent" userSelect="none">
      <Box position="absolute" style={{ left: cardPosition.left, top: cardPosition.top }} w="196px">
        <VStack
          ref={cardRef}
          align="stretch"
          spacing={0}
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
              title={item.needsAgent && !chatAvailable ? t("desktopPet.menu.agentHint") : undefined}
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
    </Box>
  );
}
