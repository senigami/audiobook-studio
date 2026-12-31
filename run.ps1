param(
    [switch]$SetupOnly,
    [switch]$Reload,
    [switch]$NoReload,
    [int]$Port = $(if ($env:AUDIOBOOK_STUDIO_PORT) { [int]$env:AUDIOBOOK_STUDIO_PORT } else { 8123 }),
    # Interface to bind (default: 0.0.0.0 — reachable from other machines on your network
    # via this PC's LAN IP, while still serving http://127.0.0.1:$Port locally). Windows
    # Firewall may prompt to allow this. Pass -BindHost 127.0.0.1 to restrict this PC only.
    [string]$BindHost = $(if ($env:AUDIOBOOK_STUDIO_HOST) { $env:AUDIOBOOK_STUDIO_HOST } else { "0.0.0.0" })
)

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
# Library location: AUDIOBOOK_STUDIO_DATA_DIR when set (the Pinokio launcher keeps it
# outside the checkout), else the checkout itself, as before. The app reads the same variable.
$DataRoot = if ($env:AUDIOBOOK_STUDIO_DATA_DIR -and $env:AUDIOBOOK_STUDIO_DATA_DIR.Trim()) { $env:AUDIOBOOK_STUDIO_DATA_DIR.Trim() } else { $Root }
$AppVenv = Join-Path $Root "venv"
$TtsEnvDir = if ($env:XTTS_ENV_DIR) { $env:XTTS_ENV_DIR } elseif ($env:TTS_ENV_DIR) { $env:TTS_ENV_DIR } else { Join-Path $HOME "xtts-env" }
$FrontendDir = Join-Path $Root "frontend"
$DemoZip = if ($env:AUDIOBOOK_STUDIO_DEMO_ZIP) { $env:AUDIOBOOK_STUDIO_DEMO_ZIP } else { Join-Path $Root "demo/demo.zip" }
$BootstrapPythonEnv = Join-Path $Root ".pinokio-python311"

function Write-Step($Message) {
    Write-Host ""
    Write-Host "==> $Message"
}

function Fail($Message) {
    Write-Host ""
    if ($Message -is [System.Array]) {
        $lines = @($Message | ForEach-Object { [string]$_ })
        if ($lines.Count -gt 0) {
            Write-Host "Error: $($lines[0])" -ForegroundColor Red
            foreach ($line in $lines[1..($lines.Count - 1)]) {
                if ($line -ne "") {
                    Write-Host $line -ForegroundColor Red
                } else {
                    Write-Host ""
                }
            }
        } else {
            Write-Host "Error" -ForegroundColor Red
        }
    } else {
        Write-Host "Error: $Message" -ForegroundColor Red
    }
    exit 1
}

function Get-NodeInstallHelp() {
    $lines = @("Node.js 20.19+ (or 22.12+) and npm are required on a fresh clone because the frontend must be built.", "")

    if (Get-Command "winget" -ErrorAction SilentlyContinue) {
        $lines += "Install it with:"
        $lines += "  winget install -e --id OpenJS.NodeJS.LTS"
    } else {
        $lines += "Install Node.js LTS from:"
        $lines += "  https://nodejs.org/"
    }

    $lines += ""
    $lines += "After installing Node.js:"
    $lines += "  1. Close this PowerShell window"
    $lines += "  2. Open a new PowerShell window"
    $lines += "  3. Rerun:"
    $lines += "     powershell -ExecutionPolicy Bypass -File .\run.ps1"
    return $lines
}

function Get-FfmpegInstallHelp() {
    $lines = @("FFmpeg is required for audio conversion and audiobook assembly.", "")

    if (Get-Command "winget" -ErrorAction SilentlyContinue) {
        $lines += "Install it with:"
        $lines += "  winget install -e --id Gyan.FFmpeg"
    } else {
        $lines += "Install FFmpeg from:"
        $lines += "  https://ffmpeg.org/download.html"
    }

    $lines += ""
    $lines += "After installing FFmpeg:"
    $lines += "  1. Close this PowerShell window"
    $lines += "  2. Open a new PowerShell window"
    $lines += "  3. Rerun:"
    $lines += "     powershell -ExecutionPolicy Bypass -File .\run.ps1"
    return $lines
}

