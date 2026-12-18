<#
.SYNOPSIS
    Builds the Netfix Windows Desktop Application, Microsoft Store MSIX Package
    (Netfix-<Version>-x64.msix), and Win32 Installer (NetfixSetup-x64.exe).

.DESCRIPTION
    1. Generates Microsoft Store visual assets (PNG tiles & multi-DPI ICO icon).
    2. Builds the Next.js standalone server bundle.
    3. Assembles the MSIX PackageLayout directory (AppxManifest.xml, Assets, app, runtime)
       and strips any local dev database/secret files before packaging.
    4. Optionally stamps Partner Center Identity fields (IdentityName, Publisher, DisplayName, Version)
       from CLI parameters or windows/store-identity.local.json.
    5. Compiles Netfix.exe (native Windows system tray + Edge App launcher) and NetfixSetup-x64.exe.
    6. Packs Netfix-<Version>-x64.msix using Windows SDK makeappx.exe.
#>
param(
    [switch]$SkipNextBuild = $false,
    [switch]$BundleNodeRuntime = $true,
    [string]$IdentityName = '',
    [string]$Publisher = '',
    [string]$PublisherDisplayName = '',
    [string]$DisplayName = '',
    [string]$Version = ''
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$DistRoot = Join-Path $RepoRoot 'dist\windows-store'
$LayoutDir = Join-Path $DistRoot 'PackageLayout'
$AppDir = Join-Path $LayoutDir 'app'
$AssetsDir = Join-Path $LayoutDir 'Assets'
$RuntimeDir = Join-Path $LayoutDir 'runtime'

Write-Host "=========================================================" -ForegroundColor Cyan
Write-Host "  Netfix -- Microsoft Windows Store Packaging Pipeline" -ForegroundColor Cyan
Write-Host "=========================================================" -ForegroundColor Cyan

# Load optional local Partner Center identity overrides (gitignored)
$LocalIdentityFile = Join-Path $RepoRoot 'windows\store-identity.local.json'
if (Test-Path $LocalIdentityFile) {
    Write-Host "  Loading Partner Center identity overrides from windows\store-identity.local.json..." -ForegroundColor DarkGray
    $localId = Get-Content -Path $LocalIdentityFile -Raw | ConvertFrom-Json
    if (-not $IdentityName -and $localId.IdentityName) { $IdentityName = $localId.IdentityName }
    if (-not $Publisher -and $localId.Publisher) { $Publisher = $localId.Publisher }
    if (-not $PublisherDisplayName -and $localId.PublisherDisplayName) { $PublisherDisplayName = $localId.PublisherDisplayName }
    if (-not $DisplayName -and $localId.DisplayName) { $DisplayName = $localId.DisplayName }
    if (-not $Version -and $localId.Version) { $Version = $localId.Version }
}

# 1. Generate Store visual assets
Write-Host "`n[1/6] Generating Microsoft Store visual assets & icon..." -ForegroundColor Yellow
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $RepoRoot 'windows\scripts\generate-assets.ps1')

# 2. Build Next.js Standalone Server
Write-Host "`n[2/6] Building Next.js standalone production bundle..." -ForegroundColor Yellow
$BuildWorkspace = $RepoRoot
$WorktreeDir = Join-Path $RepoRoot '.worktrees\feat-netfix-dashboard'
if (-not (Test-Path (Join-Path $RepoRoot 'node_modules\next\dist\bin\next')) -and (Test-Path (Join-Path $WorktreeDir 'node_modules\next\dist\bin\next'))) {
    Write-Host "  Using node_modules from worktree ($WorktreeDir)..." -ForegroundColor DarkGray
    Copy-Item -Path (Join-Path $RepoRoot 'src\*') -Destination (Join-Path $WorktreeDir 'src') -Recurse -Force
    Copy-Item -Path (Join-Path $RepoRoot 'next.config.mjs') -Destination (Join-Path $WorktreeDir 'next.config.mjs') -Force
    $BuildWorkspace = $WorktreeDir
}

$StandaloneDir = Join-Path $BuildWorkspace '.next\standalone'
if (-not $SkipNextBuild -or -not (Test-Path (Join-Path $StandaloneDir 'server.js'))) {
    Push-Location $BuildWorkspace
    try {
        & node .\node_modules\next\dist\bin\next build
        if ($LASTEXITCODE -ne 0) {
            throw "Next.js build failed with exit code $LASTEXITCODE"
        }
    } finally {
        Pop-Location
    }
} else {
    Write-Host "  Reusing existing .next/standalone build." -ForegroundColor DarkGray
}

# Locate actual standalone root (Next.js may nest under workspace folder name if outputFileTracingRoot differs)
$ServerJsFile = Get-ChildItem -Path $StandaloneDir -Filter 'server.js' -Recurse | Select-Object -First 1
if (-not $ServerJsFile) {
    throw "Could not find server.js inside $StandaloneDir"
}
$StandaloneAppRoot = $ServerJsFile.DirectoryName
Write-Host "  Standalone server root: $StandaloneAppRoot" -ForegroundColor Green

