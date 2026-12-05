import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Box,
  Button,
  FormControl,
  FormLabel,
  HStack,
  Input,
  Select,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import {
  getPetFigureAxes,
  getPetFigures,
  getPetLooks,
  getPetWorldState,
  invokePetPanel,
  localized,
  savePetLooks,
  setPetSkin,
  type PetFigure,
  type PetFigureAxis,
  type PetLook,
  type PetSkin,
} from "@/lib/pet/webui";

const PET_PAGE = "world:desktop-pet";

/** 各部位默认用到的颜色通道；和桌宠形象包里的 ROLES 一致。 */
const SLOT_CHANNELS: Record<string, string[]> = {
  head: ["main", "acc"],
  side: ["main", "acc"],
  glasses: ["main"],
  neck: ["main", "acc"],
};

/** 只用到部分通道的配件。 */
const ITEM_CHANNELS: Record<string, string[]> = {
  cat: ["main"], bear: ["main"], bunny: ["main"], antenna: ["main", "acc"], halo: ["acc"],
  tophat: ["main", "acc"], party: ["main", "acc"],
  round: ["main"], square: ["main"], monocle: ["main"],
  bowtie: ["main"], bell: ["main", "acc"], scarf: ["main"], sailor: ["main", "acc"],
  headphones: ["main", "acc"], feather: ["main", "acc"], earring: ["main"], clip: ["main"], bow: ["main"],
};

/** 身体色不能用在耳侧/颈饰上（会和身体轮廓融在一起）。 */
const NO_BODY = new Set(["side", "neck"]);

const ACC_COLORS: { id: string; label: string }[] = [
  { id: "mint", label: "薄荷绿" },
  { id: "leaf", label: "叶绿" },
  { id: "lemon", label: "柠檬黄" },
  { id: "fox", label: "赤狐红" },
  { id: "claude", label: "陶土橙" },
  { id: "rose", label: "玫红" },
  { id: "purple", label: "紫罗兰" },
  { id: "navigator", label: "藏蓝" },
  { id: "holo", label: "全息蓝" },
];

