# gamewatch

Tells Home Assistant when the desktop is gaming, so the rest of Warpcore can step out of the way.

| Signal | Source |
|---|---|
| A game from a launcher is running | its process runs from a folder that Steam, Epic, GOG, EA app, Ubisoft Connect, Battle.net or the Xbox app installed |
| Steam says so | Steam's `RunningAppID` |
| You listed it | `manual` in the config: an executable name or a folder |
| It looks like one | a full-screen foreground window using ≥ 50% of the GPU's 3D engine on two looks running |
| You said so | the phone's switch in Home Assistant, or `gamewatch override gaming` |

It looks every 10 seconds, so a game is caught within 10 s, or 20 s by GPU use alone, well inside the
45 s target. It leaves gaming mode 5 minutes after the last game closes, because you often relaunch.

Home Assistant gets `sensor.warpcore_desktop`, set to `gaming` or `normal`, with the game, its launcher,
the reason, since when, and the switch's position. The sensor is sent again every minute, because Home
Assistant forgets a pushed state when it restarts.

## Install on Windows

Needs Node 22 and a checkout of this repo. Run these on the desktop, as yourself and not as an admin.

1. **Try it first.** Nothing is written:
   ```powershell
   node apps\gamewatch\cli.mjs scan     # every installed game it found, by launcher
   node apps\gamewatch\cli.mjs probe    # what it can see running right now
   ```
2. **Configure it.** Copy `gamewatch.example.json` to `%USERPROFILE%\.warpcore\gamewatch.json`. Set
   `homeAssistant.url`, and add to `manual` anything the launchers don't cover.
3. **Give it a Home Assistant token** (see below) in a user environment variable named `HA_TOKEN`:
   ```powershell
   [Environment]::SetEnvironmentVariable("HA_TOKEN", (Read-Host "Home Assistant token"), "User")
   ```
4. **Start it at sign-in.** It runs as a scheduled task in your session, not as a Windows service: a service
   can't see which window is in front, so the full-screen signal would never fire.
   ```powershell
   $node = (Get-Command node).Source
   $cli = (Resolve-Path apps\gamewatch\cli.mjs).Path
   $action = New-ScheduledTaskAction -Execute $node -Argument "`"$cli`" run"
   $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
   $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit 0 -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -Hidden
   Register-ScheduledTask -TaskName "Warpcore gamewatch" -Action $action -Trigger $trigger -Settings $settings
   ```
   To remove it: `Unregister-ScheduledTask -TaskName "Warpcore gamewatch"`.

macOS and Linux run the same command (`node apps/gamewatch/cli.mjs run`) with processes, Steam and the
manual list; the full-screen GPU signal is Windows-only for now.

## Set up Home Assistant

1. **A token.** Your profile → Security → Long-lived access tokens → Create. It goes only into `HA_TOKEN`
   on the desktop. gamewatch never stores, logs or prints it. Without it, gamewatch logs once that Home
   Assistant is off and carries on.
2. **The phone's switch.** Settings → Devices & services → Helpers → Create helper → Dropdown, named
   `Warpcore desktop mode` (entity `input_select.warpcore_desktop_mode`), with the options `auto`, `gaming`
   and `normal`. Put it on a dashboard. `gaming` and `normal` win over detection at once; `auto` hands back.
3. **The sensor** needs no setup: `sensor.warpcore_desktop` appears on the first update.

A local `gamewatch override gaming|normal|auto` wins over the phone's switch while it's not `auto`.

## What you supply

- Home Assistant's address, a long-lived token, and the dropdown helper.
- Anything to add to `manual`, such as games from itch.io or a standalone install.
- Which folder the repo lives in on the desktop, for the scheduled task.

## What comes next (inf-10 to inf-12)

`actions.mjs` is where they plug in. Each is an object with `enterGaming(snapshot)` and
`exitGaming(snapshot, why)`, passed to `createWatcher({ actions })` in `cli.mjs`: freeing the GPU (inf-10),
pausing or migrating jobs (inf-11), and phone alerts (inf-12). Nothing here stops the model server yet.

## Files

| File | What it does |
|---|---|
| `launchers.mjs` | Reads each launcher's files and registry text. Pure, and tested on `fixtures/` |
| `detect.mjs` | What counts as a game, and the gaming and normal states. Pure |
| `os.mjs`, `probe.ps1` | The only code that touches the OS: the library scan, and one long-lived PowerShell that reports processes, the foreground window and GPU use |
| `publishers.mjs` | Home Assistant, the local switch, the console log, and a memory publisher for tests |
| `watcher.mjs` | The loop that ties them together |
