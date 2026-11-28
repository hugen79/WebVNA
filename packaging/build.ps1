# Builds the single-file WebVNA.exe launcher (web app embedded as app.zip).
#
#   powershell -ExecutionPolicy Bypass -File packaging\build.ps1              # build web app, then the exe
#   powershell -ExecutionPolicy Bypass -File packaging\build.ps1 -SkipBuild   # reuse the current dist\
#
# Output: packaging\out\WebVNA.exe and packaging\WebVNA-portable.zip
param([switch]$SkipBuild)

$ErrorActionPreference = "Stop"

$pkg = $PSScriptRoot
$root = Split-Path -Parent $pkg
$out = Join-Path $pkg "out"
$csc = Join-Path $env:WINDIR "Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (!(Test-Path $csc)) { throw "csc.exe (.NET Framework 4) not found: $csc" }

if (!$SkipBuild) {
    Push-Location $root
    try {
        if (Get-Command pnpm -ErrorAction SilentlyContinue) { & pnpm build }
        elseif (Get-Command npm -ErrorAction SilentlyContinue) { & npm run build }
        else { throw "Neither pnpm nor npm is on PATH; run the web build yourself and pass -SkipBuild." }
        if ($LASTEXITCODE -ne 0) { throw "The web build failed." }
    } finally { Pop-Location }
}

if (!(Test-Path (Join-Path $root "dist\index.html"))) { throw "dist\index.html is missing; build the web app first." }

if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Path $out | Out-Null

$zip = Join-Path $out "app.zip"
Compress-Archive -Path (Join-Path $root "dist\*") -DestinationPath $zip -Force

& $csc /nologo /target:winexe /optimize+ /platform:anycpu `
    /out:"$out\WebVNA.exe" `
    /resource:"$zip",webvna.app.zip `
    /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Windows.Forms.dll `
    (Join-Path $pkg "WebVNA.cs")
if ($LASTEXITCODE -ne 0) { throw "csc failed." }

$portable = Join-Path $pkg "WebVNA-portable.zip"
Compress-Archive -Path (Join-Path $out "WebVNA.exe") -DestinationPath $portable -Force

Write-Host ("WebVNA.exe      {0:N0} bytes" -f (Get-Item (Join-Path $out "WebVNA.exe")).Length)
Write-Host ("Portable zip    {0}" -f $portable)
