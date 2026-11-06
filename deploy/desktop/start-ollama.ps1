# Runs the desktop's model server on its Tailscale address only, so nothing on the LAN can reach it.
# Started by the "Warpcore Ollama" scheduled task (install-startup.ps1), in place of Ollama's tray app:
# the tray never brings the server up on a non-loopback address, and it updates itself, where models
# and runtime should change only on purpose.
#
# Waits for Tailscale, which may not have its address yet at login, and restarts the server if it
# stops. Every start and stop goes in warpcore-supervisor.log, so an outage leaves a record.
#
# Don't start this from a tool's or an agent's shell. It would run inside that session's job object
# and die with the session. Use restart-ollama.ps1.
$ErrorActionPreference = "Stop"

# The task runs this every few minutes, so most runs end here.
$mutex = New-Object System.Threading.Mutex($false, "Local\warpcore-ollama")
try {
    if (-not $mutex.WaitOne(0)) { exit 0 }
} catch [System.Threading.AbandonedMutexException] {
    # The last supervisor was killed while holding it. It's ours now.
}

$tailscale = Join-Path $env:ProgramFiles "Tailscale\tailscale.exe"
$ollama = Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"
$logs = Join-Path $env:LOCALAPPDATA "Ollama"
$serveLog = Join-Path $logs "warpcore-serve.log"
$supervisorLog = Join-Path $logs "warpcore-supervisor.log"

$env:OLLAMA_MODELS = "D:\ollama\models"
$env:OLLAMA_KEEP_ALIVE = "10m"
$env:OLLAMA_NO_CLOUD = "1"

function Write-Supervisor($message) {
    if ((Test-Path $supervisorLog) -and (Get-Item $supervisorLog).Length -gt 1MB) {
        Move-Item -Force $supervisorLog "$supervisorLog.1"
    }
    Add-Content -Path $supervisorLog -Value "$(Get-Date -Format o) $message"
}

Write-Supervisor "supervisor started, pid $PID"
while ($true) {
    try {
        # A server left behind by a supervisor that was killed is still fine to use. Watch that one.
        $running = Get-Process -Name "ollama" -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $ollama } | Select-Object -First 1
        if ($running) {
            Write-Supervisor "found the server already running, pid $($running.Id)"
            $running.WaitForExit()
            Write-Supervisor "the server it found has stopped"
        } else {
            $ip = & $tailscale ip -4 2>$null | Select-Object -First 1
            if ($ip) {
                $env:OLLAMA_HOST = "${ip}:11434"
                # Redirecting truncates the log, and the last run's end is what explains an outage.
                if (Test-Path $serveLog) { Move-Item -Force $serveLog "$serveLog.1" }
                $server = Start-Process -FilePath $ollama -ArgumentList "serve" -PassThru -WindowStyle Hidden `
                    -RedirectStandardOutput (Join-Path $logs "warpcore-serve.out.log") `
                    -RedirectStandardError $serveLog
                # Reading the handle now is what keeps ExitCode readable once it has stopped.
                $null = $server.Handle
                Write-Supervisor "server started on the Tailscale address, pid $($server.Id)"
                $server.WaitForExit()
                Write-Supervisor "server stopped, exit code $($server.ExitCode)"
            } else {
                Write-Supervisor "no Tailscale address yet"
            }
        }
    } catch {
        # Staying alive matters more than this one attempt. The type only: a message can hold a path.
        Write-Supervisor "attempt failed: $($_.Exception.GetType().Name)"
    }
    Start-Sleep -Seconds 10
}
