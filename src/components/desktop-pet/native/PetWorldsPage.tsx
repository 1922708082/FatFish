import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Box,
  Button,
  HStack,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { getPetManifest, type PetWorldProvider } from "@/lib/pet/webui";

interface PetWorldsPageProps {
  onOpenGroup?: (groupId: string) => void;
  onOpenPrompts?: () => void;
}

const STATE_COLORS: Record<string, string> = {
  online: "green",
  active: "green",
  degraded: "orange",
  offline: "gray",
};

/** 世界：manifest 里的 World 列表、面板与提示词入口。 */
export function PetWorldsPage({ onOpenGroup, onOpenPrompts }: PetWorldsPageProps) {
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const cardBg = useColorModeValue("gray.50", "#141414");
  const [providers, setProviders] = useState<PetWorldProvider[]>([]);
  const [activeId, setActiveId] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const list = await getPetManifest();
      setProviders(list);
      setActiveId((prev) => prev || list[0]?.id || "");
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const active = providers.find((provider) => provider.id === activeId) ?? null;

  if (error && providers.length === 0) {
    return (
      <Text fontSize="sm" color={hintColor}>
        {error}
      </Text>
    );
  }

  if (providers.length === 0) {
    return (
      <Text fontSize="sm" color={hintColor}>
        正在读取世界列表…
      </Text>
    );
  }

  return (
    <HStack align="start" spacing={4} h="100%">
      <VStack align="stretch" spacing={1} w="200px" flexShrink={0} maxH="62vh" overflowY="auto">
        {providers.map((provider) => {
          const selected = provider.id === activeId;
          return (
            <Button
              key={provider.id}
              size="sm"
              variant="ghost"
              justifyContent="space-between"
              fontWeight={selected ? "semibold" : "normal"}
              bg={selected ? "whiteAlpha.200" : undefined}
              onClick={() => setActiveId(provider.id)}
            >
              <Text noOfLines={1}>{provider.label ?? provider.id}</Text>
              <Badge
                colorScheme={STATE_COLORS[provider.availability ?? ""] ?? "gray"}
                variant="subtle"
                borderRadius="full"
                px={1.5}
                ml={2}
              >
                {provider.availability ?? "?"}
              </Badge>
            </Button>
          );
        })}
      </VStack>

      <Box flex={1} minW={0} overflowY="auto" maxH="62vh">
        {active ? (
          <VStack align="stretch" spacing={3}>
            <Box>
              <Text fontSize="sm" fontWeight="semibold">
                {active.label ?? active.id}
              </Text>
              <Text fontSize="xs" color={hintColor}>
                {active.id}
              </Text>
            </Box>

            {active.lamps?.length ? (
              <HStack spacing={2} wrap="wrap">
                {active.lamps.map((lamp, index) => (
                  <Badge
                    key={`${lamp.label ?? index}`}
                    colorScheme={STATE_COLORS[lamp.state ?? ""] ?? "gray"}
                    variant="subtle"
                    borderRadius="full"
                    px={2}
                  >
                    {lamp.label ?? "状态"}：{lamp.hint ?? lamp.state ?? "?"}
                  </Badge>
                ))}
              </HStack>
            ) : null}

            {active.badges?.length ? (
              <HStack spacing={2} wrap="wrap">
                {active.badges.map((badge, index) => (
                  <Badge key={`${badge.label ?? index}`} variant="outline" borderRadius="full" px={2}>
                    {badge.label ?? ""} {badge.value ?? ""}
                  </Badge>
                ))}
              </HStack>
            ) : null}

            {active.panels?.length ? (
              <Box>
                <Text fontSize="sm" fontWeight="semibold" mb={1}>
                  面板
                </Text>
                <VStack align="stretch" spacing={1}>
                  {active.panels.map((panel) => (
                    <Box key={panel.id} bg={cardBg} borderRadius="lg" px={2} py={1.5}>
                      <Text fontSize="sm">{panel.title ?? panel.id}</Text>
                      {panel.description && (
                        <Text fontSize="xs" color={hintColor}>
                          {panel.description}
                        </Text>
                      )}
                    </Box>
                  ))}
                </VStack>
              </Box>
            ) : null}

            {active.configGroups?.length ? (
              <Box>
                <Text fontSize="sm" fontWeight="semibold" mb={1}>
                  配置
                </Text>
                <HStack spacing={2} wrap="wrap">
                  {active.configGroups.map((groupId) => (
                    <Button
                      key={groupId}
                      size="xs"
                      variant="outline"
                      onClick={() => onOpenGroup?.(groupId)}
                      isDisabled={!onOpenGroup}
                    >
                      {groupId}
                    </Button>
                  ))}
                </HStack>
              </Box>
            ) : null}

            {active.prompts?.length ? (
              <Box>
                <Text fontSize="sm" fontWeight="semibold" mb={1}>
                  提示词
                </Text>
                <VStack align="stretch" spacing={1}>
                  {active.prompts.map((prompt) => (
                    <HStack key={prompt.key} bg={cardBg} borderRadius="lg" px={2} py={1.5} justify="space-between">
                      <Box minW={0}>
                        <Text fontSize="sm" noOfLines={1}>
                          {prompt.title ?? prompt.key}
                        </Text>
                        {prompt.description && (
                          <Text fontSize="xs" color={hintColor} noOfLines={2}>
                            {prompt.description}
                          </Text>
                        )}
                      </Box>
                      <Button size="xs" variant="ghost" onClick={() => onOpenPrompts?.()} isDisabled={!onOpenPrompts}>
                        打开
                      </Button>
                    </HStack>
                  ))}
                </VStack>
              </Box>
            ) : null}
          </VStack>
        ) : (
          <Text fontSize="sm" color={hintColor}>
            选一个世界看看。
          </Text>
        )}
      </Box>
    </HStack>
  );
}
