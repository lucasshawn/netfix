param(
    [string]$OutputDir = (Join-Path $PSScriptRoot "..\Assets")
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

function New-NetfixGraphic {
    param(
        [int]$Width,
        [int]$Height,
        [string]$OutPath,
        [bool]$ShowTitle = $false
    )

    $bmp = New-Object System.Drawing.Bitmap($Width, $Height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::ClearTypeGridFit

    # Deep slate background (#020617 -> #0f172a)
    $rect = New-Object System.Drawing.Rectangle(0, 0, $Width, $Height)
    $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.Color]::FromArgb(255, 2, 6, 23),
        [System.Drawing.Color]::FromArgb(255, 15, 23, 42),
        45.0
    )
    $g.FillRectangle($bgBrush, $rect)

    $minDim = [Math]::Min($Width, $Height)
    $cx = [int]($Width / 2)
    $cy = if ($ShowTitle -and $Width -ge 300) { [int]($Height * 0.40) } else { [int]($Height / 2) }
    $r = [float]($minDim * 0.28)

    # Subtle glowing outer ring
    $ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(140, 56, 189, 248), [Math]::Max(1.5, $minDim * 0.035))
    $g.DrawEllipse($ringPen, [float]($cx - $r), [float]($cy - $r), [float]($r * 2), [float]($r * 2))

    # Network topology triangle nodes (ISP top -> Router center -> 2 LAN branches)
    $topX = [float]$cx
    $topY = [float]($cy - $r * 0.55)
    $leftX = [float]($cx - $r * 0.55)
    $leftY = [float]($cy + $r * 0.45)
    $rightX = [float]($cx + $r * 0.55)
    $rightY = [float]($cy + $r * 0.45)

    $edgePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(220, 16, 185, 129), [Math]::Max(1.5, $minDim * 0.045))
    $g.DrawLine($edgePen, $topX, $topY, [float]$cx, [float]$cy)
    $g.DrawLine($edgePen, [float]$cx, [float]$cy, $leftX, $leftY)
    $g.DrawLine($edgePen, [float]$cx, [float]$cy, $rightX, $rightY)

    $nodeR = [Math]::Max(2.0, $minDim * 0.07)
    $skyBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 56, 189, 248))
    $emeraldBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 16, 185, 129))

    $g.FillEllipse($emeraldBrush, $topX - $nodeR, $topY - $nodeR, $nodeR * 2, $nodeR * 2)
    $g.FillEllipse($skyBrush, [float]$cx - $nodeR * 1.15, [float]$cy - $nodeR * 1.15, $nodeR * 2.3, $nodeR * 2.3)
    $g.FillEllipse($skyBrush, $leftX - $nodeR, $leftY - $nodeR, $nodeR * 2, $nodeR * 2)
    $g.FillEllipse($skyBrush, $rightX - $nodeR, $rightY - $nodeR, $nodeR * 2, $nodeR * 2)

    if ($ShowTitle) {
        $fontSize = [Math]::Max(10, [int]($minDim * 0.11))
        $font = New-Object System.Drawing.Font("Segoe UI", $fontSize, [System.Drawing.FontStyle]::Bold)
        $textBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 248, 250, 252))
        $sf = New-Object System.Drawing.StringFormat
        $sf.Alignment = [System.Drawing.StringAlignment]::Center
        $g.DrawString("NETFIX", $font, $textBrush, [float]$cx, [float]($cy + $r + ($minDim * 0.06)), $sf)

        if ($Width -ge 310) {
            $subFont = New-Object System.Drawing.Font("Segoe UI", [Math]::Max(8, [int]($fontSize * 0.48)), [System.Drawing.FontStyle]::Regular)
            $subBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(220, 56, 189, 248))
            $g.DrawString("POWERHOUSE PNW NETWORK HUB", $subFont, $subBrush, [float]$cx, [float]($cy + $r + ($minDim * 0.24)), $sf)
            $subFont.Dispose()
            $subBrush.Dispose()
        }
        $font.Dispose()
        $textBrush.Dispose()
        $sf.Dispose()
    }

    $bmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)

    $skyBrush.Dispose()
    $emeraldBrush.Dispose()
    $edgePen.Dispose()
    $ringPen.Dispose()
    $bgBrush.Dispose()
    $g.Dispose()
    $bmp.Dispose()
}

# Generate Microsoft Store required visual assets
New-NetfixGraphic -Width 50  -Height 50  -OutPath (Join-Path $OutputDir "StoreLogo.png")          -ShowTitle $false
New-NetfixGraphic -Width 44  -Height 44  -OutPath (Join-Path $OutputDir "Square44x44Logo.png")    -ShowTitle $false
New-NetfixGraphic -Width 150 -Height 150 -OutPath (Join-Path $OutputDir "Square150x150Logo.png")  -ShowTitle $true
New-NetfixGraphic -Width 310 -Height 150 -OutPath (Join-Path $OutputDir "Wide310x150Logo.png")    -ShowTitle $true
New-NetfixGraphic -Width 310 -Height 310 -OutPath (Join-Path $OutputDir "LargeTile.png")          -ShowTitle $true
New-NetfixGraphic -Width 620 -Height 300 -OutPath (Join-Path $OutputDir "SplashScreen.png")       -ShowTitle $true

# Generate native Windows .ico file (64x64 PNG-encoded ICO header) for Netfix.exe and NetfixSetup-x64.exe
$icoPngPath = Join-Path $OutputDir "icon64.png"
New-NetfixGraphic -Width 64 -Height 64 -OutPath $icoPngPath -ShowTitle $false
$pngBytes = [System.IO.File]::ReadAllBytes($icoPngPath)
Remove-Item $icoPngPath -Force

$icoPath = Join-Path $OutputDir "netfix.ico"
$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter($ms)
# ICONDIR header
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]1)
# ICONDIRENTRY (64x64, 32bpp, PNG payload at offset 22)
$bw.Write([byte]64)
$bw.Write([byte]64)
$bw.Write([byte]0)
$bw.Write([byte]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]32)
$bw.Write([UInt32]$pngBytes.Length)
$bw.Write([UInt32]22)
$bw.Write($pngBytes)
$bw.Flush()
[System.IO.File]::WriteAllBytes($icoPath, $ms.ToArray())
$bw.Dispose()
$ms.Dispose()

Write-Host "==> Generated Microsoft Store visual assets and netfix.ico in $OutputDir" -ForegroundColor Green
