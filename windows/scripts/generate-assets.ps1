param(
    [string]$OutputDir = (Join-Path $PSScriptRoot "..\Assets"),
    [string]$SourceImage = (Join-Path $PSScriptRoot "..\Assets\master-icon.png")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

function Draw-ProceduralWifiHammer {
    param(
        [System.Drawing.Graphics]$g,
        [float]$cx,
        [float]$cy,
        [float]$size
    )

    $r = $size * 0.36
    for ($i = 3; $i -ge 1; $i--) {
        $arcR = [float]($r * ($i / 3.0))
        $penW = [Math]::Max(2.0, $size * 0.055)
        $color = if ($i -eq 3) {
            [System.Drawing.Color]::FromArgb(245, 56, 189, 248)
        } elseif ($i -eq 2) {
            [System.Drawing.Color]::FromArgb(245, 34, 211, 238)
        } else {
            [System.Drawing.Color]::FromArgb(245, 16, 185, 129)
        }
        $pen = New-Object System.Drawing.Pen($color, $penW)
        $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
        $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
        $g.DrawArc($pen, [float]($cx - $arcR), [float]($cy - $arcR * 0.85), [float]($arcR * 2), [float]($arcR * 2), 225.0, 90.0)
        $pen.Dispose()
    }

    $dotR = [Math]::Max(2.5, $size * 0.055)
    $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 16, 185, 129))
    $g.FillEllipse($dotBrush, [float]($cx - $dotR), [float]($cy + $r * 0.32 - $dotR), [float]($dotR * 2), [float]($dotR * 2))
    $dotBrush.Dispose()

    $state = $g.Save()
    $g.TranslateTransform($cx, $cy)
    $g.RotateTransform(42.0)

    $handleW = [Math]::Max(2.0, $size * 0.07)
    $handleH = [float]($r * 1.45)
    $handleBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 51, 65, 85))
    $g.FillRectangle($handleBrush, [float](-$handleW / 2), [float](-$r * 0.35), $handleW, $handleH)

    $headW = [float]($r * 0.95)
    $headH = [Math]::Max(3.0, $size * 0.13)
    $headBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 226, 232, 240))
    $g.FillRectangle($headBrush, [float](-$headW / 2), [float](-$r * 0.52), $headW, $headH)

    $handleBrush.Dispose()
    $headBrush.Dispose()
    $g.Restore($state)
}

function New-NetfixGraphic {
    param(
        [int]$Width,
        [int]$Height,
        [string]$OutPath,
        [System.Drawing.Bitmap]$MasterImg = $null,
        [bool]$BannerMode = $false
    )

    $bmp = New-Object System.Drawing.Bitmap($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

    $topCol = if ($MasterImg -ne $null) { $MasterImg.GetPixel(4, 4) } else { [System.Drawing.Color]::FromArgb(255, 11, 20, 35) }
    $botCol = if ($MasterImg -ne $null) { $MasterImg.GetPixel(4, $MasterImg.Height - 5) } else { [System.Drawing.Color]::FromArgb(255, 3, 7, 16) }

    $rect = New-Object System.Drawing.Rectangle(0, 0, $Width, $Height)
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($rect, $topCol, $botCol, 90.0)
    $g.FillRectangle($bgBrush, $rect)

    if (-not $BannerMode) {
        if ($MasterImg -ne $null) {
            $g.DrawImage($MasterImg, 0, 0, $Width, $Height)
        } else {
            $minDim = [Math]::Min($Width, $Height)
            Draw-ProceduralWifiHammer -g $g -cx ($Width / 2.0) -cy ($Height / 2.0) -size $minDim
        }
    } else {
        $iconSize = [int]([Math]::Min($Width, $Height) * 0.82)
        $iconX = [int](($Width * 0.23) - ($iconSize / 2))
        $iconY = [int](($Height - $iconSize) / 2)

        if ($MasterImg -ne $null) {
            $g.DrawImage($MasterImg, $iconX, $iconY, $iconSize, $iconSize)
        } else {
            Draw-ProceduralWifiHammer -g $g -cx ($iconX + $iconSize / 2.0) -cy ($iconY + $iconSize / 2.0) -size $iconSize
        }

        $titleX = [float]($Width * 0.44)
        $titleY = [float]($Height * 0.30)
        $fontSize = [Math]::Max(13, [int]($Height * 0.155))
        $font = New-Object System.Drawing.Font("Segoe UI", $fontSize, [System.Drawing.FontStyle]::Bold)
        $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 248, 250, 252))
        $g.DrawString("NETFIX", $font, $textBrush, $titleX, $titleY)

        $subFont = New-Object System.Drawing.Font("Segoe UI", [Math]::Max(7, [int]($fontSize * 0.34)), [System.Drawing.FontStyle]::Bold)
        $subBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 56, 189, 248))
        $g.DrawString("WIFI & LAN DIAGNOSTICS HUB", $subFont, $subBrush, $titleX, [float]($titleY + $fontSize * 1.48))

        $font.Dispose()
        $textBrush.Dispose()
        $subFont.Dispose()
        $subBrush.Dispose()
    }

    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
    $bgBrush.Dispose()
    $g.Dispose()
    $bmp.Dispose()
}