function Remove-BootstrapPythonEnv {
    if (Test-Path $BootstrapPythonEnv) {
        Remove-Item $BootstrapPythonEnv -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Test-PythonVersion($Command, [string[]]$Prefix = @()) {
    try {
        $versionOutput = & $Command @($Prefix + @("-c", "import sys; print(f'{sys.version_info[0]}.{sys.version_info[1]}')"))
        if ($LASTEXITCODE -ne 0 -or -not $versionOutput) {
            return $false
        }
        $versionText = [string]($versionOutput | Select-Object -First 1)
        $versionText = $versionText.Trim()
        if (-not $versionText) {
            return $false
        }
        $parsedVersion = $null
        if (-not [version]::TryParse($versionText, [ref]$parsedVersion)) {
            return $false
        }
        return $parsedVersion -ge [version]"3.11"
    } catch {
        return $false
    }
}

function Get-WindowsPythonCandidates {
    $candidates = @()
    $roots = @(
        $env:LOCALAPPDATA,
        $env:ProgramFiles,
        ${env:ProgramFiles(x86)}
    ) | Where-Object { $_ }

    foreach ($root in $roots) {
        $pythonBase = Join-Path $root "Programs/Python"
        if (Test-Path $pythonBase) {
            $candidates += Get-ChildItem $pythonBase -Directory -ErrorAction SilentlyContinue |
                Where-Object { $_.Name -match '^Python3\d+$' } |
                Sort-Object Name -Descending |
                ForEach-Object { Join-Path $_.FullName "python.exe" }
        }

        $candidates += @(
            (Join-Path $root "Python313/python.exe"),
            (Join-Path $root "Python312/python.exe"),
            (Join-Path $root "Python311/python.exe")
        )
    }

    return $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique
}

function Get-PyLauncherCandidates {
    if (-not (Get-Command "py" -ErrorAction SilentlyContinue)) {
        return @()
    }

    $paths = @()
    try {
        $launcherOutput = & py -0p
        if ($LASTEXITCODE -ne 0 -or -not $launcherOutput) {
            return @()
        }

        foreach ($line in $launcherOutput) {
            $text = [string]$line
            if (-not $text) {
                continue
            }
            if ($text -match '([A-Za-z]:\\[^*\r\n]+python(?:\.exe)?)') {
                $candidate = $Matches[1].Trim()
                if ($candidate) {
                    $paths += $candidate
                }
            }
        }
    } catch {
        return @()
    }

    return $paths | Where-Object { $_ -and (Test-Path $_) } | Select-Object -Unique
}

function Find-Python {
    $candidates = @(
        @{ Command = "py"; Prefix = @("-3.13") },
        @{ Command = "py"; Prefix = @("-3.12") },
        @{ Command = "py"; Prefix = @("-3.11") },
        @{ Command = "py"; Prefix = @("-3") },
        @{ Command = "py"; Prefix = @() },
        @{ Command = "python"; Prefix = @() },
        @{ Command = "python3.11"; Prefix = @() },
        @{ Command = "python3"; Prefix = @() }
    )

    foreach ($candidate in $candidates) {
        if (-not (Get-Command $candidate.Command -ErrorAction SilentlyContinue)) {
            continue
        }
        if (Test-PythonVersion $candidate.Command $candidate.Prefix) {
            return $candidate
        }
    }

    foreach ($pythonExe in Get-PyLauncherCandidates) {
        if (Test-PythonVersion $pythonExe) {
            return @{ Command = $pythonExe; Prefix = @() }
        }
    }

    foreach ($pythonExe in Get-WindowsPythonCandidates) {
        if (Test-PythonVersion $pythonExe) {
            return @{ Command = $pythonExe; Prefix = @() }
        }
    }

    return $null
}

# No system Python 3.11: let uv fetch one before reaching for conda (#637).
# uv ships with Pinokio and needs no solver.
function Get-UvBootstrapPython {
    $uv = Get-Command "uv" -ErrorAction SilentlyContinue
    if (-not $uv) {
        return $null
    }

    Write-Step "Installing Python 3.11 with uv"
    try {
        & $uv.Source python install 3.11 | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "uv python install failed" }
        $found = & $uv.Source python find 3.11
        if ($LASTEXITCODE -ne 0) { throw "uv python find failed" }
    } catch {
        Write-Warning "Failed to provision Python 3.11 with uv; trying conda."
        return $null
    }
    $pythonExe = ($found | Select-Object -First 1)
    if (-not $pythonExe -or -not (Test-Path $pythonExe)) {
        Write-Warning "uv did not report a Python 3.11 interpreter; trying conda."
        return $null
    }

    return @{ Command = $pythonExe; Prefix = @() }
}

function Get-CondaBootstrapPython {
    $condaCandidates = @()

    $resolvedMamba = Get-Command "mamba" -ErrorAction SilentlyContinue
    if ($resolvedMamba) {
        $condaCandidates += $resolvedMamba.Source
    }

    if ($env:CONDA_EXE) {
        $condaCandidates += $env:CONDA_EXE
    }

    $resolvedConda = Get-Command "conda" -ErrorAction SilentlyContinue
    if ($resolvedConda) {
        $condaCandidates += $resolvedConda.Source
    }

    $condaCandidates = @($condaCandidates | Where-Object { $_ } | Select-Object -Unique)
    if (-not $condaCandidates) {
        return $null
    }

    $pythonExe = Join-Path $BootstrapPythonEnv "python.exe"
    if (Test-Path $pythonExe) {
        if (Test-PythonVersion $pythonExe) {
            return @{ Command = $pythonExe; Prefix = @() }
        }
    }

    $condaExe = $condaCandidates[0]
    Write-Step "Creating bundled Python 3.11 environment"
    $created = $false
    try {
        & $condaExe create -y -p $BootstrapPythonEnv python=3.11 pip | Out-Host
        $created = ($LASTEXITCODE -eq 0)
    } catch {
        $created = $false
    }
    if (-not $created -and (Split-Path $condaExe -Leaf) -notmatch '^mamba') {
        # Pinokio's conda can fail to load its default solver (libmamba) on some
        # machines; the classic solver still works (#637). mamba has no such flag.
        Remove-BootstrapPythonEnv
        Write-Step "Retrying with the classic conda solver"
        try {
            & $condaExe create -y --solver classic -p $BootstrapPythonEnv python=3.11 pip | Out-Host
            $created = ($LASTEXITCODE -eq 0)
        } catch {
            $created = $false
        }
    }
    if (-not $created) {
        Remove-BootstrapPythonEnv
        Write-Warning "Failed to provision Python 3.11 with conda; falling back to standard Python discovery."
        return $null
    }
    if (-not (Test-Path $pythonExe)) {
        Remove-BootstrapPythonEnv
        Write-Warning "Failed to provision Python 3.11 with conda; falling back to standard Python discovery."
        return $null
    }

    return @{ Command = $pythonExe; Prefix = @() }
}

function Invoke-Python($PythonInfo, [string[]]$PythonArgs) {
    $allArgs = @()
    if ($PythonInfo.Prefix) {
        $allArgs += $PythonInfo.Prefix
    }
    if ($PythonArgs) {
        $allArgs += $PythonArgs
    }
    & $PythonInfo.Command @allArgs
    if ($LASTEXITCODE -ne 0) {
        Fail "Python command failed: $($PythonInfo.Command) $($allArgs -join ' ')"
    }
}

function Require-Command($Name) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        Fail "Missing required command: $Name"
    }
}

