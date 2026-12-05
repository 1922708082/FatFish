import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Box,
  FormControl,
  FormLabel,
  HStack,
  Select,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import {
  getPetFigureAxes,
  getPetFigures,
  getPetWorldState,
  invokePetPanel,
  localized,
  setPetSkin,
  type PetFigure,
  type PetFigureAxis,
  type PetSkin,
} from "@/lib/pet/webui";

const PET_PAGE = "world:desktop-pet";

/** 外观：形象包与各部位配件的原生选择，改动直接写回桌宠。 */
export function PetAppearancePage() {
  const hintColor = useColorModeValue("gray.500", "gray.400");
  const [origin, setOrigin] = useState("");
  const [figures, setFigures] = useState<PetFigure[]>([]);
  const [axes, setAxes] = useState<PetFigureAxis[]>([]);
  const [skin, setSkin] = useState<PetSkin | null>(null);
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
        const world = await getPetWorldState(worldOrigin);
        if (cancelled) return;
        setOrigin(worldOrigin);
        setSkin(world.skin);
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

      {error && (
        <Text fontSize="xs" color="red.400">
          {error}
        </Text>
      )}
      <Text fontSize="xs" color={hintColor}>
        颜色细节（每个配件的主色/点缀色）后续再补色板；现在先支持形象与各部位切换。
      </Text>
    </VStack>
  );
}
