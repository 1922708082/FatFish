param()

$ErrorActionPreference = "Stop"

# 仓库根目录由脚本位置推导，避免硬编码盘符
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$InstallerProject = Join-Path $Root "installer"
$UninstallerProject = Join-Path $Root "uninstaller"
$PayloadZip = Join-Path $InstallerProject "src-tauri\payload.zip"
$TempDir = Join-Path $env:TEMP "fatfish-payload"

# 与 installer.rs 中注册的卸载入口保持一致
$UninstallerExeName = "Uninstfatfish.exe"

Write-Host "=== 生成安装载荷 payload.zip ===" -ForegroundColor Cyan
Write-Host "仓库根目录: $Root"

if (Test-Path $TempDir) {
    Remove-Item "$TempDir\*" -Recurse -Force -ErrorAction SilentlyContinue
}
New-Item -ItemType Directory -Path $TempDir -Force | Out-Null

function Copy-DirIfExists([string]$src, [string]$dstSub, [string]$label) {
    if (Test-Path $src) {
        $dst = Join-Path $TempDir $dstSub
        New-Item -ItemType Directory -Path $dst -Force | Out-Null
        Copy-Item "$src\*" "$dst\" -Recurse -Force
        Write-Host "  [OK] $label"
        return $true
    }
    Write-Warning "  [WARN] 缺少 $label ($src)"
    return $false
}

# 1. 主程序
$mainExe = Join-Path $Root "src-tauri\target\release\fatfish.exe"
if (-not (Test-Path $mainExe)) {
    throw "未找到主程序 $mainExe，请先执行 npm run tauri -- build --no-bundle"
}
Copy-Item $mainExe $TempDir\
Write-Host "  [OK] fatfish.exe"

# 2. 监控子进程（必须存在，否则硬件监控不可用）
$monitorDir = Join-Path $Root "monitor\bin\Release\net48"
if (-not (Test-Path (Join-Path $monitorDir "FatFishMonitor.exe"))) {
    throw "未找到 FatFishMonitor.exe，请先执行 dotnet build monitor/FatFishMonitor.csproj -c Release"
}
Copy-DirIfExists $monitorDir "monitor" "monitor/*" | Out-Null

# 3. 应用资源
Copy-DirIfExists (Join-Path $Root "src-tauri\resources") "resources" "resources/*" | Out-Null

# 3.1 桌宠运行时（内置，含 Agent/MCP 桥 BigBlueFish.Mcp.exe）
$petRuntime = Join-Path $Root "release\pet-runtime"
if (-not (Test-Path (Join-Path $petRuntime "BigBlueFish.exe"))) {
    throw "未找到桌宠运行时 release\pet-runtime\BigBlueFish.exe，请先同步运行时目录"
}
if (-not (Test-Path (Join-Path $petRuntime "BigBlueFish.Mcp.exe"))) {
    throw "桌宠运行时缺少 BigBlueFish.Mcp.exe，Agent/MCP 将不可用"
}
Copy-DirIfExists $petRuntime "pet-runtime" "pet-runtime/*" | Out-Null

# 不把用户模型、设置、缓存、Agent 工作区和日志打进安装包
$payloadPetRuntime = Join-Path $TempDir "pet-runtime"
foreach ($relative in @("data\models", "data\agent", "data\cache", "data\logs")) {
    Remove-Item (Join-Path $payloadPetRuntime $relative) -Recurse -Force -ErrorAction SilentlyContinue
}
$payloadData = Join-Path $payloadPetRuntime "data"
if (Test-Path $payloadData) {
    Get-ChildItem $payloadData -File -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
}
New-Item -ItemType Directory -Path $payloadData -Force | Out-Null

# 4. 电源方案
Copy-DirIfExists (Join-Path $Root "power-plans") "power-plans" "power-plans/*" | Out-Null

# 5. 注册表优化与恢复脚本
Copy-DirIfExists (Join-Path $Root "aq_registry") "aq_registry" "aq_registry/*" | Out-Null
Copy-DirIfExists (Join-Path $Root "aq_registry_restore") "aq_registry_restore" "aq_registry_restore/*" | Out-Null

# 6. 根级工具文件
$rootFiles = @(
    "nvidiaProfileInspector.exe",
    "nvidiaProfileInspector.exe.config",
    "Reference.xml"
)
foreach ($file in $rootFiles) {
    $src = Join-Path $Root $file
    if (Test-Path $src) {
        Copy-Item $src $TempDir\
        Write-Host "  [OK] $file"
    } else {
        Write-Warning "  [WARN] 缺少 $file（跳过）"
    }
}

# 7. PawnIO 安装器：运行时应从 resources/binaries 查找，这里额外放一份到根目录兼容旧布局
$pawnioCandidates = @(
    (Join-Path $Root "src-tauri\resources\binaries\PawnIO_setup.exe"),
    (Join-Path $Root "PawnIO_setup.exe")
)
$pawnio = $pawnioCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($pawnio) {
    Copy-Item $pawnio $TempDir\
    Write-Host "  [OK] PawnIO_setup.exe"
} else {
    Write-Warning "  [WARN] 缺少 PawnIO_setup.exe（跳过）"
}

# 8. 卸载器：必须与安装器注册的文件名一致
$uninstExe = Join-Path $UninstallerProject "src-tauri\target\release\uninstfatfish.exe"
if (-not (Test-Path $uninstExe)) {
    throw "未找到卸载器 $uninstExe，请先在 uninstaller 目录执行 npm run tauri -- build --no-bundle"
}
Copy-Item $uninstExe (Join-Path $TempDir $UninstallerExeName)
Write-Host "  [OK] $UninstallerExeName"

# 9. 打包
Write-Host "`n压缩载荷..." -ForegroundColor Cyan
if (Test-Path $PayloadZip) {
    Remove-Item $PayloadZip -Force
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $TempDir,
    $PayloadZip,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
)

$zipSize = (Get-Item $PayloadZip).Length
$fileCount = (Get-ChildItem $TempDir -Recurse -File | Measure-Object).Count
Write-Host "  [DONE] $fileCount 个文件 -> payload.zip，$('{0:N1}' -f ($zipSize / 1MB)) MB" -ForegroundColor Green

# 10. 校验关键条目
$zip = [System.IO.Compression.ZipFile]::OpenRead($PayloadZip)
try {
    # .NET Framework 的 CreateFromDirectory 会用反斜杠，统一成正斜杠后校验
    $names = $zip.Entries.FullName | ForEach-Object { $_ -replace '\\', '/' }
    $required = @(
        "fatfish.exe",
        $UninstallerExeName,
        "monitor/FatFishMonitor.exe",
        "pet-runtime/BigBlueFish.exe",
        "pet-runtime/BigBlueFish.Mcp.exe"
    )
    foreach ($r in $required) {
        if ($names -notcontains $r) {
            throw "payload.zip 缺少关键条目: $r"
        }
    }
    Write-Host "  [CHECK] 关键条目齐全: $($required -join ', ')" -ForegroundColor Green
} finally {
    $zip.Dispose()
}

Remove-Item $TempDir -Recurse -Force -ErrorAction SilentlyContinue
