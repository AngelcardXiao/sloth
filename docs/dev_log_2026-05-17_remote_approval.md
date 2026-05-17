# Dev log — 2026-05-17 — v0.3.0 远程逐动作审批

## 背景

老板想要的能力：躺在床上，对一个 Lie-Down 会话里 claude 发起的**每一个工具调用**逐个
点 allow / deny —— 包括 SSH 部署、写生产服务器、改 `.claude/settings.json` 这类高危动作。

接手时拿到一份交接文档。文档的根因诊断是：
> session 落进 auto 权限模式，auto 模式用一个分类器代替人工审批，高危动作被分类器直接拒，
> 远程操作员连请求都收不到。

文档自己也写明：作者**没见过控制器源码**，方案 A/B 选型留给接手 session 勘察后定。

## 调查 / 发现

按交接文档第 4 节做了代码勘察 —— **文档的根因诊断错了**：

1. **怎么拉起 claude**：`src/sessions.mjs` —— `pty.spawn(CLAUDE_BIN, [], …)`，在 PTY 里
   跑 `claude.exe` **交互式 TUI**。args 是**空数组**：没有 `-p`、没有 `--permission-mode`、
   没有任何 flag。就是手动开 `claude` 看到的那个 TUI。
2. 交互式 TUI 里**没有 auto 分类器**。高危工具调用会弹一个 **TUI 权限对话框**
   （`❯ 1. Yes / 2. Yes, don't ask again / 3. No`）。文档作者大概是把*harness 自带的
   分类器*跟*被 spawn 的 claude* 搞混了。
3. **真正的根因**：权限对话框确实在弹 —— 但它**只活在 PTY 字节流里**，从不写进 transcript
   `.jsonl`。而控制器（`sessions.mjs` 开头注释明说「raw TUI bytes are noise」）**故意丢弃
   PTY 流、改读 transcript 当显示层**。所以手机端从来看不见对话框：会话只显示成 idle，
   坐在那等一个没人能给的批准。

问题不是「缺审批层」，是「**审批 UI 早就在 PTY 里，只是没被 relay 到手机**」。

勘察其余三问：远程通道 = 纯 HTTP 轮询（非 WebSocket）；显示来自读 transcript；
runtime = Node.js ESM，可加依赖。

## 选型

交接文档推荐方案 A（弃 PTY、改用 Agent SDK `query()` + `canUseTool`）。但勘察后发现：
项目整个地基（auto-wake / stuck 检测 / 快照 / generic session / `claude --resume` 续接）
全建在 PTY+transcript 模型上 —— 方案 A 等于推倒重写。

老板拍板走**路 C**：既然 TUI 本来就在跑、对话框本来就在弹，只需把 PTY 屏幕 relay 到手机。
服务器侧用 headless 终端维护权威屏幕（而非零依赖原始字节环形缓冲）。

## 改动

- `src/permission.mjs`（新）—— `parsePermissionScreen(lines)` 纯函数：从 TUI 屏幕文本里
  解析权限对话框 → `{ question, body, options:[{n,label}], selected }` 或 null。
  锚在 "Do you want to…" 问句行 + ≥2 个带 `❯` 选中标记的编号选项，避免把散文 / 单选项
  误判成对话框。能拼接折行的选项 label。
- `src/sessions.mjs`：每个 Session 挂一个 `@xterm/headless` 终端 + `SerializeAddon`，
  PTY 的每个字节都喂进去 → 权威屏幕。新方法：
  - `screenText()` —— 当前 40 行视口（排除 scrollback：已答过的旧对话框不能被当成在弹的）。
  - `screenSerialized()` —— 视口序列化成 ANSI 串，手机 xterm.js 直接 write。
  - `permissionPrompt()` —— 跑 `parsePermissionScreen`。
  - `answerPermission(n)` —— 重读屏幕算出当前选中位，方向键走到选项 n，回车确认。
