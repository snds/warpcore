# Keeps the model server running: starts it at login, and checks every 5 minutes that its supervisor is
# still there. Replaces Ollama's tray app's login entry. Run once on the desktop, after installing
# Ollama and Tailscale. Needs no admin rights. Safe to run again.
$ErrorActionPreference = "Stop"

$startup = [Environment]::GetFolderPath("Startup")
# The tray app's own entry, and this script's earlier shortcut, which only ever ran at login.
foreach ($name in "Ollama.lnk", "Warpcore Ollama.lnk") {
    $old = Join-Path $startup $name
    if (Test-Path $old) { Remove-Item $old }
}

$me = "$env:USERDOMAIN\$env:USERNAME"
$launcher = Join-Path $PSScriptRoot "launch-ollama.vbs"
$action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$launcher`""
$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $me
$checks = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5)
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName "Warpcore Ollama" -Action $action -Trigger @($atLogon, $checks) -Settings $settings `
    -Principal $principal -Description "Keeps Warpcore's model server running. See deploy/desktop in the warpcore repo." -Force | Out-Null

# Replaces any copy already running, which may belong to a shell that won't last.
& (Join-Path $PSScriptRoot "restart-ollama.ps1")
Write-Output "Installed the Warpcore Ollama task, and started it."