function Ensure-FfmpegReady() {
    if (-not (Get-Command "ffmpeg" -ErrorAction SilentlyContinue)) {
        Fail (Get-FfmpegInstallHelp)
    }
}

function Test-SameFileContent($PathA, $PathB) {
    if (-not (Test-Path $PathA) -or -not (Test-Path $PathB)) {
        return $false
    }
    return (Get-FileHash $PathA).Hash -eq (Get-FileHash $PathB).Hash
}

# .NET file calls resolve a relative path against the process directory, not
# PowerShell's current location (a relative XTTS_ENV_DIR), so pass them full paths.
function Get-FullPath($Path) {
    return $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Path)
}

# The requirements file followed by its lock, so a change to either one reinstalls.
function Get-RequirementsStamp($RequirementsFile, $LockFile) {
    $text = [System.IO.File]::ReadAllText((Get-FullPath $RequirementsFile))
    if (Test-Path $LockFile) {
        $text += [System.IO.File]::ReadAllText((Get-FullPath $LockFile))
    }
    return $text
}

function Test-RequirementsStamp($RequirementsFile, $LockFile, $StampFile) {
    if (-not (Test-Path $StampFile)) {
        return $false
    }
    return [System.IO.File]::ReadAllText((Get-FullPath $StampFile)) -eq (Get-RequirementsStamp $RequirementsFile $LockFile)
}

