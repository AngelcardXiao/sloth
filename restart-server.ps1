# Detached server restarter for Lie-Down Work Mode.
# Why this exists: server.mjs runs as a long-lived Node process; the spawned `claude`
# sessions are ConPTY children of it, so a session can't restart its own parent inline
# (it would kill itself mid-command). This script is launched detached, waits long enough
# for the calling session's "I'm restarting the server" message to land in the transcript
# and render on the phone, then does the kill+respawn. The cloudflared tunnel points at
# localhost:7878, so it reconnects to the new process automatically.
$ErrorActionPreference = 'Stop'
$root = 'H:\Lie-Down Work Mode'
$node = 'H:\Apps\node-v22.22.1-win-x64\node.exe'
Start-Sleep -Seconds 10
# Kill any node process whose command line is `... server.mjs` (the stale one).
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'server\.mjs' } |
  ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop } catch {} }
Start-Sleep -Seconds 2
Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $root `
  -WindowStyle Hidden `
  -RedirectStandardOutput (Join-Path $root 'server.out.log') `
  -RedirectStandardError  (Join-Path $root 'server.err.log')
