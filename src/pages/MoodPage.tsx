import { Box, Button, HStack, Text, VStack } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getRandomQuote } from "@/components/RandomQuote";

// 默认加载原版心境网页；如需替换，构建时设置 VITE_MOOD_URL
const MOOD_URL = import.meta.env.VITE_MOOD_URL ?? "https://www.nexbox.top/love";

function formatDate(d: Date) {
  return d.toLocaleDateString("zh-CN", { year: "numeric", month: "long", day: "numeric", weekday: "long" });
}

function formatTime(d: Date) {
  return d.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

export default function MoodPage() {
  const { t } = useTranslation();
  const [quote, setQuote] = useState(() => getRandomQuote());
  const [now, setNow] = useState(() => new Date());

  // 本地心境页：每 15 秒自动换一句，同时刷新时钟
  useEffect(() => {
    if (MOOD_URL) return;
    const quoteTimer = setInterval(() => setQuote(getRandomQuote()), 15000);
    const clockTimer = setInterval(() => setNow(new Date()), 1000);
    return () => {
      clearInterval(quoteTimer);
      clearInterval(clockTimer);
    };
  }, []);

  if (MOOD_URL) {
    return (
      <Box position="absolute" top={0} left={0} right={0} bottom={0} borderRadius="12px" overflow="hidden">
        <iframe
          src={MOOD_URL}
          style={{ width: "100%", height: "100%", border: "none" }}
          title={t("mood.title")}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      </Box>
    );
  }

  return (
    <Box
      position="absolute"
      top={0}
      left={0}
      right={0}
      bottom={0}
      overflow="hidden"
      bgGradient="linear(135deg, #141a33 0%, #2a1846 48%, #0f3540 100%)"
      userSelect="none"
    >
      {/* 背景光斑 */}
      <Box
        position="absolute"
        top="-18%"
        left="-10%"
        w="52%"
        h="52%"
        borderRadius="full"
        bg="rgba(139, 92, 246, 0.35)"
        filter="blur(110px)"
      />
      <Box
        position="absolute"
        bottom="-20%"
        right="-8%"
        w="50%"
        h="50%"
        borderRadius="full"
        bg="rgba(34, 211, 238, 0.28)"
        filter="blur(120px)"
      />
      <Box
        position="absolute"
        top="30%"
        right="26%"
        w="26%"
        h="26%"
        borderRadius="full"
        bg="rgba(244, 114, 182, 0.18)"
        filter="blur(90px)"
      />

      <VStack position="relative" zIndex={1} h="100%" justify="center" align="center" spacing={9} px={14}>
        <Text fontSize="xs" letterSpacing="0.5em" color="whiteAlpha.500" textTransform="uppercase">
          MOOD
        </Text>

        <Text
          fontSize={{ base: "2xl", md: "4xl" }}
          fontWeight="semibold"
          color="white"
          textAlign="center"
          lineHeight="1.7"
          maxW="820px"
          textShadow="0 8px 30px rgba(0,0,0,0.35)"
        >
          「{quote.text}」
        </Text>

        <Text fontSize="md" color="whiteAlpha.700">
          — {quote.author}
        </Text>

        <HStack spacing={5} pt={4}>
          <Button
            size="sm"
            variant="outline"
            color="white"
            borderColor="whiteAlpha.400"
            _hover={{ bg: "whiteAlpha.200", borderColor: "whiteAlpha.600" }}
            onClick={() => setQuote(getRandomQuote())}
          >
            换一句
          </Button>
          <Text fontSize="sm" color="whiteAlpha.500">
            {formatDate(now)} · {formatTime(now)}
          </Text>
        </HStack>
      </VStack>
    </Box>
  );
}
