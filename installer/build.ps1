# Builds "dist\EveryInk Setup.exe" from the EveryInk files as they are right now.
# Run it through package.bat (double-click). Needs nothing extra: it uses the C# compiler
# that comes with Windows (.NET Framework 4) and PowerShell's built-in zip support.

$ErrorActionPreference = 'Stop'

function Say([string]$msg) { Write-Host "  $msg" }
function Good([string]$msg) { Write-Host "  $msg" -ForegroundColor Green }

try {
    $here  = (Resolve-Path (Split-Path -Parent $MyInvocation.MyCommand.Path)).Path   # ...\installer
    $root  = (Resolve-Path (Join-Path $here '..')).Path.TrimEnd('\')                 # ...\EveryInk
    $dist  = Join-Path $root 'dist'
    $build = Join-Path $dist '.build'
    $final = Join-Path $dist 'EveryInk Setup.exe'

    # ---------------------------------------------------------------- 1. checks
    $needed = @('EveryInk.vbs', 'run.bat', 'pyproject.toml', 'uv.lock', 'src\everyink\__init__.py',
                'src\everyink\ui\icon.ico', 'src\everyink\ui\icon.png',
                'installer\Setup.cs', 'installer\app.manifest', 'launcher\Splash.cs')
    foreach ($n in $needed) {
        if (-not (Test-Path -LiteralPath (Join-Path $root $n))) { throw "Missing file: $n" }
    }

    # ---------------------------------------------------------------- 2. uv.exe (sets up Python on the other PC)
    $uvCandidates = @(
        (Join-Path $root 'tools\uv.exe'),
        (Join-Path $root '..\create-tools-studio\tools\uv.exe'),
        (Join-Path $root '..\..\create-tools-studio\tools\uv.exe'),
        (Join-Path $root '..\paint-studio\tools\uv.exe'),
        (Join-Path $root '..\..\paint-studio\tools\uv.exe'),
        (Join-Path $env:USERPROFILE '.local\bin\uv.exe'),
        (Join-Path $env:LOCALAPPDATA 'bin\uv.exe'),
        (Join-Path $env:USERPROFILE '.cargo\bin\uv.exe')
    )
    $cmd = Get-Command uv.exe -ErrorAction SilentlyContinue
    if ($cmd) { $uvCandidates += $cmd.Source }
    $uvExe = $null
    foreach ($c in $uvCandidates) {
        if ($c -and (Test-Path -LiteralPath $c)) { $uvExe = (Resolve-Path -LiteralPath $c).Path; break }
    }
    if (-not $uvExe) {
        throw "Could not find uv.exe. Put a copy in a 'tools' folder next to package.bat (you can copy it from paint-studio\tools)."
    }
    Say "Using uv from $uvExe"

    $csc = $null
    foreach ($fw in @('Framework64', 'Framework')) {
        $p = Join-Path $env:WINDIR "Microsoft.NET\$fw\v4.0.30319\csc.exe"
        if (Test-Path -LiteralPath $p) { $csc = $p; break }
    }
    if (-not $csc) { throw "Could not find the C# compiler that comes with Windows (.NET Framework 4)." }
    $fwDir = Split-Path -Parent $csc

    $built = (Get-Date).ToString('yyyy-MM-dd HH:mm')

    # ---------------------------------------------------------------- 3. clean build folder
    if (Test-Path -LiteralPath $build) { Remove-Item -LiteralPath $build -Recurse -Force }
    New-Item -ItemType Directory -Path $build -Force | Out-Null

    $infoCs = Join-Path $build 'BuildInfo.cs'
    $info = @"
using System.Reflection;
#if UNINSTALLER
[assembly: AssemblyTitle("Uninstall EveryInk")]
[assembly: AssemblyDescription("Removes EveryInk from this PC")]
#else
[assembly: AssemblyTitle("EveryInk Setup")]
[assembly: AssemblyDescription("Installs EveryInk")]
#endif
[assembly: AssemblyProduct("EveryInk")]
namespace EveryInkSetup
{
    static class BuildInfo
    {
        public const string Built = "$built";
        public const string Publisher = "EveryInk";
    }
}
"@
    [IO.File]::WriteAllText($infoCs, $info, (New-Object Text.UTF8Encoding($false)))

    $setupCs  = Join-Path $here 'Setup.cs'
    $manifest = Join-Path $here 'app.manifest'
    $icon     = Join-Path $root 'src\everyink\ui\icon.ico'
    $iconPng  = Join-Path $root 'src\everyink\ui\icon.png'
    $iconRes  = "/resource:$iconPng,EveryInk.icon.png"
    $common = @('/nologo', '/target:winexe', '/optimize+', '/platform:anycpu', '/codepage:65001', '/warn:0',
                "/win32icon:$icon", "/win32manifest:$manifest",
                '/r:System.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll',
                "/r:$fwDir\System.IO.Compression.dll", "/r:$fwDir\System.IO.Compression.FileSystem.dll")

    # ---------------------------------------------------------------- 4. start-up window + uninstaller
    Say "Building the start-up window..."
    $launcherExe = Join-Path $build 'EveryInkLauncher.exe'
    & $csc /nologo /target:winexe /optimize+ /platform:anycpu /codepage:65001 /warn:0 "/out:$launcherExe" `
        /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll "/win32icon:$icon" (Join-Path $root 'launcher\Splash.cs')
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $launcherExe)) { throw "Compiling the start-up window failed (see the messages above)." }

    Say "Building the uninstaller..."
    $uninstExe = Join-Path $build 'Uninstall.exe'
    & $csc @common '/define:UNINSTALLER' "/out:$uninstExe" $iconRes $setupCs $infoCs
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $uninstExe)) { throw "Compiling the uninstaller failed (see the messages above)." }

    # ---------------------------------------------------------------- 5. pack the app files
    Say "Packing the app files..."
    $files = New-Object System.Collections.Generic.List[System.IO.FileInfo]
    foreach ($n in @('EveryInk.vbs', 'run.bat', 'pyproject.toml', 'uv.lock', '.python-version', 'README.md', 'Create desktop shortcut.vbs')) {
        $p = Join-Path $root $n
        if (Test-Path -LiteralPath $p) { $files.Add((Get-Item -LiteralPath $p -Force)) }
    }
    Get-ChildItem -LiteralPath (Join-Path $root 'src') -Recurse -File -Force | Where-Object {
        $_.FullName -notmatch '\\__pycache__\\' -and $_.Extension -notin @('.pyc', '.pyo')
    } | ForEach-Object { $files.Add($_) }

    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zipPath = Join-Path $build 'payload.zip'
    $level = [System.IO.Compression.CompressionLevel]::Optimal
    $zip = [System.IO.Compression.ZipFile]::Open($zipPath, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($f in $files) {
            $rel = $f.FullName.Substring($root.Length).TrimStart('\').Replace('\', '/')
            [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $rel, $level)
        }
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $uvExe, 'tools/uv.exe', $level)
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, (Join-Path $root 'launcher\Splash.cs'), 'launcher/Splash.cs', $level)
        # Added after Splash.cs and built after it, so EveryInk.vbs sees it is up to date and never rebuilds it
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $launcherExe, 'launcher/EveryInkLauncher.exe', $level)
        # The same start-up window as EveryInk.exe in the app folder: what the shortcuts open (EveryInk's icon,
        # and "Open file location" lands in EveryInk's folder instead of System32 like a wscript shortcut did)
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $launcherExe, 'EveryInk.exe', $level)
        [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $uninstExe, 'Uninstall EveryInk.exe', $level)
    }
    finally { $zip.Dispose() }
    Say ("{0} files packed ({1:N1} MB)" -f ($files.Count + 5), ((Get-Item -LiteralPath $zipPath).Length / 1MB))

    # ---------------------------------------------------------------- 6. the installer
    Say "Building the installer..."
    $setupExe = Join-Path $build 'Setup.exe'
    & $csc @common "/out:$setupExe" "/resource:$zipPath,EveryInk.payload.zip" $iconRes $setupCs $infoCs
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $setupExe)) { throw "Compiling the installer failed (see the messages above)." }

    try { Copy-Item -LiteralPath $setupExe -Destination $final -Force }
    catch { throw "Could not replace '$final'. Is the old installer still open? Close it and run package.bat again." }

    Remove-Item -LiteralPath $build -Recurse -Force -ErrorAction SilentlyContinue

    Write-Host ""
    Good ("Built EveryInk Setup.exe  ({0:N1} MB)" -f ((Get-Item -LiteralPath $final).Length / 1MB))
    exit 0
}
catch {
    Write-Host ""
    Write-Host "  ERROR: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
