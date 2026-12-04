#!/usr/bin/env python3
"""小肥鱼官网服务：静态站点 + 反馈 API + 管理后台 API（仅使用 Python 标准库）。

生产环境仅反代 /api/*，静态文件由 OpenResty/Nginx 直接托管。
"""

from __future__ import annotations

import argparse
import csv
import hashlib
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
            self.send_json(200, {"ok": True, "service": "fatfish-site", "version": "0.2.5"})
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

    # ---------- 反馈 API ----------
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
        self.site_config = site_config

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
