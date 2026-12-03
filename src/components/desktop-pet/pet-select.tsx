import { useEffect, useRef, useState } from "react";
import {
  Box,
  Button,
  HStack,
  Text,
  useColorModeValue,
} from "@chakra-ui/react";
import { CheckCircle2, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useThemeColor } from "@/contexts/theme-color-context";
import { hexToRgba } from "@/lib/color-utils";

export interface PetSelectOption {
  value: string;
  label: string;
  /** 选项分组标题（同组选项连续排列时显示一次） */
  group?: string;
}

interface PetSelectProps {
  value: string;
  options: PetSelectOption[];
  onChange: (value: string) => void;
  isDisabled?: boolean;
  placeholder?: string;
}

/**
 * 桌宠设置里的下拉，样式对齐软件原生的下拉（电源设置卡片那套）：
 * outline 按钮 + 主题色边框/箭头 + 主题背景下拉面板 + 选中项勾选。
 *
 * 不用 Chakra Menu 的 Portal：桌宠设置是 Modal，Portal 到 Modal 外点击会被判为
 * 「点击外部」而关掉整个弹窗。这里在文档流内绝对定位，视觉与原生下拉一致。
 */
export function PetSelect({
  value,
  options,
  onChange,
  isDisabled = false,
  placeholder,
}: PetSelectProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [dropUp, setDropUp] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { getActiveColor } = useThemeColor();
  const primaryColor = getActiveColor();
  const textColor = useColorModeValue("#1A202C", "#ffffff");
  const iconColor = useColorModeValue("gray.500", "#999999");
  // 收起态使用真正的中性描边，不带主题色
  const neutralBorder = useColorModeValue("gray.200", "rgba(255,255,255,0.16)");
  const menuBg = useColorModeValue("#ffffff", "#1a1a1a");
  const groupColor = useColorModeValue("gray.500", "rgba(255,255,255,0.5)");
  const hoverBg = hexToRgba(primaryColor, 0.1);
  const selectedBg = hexToRgba(primaryColor, 0.14);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown, true);
    return () => document.removeEventListener("mousedown", onMouseDown, true);
  }, [open]);

  useEffect(() => {
    if (isDisabled) setOpen(false);
  }, [isDisabled]);

  // 靠近视口底部时向上展开，避免弹层被 Modal 的滚动容器裁掉
  useEffect(() => {
    if (!open || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    setDropUp(rect.bottom + 280 > window.innerHeight);
  }, [open]);

  const current = options.find((option) => option.value === value);

  let lastGroup: string | undefined;

  return (
    <Box position="relative" ref={containerRef} w="100%">
      <Button
        type="button"
        variant="outline"
        w="100%"
        h="auto"
        minH="40px"
        px={3}
        py={2}
        fontWeight="normal"
        textAlign="left"
        color={textColor}
        bg="transparent"
        borderColor={neutralBorder}
        _hover={{ borderColor: neutralBorder, bg: "transparent" }}
        _active={{ borderColor: neutralBorder, bg: "transparent" }}
        _focusVisible={{ boxShadow: `0 0 0 1px ${primaryColor}` }}
        isDisabled={isDisabled}
        borderRadius="xl"
        onClick={() => setOpen((prev) => !prev)}
        justifyContent="space-between"
      >
        <Text fontSize="sm" noOfLines={1} textAlign="left">
          {current?.label ?? placeholder ?? t("desktopPet.selectPlaceholder")}
        </Text>
        <ChevronDown size={14} color={iconColor} style={{ flexShrink: 0 }} />
      </Button>

      {open && (
        <Box
          position="absolute"
          top={dropUp ? undefined : "calc(100% + 4px)"}
          bottom={dropUp ? "calc(100% + 4px)" : undefined}
          left={0}
          right={0}
          zIndex={1600}
          bg={menuBg}
          borderWidth="1px"
          borderColor={hexToRgba(primaryColor, 0.55)}
          boxShadow={`0 8px 24px ${hexToRgba(primaryColor, 0.18)}`}
          borderRadius="xl"
          py={1}
          maxH="260px"
          overflowY="auto"
          sx={{
            "&::-webkit-scrollbar": { width: "4px" },
            "&::-webkit-scrollbar-track": { background: "transparent" },
            "&::-webkit-scrollbar-thumb": {
              background: `${primaryColor}66`,
              borderRadius: "2px",
            },
          }}
        >
          {options.map((option) => {
            const showGroup = Boolean(option.group) && option.group !== lastGroup;
            lastGroup = option.group;
            const selected = option.value === value;
            return (
              <Box key={option.value}>
                {showGroup && (
                  <Text px={3} pt={2} pb={1} fontSize="xs" color={groupColor}>
                    {option.group}
                  </Text>
                )}
                <HStack
                  px={3}
                  py={2}
                  spacing={2}
                  cursor="pointer"
                  color={selected ? primaryColor : textColor}
                  bg={selected ? selectedBg : "transparent"}
                  _hover={{ bg: hoverBg, color: primaryColor }}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                >
                  {selected ? (
                    <CheckCircle2 size={13} color={primaryColor} />
                  ) : (
                    <Box w={3} />
                  )}
                  <Text fontSize="sm" noOfLines={2}>
                    {option.label}
                  </Text>
                </HStack>
              </Box>
            );
          })}
        </Box>
      )}
    </Box>
  );
}
