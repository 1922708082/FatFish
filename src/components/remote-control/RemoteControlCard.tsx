import { Badge, Box, Button, HStack, Text, VStack, useColorModeValue } from "@chakra-ui/react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Copy, Eye, EyeOff, RefreshCw } from "lucide-react";
import { useThemeColor } from "@/contexts/theme-color-context";
import { useDynamicIsland } from "@/components/ui/dynamic-island";
import {
  enableRemoteControl,
  getRemoteControlInfo,
  resetRemoteControlPassword,
  type RemoteControlInfo,
} from "@/lib/remote-control";

interface RemoteControlCardProps {
  /** 信息刷新后回调，供首页手机远程弹窗复用二维码内容 */
  onInfoChange?: (info: RemoteControlInfo) => void;
}

/** 公网远程控制：内置 RustDesk，走自建 hbbs 牵线 + P2P 直连，不做服务器中继。 */
export function RemoteControlCard({ onInfoChange }: RemoteControlCardProps) {
  const { t } = useTranslation();
  const { getActiveColor, getContrastTextColor } = useThemeColor();
  const toast = useDynamicIsland("monitor");
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const [info, setInfo] = useState<RemoteControlInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setInfo(await getRemoteControlInfo());
    } catch (err) {
      setError(String(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (info) onInfoChange?.(info);
  }, [info, onInfoChange]);

  const handleEnable = async () => {
    setBusy(true);
    setError(null);
    try {
      setInfo(await enableRemoteControl());
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm(t("settings.remoteControl.resetConfirm", "重置后旧密码立即失效，确定继续？"))) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setInfo(await resetRemoteControlPassword());
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const copy = (value: string, message: string) => {
    void navigator.clipboard.writeText(value).then(
      () => toast({ title: message, status: "success", duration: 1800, isClosable: true }),
      () => toast({ title: "复制失败", status: "error", duration: 2000, isClosable: true })
    );
  };

  return (
    <Box>
      <VStack align="stretch" spacing={2}>
        <HStack justify="space-between" align="center">
          <HStack spacing={2}>
            <Text fontWeight="semibold" fontSize="sm">
              {t("settings.remoteControl.title", "公网远程控制（小肥鱼远控）")}
            </Text>
            <Badge
              colorScheme={info?.running ? "green" : info?.installed ? "orange" : "gray"}
              variant="subtle"
              borderRadius="full"
              px={2}
            >
              {info?.running
                ? t("settings.remoteControl.online", "已就绪")
                : info?.installed
                  ? t("settings.remoteControl.installed", "已安装")
                  : t("settings.remoteControl.notInstalled", "未启用")}
            </Badge>
          </HStack>
          <Text fontSize="xs" color={hintColor} noOfLines={1}>
            {t("settings.remoteControl.p2p", "P2P 直连")}
          </Text>
        </HStack>

        <Text fontSize="xs" color={hintColor}>
          {t(
            "settings.remoteControl.desc",
            "使用内置 RustDesk，通过自建服务器牵线后 P2P 直连；首次启用会安装 RustDesk 服务。"
          )}
        </Text>

        {info?.installed && info.id && (
          <VStack align="stretch" spacing={2} pt={1}>
            <HStack spacing={2}>
              <Text fontSize="xs" color={hintColor} minW="40px">
                ID
              </Text>
              <Text fontSize="sm" fontWeight="bold" fontFamily="mono">
                {info.id}
              </Text>
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<Copy size={12} />}
                onClick={() => copy(info.id!, t("settings.remoteControl.copiedId", "已复制 ID"))}
              >
                {t("settings.remoteControl.copy", "复制")}
              </Button>
            </HStack>
            <HStack spacing={2}>
              <Text fontSize="xs" color={hintColor} minW="40px">
                {t("settings.remoteControl.password", "密码")}
              </Text>
              <Text fontSize="sm" fontFamily="mono">
                {showPassword
                  ? info.password || t("settings.remoteControl.passwordUnset", "未设置")
                  : "••••••••••••"}
              </Text>
              <Button
                size="xs"
                variant="ghost"
                leftIcon={showPassword ? <EyeOff size={12} /> : <Eye size={12} />}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword
                  ? t("settings.remoteControl.hide", "隐藏")
                  : t("settings.remoteControl.show", "显示")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<Copy size={12} />}
                onClick={() =>
                  info.password && copy(info.password, t("settings.remoteControl.copiedPassword", "已复制密码"))
                }
              >
                {t("settings.remoteControl.copy", "复制")}
              </Button>
            </HStack>
          </VStack>
        )}

        {error && (
          <Text fontSize="xs" color="red.400">
            {error}
          </Text>
        )}

        <HStack spacing={2} pt={1}>
          {!info?.installed ? (
            <Button
              size="xs"
              bg={getActiveColor()}
              color={getContrastTextColor()}
              onClick={() => void handleEnable()}
              isLoading={busy}
            >
              {t("settings.remoteControl.enable", "启用并安装 RustDesk")}
            </Button>
          ) : (
            <>
              <Button
                size="xs"
                variant="ghost"
                leftIcon={<RefreshCw size={12} />}
                onClick={() => void refresh()}
                isDisabled={busy}
              >
                {t("settings.remoteControl.refresh", "刷新")}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                colorScheme="red"
                onClick={() => void handleReset()}
                isDisabled={busy}
              >
                {t("settings.remoteControl.reset", "重置密码")}
              </Button>
            </>
          )}
        </HStack>
      </VStack>
    </Box>
  );
}
