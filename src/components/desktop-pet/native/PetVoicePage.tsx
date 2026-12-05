import { useCallback, useEffect, useState } from "react";
import {
  Badge,
  Box,
  Button,
  FormControl,
  FormLabel,
  HStack,
  Input,
  Select,
  Switch,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { invokePetPanel } from "@/lib/pet/webui";

const PET_PAGE = "world:desktop-pet";
const ENGINES: { value: string; label: string }[] = [
  { value: "funasr", label: "FunASR（本地）" },
  { value: "whisper", label: "Whisper（本地）" },
  { value: "system", label: "系统识别" },
  { value: "api", label: "在线 API" },
];

interface VoiceState {
  enabled?: boolean;
  serviceEnabled?: boolean;
  engine?: string;
  engineSetting?: string;
  systemSupported?: boolean;
  server?: { phase?: string; percent?: number; message?: string };
  api?: { baseUrl?: string; model?: string; hasKey?: boolean };
}

/** 语音输入：识别开关、引擎与模型安装、在线识别 API，全部走桌宠自己的 voice 面板。 */
export function PetVoicePage() {
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const [state, setState] = useState<VoiceState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [apiKey, setApiKey] = useState("");

  const load = useCallback(async () => {
    try {
      const next = await invokePetPanel<VoiceState>(PET_PAGE, "voice", "state");
      setState(next);
      setBaseUrl((prev) => prev || next.api?.baseUrl || "");
      setModel((prev) => prev || next.api?.model || "");
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [load]);

  const run = async (method: string, args: unknown[] = []) => {
    setBusy(true);
    setError("");
    try {
      const next = await invokePetPanel<VoiceState>(PET_PAGE, "voice", method, args);
      setState(next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  if (!state) {
    return (
      <Text fontSize="sm" color={hintColor}>
        正在读取语音状态…
      </Text>
    );
  }

  const phase = state.server?.phase ?? "unknown";

  return (
    <VStack align="stretch" spacing={4}>
      <HStack justify="space-between">
        <HStack spacing={2}>
          <Text fontWeight="semibold">语音输入</Text>
          <Badge colorScheme={state.serviceEnabled === false ? "gray" : "green"} variant="subtle" borderRadius="full" px={2}>
            {state.serviceEnabled === false ? "已停止" : phase}
          </Badge>
        </HStack>
        <Switch
          isChecked={state.serviceEnabled !== false}
          isDisabled={busy}
          onChange={(event) => void run(event.target.checked ? "start" : "stop")}
        />
      </HStack>

      <FormControl>
        <FormLabel fontSize="sm" mb={1}>
          识别引擎
        </FormLabel>
        <Select
          size="sm"
          w="260px"
          value={state.engine ?? state.engineSetting ?? "funasr"}
          isDisabled={busy}
          onChange={(event) => void run("setEngine", [event.target.value])}
        >
          {ENGINES.map((item) => (
            <option key={item.value} value={item.value} disabled={item.value === "system" && state.systemSupported === false}>
              {item.label}
            </option>
          ))}
        </Select>
      </FormControl>

      <HStack spacing={2}>
        <Button size="xs" variant="outline" isLoading={busy} onClick={() => void run("install")}>
          下载并安装模型
        </Button>
        <Button size="xs" variant="ghost" isLoading={busy} onClick={() => void run("setEnabled", [state.enabled !== true])}>
          {state.enabled === true ? "关闭麦克风监听" : "打开麦克风监听"}
        </Button>
      </HStack>

      <Box>
        <Text fontSize="sm" fontWeight="semibold" mb={2}>
          在线识别 API
        </Text>
        <VStack align="stretch" spacing={2}>
          <Input size="sm" placeholder="接口地址，如 https://api.example.com/v1" value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} />
          <Input size="sm" placeholder="模型名，如 whisper-1" value={model} onChange={(event) => setModel(event.target.value)} />
          <Input size="sm" type="password" placeholder={state.api?.hasKey ? "已保存密钥，留空则不修改" : "API Key"} value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
          <Button
            size="xs"
            alignSelf="flex-start"
            variant="outline"
            isLoading={busy}
            onClick={() => void run("setApi", [{ baseUrl, model, key: apiKey || undefined }])}
          >
            保存接口配置
          </Button>
        </VStack>
      </Box>

      {error && (
        <Text fontSize="xs" color="red.400">
          {error}
        </Text>
      )}
      <Text fontSize="xs" color={hintColor}>
        引擎、麦克风与录音细节也可以在上面的「语音输入」配置页里调。
      </Text>
    </VStack>
  );
}
