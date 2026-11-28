# Builds build\icon.ico from the web app's PNG icon (multi-size, PNG-compressed entries).
#
#   powershell -ExecutionPolicy Bypass -File packaging\electron\make-icon.ps1
param(
    [string]$Source = (Join-Path $PSScriptRoot "dist\icon-512.png"),
    [string]$Output = (Join-Path $PSScriptRoot "build\icon.ico")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

if (!(Test-Path $Source)) { throw "Source icon not found: $Source" }

$sizes = 16, 24, 32, 48, 64, 128, 256
$src = [System.Drawing.Image]::FromFile((Resolve-Path $Source))
$entries = New-Object System.Collections.ArrayList

foreach ($s in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($s, $s)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.DrawImage($src, 0, 0, $s, $s)
    $g.Dispose()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    [void]$entries.Add(@{ Size = $s; Data = $ms.ToArray() })
    $bmp.Dispose()
    $ms.Dispose()
}
$src.Dispose()

$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ms)
$bw.Write([UInt16]0)                 # reserved
$bw.Write([UInt16]1)                 # type: icon
$bw.Write([UInt16]$entries.Count)    # image count

$offset = 6 + 16 * $entries.Count
foreach ($e in $entries) {
    $dim = $e.Size
    if ($dim -ge 256) { $dim = 0 }   # 0 means 256 in the ICO directory
    $bw.Write([Byte]$dim)            # width
    $bw.Write([Byte]$dim)            # height
    $bw.Write([Byte]0)               # palette size
    $bw.Write([Byte]0)               # reserved
    $bw.Write([UInt16]1)             # colour planes
    $bw.Write([UInt16]32)            # bits per pixel
    $bw.Write([UInt32]$e.Data.Length)
    $bw.Write([UInt32]$offset)
    $offset += $e.Data.Length
}
foreach ($e in $entries) { $bw.Write([Byte[]]$e.Data) }
$bw.Flush()

New-Item -ItemType Directory -Path (Split-Path -Parent $Output) -Force | Out-Null
[System.IO.File]::WriteAllBytes($Output, $ms.ToArray())
$bw.Dispose()
$ms.Dispose()

Write-Host ("icon.ico  {0:N0} bytes, sizes: {1}" -f (Get-Item $Output).Length, ($sizes -join ", "))
