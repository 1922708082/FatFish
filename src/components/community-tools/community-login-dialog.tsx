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
  useColorModeValue,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { LogIn, LogOut } from "lucide-react";
import { useThemeColor } from "@/contexts/theme-color-context";
import type { CommunityLoginStatus, CommunityPlatform } from "@/hooks/use-community-tools";

const PLATFORM_LABEL: Record<CommunityPlatform, string> = {
  gitee: "Gitee",
  gitcode: "GitCode",
};

export function CommunityLoginDialog({
  isOpen,
  onClose,
  statuses,
  onLogin,
  onLogout,
  connecting,
}: {
  isOpen: boolean;
  onClose: () => void;
  statuses: Record<CommunityPlatform, CommunityLoginStatus>;
  onLogin: (platform: CommunityPlatform) => Promise<boolean>;
  onLogout: (platform: CommunityPlatform) => Promise<void>;
  connecting: boolean;
}) {
  const { t } = useTranslation();
  const { getActiveColor, getHoverColor, getContrastTextColor } = useThemeColor();
  const titleColor = useColorModeValue("gray.800", "#ffffff");
  const descColor = useColorModeValue("gray.500", "#ffffff");
  const rowBg = useColorModeValue("gray.50", "#111111");
  const borderColor = useColorModeValue("gray.200", "#333333");

  const primaryBtn = {
    bg: getActiveColor(),
    color: getContrastTextColor(),
    _hover: { bg: getHoverColor() },
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} isCentered>
      <ModalOverlay backdropFilter="blur(4px)" />
      <ModalContent bg={useColorModeValue("white", "#000000")}>
        <ModalHeader color={titleColor}>{t("tools.community.loginTitle")}</ModalHeader>
        <ModalCloseButton />
        <ModalBody pb={6}>
          <VStack spacing={3} align="stretch">
            <Text fontSize="sm" color={descColor} mb={1}>
              {t("tools.community.loginDesc")}
            </Text>
            {(["gitee", "gitcode"] as CommunityPlatform[]).map((platform) => {
              const status = statuses[platform];
              const user = status.logged_in ? status.user : null;
              return (
                <HStack
                  key={platform}
                  px={3}
                  py={2.5}
                  border="1px solid"
                  borderColor={borderColor}
                  borderRadius="md"
                  bg={rowBg}
                  justify="space-between"
                  spacing={3}
                >
                  <HStack spacing={3} minW={0}>
                    {user ? (
                      <Avatar
                        size="sm"
                        src={user.avatar_data ?? user.avatar_url ?? undefined}
                        name={user.login}
                        bg={getActiveColor()}
                        color={getContrastTextColor()}
                      />
                    ) : (
                      <Icon as={LogIn} boxSize={5} color={descColor} />
                    )}
                    <VStack align="start" spacing={0} minW={0}>
                      <Text fontSize="sm" fontWeight="medium" color={titleColor}>
                        {PLATFORM_LABEL[platform]}
                      </Text>
                      <Text fontSize="xs" color={user ? "green.500" : descColor} isTruncated>
                        {user ? user.login : t("tools.community.notLoggedIn")}
                      </Text>
                    </VStack>
                  </HStack>
                  {user ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      colorScheme="red"
                      leftIcon={<Icon as={LogOut} boxSize={3.5} />}
                      onClick={() => void onLogout(platform)}
                    >
                      {t("tools.community.logout")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      {...primaryBtn}
                      isDisabled={connecting}
                      leftIcon={connecting ? <Spinner size="xs" /> : <Icon as={LogIn} boxSize={3.5} />}
                      onClick={async () => {
                        const ok = await onLogin(platform);
                        if (ok) onClose();
                      }}
                    >
                      {t("tools.community.authorize")}
                    </Button>
                  )}
                </HStack>
              );
            })}
            <Text fontSize="xs" color={descColor} mt={1}>
              {t("tools.community.loginHint")}
            </Text>
          </VStack>
        </ModalBody>
      </ModalContent>
    </Modal>
  );
}