# 3. Assemble MSIX PackageLayout
Write-Host "`n[3/6] Assembling MSIX PackageLayout in $LayoutDir..." -ForegroundColor Yellow
if (Test-Path $DistRoot) {
    Remove-Item -Path $DistRoot -Recurse -Force
}
New-Item -ItemType Directory -Path $LayoutDir -Force | Out-Null
New-Item -ItemType Directory -Path $AppDir -Force | Out-Null
New-Item -ItemType Directory -Path $AssetsDir -Force | Out-Null
New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null

# Copy AppxManifest.xml & apply any Partner Center identity overrides
$ManifestOut = Join-Path $LayoutDir 'AppxManifest.xml'
Copy-Item -Path (Join-Path $RepoRoot 'windows\AppxManifest.xml') -Destination $ManifestOut -Force
[xml]$manifestXml = Get-Content -Path $ManifestOut -Raw
if ($IdentityName) { $manifestXml.Package.Identity.Name = $IdentityName }
if ($Publisher) { $manifestXml.Package.Identity.Publisher = $Publisher }
if ($Version) { $manifestXml.Package.Identity.Version = $Version }
if ($PublisherDisplayName) { $manifestXml.Package.Properties.PublisherDisplayName = $PublisherDisplayName }
if ($DisplayName) {
    $manifestXml.Package.Properties.DisplayName = $DisplayName
    $manifestXml.Package.Applications.Application.VisualElements.DisplayName = $DisplayName
}
$manifestXml.Save($ManifestOut)
$EffectiveVersion = $manifestXml.Package.Identity.Version
$EffectiveIdentity = $manifestXml.Package.Identity.Name
$EffectivePublisher = $manifestXml.Package.Identity.Publisher
Write-Host "  Manifest Identity: $EffectiveIdentity v$EffectiveVersion ($EffectivePublisher)" -ForegroundColor DarkGray

# Copy Store Assets (exclude master-icon.png source from packaged Assets)
Get-ChildItem -Path (Join-Path $RepoRoot 'windows\Assets') -File |
    Where-Object { $_.Name -ne 'master-icon.png' } |
    ForEach-Object { Copy-Item -Path $_.FullName -Destination (Join-Path $AssetsDir $_.Name) -Force }

# Copy standalone server files
Copy-Item -Path (Join-Path $StandaloneAppRoot '*') -Destination $AppDir -Recurse -Force
if ($StandaloneAppRoot -ne $StandaloneDir -and (Test-Path (Join-Path $StandaloneDir 'node_modules'))) {
    $TargetNodeModules = Join-Path $AppDir 'node_modules'
    if (-not (Test-Path $TargetNodeModules)) {
        New-Item -ItemType Directory -Path $TargetNodeModules -Force | Out-Null
    }
    Copy-Item -Path (Join-Path $StandaloneDir 'node_modules\*') -Destination $TargetNodeModules -Recurse -Force
}

# Strip any local dev database, master keys, or .env files so Store packages stay 100% clean
$LocalDataLeak = Join-Path $AppDir 'data'
if (Test-Path $LocalDataLeak) {
    Remove-Item -Path $LocalDataLeak -Recurse -Force
}
Get-ChildItem -Path $AppDir -Include '*.db', '*.db-wal', '*.db-shm', '.netfix-master.key', '.env', '.env.local' -Recurse -Force -ErrorAction SilentlyContinue |
    Remove-Item -Force -ErrorAction SilentlyContinue

# Copy .next/static into app/.next/static
$StaticSource = Join-Path $BuildWorkspace '.next\static'
$StaticDest = Join-Path $AppDir '.next\static'
if (Test-Path $StaticSource) {
    New-Item -ItemType Directory -Path $StaticDest -Force | Out-Null
    Copy-Item -Path (Join-Path $StaticSource '*') -Destination $StaticDest -Recurse -Force
}

# Copy public/ if present
$PublicSource = Join-Path $RepoRoot 'public'
if (Test-Path $PublicSource) {
    $PublicDest = Join-Path $AppDir 'public'
    New-Item -ItemType Directory -Path $PublicDest -Force | Out-Null
    Copy-Item -Path (Join-Path $PublicSource '*') -Destination $PublicDest -Recurse -Force
}

# Copy scripts/lan-proxy.mjs
$ScriptsDest = Join-Path $AppDir 'scripts'
New-Item -ItemType Directory -Path $ScriptsDest -Force | Out-Null
Copy-Item -Path (Join-Path $RepoRoot 'scripts\lan-proxy.mjs') -Destination (Join-Path $ScriptsDest 'lan-proxy.mjs') -Force

