import { useCallback, useEffect, useState } from "react";
import {
  Box,
  Button,
  HStack,
  Text,
  Textarea,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import {
  getPetPrompts,
  resetPetPrompt,
  savePetPrompt,
  type PetPromptDoc,
} from "@/lib/pet/webui";

/** 提示词：列出 Core 的提示词文件，原生编辑并保存。 */
export function PetPromptsPage() {
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const listBg = useColorModeValue("gray.50", "#141414");
  const [docs, setDocs] = useState<PetPromptDoc[]>([]);
  const [activeKey, setActiveKey] = useState("");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const list = await getPetPrompts();
      setDocs(list);
      setActiveKey((prev) => prev || list[0]?.key || "");
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const active = docs.find((doc) => doc.key === activeKey) ?? null;

  useEffect(() => {
    setDraft(active?.content ?? "");
    setNotice("");
  }, [active?.key, active?.content]);

  const save = async () => {
    if (!active) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await savePetPrompt(active.key, draft, active.revision);
      setNotice("已保存，下一轮对话生效");
      await load();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (!active) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await resetPetPrompt(active.key);
      setNotice("已恢复默认内容");
      await load();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  if (docs.length === 0) {
    return (
      <Text fontSize="sm" color={hintColor}>
        {error || "没有可编辑的提示词。"}
      </Text>
    );
  }

  return (
    <HStack align="start" spacing={4} h="100%">
      <VStack align="stretch" spacing={1} w="220px" flexShrink={0} bg={listBg} borderRadius="xl" p={2} maxH="64vh" overflowY="auto">
        {docs.map((doc) => (
          <Button
            key={doc.key}
            size="sm"
            variant="ghost"
            justifyContent="flex-start"
            fontWeight={doc.key === activeKey ? "semibold" : "normal"}
            bg={doc.key === activeKey ? "whiteAlpha.200" : undefined}
            onClick={() => setActiveKey(doc.key)}
          >
            {doc.title}
          </Button>
        ))}
      </VStack>

      <VStack align="stretch" spacing={2} flex={1} minW={0}>
        <Text fontSize="sm" fontWeight="semibold">
          {active?.title}
        </Text>
        {active?.description && (
          <Text fontSize="xs" color={hintColor}>
            {active.description}
          </Text>
        )}
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          minH="46vh"
          fontSize="sm"
          fontFamily="mono"
          resize="vertical"
        />
        <HStack spacing={2}>
          <Button size="sm" colorScheme="blue" isLoading={busy} onClick={() => void save()}>
            保存
          </Button>
          <Button size="sm" variant="outline" isLoading={busy} onClick={() => void reset()}>
            恢复默认
          </Button>
          {notice && (
            <Text fontSize="xs" color="green.400">
              {notice}
            </Text>
          )}
          {error && (
            <Text fontSize="xs" color="red.400">
              {error}
            </Text>
          )}
        </HStack>
      </VStack>
    </HStack>
  );
}
