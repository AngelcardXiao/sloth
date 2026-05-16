# Dev log — 2026-05-16 — "session 卡住了" 误报根因修复

## 背景
User 反馈手机端「总卡死」：claude 在正常干活时，前端频繁弹红色「⚠️ 这个 session 卡住了」横幅。
User 原话补充：「这种黑箱感觉的设计，是反人性的」—— 一个靠瞎猜、还甩出判决式结论的状态系统。

## 调查（/investigate）

判定链路：
- `server.mjs sessSummary()` — stuck 判定。
- `src/waiting.mjs readWaitState()` — 读 Notification hook 写的状态文件。
- `src/transcript.mjs transcriptTail()` — 判断 claude 是否 mid-cycle（`incomplete`）。
- `hooks/liedown-status.mjs` — Notification hook，本应写 `H:\.liedown\sessions\<id>.json`。

stuck 判定逻辑（server.mjs:84-92）：
`tail.incomplete` 且 `quietFor = min(自上次PTY字节, 自最后转录行) > STUCK_MS` → stuck。

## 根因

### 根因 A — Notification hook 从没注册
`~/.claude/settings.json` 无 `hooks` 段；`H:\.liedown\sessions\` 目录空（建于 5/12，0 文件）。
`Start-SlothMode.ps1` 也不做注册。DESIGN.md 写明「在等你」判定就该靠这个 hook（阶段 2）——
代码写好了，注册这一步从没做。后果：`readWaitState` 永远返回 `null`，`waiting` 状态架构上
不可达，server 只剩 PTY 心跳 + stuck 兜底两条线，全是猜。

### 根因 B — `STUCK_MS = 90s` 低于正常推理时长
双信号门唯一的防误报屏障：转录通道在任何一次长推理里天然 >90s（推理期间不写转录行），
所以实际只靠 PTY 字节流 `lastOutputAt`。而 PTY 流只喂 `lastOutputAt`、不参与显示（聊天界面
直接读转录文件），PTY 流断档对 user 完全不可见，唯一症状就是这个红色误报。

实测证据（user 真实转录 `~/.claude/projects/H--Lie-Down-Work-Mode/97ad6cc8...jsonl`，521KB）：
正常单次 `user→assistant` 推理里有 **129s** 和 **95s** 两个间隔。90s 阈值定在了正常推理之下。

## 改动

1. `server.mjs` — `STUCK_MS` 90s → `8 * 60 * 1000`（8min）。注释写进实测证据，说明为何远高于
   正常 turn。8min 双通道全静默才报 → 基本只在真 hang 时触发。
2. `public/index.html` — `stuck.title/body`（中英）从判决式改陈述式：
   - 旧：「这个 session 卡住了 / 完全没动静 N 分钟了 — 它该回你但没声音。」
   - 新：「这个 session 静默有点久了 / N 分钟没有新消息了，终端也一直没输出 —
     可能在闷头跑长任务，也可能真卡了。」
   去黑箱：陈述 user 能自己核对的事实（最后一条消息时间）+ 承认两种可能，不下判决。
3. `~/.claude/settings.json` — **待 user 授权**。需加 `hooks` 段，4 个事件
   （Notification / UserPromptSubmit / Stop / SubagentStop）指向
   `"H:\Lie-Down Work Mode\hooks\liedown-status.cmd"`。AI 编辑被 auto-mode 安全闸拦下
   （改 agent 自身启动配置需显式授权）。

## 验证

- hook 脚本：手动 pipe 假 Notification JSON 给 `liedown-status.cmd` →
  正确写出 `{"state":"waiting",...}`。脚本本身无误。
- `server.mjs` / `index.html` 改动为常量 + 字符串，语法不变。

## 生效方式

- `index.html`：server 每次 GET `/` 实时 `readFileSync`（`cache-control: no-store`），
  手机端刷新页面即生效，无需重启 server。
- `server.mjs`：需重启 server（双击桌面停止 → 启动，或重跑 `Start-SlothMode.ps1`）。
- `settings.json` hook：注册后，**新起的** claude session 才加载 hook；已在跑的不受影响。
  Lie-Down server 每个 session 都新 spawn `claude`，故注册后新 session 自动带上。

## 后续 backlog（未做，不主动扩张）

- `Start-SlothMode.ps1` 可加幂等的 hook 自注册步骤，防止 settings.json 重置 / 换机后回归。
- `H:\.liedown\sessions\` 状态文件只写不删，长期会堆积；可加超龄清理（`readWaitState`
  已有 30min staleness 忽略，只是不删盘）。
- PTY 字节流可靠性未单独诊断 —— 阈值抬高 + hook 注册后影响已大幅收敛；若仍偶发，
  再单独查 node-pty + ConPTY 下 claude TUI spinner 的字节投递。
