import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Box,
  Divider,
  FormControl,
  FormLabel,
  HStack,
  Input,
  NumberDecrementStepper,
  NumberIncrementStepper,
  NumberInput,
  NumberInputField,
  NumberInputStepper,
  Select,
  Switch,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { useThemeColor } from "@/contexts/theme-color-context";
import {
  getPetConfig,
  getPetConfigOptions,
  savePetConfig,
  type PetConfigField,
  type PetConfigGroupEntry,
} from "@/lib/pet/webui";

interface PetConfigPageProps {
  groupId: string;
}

/** 把 Core 给的配置 schema 直接渲染成原生表单：开关、数字、枚举、文本。 */
export function PetConfigPage({ groupId }: PetConfigPageProps) {
  const { getActiveColor } = useThemeColor();
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const [entry, setEntry] = useState<PetConfigGroupEntry | null>(null);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [options, setOptions] = useState<Record<string, { value: string; label: string }[]>>({});

  const load = useCallback(async () => {
    try {
      const config = await getPetConfig();
      const found = config.groups.find((item) => item.group.id === groupId) ?? null;
      setEntry(found);
      setValues(found?.values ?? {});
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  const properties = useMemo(() => entry?.group.schema.properties ?? {}, [entry]);

  // 语言的候选来自 /api/config/options/<name>
  useEffect(() => {
    let cancelled = false;
    const dynamic = Object.entries(properties).filter(([, field]) => field["x-options"]);
    for (const [key, field] of dynamic) {
      void getPetConfigOptions(field["x-options"] as string)
        .then((raw) => {
          if (cancelled) return;
          const list = Array.isArray(raw) ? raw : (raw as { options?: unknown[] })?.options;
          if (!Array.isArray(list)) return;
          const mapped = list.map((item) => {
            if (typeof item === "string") return { value: item, label: item };
            const option = item as { value?: unknown; label?: unknown; id?: unknown; name?: unknown };
            const value = String(option.value ?? option.id ?? "");
            return { value, label: String(option.label ?? option.name ?? value) };
          });
          setOptions((prev) => ({ ...prev, [key]: mapped }));
        })
        .catch(() => undefined);
    }
    return () => {
      cancelled = true;
    };
  }, [properties]);

  const commit = async (key: string, value: unknown) => {
    setSaving(key);
    setError("");
    try {
      await savePetConfig(groupId, { [key]: value });
      setValues((prev) => ({ ...prev, [key]: value }));
    } catch (cause) {
      setError(String(cause));
    } finally {
      setSaving(null);
    }
  };

  if (error) {
    return (
      <Text fontSize="sm" color="red.400">
        {error}
      </Text>
    );
  }

  if (!entry) {
    return (
      <Text fontSize="sm" color={hintColor}>
        正在读取配置…
      </Text>
    );
  }

  const keys = Object.keys(properties);
  if (keys.length === 0) {
    return (
      <Text fontSize="sm" color={hintColor}>
        这一页没有可调项。
      </Text>
    );
  }

  return (
    <VStack align="stretch" spacing={0}>
      <Box pb={2}>
        <Text fontSize="md" fontWeight="semibold">
          {entry.group.schema.title ?? groupId}
        </Text>
        {entry.group.schema.description && (
          <Text fontSize="xs" color={hintColor}>
            {entry.group.schema.description}
          </Text>
        )}
      </Box>
      {keys.map((key) => {
        const field = properties[key];
        const value = values[key];
        const label = field.title ?? key;
        const note = field.description;
        const suffix = field["x-suffix"] ?? "";
        const busy = saving === key;

        let control: React.ReactNode;
        if (field.type === "boolean") {
          control = (
            <Switch
              isChecked={value === true}
              isDisabled={busy}
              colorScheme="blue"
              onChange={(event) => void commit(key, event.target.checked)}
            />
          );
        } else if (field.type === "integer" || field.type === "number") {
          const scale = field["x-scale"] ?? 1;
          const raw = typeof value === "number" ? value : Number(value ?? 0);
          const shown = scale === 1 ? raw : Number((raw / scale).toFixed(2));
          control = (
            <NumberInput
              size="sm"
              w="170px"
              value={shown}
              min={field.minimum}
              max={field.maximum}
              isDisabled={busy}
              onChange={(_, number) => {
                if (Number.isNaN(number)) return;
                void commit(key, scale === 1 ? number : Math.round(number * scale));
              }}
            >
              <NumberInputField />
              <NumberInputStepper>
                <NumberIncrementStepper />
                <NumberDecrementStepper />
              </NumberInputStepper>
            </NumberInput>
          );
        } else if (field.enum?.length) {
          control = (
            <Select
              size="sm"
              w="220px"
              value={String(value ?? "")}
              isDisabled={busy}
              onChange={(event) => void commit(key, event.target.value)}
            >
              {field.enum.map((item, index) => (
                <option key={String(item)} value={String(item)}>
                  {field.enumNames?.[index] ?? String(item)}
                </option>
              ))}
            </Select>
          );
        } else if (field["x-options"]) {
          const list = options[key] ?? [];
          control = (
            <Select
              size="sm"
              w="220px"
              value={String(value ?? "")}
              isDisabled={busy || list.length === 0}
              onChange={(event) => void commit(key, event.target.value)}
            >
              {list.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </Select>
          );
        } else {
          control = (
            <Input
              size="sm"
              w="260px"
              defaultValue={String(value ?? "")}
              isDisabled={busy}
              onBlur={(event) => {
                if (event.target.value !== String(value ?? "")) void commit(key, event.target.value);
              }}
            />
          );
        }

        return (
          <Box key={key}>
            <FormControl py={1}>
              <HStack justify="space-between" align="start" spacing={4}>
                <Box minW={0}>
                  <FormLabel fontSize="sm" fontWeight="medium" mb={0}>
                    {label}
                    {field["x-hot"] && (
                      <Text as="span" fontSize="xs" color={getActiveColor()} ml={2}>
                        立即生效
                      </Text>
                    )}
                  </FormLabel>
                  {note && (
                    <Text fontSize="xs" color={hintColor} mt={0.5}>
                      {note}
                    </Text>
                  )}
                </Box>
                <HStack spacing={1} flexShrink={0}>
                  {control}
                  {suffix && (
                    <Text fontSize="xs" color={hintColor}>
                      {suffix}
                    </Text>
                  )}
                </HStack>
              </HStack>
            </FormControl>
            {keys[keys.length - 1] !== key && <Divider borderColor="whiteAlpha.200" />}
          </Box>
        );
      })}
    </VStack>
  );
}
