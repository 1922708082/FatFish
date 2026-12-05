import { useCallback, useEffect, useState } from "react";
import {
  Box,
  Button,
  HStack,
  Select,
  SimpleGrid,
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
import { getPetUsage, type PetUsageResponse } from "@/lib/pet/webui";

const RANGES = [1, 7, 30, 90];

function fmt(value: number | undefined): string {
  if (value === undefined || value === null || Number.isNaN(value)) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(Math.round(value));
}

/** 用量：/api/usage 的累计与按模型拆分。 */
export function PetUsagePage() {
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const cardBg = useColorModeValue("gray.50", "#141414");
  const [days, setDays] = useState(7);
  const [data, setData] = useState<PetUsageResponse | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await getPetUsage(days));
      setError("");
    } catch (cause) {
      setError(String(cause));
    }
  }, [days]);

  useEffect(() => {
    void load();
  }, [load]);

  const total = data?.successful;
  const currency = data?.currency ?? "USD";

  return (
    <VStack align="stretch" spacing={4}>
      <HStack justify="space-between">
        <Text fontWeight="semibold">用量与花费</Text>
        <HStack spacing={2}>
          <Select size="xs" w="120px" value={days} onChange={(event) => setDays(Number(event.target.value))}>
            {RANGES.map((value) => (
              <option key={value} value={value}>
                最近 {value} 天
              </option>
            ))}
          </Select>
          <Button size="xs" variant="outline" onClick={() => void load()}>
            刷新
          </Button>
        </HStack>
      </HStack>

      {error && (
        <Text fontSize="xs" color="red.400">
          {error}
        </Text>
      )}

      <SimpleGrid columns={4} spacing={3}>
        {[
          { label: "请求次数", value: fmt(total?.calls) },
          { label: "输入 tokens", value: fmt(total?.promptTokens) },
          { label: "输出 tokens", value: fmt(total?.completionTokens) },
          { label: `花费（${currency}）`, value: total?.cost !== undefined ? total.cost.toFixed(4) : "—" },
        ].map((item) => (
          <Box key={item.label} bg={cardBg} borderRadius="xl" px={3} py={2}>
            <Text fontSize="xs" color={hintColor}>
              {item.label}
            </Text>
            <Text fontSize="lg" fontWeight="bold">
              {item.value}
            </Text>
          </Box>
        ))}
      </SimpleGrid>

      {data?.byModel?.length ? (
        <Box>
          <Text fontSize="sm" fontWeight="semibold" mb={2}>
            按模型
          </Text>
          <Table size="sm">
            <Thead>
              <Tr>
                <Th>模型</Th>
                <Th isNumeric>请求</Th>
                <Th isNumeric>输入</Th>
                <Th isNumeric>输出</Th>
                <Th isNumeric>花费</Th>
              </Tr>
            </Thead>
            <Tbody>
              {data.byModel.map((row) => (
                <Tr key={row.key}>
                  <Td>{row.label ?? row.key}</Td>
                  <Td isNumeric>{fmt(row.calls)}</Td>
                  <Td isNumeric>{fmt(row.promptTokens)}</Td>
                  <Td isNumeric>{fmt(row.completionTokens)}</Td>
                  <Td isNumeric>{row.cost !== undefined ? row.cost.toFixed(4) : "—"}</Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Box>
      ) : (
        <Text fontSize="sm" color={hintColor}>
          这个时间段还没有用量记录。
        </Text>
      )}
    </VStack>
  );
}