$masterImg = $null
if (Test-Path $SourceImage) {
    $bytes = [System.IO.File]::ReadAllBytes($SourceImage)
    $msImg = New-Object System.IO.MemoryStream(,$bytes)
    $masterImg = [System.Drawing.Bitmap][System.Drawing.Image]::FromStream($msImg)
}

# Generate Microsoft Store required visual assets
New-NetfixGraphic -Width 50  -Height 50  -OutPath (Join-Path $OutputDir "StoreLogo.png")          -MasterImg $masterImg -BannerMode $false
New-NetfixGraphic -Width 44  -Height 44  -OutPath (Join-Path $OutputDir "Square44x44Logo.png")    -MasterImg $masterImg -BannerMode $false
New-NetfixGraphic -Width 150 -Height 150 -OutPath (Join-Path $OutputDir "Square150x150Logo.png")  -MasterImg $masterImg -BannerMode $false
New-NetfixGraphic -Width 310 -Height 150 -OutPath (Join-Path $OutputDir "Wide310x150Logo.png")    -MasterImg $masterImg -BannerMode $true
New-NetfixGraphic -Width 310 -Height 310 -OutPath (Join-Path $OutputDir "LargeTile.png")          -MasterImg $masterImg -BannerMode $false
New-NetfixGraphic -Width 620 -Height 300 -OutPath (Join-Path $OutputDir "SplashScreen.png")       -MasterImg $masterImg -BannerMode $true

# Also output Next.js app favicon/icon (src/app/icon.png)
$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$nextAppIcon = Join-Path $repoRoot "src\app\icon.png"
if (Test-Path (Split-Path -Parent $nextAppIcon)) {
    New-NetfixGraphic -Width 256 -Height 256 -OutPath $nextAppIcon -MasterImg $masterImg -BannerMode $false
}

# Generate multi-resolution native Windows .ico file (256x256, 64x64, 48x48, 32x32, 16x16)
$sizes = @(256, 64, 48, 32, 16)
$pngPayloads = @()

foreach ($sz in $sizes) {
    $tmpPng = Join-Path $OutputDir "tmp_ico_${sz}.png"
    New-NetfixGraphic -Width $sz -Height $sz -OutPath $tmpPng -MasterImg $masterImg -BannerMode $false
    $pngPayloads += ,([System.IO.File]::ReadAllBytes($tmpPng))
    Remove-Item $tmpPng -Force
}

$icoPath = Join-Path $OutputDir "netfix.ico"
$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ms)

$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]$sizes.Count)

$offset = [UInt32](6 + (16 * $sizes.Count))

for ($i = 0; $i -lt $sizes.Count; $i++) {
    $sz = $sizes[$i]
    $dimByte = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }
    $payload = $pngPayloads[$i]

    $bw.Write($dimByte)
    $bw.Write($dimByte)
    $bw.Write([byte]0)
    $bw.Write([byte]0)
    $bw.Write([UInt16]1)
    $bw.Write([UInt16]32)
    $bw.Write([UInt32]$payload.Length)
    $bw.Write([UInt32]$offset)

    $offset += [UInt32]$payload.Length
}

for ($i = 0; $i -lt $sizes.Count; $i++) {
    $bw.Write($pngPayloads[$i])
}

$bw.Flush()
[System.IO.File]::WriteAllBytes($icoPath, $ms.ToArray())
$bw.Dispose()
$ms.Dispose()

if ($masterImg -ne $null) {
    $masterImg.Dispose()
    $msImg.Dispose()
}

Write-Host "==> Generated Wi-Fi + Hammer Microsoft Store visual assets, src/app/icon.png, and multi-DPI netfix.ico in $OutputDir" -ForegroundColor Green
