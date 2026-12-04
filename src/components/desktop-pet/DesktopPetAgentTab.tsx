import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AlertDialog,
  AlertDialogBody,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  AlertIcon,
  Badge,
  Box,
  Button,
  Divider,
  FormControl,
  FormLabel,
  HStack,
  Input,
  Modal,
  ModalBody,
  ModalCloseButton,
  ModalContent,
  ModalFooter,
  ModalHeader,
  ModalOverlay,
  Switch,
  Text,
  Textarea,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { useDynamicIsland } from "@/components/ui/dynamic-island";
import { PetSelect } from "@/components/desktop-pet/pet-select";
import { open } from "@tauri-apps/plugin-dialog";
import { useTranslation } from "react-i18next";
import { useThemeColor } from "@/contexts/theme-color-context";
import { hexToRgba } from "@/lib/color-utils";
import {
  cancelPetAgent,
  clearPetAgentWorkspace,
  connectPetAgent,
  createPetAgentWorkspace,
  detectPetAgentHarnesses,
  disconnectPetAgent,
  getPendingPetAgentPermission,
  getPetAgentHarnesses,
  getPetAgentPersona,
  getPetAgentStatus,
  newPetAgentConversation,
  openPetAgentWorkspace,
  reconnectPetAgent,
  respondPetAgentPermission,
  selectPetAgentHarness,
  setPetAgentConfiguration,
  setPetAgentEnabled,
  setPetAgentPuppetMode,
  setPetAgentPersona,
  type PetAgentHarness,
  type PetAgentPermission,
  type PetAgentStatus,
} from "@/lib/pet/agent";

interface DesktopPetAgentTabProps {
  connected: boolean;
  pipeName: string;
  token: string;
}

const CATEGORY_KEYS: Record<string, string> = {
  model: "desktopPet.agent.categoryModel",
  mode: "desktopPet.agent.categoryMode",
  thought_level: "desktopPet.agent.categoryThoughtLevel",
};

