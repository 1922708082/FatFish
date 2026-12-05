#!/usr/bin/env python3
"""小肥鱼官网服务：静态站点 + 反馈 API + 管理后台 API（仅使用 Python 标准库）。

生产环境仅反代 /api/*，静态文件由 OpenResty/Nginx 直接托管。
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import hmac
import io
import json
import os
import subprocess
import re
import shlex
import sqlite3
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from contextlib import closing
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

# 安卓 APK 的三路下载源：按实测下载速度排序（AtomGit 最快），客户端还会再测速一次
ANDROID_APK_MIRRORS = (
    "https://atomgit.com/m0_60328862/FatFish/releases/download/{tag}/{name}",
    "https://gitee.com/muya0/FatFish/releases/download/{tag}/{name}",
    "https://github.com/1922708082/FatFish/releases/download/{tag}/{name}",
)

# 电脑端安装包的三路镜像：按实测下载速度排序（AtomGit 最快），供官网下载页直接使用
PC_MIRROR_TEMPLATES = (
    "https://atomgit.com/m0_60328862/FatFish/releases/download/{tag}/{name}",
    "https://gitee.com/muya0/FatFish/releases/download/{tag}/{name}",
    "https://github.com/1922708082/FatFish/releases/download/{tag}/{name}",
)

# 官网更新记录 / 下载页的 GitHub 同步源；GitHub 不可达时退回 AtomGit、Gitee
PC_RELEASE_SOURCES = (
    "https://api.github.com/repos/1922708082/FatFish/releases?per_page=50",
    "https://api.atomgit.com/api/v5/repos/m0_60328862/FatFish/releases?per_page=50",
    "https://gitee.com/api/v5/repos/muya0/FatFish/releases?per_page=50",
)
PC_RELEASE_CACHE_TTL = 600
_pc_release_cache: dict = {"at": 0.0, "data": None}
_pc_release_lock = threading.Lock()

MIME = {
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
}

SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}

RATE_WINDOW_SECONDS = 10 * 60
RATE_MAX_REQUESTS = 5
MAX_BODY_BYTES = 32 * 1024

FEEDBACK_TYPES = {"bug", "feature", "performance", "other"}

rate_buckets: dict[str, list[float]] = {}
rate_lock = threading.Lock()

popularity_lock = threading.Lock()


def json_bytes(payload: dict) -> bytes:
    return json.dumps(payload, ensure_ascii=False).encode("utf-8")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def china_today() -> str:
    """今日人气按中国时区换日。"""
    return (datetime.now(timezone.utc) + timedelta(hours=8)).strftime("%Y-%m-%d")


def load_site_config() -> dict:
    """反馈通知配置：微信 ClawBot（推荐）/ 飞书群机器人 Webhook，配置了哪个就走哪个。
    另含 Gitee / GitCode OAuth 应用凭据：客户端只带公开的 client_id，secret 只保存在服务端。"""
    return {
        "clawbot_cmd": os.environ.get("FATFISH_CLAWBOT_CMD", "").strip(),
        "feishu_webhook": os.environ.get("FATFISH_FEISHU_WEBHOOK", "").strip(),
        "gitee_oauth_client_id": os.environ.get("FATFISH_GITEE_OAUTH_ID", "").strip(),
        "gitee_oauth_client_secret": os.environ.get("FATFISH_GITEE_OAUTH_SECRET", "").strip(),
        "gitcode_oauth_client_id": os.environ.get("FATFISH_GITCODE_OAUTH_ID", "").strip(),
        "gitcode_oauth_client_secret": os.environ.get("FATFISH_GITCODE_OAUTH_SECRET", "").strip(),
        # 三角洲改枪码自建服务：管理端账号与签名密钥（未配置密码时管理端不可登录）
        "df_admin_user": os.environ.get("FATFISH_DF_ADMIN_USER", "admin").strip() or "admin",
        "df_admin_password": os.environ.get("FATFISH_DF_ADMIN_PASSWORD", "").strip(),
        "df_secret": os.environ.get("FATFISH_DF_SECRET", "").strip(),
    }


# 社区工具登录支持的两个代码托管平台：token 端点与配置键
OAUTH_PLATFORMS = {
    "gitee": ("https://gitee.com/oauth/token", "gitee_oauth_client_id", "gitee_oauth_client_secret"),
    # AtomGit/GitCode 的 OAuth 端点不在 api 域名下，且参数按官方文档走 query
    "gitcode": ("https://atomgit.com/oauth/token", "gitcode_oauth_client_id", "gitcode_oauth_client_secret"),
}


def init_db(db_path: Path, legacy_ndjson: Path) -> None:
    conn = sqlite3.connect(str(db_path), timeout=10)
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS feedback (
                id TEXT PRIMARY KEY,
                type TEXT NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                contact TEXT NOT NULL DEFAULT '',
                system_info TEXT NOT NULL DEFAULT '',
                ip TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                updated_at TEXT NOT NULL,
                note TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at);
            CREATE INDEX IF NOT EXISTS idx_feedback_status ON feedback(status);
            CREATE INDEX IF NOT EXISTS idx_feedback_type ON feedback(type);
            """
        )
        conn.commit()

        count = conn.execute("SELECT COUNT(*) FROM feedback").fetchone()[0]
        if count == 0 and legacy_ndjson.is_file() and legacy_ndjson.stat().st_size > 0:
            imported = 0
            for line in legacy_ndjson.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    record = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if not isinstance(record, dict) or not record.get("id"):
                    continue
                created = str(record.get("createdAt") or utc_now_iso())
                conn.execute(
                    """
                    INSERT OR IGNORE INTO feedback
                    (id, type, title, content, contact, system_info, ip, created_at, status, updated_at, note)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, '')
                    """,
                    (
                        str(record.get("id")),
                        str(record.get("type") or "other"),
                        str(record.get("title") or ""),
                        str(record.get("content") or ""),
                        str(record.get("contact") or ""),
                        str(record.get("systemInfo") or ""),
                        str(record.get("ip") or ""),
                        created,
                        created,
                    ),
                )
                imported += 1
            conn.commit()
            if imported:
                backup = legacy_ndjson.with_name(
                    f"feedback.ndjson.migrated-{datetime.now().strftime('%Y%m%d%H%M%S')}"
                )
                legacy_ndjson.rename(backup)
                print(f"已迁移 {imported} 条旧反馈到 SQLite，原文件备份为 {backup}", flush=True)
    finally:
        conn.close()


