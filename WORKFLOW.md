# Sloth Mode — WORKFLOW

> **Sloth Mode 是一个「躺着创造」的 AI 原生潮玩 IP：身体慵懒，AI agents 自动执行，
> 创作者只负责灵魂、意图、审计和判断。**

**Not lazy. Just automated.** 怎么用、坏了怎么修、谁该跑、谁不该跑。
状态截至 **2026-05-13**。这文件是 single source of truth for day-to-day operations。

**命名约定** (2026-05-13 正式启航)：

| 层 | 名字 | 用在哪 |
| --- | --- | --- |
| 公开品牌 | **Sloth Mode** | README、UI 标题、对外文案、商标、市场材料 |
| 项目目录代号 | `Lie-Down Work Mode/` | 本机文件夹路径，硬编码进 hooks/restart 脚本，不动 |
| Mascot | 树懒（matte vinyl + AI 眼镜 + 树懒爪 + 半眯眼 + 躺着） | 设计/插图/盲盒 |
| Slogan | "Not lazy. Just automated." / "Lazy body. Builder mind." / "躺着写程序，让 AI 把工作自动完成。" | 营销/海报 |
| Brand color | warm beige brown + neon green AI accents | UI 演进、周边 |

完整 brand prompts / negative prompts / 8 个 mode 在**私有 IP 仓** `H:\sloth-mode-ip-private\`（不进公共仓，见 `BRAND.md` carve-out）。

---

## 架构一图

```
   ┌─ 任意场景 (床/沙发/咖啡馆/车上/诊所) ─┐
   │                                       │
   │   📱 手机浏览器 (thin client)         │
   │      open URL.txt 里那一行             │
   │      看末尾流 · 看 artifact · 发指令  │
   │                                       │
   └───────────────┬───────────────────────┘
                   │ HTTPS, 经 cloudflared
                   ▼
   ┌─ 家里高性能 PC (workhorse, 24/7) ─────┐
   │                                       │
   │   cloudflared.exe ──┐                 │
   │   (PID 26204 quick  │ port 7878       │
   │    tunnel)          ▼                 │
   │   ┌─────────────────────────┐         │
   │   │  node server.mjs        │         │
   │   │  (PID 30008, 0.0.0.0)   │         │
   │   │   ├─ PTY → claude (N)   │         │
   │   │   ├─ tail jsonl         │         │
   │   │   └─ watch artifacts    │         │
   │   └─────────────────────────┘         │
   │                                       │
   │   watch-tunnel-url.ps1                │
   │   (PID 23196, 刷 URL.txt)             │
   │                                       │
   └───────────────────────────────────────┘
```

定位锚（已存 memory）：[[project_home_pc_as_server_phone_as_thin_client]] + [[project_lie_down_work_mode_mobility_use_case]]

---

## 手机端 · 日常使用

1. 打开浏览器 → 输入 `URL.txt` 第一行那个 `https://....trycloudflare.com/`
   - 加到主屏 / 书签 / Siri 快捷指令都行（重启 tunnel 后 URL 会变，看 URL.txt 更新）
2. 看 **session 列表**：每个 session 显示 status（idle / running / **waiting** / exited）
3. 点进 session → 看末尾几个回合（jsonl tail，不是终端刮屏）
4. 「**总结**」按钮 → 旁路 Haiku 调用拉 3 行总结（不污染那 session）
5. **输入框** → 文字 / 语音（用手机原生语音输入法）→ 写进对应 session 的 PTY stdin
6. **artifact** 自动冒出：
   - 文件型（截图、`.html`、`.md`）→ 走 `/file?path=...` 经隧道回源，外网可看
   - URL 型（`localhost:xxxx`）→ 自动替换成 `192.168.1.100:xxxx`，**外网手机点不开**（known limitation）

---

## PC 端 · 三个进程，长这样

| 进程 | 当前 PID | 作用 | 启动命令 |
| --- | --- | --- | --- |
| `server.mjs` | 30008 | Lie-Down HTTP + PTY 控制 | `node H:\Lie-Down Work Mode\server.mjs` |
| `cloudflared` quick tunnel | 26204 | 隧道，把 `localhost:7878` 顶到外网 | `H:\Apps\cloudflared\cloudflared.exe tunnel --url http://localhost:7878` |
| `watch-tunnel-url.ps1` | 23196 | tail tunnel.log.err，URL 一变就刷 `URL.txt` | 见下方"启动 watcher" |

**端口**：`0.0.0.0:7878`（LAN: `http://192.168.1.100:7878`；外网走 trycloudflare）

---

## 修：进程挂了 / 重启电脑后怎么起来

### 启动 server (Node)

```powershell
# 直接前台跑（短测）
& 'H:\Apps\node-v22.22.1-win-x64\node.exe' 'H:\Lie-Down Work Mode\server.mjs'

# 长期后台（detached, redirect logs — feedback_long_running_use_start_process）
& 'H:\Lie-Down Work Mode\restart-server.ps1'
```

### 启动 cloudflared quick tunnel

```powershell
Start-Process -FilePath 'H:\Apps\cloudflared\cloudflared.exe' `
  -ArgumentList 'tunnel --url http://localhost:7878' `
  -WindowStyle Hidden `
  -RedirectStandardOutput 'H:\Lie-Down Work Mode\tunnel.log' `
  -RedirectStandardError  'H:\Lie-Down Work Mode\tunnel.log.err'
```

