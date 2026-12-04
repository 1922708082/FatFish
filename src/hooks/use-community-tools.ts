import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

export type CommunityPlatform = "gitee" | "gitcode";

export interface CommunityTool {
  id: string;
  name: string;
  version: string | null;
  description: string | null;
  category: string;
  tags: string[];
  author: string | null;
  publisher: string | null;
  homepage: string | null;
  submitted_at: string | null;
  launch_target: string | null;
  file: string | null;
  icon: string | null;
  download_url: string | null;
  download_filter: string | null;
  repo_path: string;
  /** 工具来源平台：gitee | gitcode */
  platform: CommunityPlatform;
  install_status: "not_installed" | "installed" | "update_available";
  icon_url: string | null;
}

export interface CommunityUser {
  login: string;
  avatar_url: string | null;
  avatar_data?: string | null;
  name: string | null;
}

export interface CommunityLoginStatus {
  logged_in: boolean;
  user: CommunityUser | null;
}

export interface SubmitCommunityToolParams {
  name: string;
  description: string;
  category: string;
  tags: string;
  zipPath?: string | null;
  launchTarget?: string | null;
  publisher?: string | null;
  homepage?: string | null;
  version?: string | null;
  iconPath?: string | null;
  downloadUrl?: string | null;
  downloadFilter?: string | null;
}

const EMPTY_STATUS: CommunityLoginStatus = { logged_in: false, user: null };

/** 打开外部链接：优先 tauri opener，失败回退 window.open */
async function openExternal(url: string) {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(url);
  } catch {
    window.open(url, "_blank");
  }
}

