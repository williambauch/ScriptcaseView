# Gera os ícones PNG da extensão (16, 48, 128) usando System.Drawing
Add-Type -AssemblyName System.Drawing

$iconDir = Join-Path $PSScriptRoot "icons"
if (-not (Test-Path $iconDir)) { New-Item -ItemType Directory -Path $iconDir | Out-Null }

function New-Icon {
    param([int]$size, [string]$path)

    $w = $size - 2
    $r = [Math]::Max(2, [int]($size * 0.22))
    $d = $r * 2

    $bmp = New-Object System.Drawing.Bitmap -ArgumentList @($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.Clear([System.Drawing.Color]::Transparent)

    # Cantos arredondados
    $rect = New-Object System.Drawing.Rectangle -ArgumentList @(1, 1, $w, $w)
    $gp = New-Object System.Drawing.Drawing2D.GraphicsPath
    $gp.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
    $gp.AddArc($rect.Right - $d, $rect.Y, $d, $d, 270, 90)
    $gp.AddArc($rect.Right - $d, $rect.Bottom - $d, $d, $d, 0, 90)
    $gp.AddArc($rect.X, $rect.Bottom - $d, $d, $d, 90, 90)
    $gp.CloseFigure()

    $bg = New-Object System.Drawing.SolidBrush -ArgumentList @([System.Drawing.Color]::FromArgb(255, 26, 115, 232))
    $g.FillPath($bg, $gp)

    # Texto "SC"
    $fontSize = [Math]::Max(6, [int]($size * 0.42))
    $font = New-Object System.Drawing.Font -ArgumentList @("Segoe UI", $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $fg = New-Object System.Drawing.SolidBrush -ArgumentList @([System.Drawing.Color]::White)
    $sf = New-Object System.Drawing.StringFormat
    $sf.Alignment = [System.Drawing.StringAlignment]::Center
    $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
    $area = New-Object System.Drawing.RectangleF -ArgumentList @(0, 0, $size, $size)
    $g.DrawString("SC", $font, $fg, $area, $sf)

    $g.Dispose()
    $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
}

New-Icon 16 (Join-Path $iconDir "icon16.png")
New-Icon 48 (Join-Path $iconDir "icon48.png")
New-Icon 128 (Join-Path $iconDir "icon128.png")

Write-Output "Ícones gerados em $iconDir"
