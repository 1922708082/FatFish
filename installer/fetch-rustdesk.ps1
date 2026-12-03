param()

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Dir = Join-Path $Root "installer\vendor\rustdesk"
$Exe = Join-Path $Dir "rustdesk.exe"
$Version = "1.5.3"
$Url = "https://github.com/rustdesk/rustdesk/releases/download/$Version/rustdesk-$Version-x86_64.exe"
$Sha256 = "523ba0efbf62a21739961b62c7daaffb44d3da86139c546b364fd4e1333ed249"

New-Item -ItemType Directory -Force -Path $Dir | Out-Null

$needDownload = $true
if (Test-Path $Exe) {
    $current = (Get-FileHash -Path $Exe -Algorithm SHA256).Hash.ToLower()
    if ($current -eq $Sha256) {
        $needDownload = $false
        Write-Host "[OK] RustDesk $Version already cached" -ForegroundColor Green
    }
}

if ($needDownload) {
    Write-Host "Downloading RustDesk $Version ..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $Url -OutFile $Exe -UseBasicParsing
    $current = (Get-FileHash -Path $Exe -Algorithm SHA256).Hash.ToLower()
    if ($current -ne $Sha256) {
        Remove-Item $Exe -Force -ErrorAction SilentlyContinue
        throw "RustDesk SHA-256 mismatch: $current"
    }
}

Write-Host "[OK] $Exe" -ForegroundColor Green
