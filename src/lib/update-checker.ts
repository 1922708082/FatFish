"use client";

// 更新源使用 GitHub Releases；owner/repo 默认指向本项目仓库，可用构建期变量覆盖。
//   VITE_UPDATE_OWNER / VITE_UPDATE_REPO  更新源仓库的 owner / repo
//   VITE_UPDATE_TOKEN                     可选只读令牌，留空则匿名请求
const GITHUB_OWNER = import.meta.env.VITE_UPDATE_OWNER ?? "1922708082";
const GITHUB_REPO = import.meta.env.VITE_UPDATE_REPO ?? "FatFish";
const GITHUB_API = "https://api.github.com";

const GITHUB_READ_TOKEN = import.meta.env.VITE_UPDATE_TOKEN ?? "";

// 国内镜像仓库：与 GitHub 同步同名 tag 与同名安装包，下载时三路并发测速
export const GITEE_REPO = "muya0/FatFish";
export const ATOMGIT_REPO = "m0_60328862/FatFish";
const GITEE_API = "https://gitee.com/api/v5";
const ATOMGIT_API = "https://api.atomgit.com/api/v5";

const updateConfigured = () => Boolean(GITHUB_OWNER && GITHUB_REPO);

/** 安装包文件名只由版本号决定，镜像清单不依赖各平台的 assets 字段 */
export function installerAssetName(tagName: string): string {
  return `FatFish_${tagName.replace(/^v/i, "")}_Windows_X86_64.exe`;
}

/**
 * 组装三路下载地址：GitHub 原始地址 + Gitee + AtomGit。
 * 具体走哪一路由下载器并发测速决定；未同步到镜像站的旧版本探测失败后自动跳过。
 */
export function buildDownloadUrls(
  tagName: string,
  assetName: string,
  githubUrl?: string
): string[] {
  const path = `${encodeURIComponent(tagName)}/${encodeURIComponent(assetName)}`;
  const urls = [
    githubUrl,
    `https://gitee.com/${GITEE_REPO}/releases/download/${path}`,
    `https://atomgit.com/${ATOMGIT_REPO}/releases/download/${path}`,
  ];
  return urls.filter((url): url is string => Boolean(url));
}

export interface ReleaseInfo {
  tag_name: string;
  name: string;
  body: string;
  assets: Array<{
    name: string;
    browser_download_url: string;
    size: number;
    /** GitHub 提供的 "sha256:<hex>"，旧资产可能为空 */
    digest?: string | null;
  }>;
  published_at: string;
  html_url: string;
}

// Release 正文除了「更新内容」还可能有「安装说明」等章节，更新日志只展示前者。
const CHANGELOG_HEADING_RE =
  /^#{1,4}\s*(更新内容|更新日志|本次更新|版本更新|更新说明|changelog|release notes|what'?s new|changes)\s*$/i;
const EXCLUDED_SECTION_RE =
  /^#{1,6}\s*(修复内容|修复|安装说明|安装步骤|安装方法|下载与安装|installation|install)\s*$/i;

