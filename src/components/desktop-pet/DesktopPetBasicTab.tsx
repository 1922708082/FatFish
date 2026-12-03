import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  AlertIcon,
  Box,
  Button,
  Divider,
  FormControl,
  FormLabel,
  HStack,
  Input,
  Select,
  Slider,
  SliderFilledTrack,
  SliderThumb,
  SliderTrack,
  Switch,
  Text,
  VStack,
  useColorModeValue,
} from "@chakra-ui/react";
import { useTranslation } from "react-i18next";
import { useDynamicIsland } from "@/components/ui/dynamic-island";
import { useThemeColor } from "@/contexts/theme-color-context";
import {
  applyPetPreferences,
  getPetPreferences,
  mergePetPreferences,
  type PetPreferences,
} from "@/lib/pet/preferences";
import type { PetRuntimeStatus } from "@/lib/pet/runtime";
import { loadPetHiddenPreference, savePetHiddenPreference } from "@/lib/pet/runtime-config";

interface DesktopPetBasicTabProps {
  connected: boolean;
  runtimePath: string;
  confirm: (options: { title: string; message: string; confirmText?: string }) => Promise<boolean>;
  onRuntimeRestarted: (status: PetRuntimeStatus) => void;
}

type BooleanKey = {
  [K in keyof PetPreferences]: PetPreferences[K] extends boolean ? K : never;
}[keyof PetPreferences];

type NumberKey = {
  [K in keyof PetPreferences]: PetPreferences[K] extends number ? K : never;
}[keyof PetPreferences];

const SPEECH_OPTIONS = [2, 3, 5, 10, 15, 20];
const BUBBLE_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7];
const MEAL_FIELDS: Array<{ key: NumberKey; labelKey: string }> = [
  { key: "BreakfastHour", labelKey: "desktopPet.basic.breakfast" },
  { key: "LunchHour", labelKey: "desktopPet.basic.lunch" },
  { key: "DinnerHour", labelKey: "desktopPet.basic.dinner" },
];

