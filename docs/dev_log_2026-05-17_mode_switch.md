# Dev log — 2026-05-17 — 审批模式开关（手动/半自动/全自动）· v0.4.0

## 起因

v0.3.0 把每个 session 钉死在 `default` 模式：claude 每次想用工具都弹一张审批卡。
「躺床上逐步审」的场景对，但「我信这个长任务、让它自己跑」的场景下，每个动作都问
就是噪音。老板要：控制台上一个 手动/半自动/全自动 三档开关，能**实时**切。

需求确认（AskUserQuestion）三个岔路口的选择：
- **三档含义** → 逐卡 / 改文件放行 / 全放手 = `default` / `acceptEdits` / `bypassPermissions`
- **生效方式** → 实时切运行中的 session（不是只对新建生效）
- **控制台形态** → 底部按键行加一个三档开关（不另做面板）

附带澄清：老板列的「排版刷新 / 关闭 / 图片 / 屏幕」四个其实 v0.3.0 已有（⟳✕📷🖥），
只是他手机连的运行中服务器还是 v0.2.4、看不到 🖥。本次只新增模式开关。

## 关键约束：`--permission-mode` 是 spawn-time flag

不能对一个活着的 claude 进程「改模式」。`claude --help` 确认：
`--permission-mode` 合法值 `acceptEdits/auto/bypassPermissions/default/dontAsk/plan`，
是启动参数。TUI 里 Shift+Tab 能现场循环模式，但：① 够不到 `bypassPermissions`
（不在循环里）；② 服务器无法可靠跟踪当前停在哪一档。盲发 Shift+Tab 是低确定性方案，弃。

**采用：切档 = 用 `claude --resume <session id>` 重启该 session**，带新的
`--permission-mode`。对话续上（transcript 复用、上下文不丢），只有实时屏幕会闪一下。

为了让 `--resume` 确定性可靠，每个 session 现在**自带 `--session-id`**（我们自己生成的
UUID `this.claudeSessionId`），首次 spawn 就用它 —— 切档时直接 `--resume` 这个 id，
不依赖「先把 transcript 文件找出来」。`--resume` 不带 `--fork-session` 会复用原 id，
所以 transcript 文件不变，discovery / hook / waiting 全部照旧。

## 改了什么

- **`src/sessions.mjs`**
  - 导出 `MODES = ['default','acceptEdits','bypassPermissions']`。
  - 构造函数拆出 `_spawn(extraArgs)`：首次 `['--session-id', id]`，切档 `['--resume', id]`，
    末尾永远接 `--permission-mode <this.mode>`。
  - **respawn 安全**：`onData`/`onExit` 闭包捕获本次 `term`，开头 `if (this.term !== term)
    return` —— 切档会把 `this.term` 换成新的，被取代的旧 PTY 的尾字节 / 预期内退出
    不能再污染会话状态（否则旧进程被 kill 触发的 onExit 会把刚起来的新会话标成 exited）。
  - `setMode(mode)`：校验 → 存旧 term/screen → 改 `this.mode` → `_spawn(['--resume',id])`
    → kill 旧 term + dispose 旧 screen。整段同步，和服务器心跳 setInterval 不会交错。
  - `summary()` 带上 `mode`。
- **`server.mjs`**：`SESSION_ROUTE` 加 `mode`；新 `POST /api/sessions/:id/mode { mode }`
  → `s.setMode()` → 200/409。
- **`public/index.html`**：底部 `⇧⇥ Mode`（盲循环键）换成 `data-act="mode"` 三态键。
  `renderMode()` 按当前 session 的 `mode` 显示 🔒手动/⚙️半自动/🚀全自动；点击 `cycleMode()`
  循环并 POST。`refresh()` 每轮回填模式。全自动档按键 tint 成琥珀色（`.mode-full` CSS，
  放在 theme 块之后并用 `[data-theme]` 提权，四个主题下都能压过）—— 一个「审批安全网
  当前是关的」的常驻信号。i18n 删 `key.mode`、加 `mode.*` / `tip.mode` / `toast.mode*`。

## 验证

`test-mode.mjs`（11 检查，**全过**）—— 对真实 claude 的活体端到端：
spawn → 跑一轮 → `setMode(acceptEdits)` → `--resume` 重启后仍 alive、新 PTY 有输出、
claude 还能答下一轮 → `setMode(bypassPermissions)` → 未知模式被拒、同档切换是 no-op。

## 已知边界 / 下一步

- 切档瞬间实时屏幕会闪（claude 重载对话）；卡片/transcript 不受影响。可接受，已和老板对齐。
- 新建 session 仍恒为 `default`（最安全、和 v0.3.0 一致）；开关只做活体切换。
- `plan` 模式没进三档（老板的映射里没有）。要的话是第四档或单独键。
- 全自动档下 v0.3.0 的审批卡天然不再触发 —— 这是预期，不是 bug。