function Test-VenvPythonHealthy($EnvDir) {
    $PythonExe = Join-Path $EnvDir "Scripts/python.exe"
    if (-not (Test-Path $PythonExe)) {
        return $false
    }

    try {
        & $PythonExe -c "import sys; print(sys.executable)"
        return $LASTEXITCODE -eq 0
    } catch {
        Write-Warning ("Virtual environment probe failed for {0}: {1}" -f $EnvDir, $_.Exception.Message)
        return $false
    }
}

function Sync-PythonRequirements($PythonInfo, $EnvDir, $RequirementsFile, $Label, [string[]]$ExtraPipArgs = @(), [switch]$NonFatal) {
    $script:SyncFailed = $false
    $PythonExe = Join-Path $EnvDir "Scripts/python.exe"
    $PipExe = Join-Path $EnvDir "Scripts/pip.exe"
    $StampFile = Join-Path $EnvDir ".requirements.stamp"

    $CheckScript = Join-Path (Split-Path $RequirementsFile) "scripts/check_env.py"
    # The pinned versions (#323 PK9) sit beside each requirements file; refresh them
    # with scripts/lock_requirements.sh. Installs use them as constraints (-c).
    $LockFile = Join-Path (Split-Path $RequirementsFile) "requirements.lock"
    $ConstraintArgs = @()
    if (Test-Path $LockFile) {
        $ConstraintArgs = @("-c", $LockFile)
    } else {
        Write-Step "No $Label lock file at $LockFile; installing unpinned versions"
    }
    if ((Test-Path $CheckScript) -and (Test-Path $PythonExe)) {
        & $PythonExe $CheckScript "conflicts"
        if ($LASTEXITCODE -eq 0) {
            Write-Step "Resetting $Label environment due to detected conflicts"
            try {
                Remove-Item $EnvDir -Recurse -Force
            } catch {
                if ($NonFatal) { $script:SyncFailed = $true; return }
                throw
            }
        }
    }

    if ((Test-Path $PythonExe) -and -not (Test-Path $PipExe)) {
        Write-Step "Pip missing; removing corrupt $Label environment"
        Remove-Item $EnvDir -Recurse -Force -ErrorAction SilentlyContinue
    }

    if (-not (Test-Path $PythonExe)) {
        Write-Step "Creating $Label environment"
        if ($NonFatal) {
            $venvArgs = @($PythonInfo.Prefix) + @("-m", "venv", $EnvDir) | Where-Object { $_ }
            & $PythonInfo.Command @venvArgs
            if ($LASTEXITCODE -ne 0) { $script:SyncFailed = $true; return }
        } else {
            Invoke-Python $PythonInfo @("-m", "venv", $EnvDir)
        }
    }

    if (-not (Test-Path $PipExe)) {
        & $PythonExe -m ensurepip --upgrade
    }

    if (-not (Test-RequirementsStamp $RequirementsFile $LockFile $StampFile)) {
        Write-Step "Installing $Label dependencies"
        & $PythonExe -m pip install --upgrade pip
        if ($LASTEXITCODE -ne 0) {
            if ($NonFatal) { $script:SyncFailed = $true; return }
            Fail "Failed to upgrade pip in $Label environment"
        }
        $installArgs = @("-m", "pip", "install") + $ExtraPipArgs + $ConstraintArgs + @("-r", $RequirementsFile)
        & $PythonExe @installArgs
        if ($LASTEXITCODE -ne 0) {
            if ($NonFatal) { $script:SyncFailed = $true; return }
            Fail "Failed to install $Label dependencies"
        }
        [System.IO.File]::WriteAllText((Get-FullPath $StampFile), (Get-RequirementsStamp $RequirementsFile $LockFile))
    } else {
        Write-Step "$Label dependencies already up to date"
    }
}