/** 从 Release 正文中提取「更新内容」，没有对应章节时原样返回。 */
export function extractChangelog(body?: string | null): string {
  const text = (body ?? "").replace(/\r\n/g, "\n").trim();
  if (!text) return "";
  const lines = text.split("\n");
  const start = lines.findIndex((line) => CHANGELOG_HEADING_RE.test(line.trim()));
  if (start >= 0) {
    const rest = lines.slice(start + 1);
    const level = (lines[start].trim().match(/^#+/) ?? ["##"])[0].length;
    const end = rest.findIndex((line) => {
      const trimmed = line.trim();
      if (EXCLUDED_SECTION_RE.test(trimmed)) return true;
      const heading = trimmed.match(/^(#{1,4})\s+\S/);
      return heading ? heading[1].length <= level : false;
    });
    const picked = (end >= 0 ? rest.slice(0, end) : rest).join("\n").trim();
    if (picked) return picked;
  }
  const install = lines.findIndex((line) => EXCLUDED_SECTION_RE.test(line.trim()));
  if (install > 0) {
    const picked = lines.slice(0, install).join("\n").trim();
    if (picked) return picked;
  }
  return text;
}

const releaseBaseUrl = (path: string, query = "") =>
  `${GITHUB_API}/repos/${GITHUB_OWNER}/${GITHUB_REPO}${path}${query}`;

// GitHub Release 响应自带 html_url；缺失时按仓库与 tag 拼接兜底
function releaseHtmlUrl(tagName: string, fallback?: string): string {
  return fallback || `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/tag/${tagName}`;
}

// 携带只读令牌的请求头（仅在配置了令牌时附加），用于提升 API 限流配额
const requestHeaders = () => {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
  };
  if (GITHUB_READ_TOKEN) {
    headers.Authorization = `Bearer ${GITHUB_READ_TOKEN}`;
  }
  return headers;
};

async function fetchGithubLatest(): Promise<ReleaseInfo | null> {
  try {
    const response = await fetch(releaseBaseUrl("/releases/latest"), {
      headers: requestHeaders(),
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return { ...data, html_url: releaseHtmlUrl(data.tag_name, data.html_url) };
  } catch {
    return null;
  }
}

interface MirrorRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  created_at?: string;
  published_at?: string;
  assets?: Array<{
    name?: string;
    browser_download_url?: string;
    size?: number;
    digest?: string | null;
  }>;
}

/** 版本号转可排序数组，用于从镜像站列表里挑最新 PC 版本 */
function versionParts(tag: string): number[] {
  return tag
    .replace(/^v/i, "")
    .split(".")
    .map((part) => Number(part.replace(/\D.*$/, "")) || 0);
}

function compareTagDesc(a: string, b: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (right[i] || 0) - (left[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** 把 Gitee / AtomGit 的 release 列表项转成与 GitHub 一致的结构 */
function mirrorReleaseToInfo(item: MirrorRelease, repoUrl: string): ReleaseInfo | null {
  const tag = (item.tag_name ?? "").trim();
  // 只认 PC 版本标签，跳过 android-v1.0.x
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) return null;
  const name = installerAssetName(tag);
  const matched = item.assets?.find((asset) => asset.name === name);
  return {
    tag_name: tag,
    name: item.name || `小肥鱼 FatFish ${tag}`,
    body: item.body ?? "",
    assets: [
      {
        name,
        browser_download_url:
          matched?.browser_download_url ??
          `https://atomgit.com/${ATOMGIT_REPO}/releases/download/${tag}/${name}`,
        size: matched?.size ?? 0,
        digest: matched?.digest ?? null,
      },
    ],
    published_at: item.published_at ?? item.created_at ?? "",
    html_url: repoUrl,
  };
}

async function fetchMirrorLatest(
  api: string,
  repo: string,
  repoUrl: string
): Promise<ReleaseInfo | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(`${api}/repos/${repo}/releases?per_page=30`, {
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const list = (await response.json()) as MirrorRelease[];
    const infos = list
      .map((item) => mirrorReleaseToInfo(item, repoUrl))
      .filter((info): info is ReleaseInfo => info !== null);
    infos.sort((a, b) => compareTagDesc(a.tag_name, b.tag_name));
    return infos[0] ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 拉取最新版本：GitHub 优先，2.5 秒内没结果就转投国内镜像，
 * 国内网络无法直连 api.github.com 时也能正常检查更新。
 */
export async function fetchLatestRelease(): Promise<ReleaseInfo | null> {
  if (!updateConfigured()) return null;
  const github = await Promise.race([
    fetchGithubLatest(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
  ]);
  if (github) return github;
  return (
    (await fetchMirrorLatest(
      ATOMGIT_API,
      ATOMGIT_REPO,
      `https://atomgit.com/${ATOMGIT_REPO}/releases`
    )) ??
    (await fetchMirrorLatest(GITEE_API, GITEE_REPO, `https://gitee.com/${GITEE_REPO}/releases`))
  );
}

export async function fetchAllReleases(): Promise<ReleaseInfo[]> {
  if (!updateConfigured()) return [];
  try {
    const response = await fetch(releaseBaseUrl("/releases", "?per_page=100"), {
      headers: requestHeaders(),
    });

    if (!response.ok) {
      return [];
    }

    const data = (await response.json()) as ReleaseInfo[];
    return data.map((r) => ({
      ...r,
      html_url: releaseHtmlUrl(r.tag_name, r.html_url),
    }));
  } catch {
    return [];
  }
}

export async function fetchReleaseByTag(tag: string): Promise<ReleaseInfo | null> {
  if (!updateConfigured()) return null;
  // 兼容版本号不带 v 前缀（本地版本来自 Tauri，仓库标签一般带 v 前缀）
  const candidates = tag.startsWith("v") ? [tag] : [tag, `v${tag}`];
  for (const candidate of candidates) {
    try {
      const response = await fetch(
        releaseBaseUrl(`/releases/tags/${encodeURIComponent(candidate)}`),
        { headers: requestHeaders() }
      );
      if (!response.ok) continue;
      const data = await response.json();
      return { ...data, html_url: releaseHtmlUrl(data.tag_name, data.html_url) };
    } catch {
      // 尝试下一个候选标签
    }
  }
  return null;
}

export function compareVersions(current: string, latest: string): boolean {
  const cleanCurrent = current.replace(/^v/, "");
  const cleanLatest = latest.replace(/^v/, "");

  const currentParts = cleanCurrent.split(".").map(Number);
  const latestParts = cleanLatest.split(".").map(Number);

  for (let i = 0; i < Math.max(currentParts.length, latestParts.length); i++) {
    const currentPart = currentParts[i] || 0;
    const latestPart = latestParts[i] || 0;

    if (latestPart > currentPart) return true;
    if (latestPart < currentPart) return false;
  }

  return false;
}
