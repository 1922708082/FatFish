"use client";

// 更新源仓库由构建期环境变量注入，默认留空即关闭更新检查（不会请求任何上游服务）。
//   VITE_UPDATE_OWNER / VITE_UPDATE_REPO  更新源仓库的 owner / repo
//   VITE_UPDATE_TOKEN                     可选只读令牌，留空则匿名请求
const GITCODE_OWNER = import.meta.env.VITE_UPDATE_OWNER ?? "";
const GITCODE_REPO = import.meta.env.VITE_UPDATE_REPO ?? "";
const GITCODE_WEB = "https://gitcode.com";

const GITCODE_READ_TOKEN = import.meta.env.VITE_UPDATE_TOKEN ?? "";

const updateConfigured = () => Boolean(GITCODE_OWNER && GITCODE_REPO);

export interface ReleaseInfo {
  tag_name: string;
  name: string;
  body: string;
  assets: Array<{
    name: string;
    browser_download_url: string;
    size: number;
  }>;
  published_at: string;
  html_url: string;
}

// GitCode 公开仓库的 release 接口可匿名读取，无需 access_token
const releaseBaseUrl = (path: string, query = "") =>
  `https://api.gitcode.com/api/v5/repos/${GITCODE_OWNER}/${GITCODE_REPO}${path}${query}`;

// GitCode 的 release 响应不含顶层 html_url，按仓库与 tag 拼接
function releaseHtmlUrl(tagName: string): string {
  return `${GITCODE_WEB}/${GITCODE_OWNER}/${GITCODE_REPO}/releases/tag/${tagName}`;
}

// 携带只读令牌的请求头（仅在配置了令牌时附加），用于提升 release 接口限流配额
const authenticatedHeaders = () => {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (GITCODE_READ_TOKEN) {
    headers.Authorization = `Bearer ${GITCODE_READ_TOKEN}`;
  }
  return headers;
};

export async function fetchLatestRelease(): Promise<ReleaseInfo | null> {
  if (!updateConfigured()) return null;
  try {
    const response = await fetch(releaseBaseUrl("/releases/latest"), {
      headers: authenticatedHeaders(),
    });

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return { ...data, html_url: releaseHtmlUrl(data.tag_name) };
  } catch {
    return null;
  }
}

export async function fetchAllReleases(): Promise<ReleaseInfo[]> {
  if (!updateConfigured()) return [];
  try {
    const response = await fetch(releaseBaseUrl("/releases", "?per_page=100"), {
      headers: authenticatedHeaders(),
    });

    if (!response.ok) {
      return [];
    }

    const data = await response.json();
    return (data as ReleaseInfo[]).map((r) => ({
      ...r,
      html_url: releaseHtmlUrl(r.tag_name),
    }));
  } catch {
    return [];
  }
}

export async function fetchReleaseByTag(tag: string): Promise<ReleaseInfo | null> {
  if (!updateConfigured()) return null;
  try {
    const response = await fetch(
      releaseBaseUrl(`/releases/tags/${encodeURIComponent(tag)}`),
      {
        headers: authenticatedHeaders(),
      }
    );

    if (!response.ok) {
      return null;
    }

    const data = await response.json();
    return { ...data, html_url: releaseHtmlUrl(data.tag_name) };
  } catch {
    return null;
  }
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