export function DesktopPetBasicTab({
  connected,
  runtimePath,
  confirm,
  onRuntimeRestarted,
}: DesktopPetBasicTabProps) {
  const { t } = useTranslation();
  const island = useDynamicIsland("settings");
  const { getActiveColor, getContrastTextColor, getHoverColor } = useThemeColor();
  const hintColor = useColorModeValue("gray.500", "whiteAlpha.700");
  const [draft, setDraft] = useState<PetPreferences | null>(null);
  const [autoStart, setAutoStart] = useState(() => !loadPetHiddenPreference());
  const [dirty, setDirty] = useState<Set<keyof PetPreferences>>(new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const raw = await getPetPreferences(runtimePath);
      const merged = mergePetPreferences(raw);
      setDraft(merged);
      setDirty(new Set());
    } catch (cause) {
      setError(`${t("desktopPet.basic.loadFailed")}: ${String(cause)}`);
    } finally {
      setLoading(false);
    }
  }, [runtimePath, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const update = <K extends keyof PetPreferences>(key: K, value: PetPreferences[K]) => {
    setDraft((previous) => (previous ? { ...previous, [key]: value } : previous));
    setDirty((previous) => {
      const next = new Set(previous);
      next.add(key);
      return next;
    });
  };

  const save = async () => {
    if (!draft || dirty.size === 0) return;
    if (connected) {
      const accepted = await confirm({
        title: t("desktopPet.basic.restartTitle"),
        message: t("desktopPet.basic.restartMessage"),
        confirmText: t("desktopPet.basic.restartConfirm"),
      });
      if (!accepted) return;
    }

    const patch: Partial<PetPreferences> = {};
    for (const key of dirty) {
      (patch as Record<string, unknown>)[key] = draft[key];
    }

    setSaving(true);
    setError("");
    try {
      const result = await applyPetPreferences(patch, runtimePath);
      const merged = mergePetPreferences(result.settings);
      setDraft(merged);
      setDirty(new Set());
      if (result.runtime) onRuntimeRestarted(result.runtime);
      island({ title: t("desktopPet.basic.saved"), status: "success", duration: 2000 });
    } catch (cause) {
      setError(String(cause));
      island({ title: String(cause), status: "error", duration: 5000 });
    } finally {
      setSaving(false);
    }
  };

  if (loading || !draft) {
    return (
      <Text fontSize="sm" color={hintColor}>
        {t("home.hardwareModel.loading")}
      </Text>
    );
  }

  const accentButtonProps = {
    bg: getActiveColor(),
    color: getContrastTextColor(),
    _hover: { bg: getHoverColor() },
  };

  const switchRow = (key: BooleanKey, label: string) => (
    <HStack key={key} justify="space-between" align="center">
      <Text fontSize="sm">{label}</Text>
      <Switch
        isChecked={draft[key]}
        onChange={(event) => update(key, event.target.checked)}
        sx={{ "& .chakra-switch__track[data-checked]": { bg: getActiveColor() } }}
      />
    </HStack>
  );

  return (
    <VStack align="stretch" spacing={5}>
      {error && (
        <Alert status="error" borderRadius="lg">
          <AlertIcon />
          {error}
        </Alert>
      )}

      <Text fontWeight="semibold">{t("desktopPet.basic.sectionAppearance")}</Text>

      <FormControl>
        <HStack justify="space-between">
          <FormLabel mb={0}>{t("desktopPet.basic.scale")}</FormLabel>
          <Text fontSize="sm" color={hintColor}>
            {Math.round(draft.Scale * 100)}%
          </Text>
        </HStack>
        <Slider min={0.5} max={2} step={0.05} value={draft.Scale} onChange={(value) => update("Scale", value)}>
          <SliderTrack>
            <SliderFilledTrack bg={getActiveColor()} />
          </SliderTrack>
          <SliderThumb />
        </Slider>
      </FormControl>

      <FormControl>
        <HStack justify="space-between">
          <FormLabel mb={0}>{t("desktopPet.basic.bubbleScale")}</FormLabel>
          <Text fontSize="sm" color={hintColor}>
            {Math.round(draft.BubbleScale * 100)}%
          </Text>
        </HStack>
        <Slider
          min={0.5}
          max={2}
          step={0.05}
          value={draft.BubbleScale}
          onChange={(value) => update("BubbleScale", value)}
        >
          <SliderTrack>
            <SliderFilledTrack bg={getActiveColor()} />
          </SliderTrack>
          <SliderThumb />
        </Slider>
      </FormControl>

      <FormControl>
        <HStack justify="space-between">
          <FormLabel mb={0}>{t("desktopPet.basic.animationInterval")}</FormLabel>
          <Text fontSize="sm" color={hintColor}>
            {draft.AnimationIntervalSeconds} {t("desktopPet.basic.seconds")}
          </Text>
        </HStack>
        <Slider
          min={30}
          max={300}
          step={5}
          value={draft.AnimationIntervalSeconds}
          onChange={(value) => update("AnimationIntervalSeconds", Math.round(value))}
        >
          <SliderTrack>
            <SliderFilledTrack bg={getActiveColor()} />
          </SliderTrack>
          <SliderThumb />
        </Slider>
        <Text fontSize="xs" color={hintColor} mt={1}>
          {t("desktopPet.basic.animationIntervalHint")}
        </Text>
      </FormControl>

      <FormControl>
        <FormLabel>{t("desktopPet.basic.bubbleDuration")}</FormLabel>
        <Select
          value={draft.BubbleDurationIndex}
          onChange={(event) => update("BubbleDurationIndex", Number(event.target.value))}
        >
          {BUBBLE_OPTIONS.map((index) => (
            <option key={index} value={index}>
              {t(`desktopPet.basic.bubble.${index}`)}
            </option>
          ))}
        </Select>
      </FormControl>

      <FormControl>
        <FormLabel>{t("desktopPet.basic.speechInterval")}</FormLabel>
        <Select
          value={draft.SpeechMinMinutes}
          onChange={(event) => update("SpeechMinMinutes", Number(event.target.value))}
        >
          {SPEECH_OPTIONS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {t(`desktopPet.basic.speech.${minutes}`)}
            </option>
          ))}
        </Select>
      </FormControl>

      <FormControl>
        <FormLabel>{t("desktopPet.basic.meals")}</FormLabel>
        <HStack spacing={2} align="flex-start">
          {MEAL_FIELDS.map((field) => (
            <Box key={field.key} flex={1}>
              <Text fontSize="xs" color={hintColor} mb={1}>
                {t(field.labelKey)}
              </Text>
              <Select
                size="sm"
                value={draft[field.key]}
                onChange={(event) => update(field.key, Number(event.target.value))}
              >
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {t("desktopPet.basic.hour", { hour })}
                  </option>
                ))}
              </Select>
            </Box>
          ))}
        </HStack>
      </FormControl>

      <Divider />
      <Text fontWeight="semibold">{t("desktopPet.basic.sectionDisplay")}</Text>
      <HStack justify="space-between" align="center">
        <Box>
          <Text fontSize="sm">{t("desktopPet.basic.autoStart")}</Text>
          <Text fontSize="xs" color={hintColor}>
            {t("desktopPet.basic.autoStartHint")}
          </Text>
        </Box>
        <Switch
          isChecked={autoStart}
          onChange={(event) => {
            const next = event.target.checked;
            setAutoStart(next);
            savePetHiddenPreference(!next);
          }}
          sx={{ "& .chakra-switch__track[data-checked]": { bg: getActiveColor() } }}
        />
      </HStack>
      {switchRow("HideOnFullscreen", t("desktopPet.basic.hideOnFullscreen"))}
      {switchRow("HideFromCapture", t("desktopPet.basic.hideFromCapture"))}

      <Divider />
      <Text fontWeight="semibold">{t("desktopPet.basic.sectionAi")}</Text>
      {switchRow("ModelEnabled", t("desktopPet.basic.modelEnabled"))}
      {switchRow("StopModelOnBattery", t("desktopPet.basic.stopOnBattery"))}
      {switchRow("CheckUpdatesOnStartup", t("desktopPet.basic.checkUpdates"))}
      {switchRow("AgentDailySpeech", t("desktopPet.basic.agentDailySpeech"))}

      <FormControl>
        <FormLabel>{t("desktopPet.basic.weatherRegion")}</FormLabel>
        <Input
          value={draft.WeatherRegionCode}
          onChange={(event) => update("WeatherRegionCode", event.target.value.trim())}
          placeholder="340104"
          maxLength={24}
        />
        <Text fontSize="xs" color={hintColor} mt={1}>
          {t("desktopPet.basic.weatherRegionHint")}
        </Text>
      </FormControl>

      {!connected && (
        <Text fontSize="xs" color={hintColor}>
          {t("desktopPet.basic.notRunningHint")}
        </Text>
      )}

      <HStack justify="flex-end">
        <Button variant="ghost" onClick={() => void load()} isLoading={loading}>
          {t("common.refresh")}
        </Button>
        <Button
          {...accentButtonProps}
          onClick={() => void save()}
          isLoading={saving}
          isDisabled={dirty.size === 0 || loading}
        >
          {t("desktopPet.basic.save")}
        </Button>
      </HStack>
    </VStack>
  );
}

