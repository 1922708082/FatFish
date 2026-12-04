import { Box, Text, VStack, useColorModeValue } from "@chakra-ui/react";
import { keyframes } from "@emotion/react";
import { useState, useEffect, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { LiquidGlassCard } from "@/components/special/liquid-glass-card";
import { useBackground } from "@/contexts/background-context";
import { store } from "@/lib/store";

const bounceKeyframes = keyframes`
  0% { transform: scale(1); }
  30% { transform: scale(1.3); }
  100% { transform: scale(1); }
`;

const API_BASE = "https://www.muyaa.top";
const CLIENT_ID_KEY = "nexbox_install_id";
const REQUEST_TIMEOUT_MS = 5000;

function getTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 本机稳定标识：同一台设备当天只计一次人气 */
async function getClientId(): Promise<string> {
  let id = await store.get<string>(CLIENT_ID_KEY);
  if (!id) {
    id = localStorage.getItem(CLIENT_ID_KEY) || "";
    if (!id) {
      id = typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `ff-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    }
    localStorage.setItem(CLIENT_ID_KEY, id);
    await store.set(CLIENT_ID_KEY, id).then(() => store.save());
  }
  return id;
}

async function fetchPopularity(path: string, init?: RequestInit): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const resp = await fetch(`${API_BASE}${path}`, { ...init, signal: controller.signal });
    if (!resp.ok) return null;
    const json = await resp.json();
    const count = json?.data?.count;
    return typeof count === "number" && Number.isFinite(count) ? count : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function useTodayPopularityEnabled() {
  const [state, setState] = useState({ enabled: false, ready: false });

  useEffect(() => {
    (async () => {
      let enabled = true;
      const saved = await store.get<boolean>("nexbox_today_popularity_enabled");
      if (saved !== null && saved !== undefined) {
        enabled = saved;
      } else {
        // 兼容旧 localStorage
        const ls = localStorage.getItem("nexbox_today_popularity_enabled");
        if (ls !== null) enabled = ls === "true";
      }
      setState((s) => ({ ...s, enabled, ready: true }));
    })();
  }, []);

  useEffect(() => {
    const handler = (e: CustomEvent) => setState((s) => ({ ...s, enabled: e.detail }));
    window.addEventListener("today-popularity-setting-changed", handler as EventListener);
    return () => window.removeEventListener("today-popularity-setting-changed", handler as EventListener);
  }, []);

  return state;
}

export function TodayPopularity() {
  const { t } = useTranslation();
  const { liquidGlassEnabled } = useBackground();

  const [value, setValue] = useState<number | null>(null);
  const [animating, setAnimating] = useState(false);

  const valueColor = useColorModeValue("purple.500", "#b794f4");
  const labelColor = useColorModeValue("gray.500", "#ffffff");
  const cardBg = useColorModeValue("white", "#111111");
  const borderColor = useColorModeValue("gray.200", "#333333");

  const animate = useCallback(() => {
    setAnimating(true);
    setTimeout(() => setAnimating(false), 600);
  }, []);

  const persist = useCallback(async (todayKey: string, count: number) => {
    localStorage.setItem("nexbox_today_popularity_date", todayKey);
    localStorage.setItem("nexbox_today_popularity_value", String(count));
    await store.set("nexbox_today_popularity_date", todayKey).then(() => store.save());
    await store.set("nexbox_today_popularity_value", String(count)).then(() => store.save());
  }, []);

  /**
   * 拉取今日人气：
   * - 跨天 → 上报本机访问并取回真实人数；当天 → 只读总数（服务端按设备去重）
   * - 接口失败时只沿用当天缓存，随机兜底仅用于展示，绝不写入持久化
   */
  const load = useCallback(
    async (options?: { silent?: boolean }) => {
      const todayKey = getTodayKey();
      // 优先从 store 读取，兼容旧 localStorage
      let savedDate = await store.get<string>("nexbox_today_popularity_date");
      let savedValue = await store.get<string>("nexbox_today_popularity_value");
      if (!savedDate || savedValue === null || savedValue === undefined) {
        savedDate = localStorage.getItem("nexbox_today_popularity_date");
        savedValue = localStorage.getItem("nexbox_today_popularity_value");
      }

      // 当天已有真实值先亮出来，避免每次聚焦都闪一下 “?”
      if (
        !options?.silent &&
        savedDate === todayKey &&
        savedValue !== null &&
        savedValue !== undefined
      ) {
        setValue(Number(savedValue));
      }

      let count: number | null = null;
      if (savedDate === todayKey) {
        count = await fetchPopularity("/api/popularity");
      } else {
        const clientId = await getClientId();
        count = await fetchPopularity("/api/popularity/visit", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ clientId }),
        });
      }

      if (count !== null) {
        setValue(count);
        void persist(todayKey, count);
        return;
      }

      // 服务不可用：沿用本机今天的真实值；没有就随机兜底，但不持久化
      if (savedDate === todayKey && savedValue !== null && savedValue !== undefined) {
        setValue(Number(savedValue));
        return;
      }
      setValue((prev) => (prev === null ? Math.floor(Math.random() * 101) : prev));
    },
    [persist]
  );

  useEffect(() => {
    void load();
  }, [load]);

  // 跨零点自动换日：桌面端常驻，第二天必须显示新一天的数
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
      timer = window.setTimeout(() => {
        void load({ silent: true });
        schedule();
      }, Math.max(1000, next.getTime() - now.getTime()));
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, [load]);

  // 窗口重新聚焦时轻量刷新：跨天会重新上报，当天只读总数不会重复计数
  useEffect(() => {
    const onFocus = () => {
      void load({ silent: true });
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  // 点击：刷新当前总人数（当天不重复计数，跨天会顺带上报本机）
  const refresh = useCallback(async () => {
    animate();
    await load({ silent: true });
  }, [animate, load]);

  const cardContent = (
    <VStack spacing={0} align="center">
      <Text fontSize="2xs" color={labelColor}>
        {t("home.todayPopularity")}
      </Text>
      <Box cursor="pointer" onClick={refresh} userSelect="none" animation={animating ? `${bounceKeyframes} 0.6s ease` : undefined}>
        <Text
          fontSize="2xl"
          fontWeight="bold"
          color={value !== null ? valueColor : labelColor}
          transition="color 0.3s"
        >
          {value !== null ? value : "?"}
        </Text>
      </Box>
    </VStack>
  );

  if (liquidGlassEnabled) {
    return (
      <LiquidGlassCard py={2} px={3} w="90px">
        {cardContent}
      </LiquidGlassCard>
    );
  }

  return (
    <Box
      bg={cardBg}
      borderRadius="3xl"
      border="1px solid"
      borderColor={borderColor}
      py={2}
      px={3}
      w="90px"
    >
      {cardContent}
    </Box>
  );
}
