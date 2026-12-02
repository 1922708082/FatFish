#!/usr/bin/env node
/**
 * 小肥鱼官网本地预览服务器
 * - 零依赖：只用 Node.js 内置模块
 * - 静态站点：website/marketing
 * - 反馈接口：POST /api/feedback -> website/data/feedback.ndjson
 *
 * 用法：
 *   node website/server.mjs
 *   PORT=8080 node website/server.mjs
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "marketing");
const DATA_DIR = path.join(__dirname, "data");
const FEEDBACK_FILE = path.join(DATA_DIR, "feedback.ndjson");
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || "127.0.0.1";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

const rateBuckets = new Map();
const WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUESTS = 5;

function log(message) {
  const time = new Date().toISOString().replace("T", " ").slice(0, 19);
  console.log(`[${time}] ${message}`);
}

function json(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function isRateLimited(ip) {
  const now = Date.now();
  const bucket = (rateBuckets.get(ip) || []).filter((time) => now - time < WINDOW_MS);
  if (bucket.length >= MAX_REQUESTS) {
    rateBuckets.set(ip, bucket);
    return true;
  }
  bucket.push(now);
  rateBuckets.set(ip, bucket);
  return false;
}

function readJsonBody(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("JSON 格式无效"));
      }
    });
    req.on("error", reject);
  });
}

function validateFeedback(payload) {
  const errors = [];
  const type = String(payload.type || "").trim();
  const title = String(payload.title || "").trim();
  const content = String(payload.content || "").trim();
  const contact = String(payload.contact || "").trim();
  const systemInfo = String(payload.systemInfo || "").trim();

  if (!["bug", "feature", "performance", "other"].includes(type)) {
    errors.push("反馈类型无效");
  }
  if (title.length < 2 || title.length > 80) {
    errors.push("标题长度需在 2-80 个字符之间");
  }
  if (content.length < 10 || content.length > 2000) {
    errors.push("描述长度需在 10-2000 个字符之间");
  }
  if (contact.length > 120) {
    errors.push("联系方式过长");
  }
  if (systemInfo.length > 400) {
    errors.push("环境信息过长");
  }

  return {
    errors,
    data: {
      type,
      title,
      content,
      contact,
      systemInfo,
    },
  };
}

async function handleFeedback(req, res) {
  const ip =
    (req.headers["x-forwarded-for"] || "").toString().split(",")[0].trim() ||
    req.socket.remoteAddress ||
    "";

  if (isRateLimited(ip)) {
    json(res, 429, {
      ok: false,
      error: { code: 429, message: "提交过于频繁，请稍后再试" },
    });
    return;
  }

  let payload;
  try {
    payload = await readJsonBody(req);
  } catch (error) {
    json(res, 400, {
      ok: false,
      error: { code: 400, message: error.message || "请求无效" },
    });
    return;
  }

  const { errors, data } = validateFeedback(payload);
  if (errors.length) {
    json(res, 400, {
      ok: false,
      error: { code: 400, message: errors.join("；") },
    });
    return;
  }

  const id = `FFT-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(2)
    .toString("hex")
    .toUpperCase()}`;

  const record = {
    id,
    ...data,
    ip,
    createdAt: new Date().toISOString(),
  };

  try {
    await fs.promises.mkdir(DATA_DIR, { recursive: true });
    await fs.promises.appendFile(FEEDBACK_FILE, `${JSON.stringify(record)}\n`, "utf8");
  } catch (error) {
    log(`反馈写入失败: ${error.message}`);
    json(res, 500, {
      ok: false,
      error: { code: 500, message: "反馈暂存失败，请稍后再试" },
    });
    return;
  }

  log(`收到反馈 ${id} (${data.type})`);
  json(res, 200, { ok: true, id });
}

function safePath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    // 畸形百分号编码会让 decodeURIComponent 抛错，直接按无效路径处理
    return null;
  }
  const relative = decoded.replace(/^\/+/, "");
  const resolved = path.resolve(ROOT, relative);
  if (resolved !== ROOT && !resolved.startsWith(`${ROOT}${path.sep}`)) {
    return null;
  }
  return resolved;
}

function resolveFile(urlPath) {
  let filePath = safePath(urlPath);
  if (!filePath) return null;

  if (urlPath === "/" || urlPath === "") {
    filePath = path.join(ROOT, "index.html");
  }

  try {
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, "index.html");
    }
  } catch {
    if (!path.extname(filePath)) {
      const withHtml = `${filePath}.html`;
      if (fs.existsSync(withHtml)) return withHtml;
    }
    return null;
  }

  return fs.existsSync(filePath) ? filePath : null;
}

function serveStatic(req, res, urlPath) {
  let filePath = resolveFile(urlPath);
  let status = 200;

  if (!filePath) {
    filePath = path.join(ROOT, "404.html");
    status = 404;
  }

  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    ...SECURITY_HEADERS,
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
  };

  if (req.method === "HEAD") {
    res.writeHead(status, headers);
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on("error", () => {
    if (!res.headersSent) {
      json(res, 500, { ok: false, error: { code: 500, message: "读取文件失败" } });
    } else {
      res.destroy();
    }
  });
  res.writeHead(status, headers);
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const pathname = url.pathname;

  if (pathname === "/api/health" && req.method === "GET") {
    json(res, 200, { ok: true, service: "fatfish-site", version: "10.6.7" });
    return;
  }

  if (pathname === "/api/feedback") {
    if (req.method !== "POST") {
      json(res, 405, { ok: false, error: { code: 405, message: "仅支持 POST" } });
      return;
    }
    await handleFeedback(req, res);
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    json(res, 405, { ok: false, error: { code: 405, message: "Method Not Allowed" } });
    return;
  }

  serveStatic(req, res, pathname);
});

server.listen(PORT, HOST, () => {
  log(`小肥鱼官网已启动: http://${HOST}:${PORT}`);
  log(`静态目录: ${ROOT}`);
  log(`反馈数据: ${FEEDBACK_FILE}`);
});

function shutdown() {
  log("正在关闭服务器…");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
