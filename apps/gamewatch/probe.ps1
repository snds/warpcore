# gamewatch's Windows probe. Started once by os.mjs; each line on stdin asks for one JSON line on stdout:
#   { processes: [{ pid, name, path }], foreground: { pid, fullscreen }, gpu: { "<pid>": percent }, steamRunningAppId }
# It only reads: the process list, the foreground window's size against its monitor, the 3D engine's
# utilization per process, and Steam's RunningAppID.
$ErrorActionPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WarpcoreForeground {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern IntPtr GetShellWindow();
  [DllImport("user32.dll")] static extern IntPtr GetDesktopWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
  // [pid, 1 if the window covers its whole monitor]. [0, 0] for the desktop or no window.
  public static uint[] Probe() {
    IntPtr window = GetForegroundWindow();
    if (window == IntPtr.Zero || window == GetShellWindow() || window == GetDesktopWindow()) return new uint[] { 0, 0 };
    uint pid;
    GetWindowThreadProcessId(window, out pid);
    RECT rect;
    if (!GetWindowRect(window, out rect)) return new uint[] { pid, 0 };
    MONITORINFO info = new MONITORINFO();
    info.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetMonitorInfo(MonitorFromWindow(window, 2), ref info)) return new uint[] { pid, 0 };
    bool full = rect.Left <= info.rcMonitor.Left && rect.Top <= info.rcMonitor.Top && rect.Right >= info.rcMonitor.Right && rect.Bottom >= info.rcMonitor.Bottom;
    return new uint[] { pid, full ? 1u : 0u };
  }
}
"@

while ($null -ne ($line = [Console]::In.ReadLine())) {
  $processes = @(Get-CimInstance Win32_Process | ForEach-Object { @{ pid = [int]$_.ProcessId; name = $_.Name; path = $_.ExecutablePath } })
  $foreground = [WarpcoreForeground]::Probe()
  $gpu = @{}
  $samples = (Get-Counter '\GPU Engine(*engtype_3D)\Utilization Percentage').CounterSamples
  foreach ($sample in $samples) {
    if ($sample.InstanceName -match 'pid_(\d+)_') {
      $id = $Matches[1]
      $gpu[$id] = [double]$gpu[$id] + [double]$sample.CookedValue
    }
  }
  $steam = (Get-ItemProperty 'HKCU:\Software\Valve\Steam' -Name RunningAppID).RunningAppID
  $result = @{
    processes = $processes
    foreground = @{ pid = [int]$foreground[0]; fullscreen = [bool]$foreground[1] }
    gpu = $gpu
    steamRunningAppId = [int]$steam
  }
  [Console]::Out.WriteLine(($result | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
}
