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
  Spinner,
  Avatar,
  Icon,
  Box,
  Grid,
  useColorModeValue,
} from "@chakra-ui/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { LogIn, LogOut, Check } from "lucide-react";
import { useThemeColor } from "@/contexts/theme-color-context";
import type { CommunityLoginStatus, CommunityPlatform } from "@/hooks/use-community-tools";

/** 平台展示信息：品牌色与徽标文字（两个平台并排展示，登录任一个即可） */
const PLATFORM_META: Record<CommunityPlatform, { label: string; badge: string; color: string }> = {
  gitee: { label: "Gitee", badge: "G", color: "#C71D23" },
  gitcode: { label: "GitCode", badge: "GC", color: "#2468F2" },
};

export function CommunityLoginDialog({
  isOpen,
  onClose,
  statuses,
  onLogin,
  onLogout,
}: {
  isOpen: boolean;
  onClose: () => void;
  statuses: Record<CommunityPlatform, CommunityLoginStatus>;
  onLogin: (platform: CommunityPlatform) => Promise<boolean>;
  onLogout: (platform: CommunityPlatform) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { getActiveColor, getHoverColor, getContrastTextColor } = useThemeColor();
  const titleColor = useColorModeValue("gray.800", "#ffffff");
  const descColor = useColorModeValue("gray.500", "#909090");
  const cardBg = useColorModeValue("white", "#161616");
  const borderColor = useColorModeValue("gray.200", "#2a2a2a");

  // 正在授权的平台：只有被点的那张卡片显示转圈
  const [pending, setPending] = useState<CommunityPlatform | null>(null);

  const primaryBtn = {
    bg: getActiveColor(),
    color: getContrastTextColor(),
    _hover: { bg: getHoverColor() },
  };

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
            <Text fontSize="sm" color={descColor}>
              {t("tools.community.loginDesc")}
            </Text>

            <Grid templateColumns="repeat(2, 1fr)" gap={3}>
              {(["gitee", "gitcode"] as CommunityPlatform[]).map((platform) => {
                const meta = PLATFORM_META[platform];
                const status = statuses[platform];
                const user = status.logged_in ? status.user : null;
                const busy = pending === platform;
                return (
                  <VStack
                    key={platform}
                    spacing={3}
                    px={3}
                    py={4}
                    border="1px solid"
                    borderColor={user ? meta.color : borderColor}
                    borderRadius="xl"
                    bg={cardBg}
                    align="center"
                    justify="space-between"
                    minH="168px"
                    transition="border-color .15s ease, transform .15s ease"
                    _hover={{ transform: "translateY(-1px)" }}
                  >
                    <VStack spacing={2} align="center" minW={0} w="full">
                      <Box
                        w={9}
                        h={9}
                        borderRadius="lg"
                        display="flex"
                        alignItems="center"
                        justifyContent="center"
                        fontSize="xs"
                        fontWeight="bold"
                        color="#fff"
                        bg={meta.color}
                        flexShrink={0}
                      >
                        {meta.badge}
                      </Box>
                      <HStack spacing={1} justify="center">
                        <Text fontSize="sm" fontWeight="semibold" color={titleColor}>
                          {meta.label}
                        </Text>
                        {user && <Icon as={Check} boxSize={3.5} color="green.400" />}
                      </HStack>
                      {user ? (
                        <HStack spacing={2} justify="center" minW={0} w="full">
                          <Avatar
                            size="xs"
                            src={user.avatar_data ?? user.avatar_url ?? undefined}
                            name={user.login}
                            bg={getActiveColor()}
                            color={getContrastTextColor()}
                          />
                          <Text fontSize="xs" color="green.500" isTruncated>
                            {user.login}
                          </Text>
                        </HStack>
                      ) : (
                        <Text fontSize="xs" color={descColor}>
                          {t("tools.community.notLoggedIn")}
                        </Text>
                      )}
                    </VStack>

                    {user ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        colorScheme="red"
                        w="full"
                        leftIcon={<Icon as={LogOut} boxSize={3.5} />}
                        onClick={() => void onLogout(platform)}
                      >
                        {t("tools.community.logout")}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        w="full"
                        {...primaryBtn}
                        isDisabled={pending !== null && !busy}
                        isLoading={busy}
                        loadingText={t("tools.community.connecting")}
                        leftIcon={<Icon as={LogIn} boxSize={3.5} />}
                        onClick={() => void handleLogin(platform)}
                      >
                        {t("tools.community.authorize")}
                      </Button>
                    )}
                  </VStack>
                );
              })}
            </Grid>

            <Text fontSize="xs" color={descColor} textAlign="center">
              {t("tools.community.loginHint")}
            </Text>
          </VStack>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
