# watch-tunnel-url.ps1 — 常驻 watcher
# Tail tunnel.log.err, 看到新的 trycloudflare.com URL 就把 URL.txt 重写
# 这样 cloudflared 每次重启都不用人工去翻 log
#
# 启动 (detached, per feedback_long_running_use_start_process):
#   Start-Process -FilePath powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','H:\Lie-Down Work Mode\watch-tunnel-url.ps1' `
#     -WindowStyle Hidden `
#     -RedirectStandardOutput 'H:\Lie-Down Work Mode\watch-tunnel-url.out.log' `
#     -RedirectStandardError  'H:\Lie-Down Work Mode\watch-tunnel-url.err.log'

$ErrorActionPreference = 'Continue'
$root    = 'H:\Lie-Down Work Mode'
$logPath = Join-Path $root 'tunnel.log.err'
$outPath = Join-Path $root 'URL.txt'

$urlPattern = '(https?://[a-z0-9-]+\.trycloudflare\.com)'
$tsPattern  = '^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)\s+INF'

function Write-UrlTxt {
    param([string]$Url, [string]$IsoUtc)
    try {
        $utc   = [DateTime]::Parse($IsoUtc).ToUniversalTime()
        $local = $utc.ToLocalTime()
        $tz    = (Get-TimeZone).Id
        $now   = (Get-Date).ToString('yyyy-MM-dd HH:mm')

        $content = @"
$Url/

创建时间: $($local.ToString('yyyy-MM-dd HH:mm:ss')) ($tz)
       = $($utc.ToString('yyyy-MM-dd HH:mm:ss')) UTC
最近确认: $now (本地)

注: cloudflared quick tunnel — 进程重启后 URL 会变
    这文件由 watch-tunnel-url.ps1 自动维护, 隧道一重建就刷新
"@
        Set-Content -Path $outPath -Value $content -Encoding UTF8 -Force
        Write-Output "[$(Get-Date -Format 'HH:mm:ss')] URL.txt 更新 -> $Url (created $IsoUtc)"
    } catch {
        Write-Output "[$(Get-Date -Format 'HH:mm:ss')] write URL.txt failed: $($_.Exception.Message)"
    }
}

# 1) Bootstrap: 扫整个 log 找最后一条 "Your quick Tunnel has been created" 区块
#    cloudflared 把 INF 行也写 stderr; URL 单独一行, 时间戳在 "created!" 那行
function Read-LastTunnelEvent {
    if (-not (Test-Path $logPath)) { return $null }
    $lines = Get-Content -Path $logPath -ErrorAction SilentlyContinue
    $lastUrl = $null
    $lastTs  = $null
    for ($i = 0; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]
        if ($line -match $urlPattern) {
            $lastUrl = $matches[1]
            # 时间戳取自附近的 "created!" 那行 (通常上 1-2 行内)
            for ($j = [Math]::Max(0, $i - 3); $j -le $i; $j++) {
                if ($lines[$j] -match 'Your quick Tunnel has been created' -and $lines[$j] -match $tsPattern) {
                    $lastTs = $matches[1]
                }
            }
            # 兜底: 这一行自己的时间戳
            if (-not $lastTs -and $line -match '^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)') { $lastTs = $matches[1] }
        }
    }
    if ($lastUrl -and $lastTs) { return @{ Url = $lastUrl; Ts = $lastTs } }
    return $null
}

$boot = Read-LastTunnelEvent
$lastWrittenUrl = $null
if ($boot) {
    Write-UrlTxt -Url $boot.Url -IsoUtc $boot.Ts
    $lastWrittenUrl = $boot.Url
} else {
    Write-Output "[$(Get-Date -Format 'HH:mm:ss')] bootstrap: 还没在 log 里看到 trycloudflare URL, 等隧道起来"
}

# 2) Tail -f: 等新 URL 出现就刷
Write-Output "[$(Get-Date -Format 'HH:mm:ss')] tailing $logPath ..."
$pendingTs = $null
Get-Content -Path $logPath -Wait -Tail 0 -ErrorAction SilentlyContinue | ForEach-Object {
    $line = $_
    if ($line -match 'Your quick Tunnel has been created' -and $line -match $tsPattern) {
        $pendingTs = $matches[1]
    }
    if ($line -match $urlPattern) {
        $url = $matches[1]
        if ($url -ne $lastWrittenUrl) {
            $ts = if ($pendingTs) { $pendingTs } elseif ($line -match '^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z)') { $matches[1] } else { (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ') }
            Write-UrlTxt -Url $url -IsoUtc $ts
            $lastWrittenUrl = $url
            $pendingTs = $null
        }
    }
}
