# Start-SlothMode.ps1 — one-click launcher for Lie-Down Work Mode (Sloth Mode).
# Brings up the three long-lived processes idempotently:
#   1. server.mjs            (Node, listens on 0.0.0.0:7878)
#   2. cloudflared           (quick tunnel -> http://localhost:7878)
#   3. watch-tunnel-url.ps1  (tails tunnel.log.err, refreshes URL.txt)
#
# Already running? Skip. Missing? Start detached + redirect logs
# (per feedback_long_running_use_start_process). Then waits up to 30s for
# URL.txt to land and prints LAN + external URL.

$ErrorActionPreference = 'Stop'

$root = 'H:\Lie-Down Work Mode'
$node = 'H:\Apps\node-v22.22.1-win-x64\node.exe'
$cf   = 'H:\Apps\cloudflared\cloudflared.exe'

function Test-ServerRunning {
    [bool](Get-NetTCPConnection -State Listen -LocalPort 7878 -ErrorAction SilentlyContinue)
}
function Test-CloudflaredRunning {
    [bool](Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match 'localhost:7878' })
}
function Test-WatcherRunning {
    [bool]((Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.CommandLine -match 'watch-tunnel-url' }) -or
           (Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
            Where-Object { $_.CommandLine -match 'watch-tunnel-url' }))
}

Write-Host ''
Write-Host '=== Sloth Mode 启动 ===' -ForegroundColor Cyan

# Sanity: required binaries exist
foreach ($p in @($node, $cf)) {
    if (-not (Test-Path -LiteralPath $p)) {
        Write-Host ('[error] 找不到: {0}' -f $p) -ForegroundColor Red
        Read-Host '按回车关闭'
        exit 1
    }
}

# 1) server.mjs
if (Test-ServerRunning) {
    Write-Host '[skip ] server.mjs 已在 :7878' -ForegroundColor Yellow
} else {
    Write-Host '[start] server.mjs ...' -ForegroundColor Green
    Start-Process -FilePath $node -ArgumentList 'server.mjs' -WorkingDirectory $root `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $root 'server.out.log') `
        -RedirectStandardError  (Join-Path $root 'server.err.log')
    Start-Sleep -Seconds 2
    if (-not (Test-ServerRunning)) {
        Write-Host '[warn ] server 启动后没看到 :7878 — 看 server.err.log' -ForegroundColor Yellow
    }
}

# 2) cloudflared quick tunnel
if (Test-CloudflaredRunning) {
    Write-Host '[skip ] cloudflared 已在跑' -ForegroundColor Yellow
} else {
    Write-Host '[start] cloudflared quick tunnel ...' -ForegroundColor Green
    Start-Process -FilePath $cf `
        -ArgumentList 'tunnel --url http://localhost:7878' `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $root 'tunnel.log') `
        -RedirectStandardError  (Join-Path $root 'tunnel.log.err')
    Start-Sleep -Seconds 3
}

# 3) watcher
if (Test-WatcherRunning) {
    Write-Host '[skip ] watch-tunnel-url 已在跑' -ForegroundColor Yellow
} else {
    Write-Host '[start] watch-tunnel-url ...' -ForegroundColor Green
    $shell = if (Get-Command pwsh -ErrorAction SilentlyContinue) {
        (Get-Command pwsh).Source
    } else {
        (Get-Command powershell).Source
    }
    # Single-string ArgumentList with quoted -File path — array form drops quotes
    # around the space-containing path and pwsh falls into help mode.
    $watcherArgs = '-NoProfile -ExecutionPolicy Bypass -File "{0}"' -f (Join-Path $root 'watch-tunnel-url.ps1')
    Start-Process -FilePath $shell -ArgumentList $watcherArgs `
        -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $root 'watch-tunnel-url.out.log') `
        -RedirectStandardError  (Join-Path $root 'watch-tunnel-url.err.log')
    Start-Sleep -Seconds 2
}

# 4) Wait for URL.txt to refresh (watcher writes it once cloudflared logs the URL)
Write-Host ''
Write-Host '等外网 URL 落盘 (最多 30s) ...' -ForegroundColor Cyan
$urlPath     = Join-Path $root 'URL.txt'
$externalUrl = $null
$deadline    = (Get-Date).AddSeconds(30)
while ((Get-Date) -lt $deadline) {
    if (Test-Path -LiteralPath $urlPath) {
        $mtime = (Get-Item -LiteralPath $urlPath).LastWriteTime
        # Accept URL.txt only if it was rewritten in the last 5 min
        # (older = leftover from a previous-day tunnel that already died)
        if ($mtime -gt (Get-Date).AddMinutes(-5)) {
            $first = Get-Content -LiteralPath $urlPath -TotalCount 1 -ErrorAction SilentlyContinue
            if ($first -match '^(https://[a-z0-9-]+\.trycloudflare\.com)/?\s*$') {
                $externalUrl = $matches[1]
                break
            }
        }
    }
    Start-Sleep -Seconds 2
}

# LAN IP — first non-loopback, non-APIPA IPv4
$lanIp = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object {
        $_.IPAddress -notlike '127.*' -and
        $_.IPAddress -notlike '169.254.*' -and
        $_.PrefixOrigin -ne 'WellKnown'
    } |
    Select-Object -First 1).IPAddress

Write-Host ''
Write-Host '========================================' -ForegroundColor Cyan
Write-Host '  Sloth Mode is up' -ForegroundColor Cyan
Write-Host '========================================' -ForegroundColor Cyan
if ($lanIp) {
    Write-Host ('  LAN  : http://{0}:7878' -f $lanIp) -ForegroundColor Green
} else {
    Write-Host '  LAN  : http://<this-pc-LAN-ip>:7878' -ForegroundColor Yellow
}
if ($externalUrl) {
    Write-Host ('  外网 : {0}' -f $externalUrl) -ForegroundColor Green
} else {
    Write-Host '  外网 : 还没落盘 — 过几秒看 URL.txt 或 tunnel.log.err' -ForegroundColor Yellow
}
Write-Host '========================================' -ForegroundColor Cyan
Write-Host ''
Write-Host '三个进程都在后台 hidden 跑，关掉这窗口不影响。' -ForegroundColor Gray
Write-Host '想停 → 双击桌面 "Sloth Mode 停止"。' -ForegroundColor Gray
Write-Host ''
if (-not [Console]::IsInputRedirected) {
    try { Read-Host '按回车关闭' | Out-Null } catch {}
}