- `server.mjs`：
  - `sessSummary()`：`permissionPrompt()` 命中 → `status='waiting'` + `summ.permission`，
    且**早于 stuck 检测**返回（等审批的会话不能腐化成假 stuck）。
  - `GET …/pty` —— 返回 `{ rev, screen }`（屏幕镜像）。
  - `POST …/permission` —— `{ option }` → `answerPermission`；无对话框 / 无此选项 → 409。
  - `/vendor/*` 静态路由（xterm.js + css）。
- `public/index.html`：
  - 权限卡片 —— `d.permission` 命中时在 `#wait` 槽渲染：工具名 + 真实输入/命令 +
    claude 原样给出的选项按钮（大号、可点）。点一下 POST `/permission`。
  - 实时屏幕镜像 —— 🖥 键打开全屏 xterm.js 视图，轮询 `/pty`；卡片解析不了的对话框
    （首次文件夹信任、plan 菜单）靠它 + ▲▼⏎⎋ 兜底。
- 新依赖：`@xterm/headless` + `@xterm/addon-serialize`（服务器），`@xterm/xterm`
  vendored 进 `public/vendor/`（客户端）。`package.json` 0.2.5 → 0.3.0。

## 验收对照（交接文档第 7 节）

1. 操作员发起会触发 `Bash(ssh …)` 的任务 —— 正常路径。
2. 动作执行前，控制器把 `tool_name + input` 推到手机 —— ✅ 权限卡片渲染 `body`。
3. 点允许 → 执行；点拒绝 → 不执行、claude 收到 deny 继续 —— ✅ `answerPermission` 走菜单。
4. 全程无 TTY、无 auto 分类器 —— ✅ 本来就没有分类器（见上文根因纠正）。
5. 通道断开 —— ✅ 天然默认 deny：没批准对话框就停着，什么都不执行，服务器不卡死、不崩。
6. 受保护路径写入（`.claude/settings.json`）走操作员审批 —— ✅ 与任何权限对话框同一条路径，
   `test-permission.mjs` 第 8 组专门验。

## 验证

- `node test-permission.mjs` —— 8 组、24 检查全过（无对话框→null / 标准 Bash 对话框全字段 /
  `❯` 标记跟随选中 / 无标记→null / 散文里的 "do you want to"→null / 单选项→null /
  折行 label 拼回 / 受保护路径对话框）。
- `node test-autowake.mjs` / `test-stuck-detection.mjs` / `test-state-snapshot.mjs` /
  `test-waiting-detection.mjs` —— 回归全过。
- 冒烟（:7879 起一份改造后服务器）：服务器正常启动；`/vendor/xterm.js` 正常服务（488KB）；
  建 session → headless 镜像跑通，`/pty` 返回真实序列化屏幕（抓到了 claude 的文件夹信任
  对话框）；`/permission` 无对话框时返回 409。
- **尚未在真实「claude 发起工具调用→权限对话框」上端到端实测** —— 那要驱动 claude 真去用
  一个未授权工具，是手机端的人工验收步骤（交接文档第 7 节本就是集成测试）。解析器已对
  真实对话框形状做了单测。

## 后续

- **部署**：重启服务器让 v0.3.0 生效（会杀掉当时所有 PTY 子会话）。
- **手机端人工验收**：起一个会触发 `Bash(ssh …)` 的任务，确认卡片弹出、allow/deny 都对。
- **已知边界**：解析器只认工具权限对话框（"Do you want to…"）。首次文件夹信任对话框
  （`Is this a project you trust?`）、plan 菜单等其它菜单不进卡片 —— 靠 🖥 镜像兜底。
  若以后嫌信任对话框也该进卡片，再扩 `parsePermissionScreen` 的锚（注意别误吞
  `AskUserQuestion` 菜单）。
- 120 列的镜像在手机上偏宽要横向滚 —— 卡片是主路径、镜像是兜底，暂不优化；真要优化可把
  PTY 列数调窄。
