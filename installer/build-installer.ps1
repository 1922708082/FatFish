param()

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $Root "src-tauri\Cargo.toml"))) {
    throw "Repository root not found: $Root"
}

$InstallerProject = Join-Path $Root "installer"
$mainCargo = Join-Path $Root "src-tauri\Cargo.toml"
$version = (Select-String -Path $mainCargo -Pattern '^version\s*=\s*"(.+)"').Matches[0].Groups[1].Value
Write-Host "Main app version: V$version" -ForegroundColor Cyan

Set-Location $InstallerProject
npm run tauri:build
if ($LASTEXITCODE -ne 0) { throw "Installer build failed" }

$builtExe = Join-Path $InstallerProject "src-tauri\target\release\fatfish-setup.exe"
$outputName = "FatFish_${version}_Windows_X86_64.exe"
$outputPath = Join-Path $InstallerProject $outputName

if (-not (Test-Path $builtExe)) { throw "Installer executable not found: $builtExe" }
Copy-Item $builtExe $outputPath -Force
$size = (Get-Item $outputPath).Length
Write-Host "`n=== SUCCESS ===" -ForegroundColor Green
Write-Host "Output: $outputPath" -ForegroundColor Green
Write-Host "Size: $('{0:N1}' -f ($size / 1MB)) MB" -ForegroundColor Green
