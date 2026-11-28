# Builds the portable Windows desktop app as a zip: packaging\WebVNA-<version>-windows-x64.zip
# (an unpacked Electron folder; unpack it anywhere and run WebVNA.exe, nothing to install).
#
#   powershell -ExecutionPolicy Bypass -File packaging\build-electron.ps1
#   powershell -ExecutionPolicy Bypass -File packaging\build-electron.ps1 -SkipBuild     # reuse dist\
#   powershell -ExecutionPolicy Bypass -File packaging\build-electron.ps1 -NoInstall     # deps already installed
param([switch]$SkipBuild, [switch]$NoInstall)

$ErrorActionPreference = "Stop"

$pkg = $PSScriptRoot
$root = Split-Path -Parent $pkg
$app = Join-Path $pkg "electron"

# Electron and electron-builder download binaries from GitHub; mirror them for users in China.
# Unset these two variables to use the upstream GitHub releases.
if (!$env:ELECTRON_MIRROR) { $env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/" }
if (!$env:ELECTRON_BUILDER_BINARIES_MIRROR) { $env:ELECTRON_BUILDER_BINARIES_MIRROR = "https://npmmirror.com/mirrors/electron-builder-binaries/" }

if (!$SkipBuild) {
    Push-Location $root
    try {
        if (Get-Command npm -ErrorAction SilentlyContinue) { & npm run build }
        elseif (Get-Command pnpm -ErrorAction SilentlyContinue) { & pnpm build }
        else { throw "Neither npm nor pnpm is on PATH; build the web app first and pass -SkipBuild." }
        if ($LASTEXITCODE -ne 0) { throw "The web build failed." }
    } finally { Pop-Location }
}

if (!(Test-Path (Join-Path $root "dist\index.html"))) { throw "dist\index.html is missing; build the web app first." }

# electron-builder packs files relative to the app folder, so copy the web build next to main.js.
$dest = Join-Path $app "dist"
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
Copy-Item (Join-Path $root "dist") $dest -Recurse -Force

# Windows exe icon from the web app's PNG icon (16..256 px multi-size .ico).
& (Join-Path $app "make-icon.ps1") -Source (Join-Path $dest "icon-512.png") -Output (Join-Path $app "build\icon.ico")

Push-Location $app
try {
    if (!$NoInstall -and !(Test-Path (Join-Path $app "node_modules\electron"))) {
        if (Get-Command pnpm -ErrorAction SilentlyContinue) { & pnpm install }
        elseif (Get-Command npm -ErrorAction SilentlyContinue) { & npm install }
        else { throw "Neither pnpm nor npm is on PATH; install the devDependencies manually." }
        if ($LASTEXITCODE -ne 0) { throw "Dependency install failed." }
    }
    # --dir: the unpacked application folder, no installer and no single-file exe.
    if (Get-Command pnpm -ErrorAction SilentlyContinue) { & pnpm exec electron-builder --win --dir }
    else { & npx electron-builder --win --dir }
    if ($LASTEXITCODE -ne 0) { throw "electron-builder failed." }
} finally { Pop-Location }

$unpacked = Join-Path $app "release\win-unpacked"
if (!(Test-Path $unpacked)) { throw "electron-builder produced no win-unpacked folder." }

$version = (Get-Content (Join-Path $app "package.json") -Raw | ConvertFrom-Json).version
$named = Join-Path $app ("release\WebVNA-{0}" -f $version)
if (Test-Path $named) { Remove-Item $named -Recurse -Force }
Move-Item $unpacked $named

# Zip entry names use '/' so the archive also extracts correctly outside Windows.
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = Join-Path $pkg ("WebVNA-{0}-windows-x64.zip" -f $version)
if (Test-Path $zip) { Remove-Item $zip -Force }
$archive = [System.IO.Compression.ZipFile]::Open($zip, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $base = Split-Path -Parent $named
    foreach ($f in Get-ChildItem $named -Recurse -File) {
        $name = $f.FullName.Substring($base.Length + 1).Replace('\', '/')
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
            $archive, $f.FullName, $name, [System.IO.Compression.CompressionLevel]::Optimal)
    }
} finally { $archive.Dispose() }

$files = (Get-ChildItem $named -Recurse -File | Measure-Object).Count
Write-Host ("Windows zip  {0}  ({1:N1} MB, {2} files, v{3})" -f $zip, ((Get-Item $zip).Length / 1MB), $files, $version)
