import { useState } from "react";
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalFooter,
  ModalCloseButton,
  Button,
  VStack,
  HStack,
  Text,
  Spinner,
  Avatar,
  Input,
  Link,
  Divider,
  useColorModeValue,
  Icon,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { LogIn, LogOut, ShieldCheck } from "lucide-react";
import { useThemeColor } from "@/contexts/theme-color-context";
import type { CommunityLoginStatus } from "@/hooks/use-community-tools";

export function CommunityLoginDialog({
  isOpen,
  onClose,
  loginStatus,
  onOAuthLogin,
  onTokenLogin,
  onLogout,
  connecting,
}: {
  isOpen: boolean;
  onClose: () => void;
  loginStatus: CommunityLoginStatus;
  onOAuthLogin: () => Promise<boolean>;
  onTokenLogin: (token: string) => Promise<boolean>;
  onLogout: () => Promise<void>;
  connecting: boolean;
}) {
  const { t } = useTranslation();
  const { getActiveColor, getHoverColor, getContrastTextColor } = useThemeColor();
  const titleColor = useColorModeValue("gray.800", "#ffffff");
  const descColor = useColorModeValue("gray.500", "#ffffff");
  const inputBg = useColorModeValue("white", "#111111");
  const inputBorder = useColorModeValue("gray.200", "#333333");
  const [token, setToken] = useState("");
  const already = loginStatus.logged_in && loginStatus.user;

  const themePrimaryBtn = {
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
        <ModalBody>
          <VStack spacing={4} align="stretch">
            {already ? (
              <HStack spacing={3}>
                <Avatar
                  src={already.avatar_data ?? already.avatar_url ?? undefined}
                  name={already.login}
                  bg={getActiveColor()}
                  color={getContrastTextColor()}
                />
                <VStack align="start" spacing={0}>
                  <Text fontWeight="semibold" color={titleColor}>
                    {already.login}
                  </Text>
                  <Text fontSize="xs" color="green.500">
                    {t("tools.community.loggedIn")}
                  </Text>
                </VStack>
              </HStack>
            ) : (
              <>
                <Text fontSize="sm" color={descColor}>
                  {t("tools.community.loginDesc")}
                </Text>
                <Button
                  {...themePrimaryBtn}
                  isDisabled={connecting}
                  leftIcon={connecting ? <Spinner size="sm" /> : <Icon as={ShieldCheck} boxSize={4} />}
                  onClick={async () => {
                    const ok = await onOAuthLogin();
                    if (ok) onClose();
                  }}
                >
                  {connecting ? t("tools.community.connecting") : t("tools.community.authorize")}
                </Button>

                <Divider borderColor={inputBorder} />

                <Text fontSize="xs" color={descColor}>
                  {t("tools.community.tokenDesc")}
                </Text>
                <Input
                  type="password"
                  value={token}
                  onChange={(event) => setToken(event.target.value)}
                  placeholder={t("tools.community.tokenPlaceholder")}
                  bg={inputBg}
                  borderColor={inputBorder}
                  autoComplete="off"
                  size="sm"
                />
                <HStack justify="space-between">
                  <Link
                    href="https://gitee.com/profile/personal_access_tokens"
                    isExternal
                    fontSize="xs"
                    color={getActiveColor()}
                  >
                    {t("tools.community.tokenLink")}
                  </Link>
                  <Button
                    size="sm"
                    variant="ghost"
                    isDisabled={connecting || !token.trim()}
                    leftIcon={<Icon as={LogIn} boxSize={4} />}
                    onClick={async () => {
                      const ok = await onTokenLogin(token.trim());
                      if (ok) {
                        setToken("");
                        onClose();
                      }
                    }}
                  >
                    {t("tools.community.tokenSave")}
                  </Button>
                </HStack>
              </>
            )}
          </VStack>
        </ModalBody>
        {already && (
          <ModalFooter>
            <Button
              leftIcon={<Icon as={LogOut} boxSize={4} />}
              colorScheme="red"
              variant="ghost"
              onClick={async () => {
                await onLogout();
                onClose();
              }}
            >
              {t("tools.community.logout")}
            </Button>
          </ModalFooter>
        )}
      </ModalContent>
    </Modal>
  );
}
