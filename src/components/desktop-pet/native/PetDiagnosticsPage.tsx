import { useCallback, useEffect, useRef, useState } from "react";
import {
  Badge,
  Box,
  Button,
  HStack,
  Table,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { getPetBridgePort, petWebuiRequest } from "@/lib/pet/webui";

const PHASE_LABELS: Record<string, string> = {
  idle: "空闲",
  delivering: "投递事件",
  model: "等待模型",
  tools: "执行工具",
  backoff: "退避重试",
  handoff: "交接中",
};

interface ContextRecord {
  role?: string;
  type?: string;
  content?: unknown;
  tool_calls?: unknown[];
  [key: string]: unknown;
}

interface SessionStat {
  id?: string;
  label?: string;
  messages?: number;
  tokens?: number;
  [key: string]: unknown;
}

function preview(record: ContextRecord): string {
  const content = record.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content
      .map((part) => (part && typeof part === "object" ? String((part as { text?: unknown }).text ?? "") : String(part)))
      .filter(Boolean);
    if (parts.length) return parts.join(" ");
  }
  if (content !== undefined) {
    try {
      return JSON.stringify(content).slice(0, 300);
    } catch {
      return "";
    }
  }
  const name = record.name ?? record.type ?? record.role ?? "记录";
  return String(name);
}