# Detect the appropriate torch backend and return extra pip args for the XTTS install.
# Override: set TORCH_BACKEND env var to cuda, mps, or cpu to skip detection.
# The PyTorch index is added beside PyPI, never in place of it: it does not
# serve coqui-tts or most other requirements.
function Select-TorchBackend {
    $override = $env:TORCH_BACKEND
    if ($override) {
        Write-Step "Torch backend override: $override"
    } elseif (Get-Command "nvidia-smi" -ErrorAction SilentlyContinue) {
        nvidia-smi *>$null
        if ($LASTEXITCODE -eq 0) {
            $override = "cuda"
        } else {
            $override = "cpu"
        }
    } else {
        $override = "cpu"
    }

    switch ($override.ToLower()) {
        "cuda" {
            Write-Step "Torch backend: CUDA (nvidia-smi detected) — using https://download.pytorch.org/whl/cu128"
            return @("--extra-index-url", "https://download.pytorch.org/whl/cu128")
        }
        "mps" {
            Write-Step "Torch backend: MPS — using default PyPI wheels"
            return @()
        }
        "cpu" {
            Write-Step "Torch backend: CPU-only — using https://download.pytorch.org/whl/cpu"
            return @("--extra-index-url", "https://download.pytorch.org/whl/cpu")
        }
        default {
            Write-Step "Torch backend: unknown override '$override'; falling back to default PyPI wheels"
            return @()
        }
    }
}

function Ensure-FrontendReady() {
    $Lockfile = Join-Path $FrontendDir "package-lock.json"
    $NodeModules = Join-Path $FrontendDir "node_modules"
    $InstallStamp = Join-Path $NodeModules ".install.stamp"
    $DistIndex = Join-Path $FrontendDir "dist/index.html"
    $NeedsBuild = $false
    $HasNpm = [bool](Get-Command "npm" -ErrorAction SilentlyContinue)

    if (-not (Test-Path $NodeModules) -or -not (Test-SameFileContent $Lockfile $InstallStamp)) {
        if (-not $HasNpm) {
            if (Test-Path $DistIndex) {
                Write-Warning "npm is not installed; using the bundled frontend build."
                return
            }
            Fail (Get-NodeInstallHelp)
        }
        Write-Step "Installing frontend dependencies"
        Push-Location $FrontendDir
        try {
            # npm ci installs exactly what package-lock.json says and never rewrites it,
            # so the launcher's Update does not see a dirty tree (#639).
            if (Test-Path $Lockfile) { npm ci } else { npm install }
            if ($LASTEXITCODE -ne 0) { Fail "Frontend dependency install failed" }
        } finally {
            Pop-Location
        }
        if (Test-Path $Lockfile) { Copy-Item $Lockfile $InstallStamp -Force }
        $NeedsBuild = $true
    } else {
        Write-Step "Frontend dependencies already up to date"
    }

    if (-not (Test-Path $DistIndex)) {
        $NeedsBuild = $true
    } else {
        $DistTime = (Get-Item $DistIndex).LastWriteTimeUtc
        $WatchedFiles = @(
            (Join-Path $FrontendDir "package.json"),
            $Lockfile,
            (Join-Path $FrontendDir "index.html")
        )
        foreach ($watched in $WatchedFiles) {
            if ((Get-Item $watched).LastWriteTimeUtc -gt $DistTime) {
                $NeedsBuild = $true
                break
            }
        }

        if (-not $NeedsBuild) {
            $NewerSource = Get-ChildItem (Join-Path $FrontendDir "src") -File -Recurse | Where-Object { $_.LastWriteTimeUtc -gt $DistTime } | Select-Object -First 1
            if ($NewerSource) {
                $NeedsBuild = $true
            }
        }
    }

    if ($NeedsBuild) {
        if (-not $HasNpm) {
            if (Test-Path $DistIndex) {
                Write-Warning "npm is not installed; using the bundled frontend build instead of rebuilding."
                return
            }
            Fail (Get-NodeInstallHelp)
        }
        Write-Step "Building frontend"
        Push-Location $FrontendDir
        try {
            npm run build
            if ($LASTEXITCODE -ne 0) { Fail "Frontend build failed" }
        } finally {
            Pop-Location
        }
    } else {
        Write-Step "Frontend build already up to date"
    }
}

