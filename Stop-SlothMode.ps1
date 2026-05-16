# Stop-SlothMode.ps1 — kill the three Sloth Mode background processes.
# Matches by command line so it only touches the ones we started, not random
# node/pwsh/cloudflared processes that happen to be running.

$ErrorActionPreference = 'Continue'

Write-Host ''
Write-Host '=== Sloth Mode 停止 ===' -ForegroundColor Cyan

$killed = 0

Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match 'server\.mjs' } |
    ForEach-Object {
        Write-Host ('  kill node {0} (server.mjs)' -f $_.ProcessId) -ForegroundColor Yellow
        try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $killed++ } catch {}
    }

Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match 'localhost:7878' } |
    ForEach-Object {
        Write-Host ('  kill cloudflared {0}' -f $_.ProcessId) -ForegroundColor Yellow
        try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $killed++ } catch {}
    }

foreach ($name in @('pwsh.exe','powershell.exe')) {
    Get-CimInstance Win32_Process -Filter "Name='$name'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match 'watch-tunnel-url' } |
        ForEach-Object {
            Write-Host ('  kill {0} {1} (watcher)' -f $name, $_.ProcessId) -ForegroundColor Yellow
            try { Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop; $killed++ } catch {}
        }
}

if ($killed -eq 0) {
    Write-Host '没找到在跑的 Sloth Mode 进程。' -ForegroundColor Gray
} else {
    Write-Host ('已停 {0} 个进程。' -f $killed) -ForegroundColor Green
}
Write-Host ''
if (-not [Console]::IsInputRedirected) {
    try { Read-Host '按回车关闭' | Out-Null } catch {}
}