/** 诊断：桌宠 Core 的运行阶段、上下文记录与会话列表（/ws/debug 实时帧）。 */
export function PetDiagnosticsPage() {
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const rowBg = useColorModeValue("gray.50", "#141414");
  const [status, setStatus] = useState("连接中…");
  const [phase, setPhase] = useState<string>("idle");
  const [records, setRecords] = useState<ContextRecord[]>([]);
  const [sessions, setSessions] = useState<SessionStat[]>([]);
  const [systemNote, setSystemNote] = useState("");
  const [context, setContext] = useState<{ tokens?: number; maxTokens?: number } | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  // 上下文占用走 /api/status，断线也能看
  useEffect(() => {
    const read = async () => {
      try {
        const data = await petWebuiRequest<Record<string, unknown>>("GET", "/api/status");
        const tokens = Number(data.tokens ?? data.usedTokens ?? 0);
        const maxTokens = Number(data.maxTokens ?? 0);
        setContext({ tokens: Number.isFinite(tokens) ? tokens : 0, maxTokens: Number.isFinite(maxTokens) ? maxTokens : 0 });
      } catch {
        setContext(null);
      }
    };
    void read();
    const timer = window.setInterval(() => void read(), 5000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let closed = false;
    const connect = async () => {
      const port = await getPetBridgePort().catch(() => null);
      if (!port || closed) {
        if (!closed) setStatus("桌宠控制台未就绪");
        return;
      }
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/debug`);
      socketRef.current = socket;
      socket.onopen = () => setStatus("已连接");
      socket.onclose = () => {
        if (!closed) setStatus("已断开");
      };
      socket.onerror = () => setStatus("连接失败");
      socket.onmessage = (event) => {
        let frame: Record<string, unknown>;
        try {
          frame = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        switch (frame.t) {
          case "hello":
            setRecords((frame.session as ContextRecord[]) ?? []);
            setSessions((frame.sessions as SessionStat[]) ?? []);
            setSystemNote("");
            {
              const loop = (frame.status as { phase?: string } | null)?.phase;
              setPhase(loop ?? "idle");
            }
            break;
          case "session.append": {
            const message = frame.message as ContextRecord;
            const index = frame.index;
            if (typeof index === "number" && message) {
              setRecords((prev) => {
                const next = prev.slice(0, index);
                next[index] = message;
                return next;
              });
            }
            break;
          }
          case "session.reset":
            setRecords((frame.messages as ContextRecord[]) ?? []);
            break;
          case "status": {
            const loop = (frame.status as { phase?: string } | null)?.phase;
            setPhase(loop ?? "idle");
            break;
          }
          case "phase":
            setPhase(String(frame.phase ?? "idle"));
            break;
          case "sessions":
            setSessions((frame.sessions as SessionStat[]) ?? []);
            break;
          case "sys":
            setSystemNote(String(frame.text ?? "调试通道不可用"));
            break;
          default:
            break;
        }
      };
    };
    void connect();
    return () => {
      closed = true;
      socketRef.current?.close();
    };
  }, [retryKey]);

  const reconnect = useCallback(() => {
    socketRef.current?.close();
    setStatus("重新连接…");
    setRetryKey((key) => key + 1);
  }, []);

  const toolCalls = records.filter((record) => Array.isArray(record.tool_calls) && record.tool_calls.length > 0).length;
  const pct =
    context && context.maxTokens > 0 && context.tokens !== undefined
      ? `${((context.tokens / context.maxTokens) * 100).toFixed(1)}%`
      : "—";

  return (
    <VStack align="stretch" spacing={3}>
      <HStack justify="space-between">
        <HStack spacing={2}>
          <Text fontWeight="semibold">诊断</Text>
          <Badge colorScheme={status === "已连接" ? "green" : "gray"} variant="subtle" borderRadius="full" px={2}>
            {status}
          </Badge>
          <Badge colorScheme="blue" variant="subtle" borderRadius="full" px={2}>
            {PHASE_LABELS[phase] ?? phase}
          </Badge>
        </HStack>
        <Button size="xs" variant="outline" onClick={reconnect}>
          重新连接
        </Button>
      </HStack>

      <HStack spacing={3}>
        <Box bg={rowBg} borderRadius="xl" px={3} py={2} flex={1}>
          <Text fontSize="xs" color={hintColor}>
            上下文
          </Text>
          <Text fontSize="lg" fontWeight="bold">
            {context?.tokens !== undefined ? `${context.tokens} / ${context.maxTokens || "?"}` : "—"}
          </Text>
          <Text fontSize="xs" color={hintColor}>
            占用 {pct}
          </Text>
        </Box>
        <Box bg={rowBg} borderRadius="xl" px={3} py={2} flex={1}>
          <Text fontSize="xs" color={hintColor}>
            记录 / 工具调用
          </Text>
          <Text fontSize="lg" fontWeight="bold">
            {records.length} / {toolCalls}
          </Text>
        </Box>
        <Box bg={rowBg} borderRadius="xl" px={3} py={2} flex={1}>
          <Text fontSize="xs" color={hintColor}>
            会话
          </Text>
          <Text fontSize="lg" fontWeight="bold">
            {sessions.length}
          </Text>
        </Box>
      </HStack>

      {systemNote && (
        <Text fontSize="xs" color="orange.400">
          {systemNote}
        </Text>
      )}

      {sessions.length > 0 && (
        <Box>
          <Text fontSize="sm" fontWeight="semibold" mb={1}>
            会话
          </Text>
          <Table size="sm">
            <Thead>
              <Tr>
                <Th>会话</Th>
                <Th isNumeric>消息</Th>
                <Th isNumeric>tokens</Th>
              </Tr>
            </Thead>
            <Tbody>
              {sessions.map((session, index) => (
                <Tr key={String(session.id ?? index)}>
                  <Td>{session.label ?? session.id ?? index}</Td>
                  <Td isNumeric>{session.messages ?? "—"}</Td>
                  <Td isNumeric>{session.tokens ?? "—"}</Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Box>
      )}

      <Box>
        <Text fontSize="sm" fontWeight="semibold" mb={1}>
          上下文记录
        </Text>
        <VStack align="stretch" spacing={1} maxH="38vh" overflowY="auto" pr={1}>
          {records.length === 0 ? (
            <Text fontSize="xs" color={hintColor}>
              还没有记录。
            </Text>
          ) : (
            records.map((record, index) => (
              <HStack key={index} bg={rowBg} borderRadius="lg" px={2} py={1} align="start" spacing={2}>
                <Text fontSize="xs" color={hintColor} w="76px" flexShrink={0}>
                  {record.role ?? record.type ?? "记录"}
                </Text>
                <Text fontSize="xs" noOfLines={2} flex={1}>
                  {preview(record)}
                </Text>
              </HStack>
            ))
          )}
        </VStack>
      </Box>
    </VStack>
  );
}
