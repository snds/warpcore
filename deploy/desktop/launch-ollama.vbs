' Starts start-ollama.ps1 with no window at all. PowerShell's own -WindowStyle Hidden still flashes a
' console, and the scheduled task runs this every few minutes: that could knock a fullscreen game out.
Set fso = CreateObject("Scripting.FileSystemObject")
script = fso.BuildPath(fso.GetParentFolderName(WScript.ScriptFullName), "start-ollama.ps1")
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -File """ & script & """", 0, False
