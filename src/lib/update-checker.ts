"use client";

// 更新源使用 GitHub Releases；owner/repo 默认指向本项目仓库，可用构建期变量覆盖。
//   VITE_UPDATE_OWNER / VITE_UPDATE_REPO  更新源仓库的 owner / repo
//   VITE_UPDATE_TOKEN                     可选只读令牌，留空则匿名请求
const GITHUB_OWNER = import.meta.env.VITE_UPDATE_OWNER ?? "1922708082";
const GITHUB_REPO = import.meta.env.VITE_UPDATE_REPO ?? "FatFish";
const GITHUB_API = "https://api.github.com";

const GITHUB_READ_TOKEN = import.meta.env.VITE_UPDATE_TOKEN ?? "";

const updateConfigured = () => Boolean(GITHUB_OWNER && GITHUB_REPO);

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

export async function fetchLatestRelease(): Promise<ReleaseInfo | null> {
  if (!updateConfigured()) return null;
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
