import { useCallback, useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  HStack,
  IconButton,
  Input,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { Send } from "lucide-react";
import { useThemeColor } from "@/contexts/theme-color-context";
import { getPetBridgePort } from "@/lib/pet/webui";

interface SayBeat {
  text: string;
}

interface ChatItem {
  kind: string;
  cursor: number;
  ts?: string;
  text?: string;
  beats?: SayBeat[];
  question?: string;
  options?: string[];
  askId?: string;
  steps?: string[];
}

function textOf(item: ChatItem): string {
  if (item.kind === "say") return (item.beats ?? []).map((beat) => beat.text).join("\n");
  if (item.kind === "ask") return [item.question ?? "", ...(item.options ?? [])].filter(Boolean).join("\n");
  if (item.kind === "activity") return (item.steps ?? []).join(" · ");
  return item.text ?? "";
}

/** 对话：直连桌宠的聊天 WebSocket，收发消息、回答提问、加载更早。 */
export function PetChatPage() {
  const { getActiveColor, getContrastTextColor, getHoverColor } = useThemeColor();
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const botBg = useColorModeValue("gray.100", "#222225");
  const [items, setItems] = useState<ChatItem[]>([]);
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("连接中…");
  const [error, setError] = useState("");
  const [more, setMore] = useState(false);
  const [before, setBefore] = useState<number | null>(null);
  const [openAsk, setOpenAsk] = useState<string | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const idRef = useRef(1);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const merge = useCallback((incoming: ChatItem[]) => {
    setItems((prev) => {
      const map = new Map<number, ChatItem>();
      for (const item of prev) map.set(item.cursor, item);
      for (const item of incoming) map.set(item.cursor, item);
      return [...map.values()].sort((left, right) => left.cursor - right.cursor);
    });
  }, []);

  useEffect(() => {
    let closed = false;
    let retry: number | undefined;

    const connect = async () => {
      const port = await getPetBridgePort().catch(() => null);
      if (!port || closed) {
        if (!closed) {
          setStatus("桌宠控制台未就绪");
          retry = window.setTimeout(() => void connect(), 2500);
        }
        return;
      }
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws/providers/world%3Adesktop-pet/panels/chat`);
      socketRef.current = socket;

      socket.onopen = () => {
        setStatus("已连接");
        socket.send(JSON.stringify({ t: "hello" }));
      };
      socket.onclose = () => {
        if (closed) return;
        setStatus("已断开，重连中…");
        retry = window.setTimeout(() => void connect(), 2000);
      };
      socket.onerror = () => setError("聊天通道连接失败");
      socket.onmessage = (event) => {
        let frame: Record<string, unknown>;
        try {
          frame = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }
        switch (frame.t) {
          case "init":
            setItems((frame.items as ChatItem[]) ?? []);
            setMore(frame.more === true);
            setBefore(typeof frame.before === "number" ? frame.before : null);
            setOpenAsk(typeof frame.askId === "string" ? frame.askId : null);
            setError("");
            break;
          case "older":
            merge((frame.items as ChatItem[]) ?? []);
            setMore(frame.more === true);
            setBefore(typeof frame.before === "number" ? frame.before : null);
            break;
          case "item":
            merge([frame.item as ChatItem]);
            break;
          case "ask":
            setOpenAsk(typeof frame.askId === "string" ? frame.askId : null);
            break;
          case "rejected":
            setDraft(String(frame.reason ?? ""));
            setError(String(frame.reason ?? "发送失败"));
            break;
          case "notice":
            setError(String(frame.text ?? ""));
            break;
          case "phase":
            setStatus(frame.phase === "idle" ? "在线" : "正在处理…");
            break;
          default:
            break;
        }
      };
    };

    void connect();
    return () => {
      closed = true;
      if (retry) window.clearTimeout(retry);
      socketRef.current?.close();
    };
  }, [merge]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [items.length]);

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    socketRef.current?.send(JSON.stringify({ t: "send", id: idRef.current++, text, images: [] }));
    setDraft("");
  };

  return (
    <VStack align="stretch" spacing={2} h="100%">
      <HStack justify="space-between">
        <Text fontWeight="semibold">对话</Text>
        <Text fontSize="xs" color={hintColor}>
          {status}
        </Text>
      </HStack>

      <Box flex={1} minH="44vh" maxH="52vh" overflowY="auto" pr={1}>
        <VStack align="stretch" spacing={2}>
          {more && (
            <Button
              size="xs"
              variant="ghost"
              alignSelf="center"
              onClick={() => {
                if (before !== null) socketRef.current?.send(JSON.stringify({ t: "more", before }));
              }}
            >
              加载更早的消息
            </Button>
          )}
          {items.length === 0 && (
            <Text fontSize="sm" color={hintColor}>
              还没有对话，发一句试试。
            </Text>
          )}
          {items.map((item) => {
            const mine = item.kind === "user";
            const text = textOf(item);
            if (!text) return null;
            const isAsk = item.kind === "ask" && item.askId === openAsk;
            return (
              <Box key={`${item.cursor}-${item.kind}`} alignSelf={mine ? "flex-end" : "flex-start"} maxW="78%">
                <Box
                  bg={mine ? getActiveColor() : botBg}
                  color={mine ? getContrastTextColor() : undefined}
                  borderRadius="xl"
                  px={3}
                  py={2}
                  whiteSpace="pre-wrap"
                  fontSize="sm"
                >
                  {text}
                </Box>
                {isAsk && item.options?.length ? (
                  <HStack spacing={1} mt={1} wrap="wrap">
                    {item.options.map((option, index) => (
                      <Button
                        key={option}
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          socketRef.current?.send(JSON.stringify({ t: "answer", askId: item.askId, index }))
                        }
                      >
                        {option}
                      </Button>
                    ))}
                  </HStack>
                ) : null}
              </Box>
            );
          })}
          <div ref={bottomRef} />
        </VStack>
      </Box>

      {error && (
        <Text fontSize="xs" color="red.400">
          {error}
        </Text>
      )}

      <HStack spacing={2}>
        <Input
          size="sm"
          placeholder="说点什么…"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
        />
        <IconButton
          aria-label="发送"
          size="sm"
          icon={<Send size={16} />}
          bg={getActiveColor()}
          color={getContrastTextColor()}
          _hover={{ bg: getHoverColor() }}
          onClick={send}
        />
      </HStack>
    </VStack>
  );
}
