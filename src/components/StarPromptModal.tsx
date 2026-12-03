import { useState, useEffect } from "react";
import {
  Modal,
  ModalOverlay,
  ModalContent,
  ModalBody,
  ModalFooter,
  Button,
  useColorModeValue,
  Text,
  VStack,
  Image,
} from "@chakra-ui/react";
import { store } from "@/lib/store";
import { useThemeColor } from "@/contexts/theme-color-context";

// 项目仓库地址由构建期环境变量注入；留空则完全不弹出求 Star 提示
const REPO_URL = import.meta.env.VITE_PROJECT_REPO ?? "https://github.com/1922708082/FatFish";
const STORE_KEY = "nexbox_star_prompt";
const LAUNCH_KEY = "fatfish_launch_stats";

interface StarPromptRecord {
  action: "done" | "later";
  at: number;
}

interface LaunchStats {
  count: number;
  /** 下一次弹窗的启动次数阈值（首次在 1-10 之间随机） */
  threshold: number;
}

function randomInt(min: number, max: number) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

async function readJson<T>(key: string): Promise<T | null> {
  try {
    let raw = await store.get<string>(key);
    if (!raw) raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeJson(key: string, value: unknown) {
  try {
    const raw = JSON.stringify(value);
    localStorage.setItem(key, raw);
    await store.set(key, raw);
    await store.save();
  } catch {
    /* 存储失败仅影响下次是否再弹，不打断关闭流程 */
  }
}

/**
 * 开屏求 Star 弹窗：
 *   前 N 次启动不打扰，达到随机阈值（1-10）后才弹；
 *   「去点 Star」→ 打开 GitHub 仓库并永久不再弹；
 *   「下次再说」→ 再随机 5-15 次启动后重试。
 */
export function StarPromptModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [launchCount, setLaunchCount] = useState(0);
  const { config } = useThemeColor();
  const primaryColor = config.primaryColor;

  const modalBg = useColorModeValue("white", "#1a1a1a");
  const modalBorderColor = useColorModeValue("gray.200", "#333333");
  const titleColor = useColorModeValue("gray.800", "#ffffff");
  const subLabelColor = useColorModeValue("gray.500", "whiteAlpha.700");

  useEffect(() => {
    if (!REPO_URL) return;
    let disposed = false;

    const check = async () => {
      const record = await readJson<StarPromptRecord>(STORE_KEY);
      if (record?.action === "done") return;

      const stats = (await readJson<LaunchStats>(LAUNCH_KEY)) ?? {
        count: 0,
        threshold: randomInt(1, 10),
      };
      const count = (Number.isFinite(stats.count) ? stats.count : 0) + 1;
      const threshold =
        Number.isFinite(stats.threshold) && stats.threshold > 0
          ? stats.threshold
          : randomInt(1, 10);

      if (count >= threshold) {
        // 弹出即重置本轮计数，下一轮重新随机 1-10 次
        await writeJson(LAUNCH_KEY, { count: 0, threshold: randomInt(1, 10) } satisfies LaunchStats);
        if (disposed) return;
        setLaunchCount(count);
        setIsOpen(true);
        return;
      }

      await writeJson(LAUNCH_KEY, { count, threshold } satisfies LaunchStats);
    };

    void check();
    return () => {
      disposed = true;
    };
  }, []);

  const handleOk = async () => {
    setIsOpen(false);
    await writeJson(STORE_KEY, { action: "done", at: Date.now() } satisfies StarPromptRecord);
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(REPO_URL);
    } catch {
      window.open(REPO_URL, "_blank");
    }
  };

  const handleLater = () => {
    // 计数已在弹出时清零，关闭即可，下一轮重新累计
    setIsOpen(false);
  };

  if (!REPO_URL) return null;

  return (
    <Modal isOpen={isOpen} onClose={() => void handleLater()} isCentered>
      <ModalOverlay />
      <ModalContent
        bg={modalBg}
        borderColor={modalBorderColor}
        borderRadius="3xl"
        maxW="sm"
        overflow="hidden"
      >
        <ModalBody p={0}>
          <Image src="/Star.png" alt="Starred" w="100%" display="block" />
          <VStack spacing={1} px={5} pt={4} pb={2}>
            <Text fontWeight="bold" fontSize="lg" color={titleColor} textAlign="center">
              你已经第 {launchCount} 次打开小肥鱼啦
            </Text>
            <Text fontSize="sm" color={subLabelColor} textAlign="center">
              小肥鱼一直免费开源，也没有广告。一个 Star 就是最实在的支持，点一下叭 qwq
            </Text>
          </VStack>
        </ModalBody>
        <ModalFooter gap={3}>
          <Button variant="ghost" onClick={() => void handleLater()}>
            下次再说
          </Button>
          <Button
            bg={primaryColor}
            color="white"
            _hover={{ filter: "brightness(0.88)" }}
            _active={{ filter: "brightness(0.8)" }}
            onClick={() => void handleOk()}
          >
            去点 Star
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
