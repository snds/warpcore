# Runs the desktop's model server on its Tailscale address only, so nothing on the LAN can reach it.
# Started at login by install-startup.ps1, in place of Ollama's tray app: the tray never brings the
# server up on a non-loopback address, and it updates itself, where models and runtime should change
# only on purpose.
#
# Waits for Tailscale, which may not have its address yet at login, and restarts the server if it stops.
$ErrorActionPreference = "Stop"

$mutex = New-Object System.Threading.Mutex($false, "Local\warpcore-ollama")
if (-not $mutex.WaitOne(0)) { exit 0 }

$tailscale = Join-Path $env:ProgramFiles "Tailscale\tailscale.exe"
$ollama = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
$logs = Join-Path $env:LOCALAPPDATA "Ollama"

$env:OLLAMA_MODELS = "D:\ollama\models"
$env:OLLAMA_KEEP_ALIVE = "10m"
$env:OLLAMA_NO_CLOUD = "1"

while ($true) {
    $ip = & $tailscale ip -4 2>$null | Select-Object -First 1
    if ($ip) {
        $env:OLLAMA_HOST = "${ip}:11434"
        Start-Process -FilePath $ollama -ArgumentList "serve" -Wait -WindowStyle Hidden `
            -RedirectStandardOutput (Join-Path $logs "warpcore-serve.out.log") `
            -RedirectStandardError (Join-Path $logs "warpcore-serve.log")
    }
    Start-Sleep -Seconds 10
}