function Maybe-RestoreDemoBundle($PythonInfo) {
    if (-not (Test-Path $DemoZip)) {
        return
    }

    Push-Location $Root
    try {
        & $PythonInfo.Command @($PythonInfo.Prefix + @("-m", "app.domain.demo_bundle", "status", "--base-dir", $DataRoot)) | Out-Null
        if ($LASTEXITCODE -ne 0) {
            return
        }

        $installDemo = if ($env:AUDIOBOOK_STUDIO_INSTALL_DEMO) { $env:AUDIOBOOK_STUDIO_INSTALL_DEMO } else { "ask" }
        switch -Regex ($installDemo) {
            "^(1|true|yes)$" { break }
            "^(0|false|no)$" {
                Write-Step "Skipping demo library install"
                return
            }
            default {
                if (-not [Environment]::UserInteractive) {
                    Write-Step "No interactive terminal detected; installing demo library by default"
                } else {
                    $reply = Read-Host "No existing library was found. Install the demo library? [Y/n]"
                    if ($reply -and $reply.Trim() -notmatch '^(y|yes)$') {
                        Write-Step "Starting with an empty library"
                        return
                    }
                }
            }
        }

        Write-Step "Installing demo library"
        & $PythonInfo.Command @($PythonInfo.Prefix + @("-m", "app.domain.demo_bundle", "restore", "--base-dir", $DataRoot, "--zip", $DemoZip))
        if ($LASTEXITCODE -ne 0) {
            Fail "Failed to restore the demo library"
        }
    } finally {
        Pop-Location
    }
}

$PythonInfo = Find-Python
if (-not $PythonInfo) {
    $PythonInfo = Get-UvBootstrapPython
}
if (-not $PythonInfo) {
    $PythonInfo = Get-CondaBootstrapPython
}
if (-not $PythonInfo) {
    Fail "Python 3.11+ is required. Please install Python 3.11 or newer, or use Pinokio's AI bundle with conda support."
}

Write-Step "Using Python: $($PythonInfo.Command)"
Ensure-FfmpegReady
Sync-PythonRequirements $PythonInfo $AppVenv (Join-Path $Root "requirements.txt") "app"
$XttsTorchArgs = Select-TorchBackend
Sync-PythonRequirements $PythonInfo $TtsEnvDir (Join-Path $Root "tts_engines/tts_xtts/requirements.txt") "XTTS" $XttsTorchArgs -NonFatal
if ($script:SyncFailed) {
    # An unsupported platform or Python (no torch wheel, say) must not fail the
    # whole install (#639): Studio installs and starts, and XTTS reports as unavailable.
    Write-Warning "XTTS could not be installed on this machine (it needs a platform and Python that PyTorch supports; see the README). XTTS will show as unavailable. Studio will start. An existing XTTS install keeps running on the packages it already has and the update is retried on the next launch; a fresh install reports as needing setup. Fix the error above and rerun .\run.ps1 to retry."
}
Ensure-FrontendReady
Maybe-RestoreDemoBundle $PythonInfo

if ($SetupOnly) {
    Write-Step "Setup complete"
    exit 0
}

$UvicornExe = Join-Path $AppVenv "Scripts/uvicorn.exe"
if (-not (Test-Path $UvicornExe)) {
    Fail "uvicorn not found in the app environment: $UvicornExe"
}

if ($BindHost -eq "0.0.0.0") {
    Write-Step "Starting Audiobook Studio on http://127.0.0.1:$Port (also reachable via this machine's LAN IP)"
} else {
    Write-Step "Starting Audiobook Studio on http://${BindHost}:$Port"
}
Push-Location $Root
try {
    $useReload = ($Reload -or $env:AUDIOBOOK_STUDIO_RELOAD -in @("1", "true", "yes", "on")) -and -not $NoReload
    if ($useReload) {
        & $UvicornExe "run:app" "--reload" "--host" "$BindHost" "--port" "$Port"
    } else {
        & $UvicornExe "run:app" "--host" "$BindHost" "--port" "$Port"
    }
    exit $LASTEXITCODE
} finally {
    Pop-Location
}