export function DesktopPetAgentTab({ connected, pipeName, token }: DesktopPetAgentTabProps) {
  const { t } = useTranslation();
  const island = useDynamicIsland("settings");
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmText?: string;
    onConfirm: () => void;
    onCancel: () => void;
  } | null>(null);
  const [textState, setTextState] = useState<{
    title: string;
    placeholder: string;
    value: string;
    onConfirm: (value: string) => void;
    onCancel: () => void;
  } | null>(null);

  const askConfirm = (options: { title: string; message: string; confirmText?: string }) =>
    new Promise<boolean>((resolve) => {
      setConfirmState({
        ...options,
        onConfirm: () => {
          setConfirmState(null);
          resolve(true);
        },
        onCancel: () => {
          setConfirmState(null);
          resolve(false);
        },
      });
    });

  const askText = (title: string, placeholder: string, initial: string) =>
    new Promise<string | null>((resolve) => {
      setTextState({
        title,
        placeholder,
        value: initial,
        onConfirm: (value) => {
          setTextState(null);
          resolve(value);
        },
        onCancel: () => {
          setTextState(null);
          resolve(null);
        },
      });
    });
  const hintColor = useColorModeValue("gray.500", "whiteAlpha.700");
  const mutedColor = useColorModeValue("gray.400", "whiteAlpha.600");
  const softBadgeText = useColorModeValue("gray.800", "white");
  const { getActiveColor, getHoverColor, getContrastTextColor, getBorderColor, config } = useThemeColor();
  const accentButtonProps = {
    bg: getActiveColor(),
    color: getContrastTextColor(),
    _hover: { bg: getHoverColor() },
  };
  const accentSwitchSx = {
    "& .chakra-switch__track[data-checked]": { bg: getActiveColor() },
  };
  const [status, setStatus] = useState<PetAgentStatus | null>(null);
  const [harnesses, setHarnesses] = useState<PetAgentHarness[]>([]);
  const [selectedHarness, setSelectedHarness] = useState("codex");
  const [workspace, setWorkspace] = useState("");
  const [persona, setPersona] = useState("");
  const [personaPath, setPersonaPath] = useState("");
  const [pendingPermission, setPendingPermission] = useState<PetAgentPermission | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    if (!connected || !pipeName || !token) return;
    try {
      const [nextStatus, permission] = await Promise.all([
        getPetAgentStatus(pipeName, token),
        getPendingPetAgentPermission(pipeName, token),
      ]);
      setStatus(nextStatus);
      setSelectedHarness(nextStatus.harnessId);
      setWorkspace(nextStatus.workspace);
      setPendingPermission(permission);
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [connected, pipeName, token]);

  useEffect(() => {
    if (!connected || !pipeName || !token) {
      setStatus(null);
      setHarnesses([]);
      return;
    }

    let cancelled = false;

    const load = async () => {
      try {
        const [nextStatus, nextHarnesses] = await Promise.all([
          getPetAgentStatus(pipeName, token),
          getPetAgentHarnesses(pipeName, token),
        ]);
        if (cancelled) return;
        setStatus(nextStatus);
        setHarnesses(nextHarnesses);
        setSelectedHarness(nextStatus.harnessId);
        setWorkspace(nextStatus.workspace);
        setError("");
      } catch (cause) {
        if (!cancelled) setError(String(cause));
      }

      try {
        const personaInfo = await getPetAgentPersona(pipeName, token);
        if (!cancelled) {
          setPersona(personaInfo.text);
          setPersonaPath(personaInfo.path);
        }
      } catch {
        /* Agent 未连接时没有人设 */
      }
    };

    void load();
    const timer = window.setInterval(async () => {
      if (cancelled) return;
      try {
        const [nextStatus, permission] = await Promise.all([
          getPetAgentStatus(pipeName, token),
          getPendingPetAgentPermission(pipeName, token),
        ]);
        if (!cancelled) {
          setStatus(nextStatus);
          setWorkspace(nextStatus.workspace);
          setPendingPermission(permission);
        }
      } catch {
        /* 忽略单次轮询失败 */
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connected, pipeName, token]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      await refresh();
      island({ title: success, status: "success", duration: 1800 });
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4500 });
    } finally {
      setBusy(false);
    }
  };

  const handleEnabled = async (enabled: boolean) => {
    if (enabled) {
      const accepted = await askConfirm({
        title: t("desktopPet.agent.enableAgentTitle"),
        message: t("desktopPet.agent.enableAgentMessage"),
        confirmText: t("desktopPet.agent.enable"),
      });
      if (!accepted) return;
    }
    await run(
      () => setPetAgentEnabled(pipeName, token, enabled, enabled),
      enabled ? t("desktopPet.agent.enabledToast") : t("desktopPet.agent.disabledToast")
    );
  };

  const handleHarness = async (harnessId: string) => {
    setSelectedHarness(harnessId);
    await run(() => selectPetAgentHarness(pipeName, token, harnessId), t("desktopPet.agent.harnessSwitched"));
  };

  const handleDetect = async () => {
    setBusy(true);
    try {
      const next = await detectPetAgentHarnesses(pipeName, token);
      setHarnesses(next);
      island({ title: t("desktopPet.agent.detectedToast"), status: "success", duration: 1800 });
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWorkspace = async () => {
    const name = await askText(
      t("desktopPet.agent.newWorkspaceTitle"),
      t("desktopPet.agent.newWorkspacePlaceholder"),
      t("desktopPet.agent.newWorkspaceDefault")
    );
    if (!name) return;
    const parent = await open({ directory: true, multiple: false });
    if (typeof parent !== "string") return;
    await run(
      () => createPetAgentWorkspace(pipeName, token, parent, name),
      t("desktopPet.agent.workspaceCreated")
    );
  };

  const handleOpenWorkspace = async () => {
    const picked = await open({ directory: true, multiple: false });
    if (typeof picked !== "string") return;
    await run(
      () => openPetAgentWorkspace(pipeName, token, picked),
      t("desktopPet.agent.workspaceSwitched")
    );
  };

  const handleClearWorkspace = async () => {
    if (!workspace) return;
    const accepted = await askConfirm({
      title: t("desktopPet.agent.clearWorkspaceTitle"),
      message: t("desktopPet.agent.clearWorkspaceMessage", { path: workspace }),
      confirmText: t("desktopPet.agent.clear"),
    });
    if (!accepted) return;
    await run(
      () => clearPetAgentWorkspace(pipeName, token, workspace, true),
      t("desktopPet.agent.workspaceCleared")
    );
  };

  const handleSavePersona = async () => {
    const text = persona;
    await run(async () => {
      await setPetAgentPersona(pipeName, token, text);
      // 回读校验：运行时若把人设重置回模板，这里会直接报错而不是"假成功"
      const info = await getPetAgentPersona(pipeName, token);
      setPersona(info.text);
      setPersonaPath(info.path);
      if (info.text.trim() !== text.trim()) {
        throw new Error(t("desktopPet.agent.personaNotApplied"));
      }
      // 联动 Harness 只在进程启动时加载技能目录，光新开对话仍会沿用旧人设。
      // 所以先重连（重启 Agent 进程重新读 persona.md），等它就绪后再新开一段对话。
      let reconnected = false;
      try {
        await reconnectPetAgent(pipeName, token);
        for (let i = 0; i < 20; i += 1) {
          const next = await getPetAgentStatus(pipeName, token);
          if (next.connected) {
            reconnected = true;
            break;
          }
          await new Promise((resolve) => window.setTimeout(resolve, 500));
        }
      } catch {
        /* 重连失败也保留已写入的人设，下次连接时会重新读取 */
      }
      if (reconnected) {
        // 重连后 Skill 目录可能被运行时重新生成，再回读一次确认人设还在
        const after = await getPetAgentPersona(pipeName, token);
        setPersona(after.text);
        setPersonaPath(after.path);
        if (after.text.trim() !== text.trim()) {
          throw new Error(t("desktopPet.agent.personaNotApplied"));
        }
        await newPetAgentConversation(pipeName, token);
      }
    }, t("desktopPet.agent.personaSaved"));
  };

  const handleConfig = async (optionId: string, value: string) => {
    await run(
      () => setPetAgentConfiguration(pipeName, token, optionId, value),
      t("desktopPet.agent.configUpdated")
    );
  };

  const handlePermission = async (optionId: string | null) => {
    if (!pendingPermission) return;
    const requestId = pendingPermission.requestId;
    setPendingPermission(null);
    try {
      await respondPetAgentPermission(pipeName, token, requestId, optionId);
    } catch (cause) {
      island({ title: String(cause), status: "error", duration: 4000 });
    }
  };

  if (!connected) {
    return (
      <Box
        borderRadius="lg"
        borderWidth="1px"
        borderColor={hexToRgba(config.primaryColor, 0.35)}
        bg={hexToRgba(config.primaryColor, 0.1)}
        px={4}
        py={3}
      >
        <Text fontSize="sm">{t("desktopPet.agent.notConnectedHint")}</Text>
      </Box>
    );
  }

  return (
    <VStack align="stretch" spacing={4}>
      {error && (
        <Alert status="error" borderRadius="lg">
          <AlertIcon />
          {error}
        </Alert>
      )}

      <HStack justify="space-between" align="center">
        <Box>
          <Text fontWeight="semibold">{t("desktopPet.agent.title")}</Text>
          <Text fontSize="sm" color={hintColor}>
            {status?.status || t("desktopPet.agent.statusDisconnected")} ·{" "}
            {status?.detail || t("desktopPet.agent.statusHint")}
          </Text>
        </Box>
        <Switch
          isChecked={status?.enabled ?? false}
          onChange={(event) => void handleEnabled(event.target.checked)}
          isDisabled={busy}
          sx={accentSwitchSx}
        />
      </HStack>

      <HStack wrap="wrap">
        <Badge colorScheme={status?.connected ? "green" : "gray"}>
          {status?.connected ? t("desktopPet.agent.connected") : t("desktopPet.agent.disconnected")}
        </Badge>
        {status?.busy && (
          <Badge bg={getBorderColor()} color={softBadgeText}>
            {t("desktopPet.agent.busy")}
          </Badge>
        )}
        {status?.puppetMode && <Badge colorScheme="purple">{t("desktopPet.agent.puppetBadge")}</Badge>}
        {status?.aiPausedOnBattery && (
          <Badge colorScheme="orange">{t("desktopPet.agent.batteryPaused")}</Badge>
        )}
      </HStack>

      <FormControl>
        <FormLabel>{t("desktopPet.agent.harness")}</FormLabel>
        <HStack>
          <Box flex={1}>
            <PetSelect
              value={selectedHarness}
              placeholder={t("desktopPet.agent.selectHarness")}
              options={harnesses.map((harness) => ({
                value: harness.id,
                label: `${harness.name}${
                  harness.detected
                    ? ` · ${t("desktopPet.agent.detected")}`
                    : harness.requiresSetup
                      ? ` · ${t("desktopPet.agent.requiresSetup")}`
                      : ` · ${t("desktopPet.agent.notDetected")}`
                }`,
              }))}
              onChange={(value) => void handleHarness(value)}
              isDisabled={busy}
            />
          </Box>
          <Button variant="outline" onClick={handleDetect} isLoading={busy}>
            {t("desktopPet.agent.detectAgain")}
          </Button>
        </HStack>
      </FormControl>

      <HStack wrap="wrap">
        <Button
          {...accentButtonProps}
          onClick={() => void run(() => connectPetAgent(pipeName, token), t("desktopPet.agent.connectRequested"))}
          isLoading={busy}
        >
          {t("desktopPet.agent.connect")}
        </Button>
        <Button
          variant="outline"
          onClick={() => void run(() => reconnectPetAgent(pipeName, token), t("desktopPet.agent.reconnectRequested"))}
          isLoading={busy}
        >
          {t("desktopPet.agent.reconnect")}
        </Button>
        <Button
          variant="outline"
          onClick={() => void run(() => disconnectPetAgent(pipeName, token), t("desktopPet.agent.disconnectedToast"))}
          isLoading={busy}
          isDisabled={!status?.connected}
        >
          {t("desktopPet.agent.disconnect")}
        </Button>
        <Button
          variant="outline"
          onClick={() => void run(() => newPetAgentConversation(pipeName, token), t("desktopPet.agent.newConversationToast"))}
          isLoading={busy}
        >
          {t("desktopPet.agent.newConversation")}
        </Button>
        <Button
          variant="ghost"
          onClick={() => void run(() => cancelPetAgent(pipeName, token), t("desktopPet.agent.cancelRequestedToast"))}
          isLoading={busy}
        >
          {t("desktopPet.agent.cancelRequest")}
        </Button>
      </HStack>

      <HStack justify="space-between">
        <Text fontSize="sm" color={hintColor}>
          {t("desktopPet.agent.puppetHint")}
        </Text>
        <Switch
          isChecked={status?.puppetMode ?? false}
          onChange={(event) => {
            const enabled = event.target.checked;
            void (async () => {
              if (enabled) {
                const accepted = await askConfirm({
                  title: t("desktopPet.agent.enablePuppetTitle"),
                  message: t("desktopPet.agent.enablePuppetMessage"),
                  confirmText: t("desktopPet.agent.enable"),
                });
                if (!accepted) return;
              }
              await run(
                () => setPetAgentPuppetMode(pipeName, token, enabled, enabled),
                enabled ? t("desktopPet.agent.puppetOn") : t("desktopPet.agent.puppetOff")
              );
            })();
          }}
          isDisabled={busy}
          sx={accentSwitchSx}
        />
      </HStack>

      {(status?.configuration.options.length ?? 0) > 0 && (
        <Box>
          <Divider mb={3} />
          <Text fontWeight="semibold" mb={2}>
            {t("desktopPet.agent.modelAndPermissions")}
          </Text>
          <VStack align="stretch" spacing={3}>
            {status?.configuration.options.map((option) => (
              <FormControl key={option.id}>
                <FormLabel fontSize="sm">
                  {t(CATEGORY_KEYS[option.category] ?? option.category)} · {option.name}
                </FormLabel>
                {option.type === "boolean" ? (
                  <Switch
                    isChecked={option.currentValue === "true"}
                    onChange={(event) => void handleConfig(option.id, event.target.checked ? "true" : "false")}
                    isDisabled={busy || !option.method}
                    sx={accentSwitchSx}
                  />
                ) : (
                  <PetSelect
                    value={option.currentValue}
                    options={option.choices.map((choice) => ({
                      value: choice.value,
                      label: choice.name,
                      group: choice.group || undefined,
                    }))}
                    onChange={(value) => void handleConfig(option.id, value)}
                    isDisabled={busy || !option.method}
                  />
                )}
                {option.description && (
                  <Text fontSize="xs" color={mutedColor} mt={1}>
                    {option.description}
                  </Text>
                )}
              </FormControl>
            ))}
          </VStack>
        </Box>
      )}

      <Divider />
      <Box>
        <Text fontWeight="semibold" mb={2}>
          {t("desktopPet.agent.workspace")}
        </Text>
        <Text fontSize="sm" color={hintColor} wordBreak="break-all" mb={2}>
          {workspace || t("desktopPet.agent.workspacePlaceholder")}
        </Text>
        <HStack wrap="wrap">
          <Button size="sm" variant="outline" onClick={handleCreateWorkspace} isLoading={busy}>
            {t("desktopPet.agent.new")}
          </Button>
          <Button size="sm" variant="outline" onClick={handleOpenWorkspace} isLoading={busy}>
            {t("desktopPet.agent.open")}
          </Button>
          <Button size="sm" variant="ghost" colorScheme="red" onClick={handleClearWorkspace} isLoading={busy}>
            {t("desktopPet.agent.clear")}
          </Button>
        </HStack>
      </Box>

      <Divider />
      <Box>
        <Text fontWeight="semibold" mb={2}>
          {t("desktopPet.agent.persona")}
        </Text>
        <Text fontSize="xs" color={mutedColor} mb={2} wordBreak="break-all">
          {personaPath || t("desktopPet.agent.personaPathPlaceholder")}
        </Text>
        <Textarea
          value={persona}
          onChange={(event) => setPersona(event.target.value)}
          minH="120px"
          placeholder={t("desktopPet.agent.personaPlaceholder")}
          isDisabled={busy || !status?.connected}
        />
        <Button mt={2} size="sm" {...accentButtonProps} onClick={handleSavePersona} isLoading={busy} isDisabled={!status?.connected}>
          {t("desktopPet.agent.savePersona")}
        </Button>
      </Box>

      <Modal isOpen={Boolean(pendingPermission)} onClose={() => handlePermission(null)} size="lg" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{pendingPermission?.title || t("desktopPet.agent.permissionTitle")}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Text whiteSpace="pre-wrap" fontSize="sm" maxH="320px" overflowY="auto">
              {pendingPermission?.detail || ""}
            </Text>
          </ModalBody>
          <ModalFooter flexWrap="wrap" gap={2}>
            {pendingPermission?.options.map((option) => (
              <Button key={option.id} size="sm" onClick={() => handlePermission(option.id)}>
                {option.name}
              </Button>
            ))}
            <Button size="sm" variant="ghost" onClick={() => handlePermission(null)}>
              {t("desktopPet.agent.deny")}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      <AlertDialog
        isOpen={Boolean(confirmState)}
        leastDestructiveRef={cancelRef}
        onClose={() => confirmState?.onCancel()}
        isCentered
      >
        <AlertDialogOverlay>
          <AlertDialogContent>
            <AlertDialogHeader fontSize="lg" fontWeight="bold">
              {confirmState?.title}
            </AlertDialogHeader>
            <AlertDialogBody whiteSpace="pre-wrap">{confirmState?.message}</AlertDialogBody>
            <AlertDialogFooter>
              <Button ref={cancelRef} variant="ghost" onClick={() => confirmState?.onCancel()}>
                {t("common.cancel")}
              </Button>
              <Button {...accentButtonProps} ml={3} onClick={() => confirmState?.onConfirm()}>
                {confirmState?.confirmText ?? t("desktopPet.common.confirm")}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialogOverlay>
      </AlertDialog>

      <Modal isOpen={Boolean(textState)} onClose={() => textState?.onCancel()} size="md" isCentered>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{textState?.title}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Input
              value={textState?.value ?? ""}
              placeholder={textState?.placeholder}
              onChange={(event) => {
                const value = event.target.value;
                setTextState((prev) => (prev ? { ...prev, value } : prev));
              }}
            />
          </ModalBody>
          <ModalFooter>
            <Button variant="ghost" onClick={() => textState?.onCancel()}>
              {t("common.cancel")}
            </Button>
            <Button
              {...accentButtonProps}
              ml={3}
              onClick={() => textState?.onConfirm((textState?.value ?? "").trim())}
            >
              {t("desktopPet.common.confirm")}
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>
    </VStack>
  );
}