/** 外观：形象、各部位配件、配件配色与已保存套装，改动直接写回桌宠。 */
export function PetAppearancePage() {
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const cardBg = useColorModeValue("gray.50", "#141414");
  const [origin, setOrigin] = useState("");
  const [figures, setFigures] = useState<PetFigure[]>([]);
  const [axes, setAxes] = useState<PetFigureAxis[]>([]);
  const [skin, setSkin] = useState<PetSkin | null>(null);
  const [looks, setLooks] = useState<PetLook[]>([]);
  const [lookName, setLookName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAxes = useCallback(async (worldOrigin: string, figureId: string) => {
    const list = await getPetFigures(worldOrigin).catch(() => [] as PetFigure[]);
    setFigures(list);
    const figure = list.find((item) => item.id === figureId) ?? list[0];
    if (!figure?.base) {
      setAxes([]);
      return;
    }
    setAxes(await getPetFigureAxes(worldOrigin, figure.base).catch(() => []));
  }, []);

  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      try {
        const state = await invokePetPanel<{ url?: string | null }>(PET_PAGE, "pet", "state");
        if (!state?.url) {
          if (!cancelled) setError("桌宠窗口还没连上，等它启动后再打开这页。");
          return;
        }
        const worldOrigin = new URL(state.url).origin;
        const [world, savedLooks] = await Promise.all([
          getPetWorldState(worldOrigin),
          getPetLooks(worldOrigin).catch(() => [] as PetLook[]),
        ]);
        if (cancelled) return;
        setOrigin(worldOrigin);
        setSkin(world.skin);
        setLooks(savedLooks);
        await loadAxes(worldOrigin, world.skin.figure);
        setError("");
      } catch (cause) {
        if (!cancelled) setError(String(cause));
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [loadAxes]);

  const apply = async (patch: Partial<PetSkin>) => {
    if (!skin || !origin) return;
    const next = { ...skin, ...patch };
    setSkin(next);
    setBusy(true);
    setError("");
    try {
      await setPetSkin(origin, next);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const applyColor = async (slot: string, channel: string, color: string) => {
    if (!skin) return;
    const colors = { ...(skin.colors ?? {}) } as Record<string, { main: string; acc: string }>;
    const current = colors[slot] ?? { main: "body", acc: "eye" };
    colors[slot] = { ...current, [channel]: color };
    await apply({ colors } as Partial<PetSkin>);
  };

  const saveLook = async () => {
    if (!skin || !origin || !lookName.trim()) return;
    const next: PetLook[] = [
      ...looks,
      { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: lookName.trim(), skin },
    ];
    setBusy(true);
    try {
      await savePetLooks(origin, next);
      setLooks(next);
      setLookName("");
      setError("");
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const removeLook = async (id: string) => {
    if (!origin) return;
    const next = looks.filter((look) => look.id !== id);
    setBusy(true);
    try {
      await savePetLooks(origin, next);
      setLooks(next);
      setError("");
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };

  const figureOptions = useMemo(
    () => figures.map((figure) => ({ id: figure.id, label: localized(figure.name, figure.id) })),
    [figures]
  );

  if (error && !skin) {
    return (
      <Text fontSize="sm" color={hintColor}>
        {error}
      </Text>
    );
  }

  if (!skin) {
    return (
      <Text fontSize="sm" color={hintColor}>
        正在读取外观…
      </Text>
    );
  }

  const colorOf = (slot: string, channel: string): string => {
    const entry = (skin.colors as unknown as Record<string, Record<string, string>>)?.[slot];
    if (entry?.[channel]) return entry[channel];
    return channel === "main" ? (NO_BODY.has(slot) ? "eye" : "body") : "eye";
  };

  return (
    <VStack align="stretch" spacing={4}>
      <HStack justify="space-between">
        <Text fontWeight="semibold">外观与装扮</Text>
        <Text fontSize="xs" color={hintColor}>
          改完立即生效
        </Text>
      </HStack>

      <FormControl>
        <FormLabel fontSize="sm" mb={1}>
          形象
        </FormLabel>
        <Select
          size="sm"
          w="240px"
          value={skin.figure}
          isDisabled={busy}
          onChange={(event) => {
            const figure = event.target.value;
            void apply({ figure }).then(() => loadAxes(origin, figure));
          }}
        >
          {figureOptions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </Select>
      </FormControl>

      <Box borderTopWidth="1px" borderColor="whiteAlpha.200" pt={2}>
        <Text fontSize="sm" fontWeight="semibold" mb={2}>
          配件
        </Text>
        <VStack align="stretch" spacing={3}>
          {axes.map((axis) => {
            const current = (skin as unknown as Record<string, string>)[axis.id] ?? "none";
            return (
              <FormControl key={axis.id}>
                <FormLabel fontSize="sm" mb={1}>
                  {localized(axis.name, axis.id)}
                </FormLabel>
                <Select
                  size="sm"
                  w="240px"
                  value={current}
                  isDisabled={busy}
                  onChange={(event) => void apply({ [axis.id]: event.target.value } as Partial<PetSkin>)}
                >
                  {axis.options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {localized(option.name, option.id)}
                    </option>
                  ))}
                </Select>
              </FormControl>
            );
          })}
        </VStack>
      </Box>

      <Box borderTopWidth="1px" borderColor="whiteAlpha.200" pt={2}>
        <Text fontSize="sm" fontWeight="semibold" mb={2}>
          配件配色
        </Text>
        <VStack align="stretch" spacing={3}>
          {["head", "side", "glasses", "neck"].map((slot) => {
            const item = (skin as unknown as Record<string, string>)[slot];
            if (!item || item === "none") return null;
            const channels = ITEM_CHANNELS[item] ?? SLOT_CHANNELS[slot] ?? ["main"];
            return (
              <HStack key={slot} spacing={4} align="end">
                <Text fontSize="sm" w="80px">
                  {slot === "head" ? "头顶" : slot === "side" ? "耳侧" : slot === "glasses" ? "眼镜" : "颈饰"}
                </Text>
                {channels.map((channel) => (
                  <FormControl key={channel} w="150px">
                    <FormLabel fontSize="xs" mb={1}>
                      {channel === "main" ? "主色" : "点缀色"}
                    </FormLabel>
                    <Select
                      size="sm"
                      value={colorOf(slot, channel)}
                      isDisabled={busy}
                      onChange={(event) => void applyColor(slot, channel, event.target.value)}
                    >
                      {!NO_BODY.has(slot) && <option value="body">身体色</option>}
                      <option value="eye">眼睛色</option>
                      {ACC_COLORS.map((color) => (
                        <option key={color.id} value={color.id}>
                          {color.label}
                        </option>
                      ))}
                    </Select>
                  </FormControl>
                ))}
              </HStack>
            );
          })}
          {["head", "side", "glasses", "neck"].every(
            (slot) => (skin as unknown as Record<string, string>)[slot] === "none"
          ) && (
            <Text fontSize="xs" color={hintColor}>
              先在上面选一件配件，再调它的颜色。
            </Text>
          )}
        </VStack>
      </Box>

      <Box borderTopWidth="1px" borderColor="whiteAlpha.200" pt={2}>
        <Text fontSize="sm" fontWeight="semibold" mb={2}>
          已保存套装
        </Text>
        <HStack spacing={2} mb={2}>
          <Input
            size="sm"
            w="220px"
            placeholder="给当前装扮起个名字"
            value={lookName}
            onChange={(event) => setLookName(event.target.value)}
          />
          <Button size="sm" variant="outline" isLoading={busy} isDisabled={!lookName.trim()} onClick={() => void saveLook()}>
            保存当前套装
          </Button>
        </HStack>
        {looks.length === 0 ? (
          <Text fontSize="xs" color={hintColor}>
            还没有保存过套装。
          </Text>
        ) : (
          <VStack align="stretch" spacing={1}>
            {looks.map((look) => (
              <HStack key={look.id} bg={cardBg} borderRadius="lg" px={2} py={1} justify="space-between">
                <Text fontSize="sm">{look.name}</Text>
                <HStack spacing={1}>
                  <Button size="xs" variant="ghost" isDisabled={busy} onClick={() => void apply(look.skin)}>
                    穿上
                  </Button>
                  <Button size="xs" variant="ghost" colorScheme="red" isDisabled={busy} onClick={() => void removeLook(look.id)}>
                    删除
                  </Button>
                </HStack>
              </HStack>
            ))}
          </VStack>
        )}
      </Box>

      {error && (
        <Text fontSize="xs" color="red.400">
          {error}
        </Text>
      )}
    </VStack>
  );
}
