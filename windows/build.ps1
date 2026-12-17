[CmdletBinding()]
param(
    [string]$DesktopOutput = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'mess.exe'),
    [switch]$SkipDesktopCopy
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot  = Split-Path -Parent $scriptDir

$htmlPath  = Join-Path $repoRoot 'dist\nodeshift.pw.html'
$pngPath   = Join-Path $repoRoot 'assets\favicon.png'
$srcPath   = Join-Path $scriptDir 'Launcher.cs'
$icoPath   = Join-Path $scriptDir 'app.ico'
$distExe   = Join-Path $repoRoot 'dist\mess.exe'

foreach ($required in @($htmlPath, $pngPath, $srcPath)) {
    if (-not (Test-Path -LiteralPath $required)) {
        throw "Required file not found: $required"
    }
}

# Locate stock .NET Framework 4.x C# compiler
$cscCandidates = @(
    'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe',
    'C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe'
)
$csc = $cscCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $csc) {
    throw 'Could not find .NET Framework 4.x csc.exe.'
}

function Convert-PngToIco {
    param(
        [Parameter(Mandatory = $true)][string]$InputPng,
        [Parameter(Mandatory = $true)][string]$OutputIco
    )

    Add-Type -AssemblyName System.Drawing

    $sizes = @(16, 32, 48, 64, 256)
    $pngFrames = New-Object System.Collections.Generic.List[byte[]]

    $srcImg = [System.Drawing.Image]::FromFile($InputPng)
    try {
        foreach ($sz in $sizes) {
            $bmp = New-Object System.Drawing.Bitmap($sz, $sz, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
            try {
                $g = [System.Drawing.Graphics]::FromImage($bmp)
                try {
                    $g.CompositingMode    = [System.Drawing.Drawing2D.CompositingMode]::SourceCopy
                    $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
                    $g.InterpolationMode  = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                    $g.SmoothingMode      = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
                    $g.PixelOffsetMode    = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                    $g.Clear([System.Drawing.Color]::Transparent)
                    $g.DrawImage($srcImg, 0, 0, $sz, $sz)
                } finally {
                    $g.Dispose()
                }

                $ms = New-Object System.IO.MemoryStream
                try {
                    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                    $pngFrames.Add($ms.ToArray())
                } finally {
                    $ms.Dispose()
                }
            } finally {
                $bmp.Dispose()
            }
        }
    } finally {
        $srcImg.Dispose()
    }

    $fs = [System.IO.File]::Open($OutputIco, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
    try {
        $bw = New-Object System.IO.BinaryWriter($fs)
        try {
            # ICONDIR header (6 bytes)
            $bw.Write([UInt16]0)                 # Reserved
            $bw.Write([UInt16]1)                 # Type = 1 (ICO)
            $bw.Write([UInt16]$sizes.Count)      # Image count

            $offset = 6 + (16 * $sizes.Count)

            # ICONDIRENTRY table (16 bytes per image)
            for ($i = 0; $i -lt $sizes.Count; $i++) {
                $sz    = $sizes[$i]
                $bytes = $pngFrames[$i]
                $dim   = if ($sz -ge 256) { [byte]0 } else { [byte]$sz }

                $bw.Write($dim)                  # Width
                $bw.Write($dim)                  # Height
                $bw.Write([byte]0)               # Color count
                $bw.Write([byte]0)               # Reserved
                $bw.Write([UInt16]1)             # Planes
                $bw.Write([UInt16]32)            # Bit count
                $bw.Write([UInt32]$bytes.Length) # Bytes in resource
                $bw.Write([UInt32]$offset)       # Image offset

                $offset += $bytes.Length
            }

            # PNG image payloads
            foreach ($bytes in $pngFrames) {
                $bw.Write($bytes)
            }
        } finally {
            $bw.Dispose()
        }
    } finally {
        $fs.Dispose()
    }
}

Write-Host "[1/3] Generating icon from $pngPath ..."
Convert-PngToIco -InputPng $pngPath -OutputIco $icoPath

Write-Host "[2/3] Compiling $distExe with $csc ..."
$cscArgs = @(
    '/nologo'
    '/target:winexe'
    '/optimize+'
    '/platform:anycpu'
    "/win32icon:$icoPath"
    "/resource:$htmlPath,nodeshift.pw.html"
    "/resource:$icoPath,favicon.ico"
    '/reference:System.dll'
    '/reference:System.Windows.Forms.dll'
    "/out:$distExe"
    $srcPath
)

& $csc @cscArgs
if ($LASTEXITCODE -ne 0) {
    throw "csc.exe failed with exit code $LASTEXITCODE"
}

# Verify PE header ("MZ")
$header = New-Object byte[] 2
$stream = [System.IO.File]::OpenRead($distExe)
try {
    $null = $stream.Read($header, 0, 2)
} finally {
    $stream.Dispose()
}
if ($header[0] -ne 0x4D -or $header[1] -ne 0x5A) {
    throw "Compiled file is not a valid PE executable: $distExe"
}

if (-not $SkipDesktopCopy) {
    Write-Host "[3/3] Copying to $DesktopOutput ..."
    $desktopDir = Split-Path -Parent $DesktopOutput
    if ($desktopDir -and -not (Test-Path -LiteralPath $desktopDir)) {
        New-Item -ItemType Directory -Path $desktopDir -Force | Out-Null
    }
    Copy-Item -LiteralPath $distExe -Destination $DesktopOutput -Force
}

$exeInfo = Get-Item -LiteralPath $distExe
$sizeKb  = [Math]::Round($exeInfo.Length / 1KB, 1)
Write-Host ""
Write-Host "Build succeeded!" -ForegroundColor Green
Write-Host "  Dist EXE   : $distExe ($sizeKb KB)"
if (-not $SkipDesktopCopy) {
    Write-Host "  Desktop EXE: $DesktopOutput"
}
