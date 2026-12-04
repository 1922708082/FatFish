import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalCloseButton,
  Button,
  VStack,
  HStack,
  Text,
  Avatar,
  Icon,
  Box,
  Grid,
  useColorModeValue,
} from "@chakra-ui/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LogOut } from "lucide-react";
import { SiGitee, SiGitcode } from "react-icons/si";
import { useThemeColor } from "@/contexts/theme-color-context";
import type { CommunityLoginStatus, CommunityPlatform } from "@/hooks/use-community-tools";

/** 平台展示信息：官方图标 + 品牌色（单账号登录，登录后只保留当前账号） */
const PLATFORM_META: Record<CommunityPlatform, { label: string; color: string; icon: typeof SiGitee }> = {
  gitee: { label: "Gitee", color: "#C71D23", icon: SiGitee },
  gitcode: { label: "GitCode", color: "#2468F2", icon: SiGitcode },
};

export function CommunityLoginDialog({
  isOpen,
  onClose,
  statuses,
  activePlatform,
  onLogin,
  onLogout,
}: {
  isOpen: boolean;
  onClose: () => void;
  statuses: Record<CommunityPlatform, CommunityLoginStatus>;
  activePlatform: CommunityPlatform;
  onLogin: (platform: CommunityPlatform) => Promise<boolean>;
  onLogout: (platform: CommunityPlatform) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { getActiveColor, getHoverColor, getContrastTextColor } = useThemeColor();
  const titleColor = useColorModeValue("gray.800", "#ffffff");
  const descColor = useColorModeValue("gray.500", "#909090");
  const cardBg = useColorModeValue("white", "#161616");
  const borderColor = useColorModeValue("gray.200", "#2a2a2a");

  const [pending, setPending] = useState<CommunityPlatform | null>(null);

  const primaryBtn = {
    bg: getActiveColor(),
    color: getContrastTextColor(),
    _hover: { bg: getHoverColor() },
  };

  const current = statuses[activePlatform]?.logged_in ? activePlatform : null;
  const currentUser = current ? statuses[current].user : null;
  const currentMeta = current ? PLATFORM_META[current] : null;

  const handleLogin = async (platform: CommunityPlatform) => {
    setPending(platform);
    try {
      const ok = await onLogin(platform);
      if (ok) onClose();
    } finally {
      setPending(null);
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered size="md">
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent bg={useColorModeValue("white", "#000000")} borderRadius="2xl">
        <ModalHeader color={titleColor} pb={2}>
          {t("tools.community.loginTitle")}
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={6}>
          <VStack spacing={4} align="stretch">
            {current && currentUser && currentMeta ? (
              <>
                {/* 已登录：只展示当前账号，不提供另一个平台的切换入口 */}
                <VStack
                  spacing={3}
                  px={4}
                  py={5}
                  border="1px solid"
                  borderColor={currentMeta.color}
                  borderRadius="xl"
                  bg={cardBg}
                  align="center"
                >
                  <Icon as={currentMeta.icon} boxSize={8} color={currentMeta.color} />
                  <HStack spacing={2} justify="center" minW={0}>
                    <Avatar
                      size="sm"
                      src={currentUser.avatar_data ?? currentUser.avatar_url ?? undefined}
                      name={currentUser.login}
                      bg={getActiveColor()}
                      color={getContrastTextColor()}
                    />
                    <VStack align="start" spacing={0} minW={0}>
                      <Text fontSize="sm" fontWeight="semibold" color={titleColor}>
                        {currentMeta.label}
                      </Text>
                      <Text fontSize="xs" color="green.500" isTruncated>
                        {currentUser.login}
                      </Text>
                    </VStack>
                  </HStack>
                  <Button
                    size="sm"
                    w="full"
                    variant="outline"
                    colorScheme="red"
                    leftIcon={<Icon as={LogOut} boxSize={3.5} />}
                    onClick={() => void onLogout(current)}
                  >
                    {t("tools.community.logout")}
                  </Button>
                </VStack>
                <Text fontSize="xs" color={descColor} textAlign="center">
                  {t("tools.community.singleAccountHint")}
                </Text>
              </>
            ) : (
              <>
                <Text fontSize="sm" color={descColor}>
                  {t("tools.community.loginDesc")}
                </Text>
                <Grid templateColumns="repeat(2, 1fr)" gap={3}>
                  {(["gitee", "gitcode"] as CommunityPlatform[]).map((platform) => {
                    const meta = PLATFORM_META[platform];
                    const busy = pending === platform;
                    return (
                      <VStack
                        key={platform}
                        spacing={3}
                        px={3}
                        py={4}
                        border="1px solid"
                        borderColor={borderColor}
                        borderRadius="xl"
                        bg={cardBg}
                        align="center"
                        transition="border-color .15s ease, transform .15s ease"
                        _hover={{ transform: "translateY(-1px)" }}
                      >
                        <Icon as={meta.icon} boxSize={8} color={meta.color} />
                        <Text fontSize="sm" fontWeight="semibold" color={titleColor}>
                          {meta.label}
                        </Text>
                        <Button
                          size="sm"
                          w="full"
                          {...primaryBtn}
                          isDisabled={pending !== null && !busy}
                          isLoading={busy}
                          loadingText={t("tools.community.connecting")}
                          onClick={() => void handleLogin(platform)}
                        >
                          {t("tools.community.authorize")}
                        </Button>
                      </VStack>
                    );
                  })}
                </Grid>
                <Text fontSize="xs" color={descColor} textAlign="center">
                  {t("tools.community.loginHint")}
                </Text>
              </>
            )}
          </VStack>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