# Copy Node.js runtime binary into runtime/node.exe
$NodeExe = (Get-Command node -ErrorAction SilentlyContinue).Source
if ($BundleNodeRuntime -and $NodeExe -and (Test-Path $NodeExe)) {
    Write-Host "  Bundling Node.js runtime ($NodeExe)..." -ForegroundColor DarkGray
    Copy-Item -Path $NodeExe -Destination (Join-Path $RuntimeDir 'node.exe') -Force
}

# 4. Compile Native Windows Launcher (Netfix.exe)
Write-Host "`n[4/6] Compiling native Windows desktop executable (Netfix.exe)..." -ForegroundColor Yellow
$CscExe = 'C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path $CscExe)) {
    throw "C# compiler not found at $CscExe"
}

$IcoPath = Join-Path $RepoRoot 'windows\Assets\netfix.ico'
$LauncherSrc = Join-Path $RepoRoot 'windows\src\NetfixLauncher.cs'
$LauncherOut = Join-Path $LayoutDir 'Netfix.exe'

& $CscExe /nologo /target:winexe /optimize+ "/out:$LauncherOut" "/win32icon:$IcoPath" `
    /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
    $LauncherSrc

if ($LASTEXITCODE -ne 0 -or -not (Test-Path $LauncherOut)) {
    throw "Failed to compile Netfix.exe"
}
Write-Host "  Compiled: $LauncherOut" -ForegroundColor Green

# 5. Build Self-Extracting Win32 Installer (NetfixSetup-x64.exe)
Write-Host "`n[5/6] Building Win32 Installer (NetfixSetup-x64.exe)..." -ForegroundColor Yellow
$PayloadZip = Join-Path $DistRoot 'Payload.zip'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($LayoutDir, $PayloadZip, [System.IO.Compression.CompressionLevel]::Optimal, $false)

$SetupSrc = Join-Path $RepoRoot 'windows\src\NetfixSetup.cs'
$SetupOut = Join-Path $DistRoot 'NetfixSetup-x64.exe'

& $CscExe /nologo /target:winexe /optimize+ "/out:$SetupOut" "/win32icon:$IcoPath" `
    "/resource:$PayloadZip,Payload.zip" `
    /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
    /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll `
    $SetupSrc

if ($LASTEXITCODE -ne 0 -or -not (Test-Path $SetupOut)) {
    throw "Failed to compile NetfixSetup-x64.exe"
}
Remove-Item -Path $PayloadZip -Force
Write-Host "  Compiled: $SetupOut" -ForegroundColor Green

# 6. Pack MSIX using Windows SDK makeappx.exe
Write-Host "`n[6/6] Packing Microsoft Store MSIX package with makeappx.exe..." -ForegroundColor Yellow
$MakeAppx = Get-Command makeappx.exe -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
if (-not $MakeAppx) {
    $SdkRoots = @(
        (Join-Path $env:LOCALAPPDATA 'Netfix\tools\sdk-buildtools'),
        "${env:ProgramFiles(x86)}\Windows Kits\10\bin",
        "${env:ProgramFiles}\Windows Kits\10\bin"
    )
    foreach ($root in $SdkRoots) {
        if (Test-Path $root -ErrorAction SilentlyContinue) {
            $found = Get-ChildItem -Path $root -Filter 'makeappx.exe' -Recurse -ErrorAction SilentlyContinue |
                Where-Object { $_.FullName -match 'x64' } |
                Sort-Object FullName -Descending |
                Select-Object -First 1
            if ($found) {
                $MakeAppx = $found.FullName
                break
            }
        }
    }
}

$MsixOut = Join-Path $DistRoot "Netfix-$EffectiveVersion-x64.msix"
if ($MakeAppx) {
    Write-Host "  Using makeappx.exe: $MakeAppx" -ForegroundColor DarkGray
    & $MakeAppx pack /d $LayoutDir /p $MsixOut /o
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $MsixOut)) {
        throw "makeappx.exe failed with exit code $LASTEXITCODE"
    }
    Write-Host "  Created MSIX: $MsixOut" -ForegroundColor Green
} else {
    Write-Host "  makeappx.exe not found on host; install Windows SDK BuildTools or Windows 11 SDK to emit .msix." -ForegroundColor Yellow
}

Write-Host "`n=========================================================" -ForegroundColor Green
Write-Host "  Build Complete!" -ForegroundColor Green
if (Test-Path $MsixOut) {
    $msixMb = [Math]::Round((Get-Item $MsixOut).Length / 1MB, 2)
    Write-Host "  - Store MSIX Package  : $MsixOut ($msixMb MB)" -ForegroundColor Green
}
Write-Host "  - Native App Launcher : $LauncherOut" -ForegroundColor Green
Write-Host "  - Win32 Setup         : $SetupOut" -ForegroundColor Green
Write-Host "  - MSIX Package Layout : $LayoutDir" -ForegroundColor Green
Write-Host "=========================================================" -ForegroundColor Green
