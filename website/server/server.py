#!/usr/bin/env python3
"""小肥鱼官网服务：静态站点 + 反馈 API + 管理后台 API（仅使用 Python 标准库）。

生产环境仅反代 /api/*，静态文件由 OpenResty/Nginx 直接托管。
管理后台页面为站点根目录下的 admin.html，数据接口统一位于 /api/admin/*。
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import smtplib
import sqlite3
import sys
import threading
import time
import urllib.request
import uuid
from contextlib import closing
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

# 安卓 APK 的三路下载源：GitHub / Gitee / AtomGit，客户端并发测速选最快
ANDROID_APK_MIRRORS = (
    "https://github.com/1922708082/FatFish/releases/download/{tag}/{name}",
    "https://gitee.com/muya0/FatFish/releases/download/{tag}/{name}",
    "https://atomgit.com/m0_60328862/FatFish/releases/download/{tag}/{name}",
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

LOGIN_WINDOW_SECONDS = 10 * 60
LOGIN_MAX_FAILURES = 5
ADMIN_MAX_BODY_BYTES = 16 * 1024
SESSION_COOKIE = "fft_admin"

FEEDBACK_TYPES = {"bug", "feature", "performance", "other"}
FEEDBACK_STATUSES = {"pending", "processing", "resolved"}

rate_buckets: dict[str, list[float]] = {}
rate_lock = threading.Lock()

popularity_lock = threading.Lock()

admin_sessions: dict[str, dict] = {}
session_lock = threading.Lock()

login_failures: dict[str, list[float]] = {}
login_lock = threading.Lock()


def json_bytes(payload: dict) -> bytes:
    return json.dumps(payload, ensure_ascii=False).encode("utf-8")


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def china_today() -> str:
    """今日人气按中国时区换日。"""
    return (datetime.now(timezone.utc) + timedelta(hours=8)).strftime("%Y-%m-%d")


def load_admin_config() -> dict:
    smtp_port = os.environ.get("FATFISH_SMTP_PORT", "465").strip() or "465"
    try:
        smtp_port_value = int(smtp_port)
    except ValueError:
        smtp_port_value = 465

    return {
        "password": os.environ.get("FATFISH_ADMIN_PASSWORD", ""),
        "password_hash": os.environ.get("FATFISH_ADMIN_PASSWORD_SHA256", "").strip().lower(),
        "session_hours": max(1, int(os.environ.get("FATFISH_ADMIN_SESSION_HOURS", "12") or 12)),
        "feishu_webhook": os.environ.get("FATFISH_FEISHU_WEBHOOK", "").strip(),
        "webhook_url": os.environ.get("FATFISH_WEBHOOK_URL", "").strip(),
        "smtp_host": os.environ.get("FATFISH_SMTP_HOST", "").strip(),
        "smtp_port": smtp_port_value,
        "smtp_user": os.environ.get("FATFISH_SMTP_USER", "").strip(),
        "smtp_password": os.environ.get("FATFISH_SMTP_PASSWORD", ""),
        "smtp_from": os.environ.get("FATFISH_SMTP_FROM", "").strip(),
        "smtp_to": os.environ.get("FATFISH_SMTP_TO", "").strip(),
    }


def admin_enabled(config: dict) -> bool:
    return bool(config["password"] or config["password_hash"])


def verify_admin_password(config: dict, candidate: str) -> bool:
    if config["password_hash"]:
        digest = hashlib.sha256(candidate.encode("utf-8")).hexdigest()
        return hmac.compare_digest(digest, config["password_hash"])
    if config["password"]:
        return hmac.compare_digest(candidate.encode("utf-8"), config["password"].encode("utf-8"))
    return False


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


def row_to_dict(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "type": row["type"],
        "title": row["title"],
        "content": row["content"],
        "contact": row["contact"],
        "systemInfo": row["system_info"],
        "ip": row["ip"],
        "createdAt": row["created_at"],
        "status": row["status"],
        "updatedAt": row["updated_at"],
        "note": row["note"],
    }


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


def send_email(config: dict, subject: str, text: str) -> None:
    host = config["smtp_host"]
    port = config["smtp_port"]
    sender = config["smtp_from"] or config["smtp_user"]

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = config["smtp_to"]
    message.set_content(text)

    if port == 465:
        client = smtplib.SMTP_SSL(host, port, timeout=8)
    else:
        client = smtplib.SMTP(host, port, timeout=8)
        client.starttls()

    try:
        if config["smtp_user"]:
            client.login(config["smtp_user"], config["smtp_password"])
        client.send_message(message)
    finally:
        try:
            client.quit()
        except Exception:  # noqa: BLE001
            pass


def notify_new_feedback(config: dict, record: dict) -> None:
    """新反馈通知：飞书机器人 / 通用 Webhook / SMTP 邮件，均未配置时仅记录日志。"""
    summary = (
        f"新反馈 {record['id']}（{record['type']}）\n"
        f"标题：{record['title']}\n"
        f"时间：{record['createdAt']}\n"
        f"联系方式：{record['contact'] or '未填写'}\n"
        f"内容：{record['content'][:300]}"
    )

    delivered = False

    if config["feishu_webhook"]:
        try:
            post_json(
                config["feishu_webhook"],
                {"msg_type": "text", "content": {"text": f"{summary}\n\n管理后台：https://www.muyaa.top/admin.html"}},
            )
            delivered = True
            print(f"反馈 {record['id']} 飞书通知已发送", flush=True)
        except Exception as exc:  # noqa: BLE001
            print(f"反馈 {record['id']} 飞书通知失败: {exc}", flush=True)

    if config["webhook_url"]:
        try:
            post_json(config["webhook_url"], {"event": "feedback.created", "feedback": record})
            delivered = True
            print(f"反馈 {record['id']} Webhook 通知已发送", flush=True)
        except Exception as exc:  # noqa: BLE001
            print(f"反馈 {record['id']} Webhook 通知失败: {exc}", flush=True)

    if config["smtp_host"] and config["smtp_to"]:
        try:
            send_email(
                config,
                f"[小肥鱼反馈] {record['type']} · {record['title']}",
                f"{summary}\n\n管理后台：https://www.muyaa.top/admin.html",
            )
            delivered = True
            print(f"反馈 {record['id']} 邮件通知已发送", flush=True)
        except Exception as exc:  # noqa: BLE001
            print(f"反馈 {record['id']} 邮件通知失败: {exc}", flush=True)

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
            self.send_json(200, {"ok": True, "service": "fatfish-site", "version": "0.1.5"})
            return

        if path == "/api/feedback":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.handle_feedback()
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

        if path == "/api/admin" or path.startswith("/api/admin/"):
            self.handle_admin(method, path)
            return

        if method not in ("GET", "HEAD"):
            self.send_api_error(405, "Method Not Allowed")
            return

        self.serve_static(path, method)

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
            args=(self.server.admin_config, record),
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
    def handle_admin(self, method: str, path: str) -> None:
        config = self.server.admin_config
        if not admin_enabled(config):
            self.send_api_error(503, "管理后台未启用，请先配置管理员密码")
            return

        if path == "/api/admin/login":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            self.admin_login(config)
            return

        if path == "/api/admin/logout":
            if method != "POST":
                self.send_api_error(405, "仅支持 POST")
                return
            session = self.current_session()
            if not session:
                self.send_api_error(401, "未登录")
                return
            if not self.require_csrf(session):
                return
            self.destroy_session(session["token"])
            self.send_json(
                200,
                {"ok": True},
                {"Set-Cookie": f"{SESSION_COOKIE}=; Path=/api/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=0"},
            )
            return

        if path == "/api/admin/session":
            if method not in ("GET", "HEAD"):
                self.send_api_error(405, "仅支持 GET")
                return
            session = self.current_session()
            self.send_json(
                200,
                {
                    "ok": True,
                    "authenticated": bool(session),
                    "csrf": session["csrf"] if session else "",
                    "expiresAt": session["expires"] if session else 0,
                },
            )
            return

        session = self.current_session()
        if not session:
            self.send_api_error(401, "未登录或登录已过期")
            return

        if method not in ("GET", "HEAD") and not self.require_csrf(session):
            return

        if path == "/api/admin/feedback":
            if method in ("GET", "HEAD"):
                self.admin_list()
            else:
                self.send_api_error(405, "仅支持 GET")
            return

        if path.startswith("/api/admin/feedback/"):
            feedback_id = unquote(path.rsplit("/", 1)[-1]).strip()
            if not feedback_id:
                self.send_api_error(400, "缺少反馈编号")
                return
            if method == "PATCH":
                self.admin_update(feedback_id)
            elif method == "DELETE":
                self.admin_delete(feedback_id)
            else:
                self.send_api_error(405, "仅支持 PATCH 或 DELETE")
            return

        if path == "/api/admin/export.csv":
            if method in ("GET", "HEAD"):
                self.admin_export()
            else:
                self.send_api_error(405, "仅支持 GET")
            return

        self.send_api_error(404, "接口不存在")

    def admin_login(self, config: dict) -> None:
        ip = self.client_ip()
        if self.login_blocked(ip):
            self.send_api_error(429, "尝试次数过多，请 10 分钟后再试")
            return

        payload = self.read_json_body(ADMIN_MAX_BODY_BYTES)
        if payload is None:
            return

        password = str(payload.get("password", "")) if isinstance(payload, dict) else ""
        if not password or not verify_admin_password(config, password):
            self.record_login_failure(ip)
            self.send_api_error(401, "密码错误")
            return

        self.clear_login_failures(ip)
        token = secrets.token_urlsafe(32)
        csrf = secrets.token_urlsafe(24)
        max_age = config["session_hours"] * 3600
        expires = time.time() + max_age

        with session_lock:
            admin_sessions[token] = {"token": token, "csrf": csrf, "expires": expires}

        self.send_json(
            200,
            {"ok": True, "csrf": csrf, "expiresAt": expires},
            {
                "Set-Cookie": (
                    f"{SESSION_COOKIE}={token}; Path=/api/admin; HttpOnly; Secure; "
                    f"SameSite=Strict; Max-Age={max_age}"
                )
            },
        )

    def current_session(self) -> dict | None:
        cookie_header = self.headers.get("Cookie", "")
        if not cookie_header:
            return None

        cookie = SimpleCookie()
        try:
            cookie.load(cookie_header)
        except Exception:  # noqa: BLE001
            return None

        morsel = cookie.get(SESSION_COOKIE)
        token = morsel.value if morsel else ""
        if not token:
            return None

        with session_lock:
            session = admin_sessions.get(token)
            if not session:
                return None
            if session["expires"] < time.time():
                admin_sessions.pop(token, None)
                return None
            return dict(session)

    def destroy_session(self, token: str) -> None:
        with session_lock:
            admin_sessions.pop(token, None)

    def require_csrf(self, session: dict) -> bool:
        provided = self.headers.get("X-CSRF-Token", "").strip()
        if provided and hmac.compare_digest(provided, session["csrf"]):
            return True
        self.send_api_error(403, "CSRF 校验失败，请刷新页面后重试")
        return False

    def login_blocked(self, ip: str) -> bool:
        now = time.time()
        with login_lock:
            bucket = [
                item for item in login_failures.get(ip, []) if now - item < LOGIN_WINDOW_SECONDS
            ]
            login_failures[ip] = bucket
            return len(bucket) >= LOGIN_MAX_FAILURES

    def record_login_failure(self, ip: str) -> None:
        now = time.time()
        with login_lock:
            bucket = [
                item for item in login_failures.get(ip, []) if now - item < LOGIN_WINDOW_SECONDS
            ]
            bucket.append(now)
            login_failures[ip] = bucket

    def clear_login_failures(self, ip: str) -> None:
        with login_lock:
            login_failures.pop(ip, None)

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

    def build_filters(self) -> tuple[str, list]:
        query = parse_qs(urlparse(self.path).query)
        clauses: list[str] = []
        params: list = []

        status = (query.get("status", ["all"])[0] or "all").strip()
        if status in FEEDBACK_STATUSES:
            clauses.append("status = ?")
            params.append(status)

        feedback_type = (query.get("type", ["all"])[0] or "all").strip()
        if feedback_type in FEEDBACK_TYPES:
            clauses.append("type = ?")
            params.append(feedback_type)

        keyword = (query.get("q", [""])[0] or "").strip()[:100]
        if keyword:
            like = f"%{keyword}%"
            clauses.append("(title LIKE ? OR content LIKE ? OR contact LIKE ? OR id LIKE ?)")
            params.extend([like, like, like, like])

        date_from = (query.get("from", [""])[0] or "").strip()
        if date_from:
            clauses.append("date(created_at) >= date(?)")
            params.append(date_from)

        date_to = (query.get("to", [""])[0] or "").strip()
        if date_to:
            clauses.append("date(created_at) <= date(?)")
            params.append(date_to)

        where = f" WHERE {' AND '.join(clauses)}" if clauses else ""
        return where, params

    def admin_list(self) -> None:
        query = parse_qs(urlparse(self.path).query)
        where, params = self.build_filters()

        try:
            page = max(1, int((query.get("page", ["1"])[0] or "1")))
        except ValueError:
            page = 1
        try:
            page_size = int((query.get("pageSize", ["20"])[0] or "20"))
        except ValueError:
            page_size = 20
        page_size = min(100, max(5, page_size))

        sort = (query.get("sort", ["createdAt"])[0] or "createdAt").strip()
        sort_column = "updated_at" if sort == "updatedAt" else "created_at"
        order = "ASC" if (query.get("order", ["desc"])[0] or "desc").lower() == "asc" else "DESC"

        offset = (page - 1) * page_size

        with closing(sqlite3.connect(str(self.server.db_path), timeout=10)) as conn:
            conn.row_factory = sqlite3.Row
            total = conn.execute(f"SELECT COUNT(*) FROM feedback{where}", params).fetchone()[0]
            rows = conn.execute(
                f"SELECT * FROM feedback{where} ORDER BY {sort_column} {order} LIMIT ? OFFSET ?",
                [*params, page_size, offset],
            ).fetchall()
            counts = {"pending": 0, "processing": 0, "resolved": 0, "total": 0}
            for status_row in conn.execute(
                "SELECT status, COUNT(*) AS amount FROM feedback GROUP BY status"
            ):
                if status_row["status"] in counts:
                    counts[status_row["status"]] = status_row["amount"]
                counts["total"] += status_row["amount"]

        self.send_json(
            200,
            {
                "ok": True,
                "page": page,
                "pageSize": page_size,
                "total": total,
                "counts": counts,
                "items": [row_to_dict(row) for row in rows],
            },
        )

    def admin_update(self, feedback_id: str) -> None:
        payload = self.read_json_body(ADMIN_MAX_BODY_BYTES)
        if payload is None:
            return

        updates: list[str] = []
        params: list = []

        if "status" in payload:
            status = str(payload.get("status", "")).strip()
            if status not in FEEDBACK_STATUSES:
                self.send_api_error(400, "状态无效")
                return
            updates.append("status = ?")
            params.append(status)

        if "note" in payload:
            note = str(payload.get("note", "")).strip()
            if len(note) > 1000:
                self.send_api_error(400, "备注不能超过 1000 个字符")
                return
            updates.append("note = ?")
            params.append(note)

        if not updates:
            self.send_api_error(400, "没有需要更新的字段")
            return

        updates.append("updated_at = ?")
        params.append(utc_now_iso())
        params.append(feedback_id)

        with closing(sqlite3.connect(str(self.server.db_path), timeout=10)) as conn:
            conn.row_factory = sqlite3.Row
            cursor = conn.execute(
                f"UPDATE feedback SET {', '.join(updates)} WHERE id = ?", params
            )
            conn.commit()
            if cursor.rowcount == 0:
                self.send_api_error(404, "反馈不存在")
                return
            row = conn.execute("SELECT * FROM feedback WHERE id = ?", (feedback_id,)).fetchone()

        self.send_json(200, {"ok": True, "item": row_to_dict(row)})

    def admin_delete(self, feedback_id: str) -> None:
        with closing(sqlite3.connect(str(self.server.db_path), timeout=10)) as conn:
            cursor = conn.execute("DELETE FROM feedback WHERE id = ?", (feedback_id,))
            conn.commit()

        if cursor.rowcount == 0:
            self.send_api_error(404, "反馈不存在")
            return
        self.send_json(200, {"ok": True})

    def admin_export(self) -> None:
        where, params = self.build_filters()
        with closing(sqlite3.connect(str(self.server.db_path), timeout=10)) as conn:
            conn.row_factory = sqlite3.Row
            rows = conn.execute(
                f"SELECT * FROM feedback{where} ORDER BY created_at DESC", params
            ).fetchall()

        buffer = io.StringIO()
        writer = csv.writer(buffer)
        writer.writerow(
            [
                "编号",
                "提交时间",
                "类型",
                "标题",
                "详细描述",
                "联系方式",
                "环境信息",
                "IP",
                "状态",
                "更新时间",
                "处理备注",
            ]
        )
        status_labels = {"pending": "待处理", "processing": "处理中", "resolved": "已解决"}
        type_labels = {"bug": "Bug", "feature": "功能建议", "performance": "性能", "other": "其他"}
        for row in rows:
            writer.writerow(
                [
                    row["id"],
                    row["created_at"],
                    type_labels.get(row["type"], row["type"]),
                    row["title"],
                    row["content"],
                    row["contact"],
                    row["system_info"],
                    row["ip"],
                    status_labels.get(row["status"], row["status"]),
                    row["updated_at"],
                    row["note"],
                ]
            )

        body = ("\ufeff" + buffer.getvalue()).encode("utf-8")
        filename = f"fatfish-feedback-{datetime.now().strftime('%Y%m%d-%H%M')}.csv"
        self.send_bytes(
            200,
            body,
            "text/csv; charset=utf-8",
            {"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    # ---------- 静态文件 ----------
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
        admin_config: dict,
    ):
        super().__init__(address, handler)
        self.site_root = site_root.resolve()
        self.data_dir = data_dir.resolve()
        self.db_path = self.data_dir / "feedback.db"
        self.admin_config = admin_config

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

    admin_config = load_admin_config()
    server = SiteServer(
        (args.host, args.port),
        SiteHandler,
        site_root=site_root,
        data_dir=data_dir,
        admin_config=admin_config,
    )

    print(f"FatFishTank site running at http://{args.host}:{args.port}", flush=True)
    print(f"static root: {site_root.resolve()}", flush=True)
    print(f"feedback database: {server.db_path}", flush=True)
    print(f"admin enabled: {admin_enabled(admin_config)}", flush=True)
    notify_channels = [
        name
        for name, value in (
            ("feishu", admin_config["feishu_webhook"]),
            ("webhook", admin_config["webhook_url"]),
            ("email", admin_config["smtp_host"] and admin_config["smtp_to"]),
        )
        if value
    ]
    print(f"notify channels: {', '.join(notify_channels) or 'none'}", flush=True)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
