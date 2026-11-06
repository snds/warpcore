# Stops the model server and its supervisor, for a test or a change, and optionally brings them back.
#   restart-ollama.ps1          stop, then start
#   restart-ollama.ps1 -Stop    stop, and leave it stopped until -Start or the next check in 5 minutes
#   restart-ollama.ps1 -Start   start
#
# Starting goes through the scheduled task, so the server runs outside whatever shell called this. A
# server started directly from a tool's or an agent's shell dies when that session ends.
param([switch]$Stop, [switch]$Start)
$ErrorActionPreference = "Stop"

$both = -not ($Stop -or $Start)

if ($Stop -or $both) {
    Get-CimInstance Win32_Process -Filter "name='powershell.exe'" |
        Where-Object { $_.CommandLine -like "*start-ollama.ps1*" } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false }
    Get-Process -Name "ollama*" -ErrorAction SilentlyContinue | Stop-Process -Force -Confirm:$false
}
if ($Start -or $both) {
    Start-ScheduledTask -TaskName "Warpcore Ollama"
}
