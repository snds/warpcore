# Makes start-ollama.ps1 run at login, replacing the tray app's own login entry.
# Run once on the desktop, after installing Ollama and Tailscale. Needs no admin rights.
$ErrorActionPreference = "Stop"

$startup = [Environment]::GetFolderPath("Startup")
$tray = Join-Path $startup "Ollama.lnk"
if (Test-Path $tray) { Remove-Item $tray }

$script = Join-Path $PSScriptRoot "start-ollama.ps1"
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $startup "Warpcore Ollama.lnk"))
$shortcut.TargetPath = Join-Path $PSHOME "powershell.exe"
$shortcut.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`""
$shortcut.WindowStyle = 7
$shortcut.Save()
