#!/usr/bin/env python3
"""把 RustDesk 1.5.3 源码改成「小肥鱼远控」。

用法: python3 mobile/apply-branding.py <rustdesk 源码目录>

只做 0.1.0 需要的改动：应用标识、名称、图标、服务器/公钥、扫码连接。
所有替换都带断言，上游文件变化时会直接失败，避免静默产出错误 APK。
"""

from pathlib import Path
import re
import shutil
import sys

SERVER = "193.112.75.202"
KEY = "daOnXI7RZbypIbx6vVY3V1Y1PruG+RyvQWO5aaiPdXI="
APP_NAME = "小肥鱼远控"
APP_ID = "com.fatfish.remote"

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else None
HERE = Path(__file__).resolve().parent


def fail(message: str) -> None:
    raise SystemExit(f"[branding] 失败: {message}")


def replace_once(rel_path: str, old: str, new: str) -> None:
    path = ROOT / rel_path
    if not path.is_file():
        fail(f"文件不存在 {rel_path}")
    text = path.read_text(encoding="utf-8")
    if old not in text:
        fail(f"{rel_path} 中找不到待替换内容: {old[:80]!r}")
    path.write_text(text.replace(old, new, 1), encoding="utf-8")


def replace_file(rel_path: str, old: str, new: str) -> None:
    path = ROOT / rel_path
    text = path.read_text(encoding="utf-8")
    if old not in text:
        fail(f"{rel_path} 中找不到待替换内容: {old[:80]!r}")
    path.write_text(text.replace(old, new), encoding="utf-8")


if ROOT is None or not (ROOT / "flutter").is_dir():
    fail("请传入 RustDesk 源码目录")

# 1. 安装包标识
replace_once(
    "flutter/android/app/build.gradle",
    'applicationId "com.carriez.flutter_hbb"',
    f'applicationId "{APP_ID}"',
)

# 2. 应用名称
replace_file(
    "flutter/android/app/src/main/AndroidManifest.xml",
    'android:label="RustDesk Input"',
    f'android:label="{APP_NAME}输入法"',
)
replace_file(
    "flutter/android/app/src/main/AndroidManifest.xml",
    'android:label="RustDesk"',
    f'android:label="{APP_NAME}"',
)

# 3. 自建 ID 服务器 / 公钥 / 应用名（hbb_common 子模块）
config_rs = ROOT / "libs/hbb_common/src/config.rs"
if not config_rs.is_file():
    fail("缺少 hbb_common 子模块，请确认 clone 时带 --recurse-submodules")
config_text = config_rs.read_text(encoding="utf-8")
config_text, n1 = re.subn(
    r'pub const RENDEZVOUS_SERVERS: &\[&str\] = &\[[^\]]*\];',
    f'pub const RENDEZVOUS_SERVERS: &[&str] = &["{SERVER}"];',
    config_text,
    count=1,
)
config_text, n2 = re.subn(
    r'pub const RS_PUB_KEY: &str = "[^"]*";',
    f'pub const RS_PUB_KEY: &str = "{KEY}";',
    config_text,
    count=1,
)
config_text, n3 = re.subn(
    r'pub static ref APP_NAME: RwLock<String> = RwLock::new\("[^"]*"\.to_owned\(\)\);',
    f'pub static ref APP_NAME: RwLock<String> = RwLock::new("{APP_NAME}".to_owned());',
    config_text,
    count=1,
)
if (n1, n2, n3) != (1, 1, 1):
    fail(f"hbb_common 配置替换不完整: {n1}/{n2}/{n3}")
config_rs.write_text(config_text, encoding="utf-8")

# 4. 扫码连接：识别 fatfish-remote:// 链接或手机远程弹窗的共用 JSON 二维码
replace_once(
    "flutter/lib/mobile/pages/scan_page.dart",
    "import 'dart:async';\nimport 'dart:io';",
    "import 'dart:async';\nimport 'dart:convert';\nimport 'dart:io';",
)
replace_once(
    "flutter/lib/mobile/pages/scan_page.dart",
    """    scanSubscription = controller.scannedDataStream.listen((scanData) {
      if (scanData.code != null) {
        showServerSettingFromQr(scanData.code!);
      }
    });""",
    """    scanSubscription = controller.scannedDataStream.listen((scanData) {
      if (scanData.code != null) {
        final code = scanData.code!;
        if (code.startsWith('fatfish-remote://') || code.startsWith('{')) {
          handleFatFishQr(code);
        } else {
          showServerSettingFromQr(code);
        }
      }
    });""",
)
replace_once(
    "flutter/lib/mobile/pages/scan_page.dart",
    """        if (result.text.startsWith(bind.mainUriPrefixSync())) {
          handleUriLink(uriString: result.text);
        } else {
          showServerSettingFromQr(result.text);
        }""",
    """        if (result.text.startsWith('fatfish-remote://') || result.text.startsWith('{')) {
          handleFatFishQr(result.text);
        } else if (result.text.startsWith(bind.mainUriPrefixSync())) {
          handleUriLink(uriString: result.text);
        } else {
          showServerSettingFromQr(result.text);
        }""",
)
replace_once(
    "flutter/lib/mobile/pages/scan_page.dart",
    """  void showServerSettingFromQr(String data) async {""",
    """  bool _fatFishQrHandled = false;

  Future<void> handleFatFishQr(String data) async {
    if (_fatFishQrHandled) {
      return;
    }
    _fatFishQrHandled = true;
    await controller?.pauseCamera();
    var id = '';
    var password = '';
    final raw = data.trim();
    if (raw.startsWith('{')) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is Map) {
          id = (decoded['rustdesk_id'] ?? '').toString().trim();
          password = (decoded['rustdesk_pwd'] ?? '').toString();
        }
      } catch (_) {}
    } else {
      final uri = Uri.tryParse(raw);
      if (uri != null && uri.scheme == 'fatfish-remote') {
        id = uri.queryParameters['id']?.trim() ?? '';
        password = uri.queryParameters['pwd'] ?? '';
      }
    }
    if (id.isEmpty) {
      _fatFishQrHandled = false;
      showToast('二维码不包含远程控制信息');
      return;
    }
    final navigator = Navigator.of(context);
    if (navigator.canPop()) {
      navigator.pop();
    }
    connect(context, id, password: password.isEmpty ? null : password);
  }

  void showServerSettingFromQr(String data) async {""",
)

# 5. 首页右上角加扫码入口
replace_once(
    "flutter/lib/mobile/pages/home_page.dart",
    "import 'connection_page.dart';",
    "import 'connection_page.dart';\nimport 'scan_page.dart';",
)
replace_once(
    "flutter/lib/mobile/pages/home_page.dart",
    """      _pages.add(ConnectionPage(
        appBarActions: [],
      ));""",
    """      _pages.add(ConnectionPage(
        appBarActions: [
          IconButton(
            icon: const Icon(Icons.qr_code_scanner),
            tooltip: '扫码连接',
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => ScanPage()),
            ),
          ),
        ],
      ));""",
)

# 6. 图标与自适应图标底色
replace_file(
    "flutter/android/app/src/main/res/values/ic_launcher_background.xml",
    '<color name="ic_launcher_background">#ffffff</color>',
    '<color name="ic_launcher_background">#16255c</color>',
)
for folder in (HERE / "android-icons").iterdir():
    if not folder.is_dir():
        continue
    target = ROOT / "flutter/android/app/src/main/res" / folder.name
    if not target.is_dir():
        fail(f"目标图标目录不存在 {folder.name}")
    for icon in folder.glob("*.png"):
        shutil.copyfile(icon, target / icon.name)

print("[branding] 完成")