def init_loadouts_db(db_path: Path) -> None:
    """三角洲改枪码自建库：分类 / 武器 / 改枪码（审核制）。"""
    conn = sqlite3.connect(str(db_path), timeout=10)
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS df_categories (
                id INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT '',
                sort_order INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS df_weapons (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category_id INTEGER NOT NULL,
                weapon_name TEXT NOT NULL,
                UNIQUE(category_id, weapon_name)
            );
            CREATE TABLE IF NOT EXISTS df_loadouts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category_id INTEGER NOT NULL,
                weapon_name TEXT NOT NULL,
                code TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                cost INTEGER NOT NULL DEFAULT 0,
                author TEXT NOT NULL DEFAULT '',
                likes INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT NOT NULL,
                reported INTEGER NOT NULL DEFAULT 0,
                report_count INTEGER NOT NULL DEFAULT 0,
                ip TEXT NOT NULL DEFAULT ''
            );
            CREATE INDEX IF NOT EXISTS idx_df_loadouts_status ON df_loadouts(status);
            CREATE INDEX IF NOT EXISTS idx_df_loadouts_category ON df_loadouts(category_id);
            """
        )
        conn.commit()
    finally:
        conn.close()


def loadouts_seed_default() -> list[tuple[int, str, str]]:
    """上游分类的快照；首次启动且没有分类时用它兜底，避免页面空白。"""
    return [
        (1, "步枪", ""),
        (2, "冲锋枪", ""),
        (3, "狙击步枪", ""),
        (4, "轻机枪", ""),
        (5, "霰弹枪", ""),
        (6, "手枪", ""),
        (7, "特殊", ""),
    ]


def post_json(url: str, payload: dict, timeout: float = 6.0) -> None:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "FatFishSite/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        response.read()


def notify_new_feedback(config: dict, record: dict) -> None:
    """新反馈通知：微信 ClawBot / 飞书群机器人，配置了哪个就走哪个。"""
    summary = (
        f"新反馈 {record['id']}（{record['type']}）\n"
        f"标题：{record['title']}\n"
        f"时间：{record['createdAt']}\n"
        f"联系方式：{record['contact'] or '未填写'}\n"
        f"内容：{record['content'][:300]}"
    )
    delivered = False

    if config["clawbot_cmd"]:
        try:
            subprocess.run(
                [*shlex.split(config["clawbot_cmd"]), f"小肥鱼反馈：{record['title']}", summary],
                timeout=25,
                check=True,
                capture_output=True,
                env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"},
            )
            delivered = True
            print(f"反馈 {record['id']} 微信通知已发送", flush=True)
        except Exception as exc:  # noqa: BLE001
            print(f"反馈 {record['id']} 微信通知失败: {exc}", flush=True)

    if config["feishu_webhook"]:
        try:
            post_json(
                config["feishu_webhook"],
                {"msg_type": "text", "content": {"text": summary}},
            )
            delivered = True
            print(f"反馈 {record['id']} 飞书通知已发送", flush=True)
        except Exception as exc:  # noqa: BLE001
            print(f"反馈 {record['id']} 飞书通知失败: {exc}", flush=True)

    if not delivered:
        print(f"反馈 {record['id']} 未配置通知渠道，跳过通知", flush=True)


class SiteHandler(BaseHTTPRequestHandler):
    server_version = "FatFishSite/1.1"
    protocol_version = "HTTP/1.1"
    # 改枪码上传限流：每个 IP 每小时最多 10 条
    df_upload_buckets: dict[str, list[float]] = {}

    # ---------- 基础响应 ----------
    def send_json(self, status: int, payload: dict, extra_headers: dict | None = None) -> None:
        body = json_bytes(payload)
        self.send_response(status)
        for key, value in SECURITY_HEADERS.items():
            self.send_header(key, value)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_bytes(
        self,
        status: int,
        body: bytes,
        content_type: str,
        extra_headers: dict | None = None,
    ) -> None:
        self.send_response(status)
        for key, value in SECURITY_HEADERS.items():
            self.send_header(key, value)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for key, value in (extra_headers or {}).items():
            self.send_header(key, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_api_error(self, status: int, message: str) -> None:
        self.send_json(status, {"ok": False, "error": {"code": status, "message": message}})

    def log_message(self, fmt: str, *args) -> None:
        timestamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        print(f"[{timestamp}] {self.address_string()} {fmt % args}", flush=True)

    def client_ip(self) -> str:
        # nginx 会覆盖 X-Real-IP，优先使用，避免客户端伪造 X-Forwarded-For 绕过限流
        real_ip = self.headers.get("X-Real-IP", "").strip()
        if real_ip:
            return real_ip
        forwarded = self.headers.get("X-Forwarded-For", "").split(",")[0].strip()
        if forwarded:
            return forwarded
        return self.client_address[0]

    # ---------- 路由 ----------
    def do_GET(self) -> None:  # noqa: N802
        self.route("GET")

    def do_HEAD(self) -> None:  # noqa: N802
        self.route("HEAD")

    def do_POST(self) -> None:  # noqa: N802
        self.route("POST")

    def do_PUT(self) -> None:  # noqa: N802
        self.route("PUT")

    def do_PATCH(self) -> None:  # noqa: N802
        self.route("PATCH")

    def do_DELETE(self) -> None:  # noqa: N802
        self.route("DELETE")

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.route("OPTIONS")

    def route(self, method: str) -> None:
        path = urlparse(self.path).path

        if path == "/api/health":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            self.send_json(200, {"ok": True, "service": "fatfish-site", "version": "0.3.5"})
            return

        if path == "/api/feedback":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.handle_feedback()
            return

        if path == "/api/oauth/gitee":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.handle_oauth("gitee", "authorization_code")
            return

        if path == "/api/oauth/gitee/refresh":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.handle_oauth("gitee", "refresh_token")
            return

        if path == "/api/oauth/gitcode":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.handle_oauth("gitcode", "authorization_code")
            return

        if path == "/api/oauth/gitcode/refresh":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.handle_oauth("gitcode", "refresh_token")
            return

        if path == "/api/pc/latest":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            self.handle_pc_latest()
            return

        if path == "/api/pc/releases":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            self.handle_pc_releases()
            return

        if path == "/api/android/latest":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            self.handle_android_latest()
            return

        if path == "/api/statistics":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.handle_statistics()
            return

        if path == "/api/announcements":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            self.handle_announcements()
            return

        if path == "/api/popularity":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            self.handle_popularity()
            return

        if path == "/api/popularity/visit":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.handle_popularity_visit()
            return

        if path.startswith("/api/categories") or path.startswith("/api/weapons") or path.startswith("/api/loadouts") or path.startswith("/api/admin"):
            self.handle_df_routes(path, method)
            return

        if method not in ("GET", "HEAD"):
            self.send_api_error(405, "Method Not Allowed")
            return

        self.serve_static(path, method)

    # ---------- 社区工具 OAuth 代理（客户端不携带 client_secret） ----------
    GITEE_OAUTH_REDIRECT_PREFIX = "http://127.0.0.1:"

    def handle_oauth(self, platform: str, grant_type: str) -> None:
        token_url, id_key, secret_key = OAUTH_PLATFORMS[platform]
        config = load_site_config()
        client_id = config[id_key]
        client_secret = config[secret_key]
        if not client_id or not client_secret:
            self.send_api_error(503, f"服务端未配置 {platform} OAuth 应用")
            return

        payload = self.read_json_body(8192)
        if payload is None:
            return

        form = {
            "grant_type": grant_type,
            "client_id": client_id,
            "client_secret": client_secret,
        }
        if grant_type == "authorization_code":
            code = str(payload.get("code") or "").strip()
            redirect_uri = str(payload.get("redirect_uri") or "").strip()
            # 只接受本机回环回调，避免该接口被当作通用跳板
            if not code or not redirect_uri.startswith(self.GITEE_OAUTH_REDIRECT_PREFIX):
                self.send_api_error(400, "参数无效")
                return
            form["code"] = code
            form["redirect_uri"] = redirect_uri
        else:
            refresh_token = str(payload.get("refresh_token") or "").strip()
            if not refresh_token:
                self.send_api_error(400, "refresh_token 不能为空")
                return
            form["refresh_token"] = refresh_token

        # gitcode 按官方文档把参数放在 query 上，gitee 沿用表单体
        request_url = token_url
        request_data = urllib.parse.urlencode(form).encode("utf-8")
        if platform == "gitcode":
            request_url = token_url + "?" + urllib.parse.urlencode(form)
            request_data = b""

        request = urllib.request.Request(
            request_url,
            data=request_data,
            headers={
                "User-Agent": "fatfish-site",
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=15) as response:
                result = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                detail = exc.read().decode("utf-8", "ignore")
            except Exception:  # noqa: BLE001
                detail = ""
            self.send_json(
                401,
                {
                    "ok": False,
                    "error": {
                        "code": 401,
                        "message": f"{platform} 令牌换取失败",
                        "detail": detail[:300],
                    },
                },
            )
            return
        except Exception as exc:  # noqa: BLE001
            self.send_api_error(502, f"{platform} 令牌换取失败：{exc}")
            return

        access_token = str(result.get("access_token") or "")
        if not access_token:
            self.send_api_error(502, f"{platform} 未返回 access_token")
            return

        self.send_json(
            200,
            {
                "ok": True,
                "data": {
                    "accessToken": access_token,
                    "refreshToken": str(result.get("refresh_token") or ""),
                    "expiresIn": int(result.get("expires_in") or 86400),
                    "scope": str(result.get("scope") or ""),
                },
            },
        )

    # ---------- 电脑端版本同步（官网下载页 / 更新记录） ----------
    @staticmethod
    def fetch_release_json(url: str):
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": "fatfish-site",
                "Accept": "application/vnd.github+json, application/json",
            },
        )
        with urllib.request.urlopen(request, timeout=8) as response:
            return json.loads(response.read().decode("utf-8"))

    @staticmethod
    def normalize_pc_release(item: dict) -> dict | None:
        """把 GitHub / AtomGit / Gitee 的 release 统一成官网需要的结构。"""
        tag = str(item.get("tag_name") or "").strip()
        if not re.fullmatch(r"v\d+\.\d+\.\d+", tag):
            return None
        version = tag[1:]
        asset_name = f"FatFish_{version}_Windows_X86_64.exe"
        urls = [template.format(tag=tag, name=asset_name) for template in PC_MIRROR_TEMPLATES]
        return {
            "tag": tag,
            "version": version,
            "name": item.get("name") or f"小肥鱼 FatFish {tag}",
            "body": item.get("body") or "",
            "htmlUrl": item.get("html_url")
            or f"https://github.com/1922708082/FatFish/releases/tag/{tag}",
            "publishedAt": item.get("published_at") or item.get("created_at") or "",
            "assets": [{"name": asset_name, "url": urls[0], "urls": urls, "size": 0}],
        }

    def load_pc_releases(self) -> list[dict]:
        """优先读 GitHub，失败时退回 AtomGit / Gitee；结果缓存 10 分钟。"""
        now = time.time()
        with _pc_release_lock:
            cached = _pc_release_cache["data"]
            if cached and now - _pc_release_cache["at"] < PC_RELEASE_CACHE_TTL:
                return cached
        releases: list[dict] = []
        for url in PC_RELEASE_SOURCES:
            try:
                raw = self.fetch_release_json(url)
            except Exception as exc:  # noqa: BLE001
                print(f"[pc-releases] {url} 失败: {exc}", flush=True)
                continue
            items = raw if isinstance(raw, list) else [raw]
            normalized = [self.normalize_pc_release(item) for item in items if isinstance(item, dict)]
            releases = [item for item in normalized if item]
            if releases:
                break
        if releases:
            releases.sort(
                key=lambda item: tuple(int(part) for part in item["version"].split(".")),
                reverse=True,
            )
            with _pc_release_lock:
                _pc_release_cache["data"] = releases
                _pc_release_cache["at"] = now
        return releases

    def handle_pc_latest(self) -> None:
        releases = self.load_pc_releases()
        if not releases:
            self.send_api_error(503, "版本信息暂时不可用")
            return
        self.send_json(200, {"ok": True, "data": releases[0]})

    def handle_pc_releases(self) -> None:
        self.send_json(200, {"ok": True, "data": self.load_pc_releases()})

    # ---------- 安卓版本 / 启动统计 ----------
    @staticmethod
    def android_apk_urls(payload: dict) -> list[str]:
        """优先使用数据文件里的 apkUrls；否则按版本号拼出三路下载地址。"""
        explicit = [url for url in (payload.get("apkUrls") or []) if isinstance(url, str) and url]
        if explicit:
            return explicit
        base = str(payload.get("apkUrl") or "")
        if not base:
            return []
        version = str(payload.get("version") or "").strip()
        tag = str(payload.get("tag") or "").strip() or (f"android-v{version}" if version else "")
        name = base.split("?", 1)[0].rstrip("/").rsplit("/", 1)[-1]
        if not tag or not name:
            return [base]
        return [template.format(tag=tag, name=name) for template in ANDROID_APK_MIRRORS]

    def handle_android_latest(self) -> None:
        """返回 data/android-latest.json；发版时只改这个文件，不用重启服务。"""
        file = self.server.data_dir / "android-latest.json"
        try:
            payload = json.loads(file.read_text(encoding="utf-8"))
        except FileNotFoundError:
            self.send_api_error(404, "尚未发布安卓版本")
            return
        except (OSError, json.JSONDecodeError):
            self.send_api_error(500, "安卓版本信息读取失败")
            return
        data = dict(payload)
        data["apkUrls"] = self.android_apk_urls(payload)
        self.send_json(200, {"ok": True, "data": data})

    def handle_statistics(self) -> None:
        payload = self.read_json_body(4096)
        if payload is None:
            return
        record = {
            "version": str(payload.get("version", ""))[:64],
            "os": str(payload.get("os", ""))[:32],
            "ip": self.client_ip(),
            "createdAt": utc_now_iso(),
        }
        try:
            with (self.server.data_dir / "statistics.jsonl").open("a", encoding="utf-8") as handle:
                handle.write(json.dumps(record, ensure_ascii=False) + "\n")
        except OSError:
            self.send_api_error(500, "统计写入失败")
            return
        self.send_json(200, {"ok": True})

    # ---------- 公告 / 今日人气 ----------
    def handle_announcements(self) -> None:
        """公告由运营直接编辑 data/announcements.json；缺失时返回空列表。"""
        payload = {"version": 1, "announce_list": []}
        file = self.server.data_dir / "announcements.json"
        try:
            loaded = json.loads(file.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                payload = loaded
        except (FileNotFoundError, OSError, json.JSONDecodeError):
            pass
        self.send_json(200, payload)

    def popularity_state(self) -> dict:
        today = china_today()
        file = self.server.data_dir / "popularity.json"
        try:
            data = json.loads(file.read_text(encoding="utf-8"))
        except (FileNotFoundError, OSError, json.JSONDecodeError):
            data = {}
        if not isinstance(data, dict) or data.get("date") != today:
            data = {"date": today, "count": 0, "clients": []}
        if not isinstance(data.get("clients"), list):
            data["clients"] = []
        if not isinstance(data.get("count"), int):
            data["count"] = len(data["clients"])
        return data

    def save_popularity(self, data: dict) -> None:
        try:
            (self.server.data_dir / "popularity.json").write_text(
                json.dumps(data, ensure_ascii=False), encoding="utf-8"
            )
        except OSError:
            pass

    def handle_popularity(self) -> None:
        with popularity_lock:
            data = self.popularity_state()
        self.send_json(200, {"ok": True, "data": {"date": data["date"], "count": data["count"]}})

    def handle_popularity_visit(self) -> None:
        payload = self.read_json_body(1024)
        if payload is None:
            return
        client = str(payload.get("clientId", "")).strip()[:128]
        if not client:
            client = "ip:" + self.client_ip()
        key = hashlib.sha256(client.encode("utf-8")).hexdigest()[:32]
        with popularity_lock:
            data = self.popularity_state()
            clients = data["clients"]
            if key not in clients:
                clients.append(key)
                data["clients"] = clients[-20000:]
                data["count"] += 1
                self.save_popularity(data)
        self.send_json(200, {"ok": True, "data": {"date": data["date"], "count": data["count"]}})

    # ---------- 三角洲改枪码（自建服务，兼容上游接口） ----------
    def df_headers(self) -> dict:
        # 客户端是 Tauri WebView（跨源），与上游一致放开 CORS
        return {"Access-Control-Allow-Origin": "*"}

    def df_connect(self):
        return closing(sqlite3.connect(str(self.server.df_db_path), timeout=10))

    def df_token_secret(self) -> bytes:
        secret = (
            self.server.site_config.get("df_secret")
            or self.server.site_config.get("df_admin_password")
            or "fatfish-df"
        )
        return ("df:" + secret).encode("utf-8")

    def issue_df_token(self) -> str:
        expires = int(time.time()) + 12 * 3600
        signature = hmac.new(
            self.df_token_secret(), str(expires).encode("utf-8"), hashlib.sha256
        ).hexdigest()
        return f"{expires}.{signature}"

    def require_df_admin(self) -> bool:
        header = self.headers.get("Authorization", "")
        token = header[7:].strip() if header.lower().startswith("bearer ") else ""
        if "." not in token:
            self.send_json(401, {"ok": False, "error": "未登录"}, self.df_headers())
            return False
        expires_text, signature = token.split(".", 1)
        expected = hmac.new(
            self.df_token_secret(), expires_text.encode("utf-8"), hashlib.sha256
        ).hexdigest()
        if not hmac.compare_digest(signature, expected):
            self.send_json(401, {"ok": False, "error": "登录已失效"}, self.df_headers())
            return False
        try:
            expires = int(expires_text)
        except ValueError:
            expires = 0
        if expires < int(time.time()):
            self.send_json(401, {"ok": False, "error": "登录已过期"}, self.df_headers())
            return False
        return True

    def handle_df_routes(self, path: str, method: str) -> None:
        if method == "OPTIONS":
            self.send_response(204)
            for key, value in self.df_headers().items():
                self.send_header(key, value)
            self.send_header("Access-Control-Allow-Methods", "GET,HEAD,POST,PATCH,DELETE,OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "content-type,authorization")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if path == "/api/categories":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            self.df_categories()
            return

        if path.startswith("/api/weapons/"):
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            raw = path[len("/api/weapons/"):].strip("/")
            try:
                category_id = int(raw)
            except ValueError:
                self.send_json(400, {"error": "分类无效"}, self.df_headers())
                return
            self.df_weapons(category_id)
            return

        if path == "/api/loadouts":
            if method == "GET":
                self.df_list_loadouts()
            elif method == "POST":
                self.df_create_loadout()
            else:
                self.send_api_error(405, "仅支持 GET/POST")
            return

        if path.startswith("/api/loadouts/"):
            parts = [item for item in path[len("/api/loadouts/"):].split("/") if item]
            if len(parts) != 2 or method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            try:
                loadout_id = int(parts[0])
            except ValueError:
                self.send_json(400, {"error": "编号无效"}, self.df_headers())
                return
            action = parts[1]
            if action == "like":
                self.df_like(loadout_id)
            elif action == "report":
                self.df_report(loadout_id)
            else:
                self.send_api_error(404, "接口不存在")
            return

        if path == "/api/admin/login":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.df_admin_login()
            return

        if path == "/api/admin/seed":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            if not self.require_df_admin():
                return
            self.df_admin_seed()
            return

        if path == "/api/admin/loadouts":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            if not self.require_df_admin():
                return
            self.df_admin_list()
            return

        if path.startswith("/api/admin/loadouts/"):
            if not self.require_df_admin():
                return
            parts = [item for item in path[len("/api/admin/loadouts/"):].split("/") if item]
            if not parts:
                self.send_api_error(404, "接口不存在")
                return
            try:
                loadout_id = int(parts[0])
            except ValueError:
                self.send_json(400, {"error": "编号无效"}, self.df_headers())
                return
            if method == "PATCH" and len(parts) == 1:
                self.df_admin_edit(loadout_id)
                return
            if method == "POST" and len(parts) == 2:
                self.df_admin_action(loadout_id, parts[1])
                return
            self.send_api_error(405, "不支持的方法")
            return

        self.send_api_error(404, "接口不存在")

    def df_categories(self) -> None:
        with self.df_connect() as conn:
            rows = conn.execute(
                """
                SELECT c.id, c.name, c.icon, c.sort_order,
                       (SELECT COUNT(*) FROM df_loadouts l
                         WHERE l.category_id = c.id AND l.status = 'approved') AS loadout_count
                FROM df_categories c ORDER BY c.sort_order, c.id
                """
            ).fetchall()
        payload = [
            {"id": row[0], "name": row[1], "icon": row[2], "sort_order": row[3], "loadout_count": row[4]}
            for row in rows
        ]
        self.send_json(200, payload, self.df_headers())

    def df_weapons(self, category_id: int) -> None:
        with self.df_connect() as conn:
            rows = conn.execute(
                """
                SELECT weapon_name, COUNT(*) FROM df_loadouts
                WHERE category_id = ? AND status = 'approved'
                GROUP BY weapon_name ORDER BY COUNT(*) DESC, weapon_name
                """,
                (category_id,),
            ).fetchall()
        self.send_json(
            200,
            [{"weapon_name": row[0], "count": row[1]} for row in rows],
            self.df_headers(),
        )

    def df_list_loadouts(self) -> None:
        query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        try:
            page = max(1, int(query.get("page", ["1"])[0]))
        except ValueError:
            page = 1
        try:
            page_size = min(100, max(1, int(query.get("pageSize", ["24"])[0])))
        except ValueError:
            page_size = 24

        conditions = ["l.status = 'approved'"]
        params: list[object] = []
        category = query.get("category_id", [""])[0]
        if category and category != "all":
            try:
                conditions.append("l.category_id = ?")
                params.append(int(category))
            except ValueError:
                pass
        weapon = query.get("weapon_name", [""])[0].strip()
        if weapon:
            conditions.append("l.weapon_name = ?")
            params.append(weapon)
        keyword = query.get("search", [""])[0].strip()
        if keyword:
            like = f"%{keyword}%"
            conditions.append("(l.weapon_name LIKE ? OR l.code LIKE ? OR l.author LIKE ?)")
            params.extend([like, like, like])

        where = " AND ".join(conditions)
        with self.df_connect() as conn:
            total = conn.execute(
                f"SELECT COUNT(*) FROM df_loadouts l WHERE {where}", params
            ).fetchone()[0]
            rows = conn.execute(
                f"""
                SELECT l.id, l.category_id, l.weapon_name, l.code, l.description, l.cost,
                       l.author, l.likes, l.status, l.created_at, c.name
                FROM df_loadouts l LEFT JOIN df_categories c ON c.id = l.category_id
                WHERE {where}
                ORDER BY l.likes DESC, l.id DESC
                LIMIT ? OFFSET ?
                """,
                params + [page_size, (page - 1) * page_size],
            ).fetchall()

        data = [
            {
                "id": row[0],
                "category_id": row[1],
                "weapon_name": row[2],
                "code": row[3],
                "description": row[4],
                "cost": row[5],
                "author": row[6],
                "likes": row[7],
                "status": row[8],
                "created_at": row[9],
                "category_name": row[10] or "",
            }
            for row in rows
        ]
        total_pages = max(1, (total + page_size - 1) // page_size)
        self.send_json(
            200,
            {"data": data, "total": total, "page": page, "totalPages": total_pages},
            self.df_headers(),
        )

    def df_create_loadout(self) -> None:
        payload = self.read_json_body(16 * 1024)
        if payload is None:
            return

        ip = self.client_ip()
        if self.df_upload_limited(ip):
            self.send_json(429, {"error": "提交过于频繁，请稍后再试"}, self.df_headers())
            return

        try:
            category_id = int(payload.get("category_id") or 0)
        except (TypeError, ValueError):
            category_id = 0
        weapon_name = str(payload.get("weapon_name") or "").strip()[:40]
        code = str(payload.get("code") or "").strip()[:500]
        description = str(payload.get("description") or "").strip()[:500]
        author = str(payload.get("author") or "").strip()[:40] or "匿名"
        try:
            cost = max(0, int(payload.get("cost") or 0))
        except (TypeError, ValueError):
            cost = 0

        if not category_id or not weapon_name or not code:
            self.send_json(
                400, {"error": "请填写必填字段（分类、武器名称、改枪码）"}, self.df_headers()
            )
            return

        with self.df_connect() as conn:
            exists = conn.execute(
                "SELECT 1 FROM df_categories WHERE id = ?", (category_id,)
            ).fetchone()
            if not exists:
                self.send_json(400, {"error": "分类不存在"}, self.df_headers())
                return
            cursor = conn.execute(
                """
                INSERT INTO df_loadouts
                (category_id, weapon_name, code, description, cost, author, likes, status, created_at, ip)
                VALUES (?, ?, ?, ?, ?, ?, 0, 'pending', ?, ?)
                """,
                (category_id, weapon_name, code, description, cost, author, utc_now_iso(), ip),
            )
            conn.commit()
            loadout_id = cursor.lastrowid

        self.df_upload_buckets.setdefault(ip, []).append(time.time())
        self.send_json(200, {"id": loadout_id, "likes": 0}, self.df_headers())

    def df_upload_limited(self, ip: str) -> bool:
        window = 3600.0
        limit = 10
        now = time.time()
        with rate_lock:
            bucket = [stamp for stamp in self.df_upload_buckets.get(ip, []) if now - stamp < window]
            self.df_upload_buckets[ip] = bucket
            return len(bucket) >= limit

    def df_like(self, loadout_id: int) -> None:
        with self.df_connect() as conn:
            conn.execute(
                "UPDATE df_loadouts SET likes = likes + 1 WHERE id = ? AND status = 'approved'",
                (loadout_id,),
            )
            conn.commit()
            row = conn.execute("SELECT likes FROM df_loadouts WHERE id = ?", (loadout_id,)).fetchone()
        if not row:
            self.send_json(404, {"error": "改枪码不存在"}, self.df_headers())
            return
        self.send_json(200, {"id": loadout_id, "likes": row[0]}, self.df_headers())

    def df_report(self, loadout_id: int) -> None:
        with self.df_connect() as conn:
            conn.execute(
                "UPDATE df_loadouts SET reported = 1, report_count = report_count + 1 WHERE id = ?",
                (loadout_id,),
            )
            conn.commit()
        self.send_json(200, {"ok": True}, self.df_headers())

    def df_admin_login(self) -> None:
        config = self.server.site_config
        password = config.get("df_admin_password", "")
        if not password:
            self.send_json(503, {"error": "服务端未配置管理密码"}, self.df_headers())
            return
        payload = self.read_json_body(4096)
        if payload is None:
            return
        username = str(payload.get("username") or "").strip()
        provided = str(payload.get("password") or "")
        if username != config.get("df_admin_user", "admin") or not hmac.compare_digest(provided, password):
            self.send_json(401, {"error": "账号或密码错误"}, self.df_headers())
            return
        self.send_json(
            200,
            {"token": self.issue_df_token(), "username": username, "expiresIn": 12 * 3600},
            self.df_headers(),
        )

    def df_admin_list(self) -> None:
        query = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
        status = query.get("status", ["all"])[0]
        conditions = []
        params: list[object] = []
        if status in ("pending", "approved", "rejected"):
            conditions.append("l.status = ?")
            params.append(status)
        where = ("WHERE " + " AND ".join(conditions)) if conditions else ""
        with self.df_connect() as conn:
            rows = conn.execute(
                f"""
                SELECT l.id, l.category_id, l.weapon_name, l.code, l.description, l.cost,
                       l.author, l.likes, l.status, l.created_at, l.reported, l.report_count, c.name
                FROM df_loadouts l LEFT JOIN df_categories c ON c.id = l.category_id
                {where}
                ORDER BY CASE l.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
                         l.id DESC
                LIMIT 500
                """,
                params,
            ).fetchall()
        data = [
            {
                "id": row[0],
                "category_id": row[1],
                "weapon_name": row[2],
                "code": row[3],
                "description": row[4],
                "cost": row[5],
                "author": row[6],
                "likes": row[7],
                "status": row[8],
                "created_at": row[9],
                "reported": row[10],
                "report_count": row[11],
                "category_name": row[12] or "",
            }
            for row in rows
        ]
        self.send_json(200, {"data": data}, self.df_headers())

    def df_admin_action(self, loadout_id: int, action: str) -> None:
        with self.df_connect() as conn:
            if action == "approve":
                conn.execute("UPDATE df_loadouts SET status = 'approved' WHERE id = ?", (loadout_id,))
            elif action == "reject":
                conn.execute("UPDATE df_loadouts SET status = 'rejected' WHERE id = ?", (loadout_id,))
            elif action == "delete":
                conn.execute("DELETE FROM df_loadouts WHERE id = ?", (loadout_id,))
            elif action == "clear-report":
                conn.execute(
                    "UPDATE df_loadouts SET reported = 0, report_count = 0 WHERE id = ?",
                    (loadout_id,),
                )
            else:
                self.send_json(404, {"error": "操作不存在"}, self.df_headers())
                return
            conn.commit()
        self.send_json(200, {"ok": True}, self.df_headers())

    def df_admin_edit(self, loadout_id: int) -> None:
        payload = self.read_json_body(16 * 1024)
        if payload is None:
            return
        fields = []
        params: list[object] = []
        for key, limit in (("weapon_name", 40), ("code", 500), ("description", 500), ("author", 40)):
            if key in payload:
                fields.append(f"{key} = ?")
                params.append(str(payload.get(key) or "").strip()[:limit])
        if "cost" in payload:
            try:
                cost = max(0, int(payload.get("cost") or 0))
            except (TypeError, ValueError):
                cost = 0
            fields.append("cost = ?")
            params.append(cost)
        if not fields:
            self.send_json(400, {"error": "没有可更新的字段"}, self.df_headers())
            return
        params.append(loadout_id)
        with self.df_connect() as conn:
            conn.execute(f"UPDATE df_loadouts SET {', '.join(fields)} WHERE id = ?", params)
            conn.commit()
        self.send_json(200, {"ok": True}, self.df_headers())

    def df_admin_seed(self) -> None:
        """从上游 df.nexbox.top 拉一次分类 / 武器 / 已通过改枪码，便于迁移历史数据。"""
        base = "https://df.nexbox.top"
        imported = {"categories": 0, "weapons": 0, "loadouts": 0}
        try:
            with urllib.request.urlopen(f"{base}/api/categories", timeout=15) as response:
                categories = json.loads(response.read().decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            self.send_json(502, {"error": f"拉取上游分类失败: {exc}"}, self.df_headers())
            return

        with self.df_connect() as conn:
            for index, item in enumerate(categories if isinstance(categories, list) else []):
                try:
                    category_id = int(item.get("id"))
                except (TypeError, ValueError):
                    continue
                conn.execute(
                    "INSERT OR REPLACE INTO df_categories (id, name, icon, sort_order) VALUES (?, ?, ?, ?)",
                    (category_id, str(item.get("name") or ""), str(item.get("icon") or ""), index),
                )
                imported["categories"] += 1
            conn.commit()

            for category_id in [row[0] for row in conn.execute("SELECT id FROM df_categories")]:
                try:
                    with urllib.request.urlopen(f"{base}/api/weapons/{category_id}", timeout=15) as response:
                        weapons = json.loads(response.read().decode("utf-8"))
                except Exception:  # noqa: BLE001
                    continue
                for item in weapons if isinstance(weapons, list) else []:
                    name = str(item.get("weapon_name") or "").strip()
                    if not name:
                        continue
                    try:
                        conn.execute(
                            "INSERT OR IGNORE INTO df_weapons (category_id, weapon_name) VALUES (?, ?)",
                            (category_id, name),
                        )
                        imported["weapons"] += 1
                    except sqlite3.Error:
                        pass
            conn.commit()

            page = 1
            while page <= 20:
                try:
                    url = f"{base}/api/loadouts?page={page}&pageSize=100"
                    with urllib.request.urlopen(url, timeout=20) as response:
                        body = json.loads(response.read().decode("utf-8"))
                except Exception:  # noqa: BLE001
                    break
                rows = body.get("data") if isinstance(body, dict) else None
                if not rows:
                    break
                for item in rows:
                    try:
                        conn.execute(
                            """
                            INSERT INTO df_loadouts
                            (category_id, weapon_name, code, description, cost, author, likes,
                             status, created_at, reported, report_count)
                            VALUES (?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, 0)
                            """,
                            (
                                int(item.get("category_id") or 0),
                                str(item.get("weapon_name") or ""),
                                str(item.get("code") or ""),
                                str(item.get("description") or ""),
                                int(item.get("cost") or 0),
                                str(item.get("author") or ""),
                                int(item.get("likes") or 0),
                                str(item.get("created_at") or utc_now_iso()),
                                1 if item.get("reported") else 0,
                            ),
                        )
                        imported["loadouts"] += 1
                    except (sqlite3.Error, TypeError, ValueError):
                        continue
                conn.commit()
                total_pages = int(body.get("totalPages") or 1)
                if page >= total_pages:
                    break
                page += 1

        self.send_json(200, {"ok": True, "imported": imported}, self.df_headers())


    def handle_feedback(self) -> None:
        ip = self.client_ip()

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_api_error(400, "Content-Length 无效")
            return

        if length <= 0:
            self.send_api_error(400, "请求体不能为空")
            return
        if length > MAX_BODY_BYTES:
            self.send_api_error(413, "请求体过大")
            return

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_api_error(400, "JSON 格式无效")
            return

        errors, data = self.validate_feedback(payload)
        if errors:
            self.send_api_error(400, "；".join(errors))
            return

        if self.is_rate_limited(ip):
            self.send_api_error(429, "提交过于频繁，请稍后再试")
            return

        feedback_id = f"FFT-{int(time.time() * 1000):X}-{uuid.uuid4().hex[:4].upper()}"
        created_at = utc_now_iso()
        record = {
            "id": feedback_id,
            **data,
            "ip": ip,
            "createdAt": created_at,
            "status": "pending",
            "updatedAt": created_at,
            "note": "",
        }

        try:
            with closing(sqlite3.connect(str(self.server.db_path), timeout=10)) as conn:
                conn.execute(
                    """
                    INSERT INTO feedback
                    (id, type, title, content, contact, system_info, ip, created_at, status, updated_at, note)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, '')
                    """,
                    (
                        feedback_id,
                        data["type"],
                        data["title"],
                        data["content"],
                        data["contact"],
                        data["systemInfo"],
                        ip,
                        created_at,
                        created_at,
                    ),
                )
                conn.commit()
        except sqlite3.Error as exc:
            print(f"反馈写入失败: {exc}", flush=True)
            self.send_api_error(500, "反馈暂存失败，请稍后再试")
            return

        print(f"收到反馈 {feedback_id} ({data['type']})", flush=True)
        threading.Thread(
            target=notify_new_feedback,
            args=(self.server.site_config, record),
            daemon=True,
        ).start()
        self.send_json(200, {"ok": True, "id": feedback_id})

    @staticmethod
    def validate_feedback(payload: dict) -> tuple[list[str], dict]:
        if not isinstance(payload, dict):
            return ["请求体必须是 JSON 对象"], {}

        errors: list[str] = []
        feedback_type = str(payload.get("type", "")).strip()
        title = str(payload.get("title", "")).strip()
        content = str(payload.get("content", "")).strip()
        contact = str(payload.get("contact", "")).strip()
        system_info = str(payload.get("systemInfo", "")).strip()

        if feedback_type not in FEEDBACK_TYPES:
            errors.append("反馈类型无效")
        if not 2 <= len(title) <= 80:
            errors.append("标题长度需在 2-80 个字符之间")
        if not 10 <= len(content) <= 2000:
            errors.append("描述长度需在 10-2000 个字符之间")
        if len(contact) > 120:
            errors.append("联系方式过长")
        if len(system_info) > 400:
            errors.append("环境信息过长")

        return errors, {
            "type": feedback_type,
            "title": title,
            "content": content,
            "contact": contact,
            "systemInfo": system_info,
        }

    @staticmethod
    def is_rate_limited(ip: str) -> bool:
        now = time.time()
        with rate_lock:
            bucket = [item for item in rate_buckets.get(ip, []) if now - item < RATE_WINDOW_SECONDS]
            if len(bucket) >= RATE_MAX_REQUESTS:
                rate_buckets[ip] = bucket
                return True
            bucket.append(now)
            rate_buckets[ip] = bucket
            return False

    # ---------- 管理后台 ----------
    def read_json_body(self, limit: int) -> dict | None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_api_error(400, "Content-Length 无效")
            return None

        if length <= 0:
            self.send_api_error(400, "请求体不能为空")
            return None
        if length > limit:
            self.send_api_error(413, "请求体过大")
            return None

        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            self.send_api_error(400, "JSON 格式无效")
            return None

        if not isinstance(payload, dict):
            self.send_api_error(400, "请求体必须是 JSON 对象")
            return None
        return payload

    def resolve_file(self, url_path: str) -> Path | None:
        relative = unquote(url_path).lstrip("/")
        root = self.server.site_root

        candidate = (root / relative).resolve()
        if candidate != root and root not in candidate.parents:
            return None

        if url_path in ("", "/") or candidate.is_dir():
            candidate = candidate / "index.html"

        if not candidate.exists() and not candidate.suffix:
            with_html = candidate.with_suffix(".html")
            if with_html.exists():
                candidate = with_html

        return candidate if candidate.is_file() else None

    def serve_static(self, url_path: str, method: str) -> None:
        file_path = self.resolve_file(url_path)
        status = 200

        if file_path is None:
            file_path = self.server.site_root / "404.html"
            status = 404

        try:
            body = file_path.read_bytes()
        except OSError:
            self.send_api_error(500, "读取文件失败")
            return

        extension = file_path.suffix.lower()
        self.send_response(status)
        for key, value in SECURITY_HEADERS.items():
            self.send_header(key, value)
        self.send_header("Content-Type", MIME.get(extension, "application/octet-stream"))
        self.send_header("Content-Length", str(len(body)))
        self.send_header(
            "Cache-Control", "no-cache" if extension == ".html" else "public, max-age=3600"
        )
        self.end_headers()
        if method != "HEAD":
            self.wfile.write(body)


class SiteServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(
        self,
        address,
        handler,
        site_root: Path,
        data_dir: Path,
        site_config: dict,
    ):
        super().__init__(address, handler)
        self.site_root = site_root.resolve()
        self.data_dir = data_dir.resolve()
        self.db_path = self.data_dir / "feedback.db"
        self.df_db_path = self.data_dir / "loadouts.db"
        init_loadouts_db(self.df_db_path)
        self.seed_loadouts_categories()
        self.site_config = site_config

    def seed_loadouts_categories(self) -> None:
        """首次启动时写入内置分类，保证前端不空白。"""
        try:
            with closing(sqlite3.connect(str(self.df_db_path), timeout=10)) as conn:
                count = conn.execute("SELECT COUNT(*) FROM df_categories").fetchone()[0]
                if count == 0:
                    conn.executemany(
                        "INSERT OR IGNORE INTO df_categories (id, name, icon, sort_order) VALUES (?, ?, ?, ?)",
                        [
                            (cid, name, icon, index)
                            for index, (cid, name, icon) in enumerate(loadouts_seed_default())
                        ],
                    )
                    conn.commit()
        except sqlite3.Error as exc:
            print(f"改枪码分类初始化失败: {exc}", flush=True)

    def handle_error(self, request, client_address) -> None:
        error = sys.exc_info()[1]
        if isinstance(error, (ConnectionResetError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)


def main() -> None:
    parser = argparse.ArgumentParser(description="FatFishTank official website server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8080)
    parser.add_argument("--root", default=str(Path(__file__).resolve().parent / "marketing"))
    parser.add_argument("--data", default=str(Path(__file__).resolve().parent / "data"))
    args = parser.parse_args()

    site_root = Path(args.root)
    if not (site_root / "index.html").is_file():
        raise SystemExit(f"站点目录无效，缺少 index.html: {site_root}")

    data_dir = Path(args.data)
    data_dir.mkdir(parents=True, exist_ok=True)
    legacy_ndjson = data_dir / "feedback.ndjson"
    db_path = data_dir / "feedback.db"
    init_db(db_path, legacy_ndjson)

    site_config = load_site_config()
    server = SiteServer(
        (args.host, args.port),
        SiteHandler,
        site_root=site_root,
        data_dir=data_dir,
        site_config=site_config,
    )

    print(f"FatFishTank site running at http://{args.host}:{args.port}", flush=True)
    print(f"static root: {site_root.resolve()}", flush=True)
    print(f"feedback database: {server.db_path}", flush=True)
    channels = []
    if site_config["clawbot_cmd"]:
        channels.append("微信 ClawBot")
    if site_config["feishu_webhook"]:
        channels.append("飞书")
    print(f"反馈通知渠道: {' / '.join(channels) or '未配置'}", flush=True)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