### 启动 watcher（保证 URL.txt 一直是新的）

```powershell
Start-Process -FilePath pwsh `
  -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File "H:\Lie-Down Work Mode\watch-tunnel-url.ps1"' `
  -WindowStyle Hidden `
  -RedirectStandardOutput 'H:\Lie-Down Work Mode\watch-tunnel-url.out.log' `
  -RedirectStandardError  'H:\Lie-Down Work Mode\watch-tunnel-url.err.log'
```

### 一键全起来（暂时手动；以后做成 Task Scheduler 自启 — user 主动开口再做）

按上面顺序跑：server → cloudflared → watcher。

### 查活：

```powershell
Get-NetTCPConnection -State Listen -LocalPort 7878   # server 在不在
Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" | % CommandLine
Get-CimInstance Win32_Process -Filter "Name='pwsh.exe'" | ? CommandLine -match 'watch-tunnel-url'
```

---

## 文件清单（H:\Lie-Down Work Mode\）

| 文件 | 角色 |
| --- | --- |
| `server.mjs` | 主 server，HTTP + PTY + watch |
| `src/` | session / transcript / artifact / waiting 模块 |
| `public/index.html` | 手机端 UI（一份界面，床/外出/桌前通用） |
| `restart-server.ps1` | server 重启 detached 包装 |
| `watch-tunnel-url.ps1` | URL.txt 自动维护 watcher |
| `URL.txt` | 当前外网 URL + 创建时间（**给 user 看的**，由 watcher 维护） |
| `EXTERNAL_URL.md` | 外网入口详细说明 + 升级路径 |
| `tunnel.log` / `tunnel.log.err` | cloudflared 日志（INF/ERR 都进 stderr，cloudflared 默认行为） |
| `server.out.log` / `server.err.log` | server 日志 |
| `watch-tunnel-url.out.log` / `*.err.log` | watcher 日志 |
| `DESIGN.md` | 设计源头（office-hours 出来的） |
| `LICENSE` | AGPL-3.0-or-later 全文 |
| `README.md` | 介绍 + license badge |
| `docs/dev-log-YYYY-MM-DD.md` | 每天留痕 |

---

## 场景使用

### A. 床上/沙发（DESIGN 原始场景）
- 手机连家 Wi-Fi → 用 `http://192.168.1.100:7878` LAN 直连（不走隧道，更快）
- 或 trycloudflare URL 也行

### B. 临时外出（咖啡馆/车上/诊所/接孩子等位）
- 手机用流量 / 公共 Wi-Fi → trycloudflare URL
- artifact 里有 `192.168.1.100:xxxx` 的 LAN 链接点不开（known limitation）
- 想要稳定不变的 URL → 升级 named tunnel，按 `EXTERNAL_URL.md` 走（user 主动开口）

### C. 未来 stream / 直播（DESIGN 的 future-fit）
- 手机界面本身就是「躺着 + AI 干活」表演现场
- 不能卡 = 直播事故 → 给"稳定 + 自愈 + auth"这三条又一票

---

## 当前局限（物理事实，先记着）

1. **URL 不稳定**：cloudflared 进程一重启换 subdomain。当前靠 watcher 自动刷 URL.txt 缓解，但手机书签会失效
2. **无 auth**：32 字符随机 subdomain 当隐式 token，别把 URL 发群里就行
3. **LAN-only artifact**：URL 型 artifact `192.168.1.100:xxxx` 外网点不开
4. **进程不自启**：电脑重启后 server / cloudflared / watcher 都得手动起（Task Scheduler 自启 user 开口再做）
5. **只能控自家启动的 session**：外部手起的 `claude` 看得到 transcript 但 stdin 控不到（DESIGN 已接受）

---

## License (2026-05-13 落地)

- **AGPL-3.0-or-later**
- 自托管随便用 — 跑在自己 PC / 自己服务器，零限制
- 网络服务 fork 必须开源修改 — 防"有人 fork 跑 SaaS 卖不回馈"
- 商业闭源用法 → 开 issue 谈商业 license（dual-license 路径已留）
- 见 `LICENSE` 全文 + `README.md` 顶部 badge

---

## 升级路径（仅记录，等 user 主动开口）

按"承重墙"程度排序（[[project_home_pc_as_server_phone_as_thin_client]] 视角）：

1. **named tunnel + 自有域名** → URL 永久固定，手机书签不失效；要 `cloudflared tunnel login` 浏览器登录一次拿 cert.pem
2. **简单 token / basic auth** → DESIGN.md 第 30 行已预订；server.mjs 加 middleware，改完重启 server 会断 session（[[feedback_cherish_stability]]，挑你方便的时机）
3. **Task Scheduler 自启** → 电脑重启后三个进程自动起来
4. **artifact 跨网穿透** → URL 型 artifact 用 ngrok-style sub-tunnel / 或 reverse-proxy 通过同一个主隧道
5. **GitHub push + 域名 + 商标** → 让"原作者标签"开始计时（license 已就位，缺一个公开的时间戳锚）

AI 不主动去做这五条里任何一条 — user 开口才动。
