# Dev log — 2026-05-16 — "又卡死了":hung 但 TUI 还在画的 session 判不出 stuck

今早 `dev_log_2026-05-16_stuck_false_positive_fix.md` 修的是**误报**(横幅太敏感)。
这次是**反方向的同一个黑箱**:一个真的 hang 了的 session,系统判不出来,手机一直显示
`idle`,user 等了 25+ 分钟一条回复都没有。

## 背景

User 在手机端(本机 `http://127.0.0.1:7878/`)用一个 session 协商 GitHub 迭代更新,
25+ 分钟 claude 一条信息都不回。User 原话:「25 分钟没任何反应不是卡死是什么?」

## 调查(/investigate）

现场(全部实测,非推断):

- 基础设施健康:本地 server 7878 与公网 tunnel 都 HTTP 200。cloudflared 的
  `Failed to refresh DNS local resolver` 是非致命后台噪音(初始 QUIC 连接没断),
  且 user 走 127.0.0.1,与本案无关。
- `/api/sessions`(as Xinchen)返回一个 session `95fe777f`,cwd = 项目根,
  **`status: "idle"`**,pid `35808`。
- `Get-Process -Id 35808` → **claude.exe 活着**(13:16:17 启)。
  (第一次扫进程漏了它 —— claude-code CLI 是独立 `claude.exe`,不在 `node.exe` 过滤里。)
- session 转录 `~/.claude/projects/H--Lie-Down-Work-Mode/adc24105-...jsonl` 尾巴:
  `20:40:58Z` claude 发起 `PowerShell` 工具调用 → `20:41:01Z` `tool_result` 返回
  → **此后再无任何 assistant 产出**。转录从 13:41 起冻结 ~40min。

## 根因(检测层,两条 —— 本案被 RC-1 击中)

claude(pid 35808)拿到工具结果后,卡在**自己的推理回合**里,~40min 没产出下一条
消息。claude 进程为何 hang 属上游(claude-code / API 层),本仓不可控、不在范围内。
**本仓能修、也必须修的是:Lie-Down 没能检测并告知这个 hang。**

### RC-1 — `Math.min` 双信号 AND 门让 PTY 噪音否决转录真相(server.mjs:92)

```js
const quietFor = Math.min(Date.now() - s.lastOutputAt, Date.now() - tail.ts);
```

stuck 判定要求 PTY **和**转录**两条**通道都静默。转录通道正确显示静默 40min,但
**PTY 通道被 claude TUI 的待机重绘**(光标 / spinner / 计时器)**持续喂活** ——
`lastOutputAt` 永远新鲜 → `Math.min` 被 PTY 这条拉到 < 8min → **永远到不了 stuck**,
任何阈值都没用。`status()` 又因 PTY gap > 2.5s 报 `idle`。最终手机恒显 `idle`。

`sessions.mjs:2` 自己写明 "the raw TUI bytes are noise" —— 这个门却让 noise(PTY)
否决了 truth(转录 .jsonl,"structured source of truth")。今早只调阈值
(90s→8min)没碰这个门,所以黑箱原样还在。

PTY 通道当初的用途是防误报:长工具运行(npm install/ffmpeg)期间转录天然静默,
靠 PTY 还在动来证明"在干活"。问题是 **hung 的 claude 和工作中的 claude 都会喂 PTY
字节**(待机重绘也算),所以 PTY 字节的"存在"根本区分不了工作 vs hang。

### RC-2 — Notification hook 至今未注册(今早 dev log 根因 A,未做完)

`~/.claude/settings.json` 仍无 `hooks` 段,`H:\.liedown\sessions\` 仍空。
→ `readWaitState` 恒返回 null → `waiting` 状态架构上不可达。
本案不是权限弹窗型 hang,RC-2 不背本案的锅,但它仍让另一类 hang(claude 卡在权限
确认框)不可见。属今早遗留的独立待办,需 user 显式授权改 settings.json。

## 改动(外科级,2 文件)

关键洞察:**转录是 claude "欠不欠回合" 的真相源;PTY 的否决权只在工具真的在跑时
才合法**(那时工具输出确实走 PTY)。claude 欠的是自己的推理回合时(尾巴是 prompt
或已返回的 tool_result),PTY 只有待机重绘,不能当存活信号。

1. `src/transcript.mjs` — `transcriptTail()` 新增返回字段 `toolRunning`:
   `toolRunning = incomplete && last.type === 'assistant'`
   —— 尾巴是 assistant 的 tool_use(结果还没回)= 工具在跑;尾巴是 user 行
   (prompt / 已返回 tool_result)= claude 欠 assistant 回合。

2. `server.mjs` — `sessSummary()` 的 `quietFor` 按 `toolRunning` 分流:
   - `toolRunning` → `Math.min(PTY gap, 转录 gap)`(保留双信号,长工具运行不误报)。
   - 否则(claude 欠推理回合)→ **只看转录静默** `Date.now() - tail.ts`。
   `STUCK_MS` 维持 8min;顶部注释重写,说明双信号现在是条件性的。

为什么对 RC-1 安全、又不退回今早的误报:今早误报是 90s 阈值在正常 ~130s 推理上触发
(case "claude 欠回合")。现在 8min 阈值本身就罩得住正常推理(实测峰值 130s,3.7x 余量),
PTY 否决权对这个 case 既非必需、又有害(否决真 hang),去掉即可。长工具运行
(case "工具在跑")仍保留双信号,不误报。

## 验证

- `node --check server.mjs` / `src/transcript.mjs` 通过。
- 回归测试 `test-stuck-detection.mjs`(`node test-stuck-detection.mjs`,全 PASS):
  1. **用本案真实 hung 转录 `adc24105-...jsonl` 当样本**:`incomplete=true`、
     `toolRunning=false`;旧 `Math.min` 门 → 判不出 stuck(复现 bug),
     新门 → 判出 stuck。
  2. 工具真在跑(尾巴 assistant tool_use):PTY 活 → 不误报;PTY 也死 → stuck。
  3. 已完成回复(尾巴 assistant 带 text):永不 stuck。
- server 已重启(旧 pid 28224 停、新 pid 20180),`http://127.0.0.1:7878/` HTTP 200,
  `/api/sessions` 已清空。修复上线。

## 处置

- hung 的 claude(pid 35808)已杀。session `95fe777f` 内存态随 server 重启丢弃 ——
  它在手机 UI 里本来就救不回了。**对话记录完整保留在
  `~/.claude/projects/H--Lie-Down-Work-Mode/adc24105-57d7-4a79-b61b-b8842cdc1ffb.jsonl`**,
  可在 `H:\Lie-Down Work Mode` 里 `claude --resume` 选该 session 接回 GitHub 迭代讨论。

## 后续 backlog(未做,不主动扩张)

- RC-2:`~/.claude/settings.json` 注册 Notification hook —— 今早遗留,需 user 显式
  授权(改 agent 自身启动配置)。注册后权限弹窗型 hang 才能显示为 `waiting`。
- 上游:claude 拿到 tool_result 后 hang 在自己回合,根因在 claude-code/API 层,
  本仓无法定位;若高频复发,值得单独留意是否与超大 tool_result 输出相关。
- `Start-SlothMode.ps1` 幂等自注册 hook(防 settings.json 重置回归)—— 同今早 backlog。