export function useCommunityTools() {
  const [tools, setTools] = useState<CommunityTool[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 两个平台各自维护登录态，提交时用当前活动平台
  const [statuses, setStatuses] = useState<Record<CommunityPlatform, CommunityLoginStatus>>({
    gitee: EMPTY_STATUS,
    gitcode: EMPTY_STATUS,
  });
  const [activePlatform, setActivePlatform] = useState<CommunityPlatform>("gitee");
  const [submitting, setSubmitting] = useState(false);
  const [submitProgress, setSubmitProgress] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeProgress, setRemoveProgress] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installPercent, setInstallPercent] = useState<number | null>(null);
  const [installMessage, setInstallMessage] = useState<string | null>(null);
  const [downloadDir, setDownloadDirState] = useState<string>("");
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const loginStatus = statuses[activePlatform];

  useEffect(() => {
    invoke<string>("get_community_download_dir")
      .then((dir) => setDownloadDirState(dir))
      .catch(() => {});
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await invoke("invalidate_community_cache");
      const data = await invoke<CommunityTool[]>("get_community_tools");
      setTools(data);
      setCategories([...new Set(data.map((t) => t.category))].sort());
    } catch (e) {
      setError(String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  /** 后端抓头像转 data URI（WebView 直接加载平台 CDN 图不可靠） */
  const loadAvatarData = useCallback(async (platform: CommunityPlatform, login: string) => {
    try {
      const data = await invoke<string | null>("get_community_avatar_data", { platform });
      if (data) {
        setStatuses((prev) => {
          const current = prev[platform];
          if (current.user?.login !== login) return prev;
          return { ...prev, [platform]: { ...current, user: { ...current.user, avatar_data: data } } };
        });
      }
    } catch {
      /* ignore */
    }
  }, []);

  /** 刷新两个平台的登录态；单账号机制下只保留一个活动账号 */
  const refreshLogin = useCallback(async () => {
    const results = await Promise.all(
      (["gitee", "gitcode"] as CommunityPlatform[]).map(async (platform) => {
        try {
          return [platform, await invoke<CommunityLoginStatus>("get_community_login_status", { platform })] as const;
        } catch {
          return [platform, EMPTY_STATUS] as const;
        }
      })
    );
    const next: Record<CommunityPlatform, CommunityLoginStatus> = { gitee: EMPTY_STATUS, gitcode: EMPTY_STATUS };
    for (const [platform, status] of results) next[platform] = status;
    const loggedIn = (["gitee", "gitcode"] as CommunityPlatform[]).filter((p) => next[p].logged_in);
    // 历史版本可能留下两个平台同时登录的状态，这里只保留一个，其余直接退出
    const keep = loggedIn.includes(activePlatform) ? activePlatform : loggedIn[0];
    for (const platform of loggedIn) {
      if (platform === keep) continue;
      try {
        await invoke("community_logout", { platform });
      } catch {
        /* ignore */
      }
      next[platform] = EMPTY_STATUS;
    }
    setStatuses(next);
    if (keep) setActivePlatform(keep);
    if (keep && next[keep].user) await loadAvatarData(keep, next[keep].user!.login);
  }, [loadAvatarData, activePlatform]);

  useEffect(() => {
    refresh();
    refreshLogin();
    return () => {
      if (pollTimer.current) clearInterval(pollTimer.current);
    };
  }, [refresh, refreshLogin]);

  /** 浏览器授权登录：打开平台授权页，本地回调完成后轮询到登录状态 */
  const oauthLogin = useCallback(
    async (platform: CommunityPlatform): Promise<boolean> => {
      try {
        const authorizeUrl = await invoke<string>("community_login_oauth_start", { platform });
        await openExternal(authorizeUrl);
      } catch (e) {
        setError(String(e));
        return false;
      }
      return new Promise((resolve) => {
        if (pollTimer.current) clearInterval(pollTimer.current);
        let tries = 0;
        const timer = setInterval(async () => {
          tries += 1;
          try {
            const status = await invoke<CommunityLoginStatus>("get_community_login_status", { platform });
            if (status.logged_in) {
              clearInterval(timer);
              pollTimer.current = null;
              // 单账号：登录成功后把另一个平台的状态清空（后端同时已清除其令牌）
              setStatuses((prev) => {
                const next: Record<CommunityPlatform, CommunityLoginStatus> = { ...prev, [platform]: status };
                for (const p of ["gitee", "gitcode"] as CommunityPlatform[]) {
                  if (p !== platform) next[p] = EMPTY_STATUS;
                }
                return next;
              });
              setActivePlatform(platform);
              if (status.user) await loadAvatarData(platform, status.user.login);
              await refresh();
              resolve(true);
              return;
            }
          } catch {
            /* 轮询失败继续重试 */
          }
          if (tries >= 200) {
            clearInterval(timer);
            pollTimer.current = null;
            resolve(false);
          }
        }, 1500);
        pollTimer.current = timer;
      });
    },
    [loadAvatarData, refresh]
  );

  const logout = useCallback(
    async (platform: CommunityPlatform) => {
      try {
        await invoke("community_logout", { platform });
      } catch {
        /* ignore */
      }
      setStatuses((prev) => ({ ...prev, [platform]: EMPTY_STATUS }));
    },
    []
  );

  const isAuthor = useCallback(
    (tool: CommunityTool) => {
      const status = statuses[tool.platform] ?? EMPTY_STATUS;
      if (!status.logged_in || !tool.author || !status.user) return false;
      return tool.author.toLowerCase() === status.user.login.toLowerCase();
    },
    [statuses]
  );

  const openZip = useCallback(async (tool: CommunityTool) => {
    await invoke("open_community_zip", {
      category: tool.category,
      id: tool.id,
      file: tool.file,
    });
  }, []);

  const setDownloadDir = useCallback(async (dir: string) => {
    await invoke<string>("set_community_download_dir", { dir });
    setDownloadDirState(dir);
  }, []);

  const pickDownloadDir = useCallback(async () => {
    const dir = await invoke<string | null>("pick_community_download_dir");
    if (dir) await setDownloadDir(dir);
  }, [setDownloadDir]);

  const install = useCallback(async (tool: CommunityTool) => {
    setInstalling(true);
    setInstallPercent(null);
    setInstallMessage("准备下载...");
    setTools((prev) =>
      prev.map((x) => (x.id === tool.id && x.category === tool.category ? { ...x, install_status: "installed" } : x))
    );
    try {
      const unlisten = await import("@tauri-apps/api/event").then(({ listen }) =>
        listen<{ message: string; percent?: number | null }>("community-install-progress", (e) => {
          setInstallMessage(e.payload.message);
          const p = e.payload.percent ?? null;
          if (typeof p === "number") setInstallPercent(p);
        })
      );
      await invoke("install_community_tool", {
        category: tool.category,
        id: tool.id,
        file: tool.file,
        downloadUrl: tool.download_url,
        platform: tool.platform,
      });
      unlisten();
    } finally {
      setInstalling(false);
      setInstallPercent(null);
      setInstallMessage(null);
    }
  }, []);

  const submit = useCallback(
    async (params: SubmitCommunityToolParams): Promise<string> => {
      setSubmitting(true);
      setSubmitProgress("正在准备提交...");
      try {
        const unlisten = await import("@tauri-apps/api/event").then(({ listen }) =>
          listen<{ message: string }>("community-submit-progress", (e) => {
            setSubmitProgress(e.payload.message);
          })
        );
        const prUrl = await invoke<string>("submit_community_tool", {
          name: params.name,
          description: params.description,
          category: params.category,
          tags: params.tags,
          zipPath: params.zipPath ?? null,
          launchTarget: params.launchTarget ?? null,
          publisher: params.publisher ?? null,
          homepage: params.homepage ?? null,
          version: params.version ?? null,
          iconPath: params.iconPath ?? null,
          downloadUrl: params.downloadUrl ?? null,
          downloadFilter: params.downloadFilter ?? null,
          platform: activePlatform,
        });
        unlisten();
        await refresh();
        return prUrl;
      } finally {
        setSubmitting(false);
        setSubmitProgress(null);
      }
    },
    [refresh, activePlatform]
  );

  const remove = useCallback(
    async (tool: CommunityTool) => {
      setRemoving(true);
      setRemoveProgress("正在准备删除...");
      try {
        const unlisten = await import("@tauri-apps/api/event").then(({ listen }) =>
          listen<{ message: string }>("community-submit-progress", (e) => {
            setRemoveProgress(e.payload.message);
          })
        );
        const prUrl = await invoke<string>("delete_community_tool", {
          id: tool.id,
          name: tool.name,
          category: tool.category,
          author: tool.author,
          repoPath: tool.repo_path,
          platform: tool.platform,
        });
        unlisten();
        await refresh();
        return prUrl;
      } finally {
        setRemoving(false);
        setRemoveProgress(null);
      }
    },
    [refresh]
  );

  return {
    tools,
    categories,
    loading,
    error,
    loginStatus,
    statuses,
    activePlatform,
    setActivePlatform,
    submitting,
    submitProgress,
    removing,
    removeProgress,
    installing,
    installPercent,
    installMessage,
    refresh,
    refreshLogin,
    oauthLogin,
    logout,
    isAuthor,
    install,
    openZip,
    downloadDir,
    setDownloadDir,
    pickDownloadDir,
    submit,
    remove,
  };
}
