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
$payloadZip = Join-Path $InstallerProject "src-tauri\payload.zip"
$outputName = "FatFish_${version}_Windows_X86_64.exe"
$outputPath = Join-Path $InstallerProject $outputName

if (-not (Test-Path $builtExe)) { throw "Installer executable not found: $builtExe" }
if (-not (Test-Path $payloadZip)) { throw "Payload not found: $payloadZip (run installer/pack-payload.ps1 first)" }

Copy-Item $builtExe $outputPath -Force

# Payload is appended after build instead of being compiled into the binary:
# [zip bytes][int64 length LE][8-byte magic "FFPAYLD1"].
# This keeps rustc/LLVM memory usage low even when the payload is large.
$payloadLen = [int64](Get-Item -LiteralPath $payloadZip).Length
if ($payloadLen -le 0) { throw "Payload is empty: $payloadZip" }

$inStream = [System.IO.File]::OpenRead($payloadZip)
try {
    $outStream = [System.IO.File]::Open($outputPath, [System.IO.FileMode]::Append, [System.IO.FileAccess]::Write)
    try {
        $inStream.CopyTo($outStream)
        $outStream.Write([System.BitConverter]::GetBytes($payloadLen), 0, 8)
        $outStream.Write([System.Text.Encoding]::ASCII.GetBytes("FFPAYLD1"), 0, 8)
    } finally {
        if ($outStream) { $outStream.Dispose() }
    }
} finally {
    if ($inStream) { $inStream.Dispose() }
}

# Verify the trailer that the installer reads at runtime
$expected = (Get-Item -LiteralPath $builtExe).Length + $payloadLen + 16
$size = (Get-Item -LiteralPath $outputPath).Length
if ($size -ne $expected) { throw "Unexpected installer size: $size != $expected" }

$check = [System.IO.File]::OpenRead($outputPath)
try {
    $check.Seek(-16, [System.IO.SeekOrigin]::End) | Out-Null
    $trailer = New-Object byte[] 16
    $read = $check.Read($trailer, 0, 16)
    if ($read -ne 16) { throw "Failed to read payload trailer" }
    $storedLen = [System.BitConverter]::ToInt64($trailer, 0)
    $magic = [System.Text.Encoding]::ASCII.GetString($trailer, 8, 8)
    if ($storedLen -ne $payloadLen) { throw "Trailer length mismatch: $storedLen != $payloadLen" }
    if ($magic -ne "FFPAYLD1") { throw "Trailer magic mismatch: $magic" }
} finally {
    $check.Dispose()
}

Write-Host "`n=== SUCCESS ===" -ForegroundColor Green
Write-Host "Output: $outputPath" -ForegroundColor Green
Write-Host "Payload: $('{0:N1}' -f ($payloadLen / 1MB)) MB" -ForegroundColor Green
Write-Host "Size: $('{0:N1}' -f ($size / 1MB)) MB" -ForegroundColor Green
