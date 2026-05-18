# Dev log — 2026-05-17 — v0.3.0 远程逐动作审批

## 背景

老板想要的能力：躺在床上，对一个 Lie-Down 会话里 claude 发起的**每一个工具调用**逐个
点 allow / deny —— 包括 SSH 部署、写生产服务器、改 `.claude/settings.json` 这类高危动作。
老板的原话痛点：「每次都很失望就是不能使用」—— 远程驱动 CLE 总在某处撞墙。

接手一份交接文档。文档的根因诊断：session 落进 **auto 权限模式**，auto 模式用一个**分类器**
代替人工审批，高危动作被分类器处理掉、连请求都不转发给远程操作员。文档自己写明作者**没见过
控制器源码**，方案选型留给接手 session 勘察后定。

## 调查 / 发现（含一次自我纠错）

**勘察四问**（交接文档第 4 节）：
1. 怎么拉起 claude —— `src/sessions.mjs` `pty.spawn(CLAUDE_BIN, …)`，PTY 里跑交互式 TUI。
2. 远程通道 —— 纯 HTTP 轮询（非 WebSocket）。
3. stdout 怎么 relay —— **不 relay PTY 流**，显示来自读 transcript `.jsonl`。
4. runtime —— Node.js ESM，可加依赖。

**第一次判断（错的）**：勘察时只看到 `pty.spawn` 参数是空数组、没有 `--permission-mode`
flag，就下结论「这是裸交互式 TUI、没有 auto 分类器、交接文档前提错了」。**这个结论是错的，
我在端到端实测里被打脸。**

**真相**（`claude --help` + 实测 + 读 settings.json 三方坐实）：
- `claude --help`：`--permission-mode` 的合法值是 `acceptEdits / auto / bypassPermissions /
  default / dontAsk / plan` —— **`auto` 是真实存在的权限模式**；还有 `auto-mode` 子命令
  专门「inspect auto mode classifier configuration」。**auto 模式分类器是真的。**
- 实测：控制器拉起的会话，TUI 底部明明白白显示 `⏵⏵ auto mode on`。
- 根：用户全局 `~/.claude/settings.json` 里有 `"permissions": { "defaultMode": "auto" }`。
  所以哪怕 `pty.spawn` 不带 flag，claude 也会按这个设置进 auto 模式。

**交接文档的根因诊断基本是对的，我错了。** 教训：勘察看到「没传 flag」不等于「没有那个
行为」—— 行为可以来自 settings。该早点读 settings.json。

**完整根因 = 两层**：
1. 会话在 **auto 模式** —— 分类器静默决策，高危动作被挡下后只是「失败」，不弹任何东西、
   到不了任何人。
2. 就算在 default 模式弹了 TUI 权限对话框，那对话框**只活在 PTY 字节流里**、从不写进
   transcript —— 而控制器丢弃 PTY 流、只读 transcript，所以对话框也到不了手机。

## 选型

交接文档推荐方案 A（弃 PTY、改用 Agent SDK `query()` + `canUseTool`）。但项目整个地基
（auto-wake / stuck 检测 / 快照 / generic session / `claude --resume` 续接）全建在
PTY+transcript 模型上 —— 方案 A 等于推倒重写。老板拍板走**路 C**：headless 终端镜像 PTY，
把对话框 relay 到手机。

## 改动

- **`src/sessions.mjs` —— 强制 default 权限模式**：`pty.spawn` 加 `--permission-mode
  default` 参数（`CLAUDE_ARGS`，可经 `LIEDOWN_PERMISSION_MODE` 覆盖）。这一条是承重的：
  不加它，会话按用户 settings 进 auto 模式，根本没有对话框可解析。flag 只作用于 Lie-Down
  spawn 的会话，用户自己开终端的 claude 仍按其 settings（auto）—— 互不干扰。
- **`src/permission.mjs`（新）—— 解析权限对话框**：`parsePermissionScreen(lines)` 纯函数。
  锚在 "Do you want to…" 问句行 + ≥2 个带 `❯`/`>` 选中标记的编号选项。
  解析两种对话框形态：Bash 等用 `╭╮` 框；Write/Edit 用 `──`/`╌╌` 横线裹一段 diff（无框）。
  body 提取从问句往上爬，遇 `╭` / 真空行 / 用户输入行(`>`) / 工具标记行(`●`) 即停、并设
  14 行上限 —— 防止把整屏（欢迎框等）吞进 body（这是端到端实测抓到的 bug，已修+测）。
- **`src/sessions.mjs` —— headless 镜像**：每个 Session 挂 `@xterm/headless` 终端 +
  `SerializeAddon`，PTY 每个字节喂进去。`screenText()`（视口 40 行，排除 scrollback）/
  `screenSerialized()`（视口 ANSI 串）/ `permissionPrompt()` / `answerPermission(n)`
  （重读屏幕算当前选中位，方向键走到 n + 回车）。
- **`server.mjs`**：`sessSummary()` 命中对话框 → `status='waiting'` + `summ.permission`，
  早于 stuck 检测返回。新端点 `GET …/pty`（屏幕镜像）、`POST …/permission`（{option} →
  走菜单确认；无对话框/无此选项 → 409）。`/vendor/*` 静态路由。
- **`public/index.html`**：`d.permission` 命中 → `#wait` 槽渲染审批卡片（工具名 + 真实
  输入 + claude 原样给的选项按钮，点一下 POST `/permission`）。🖥 键打开全屏 xterm.js
  实时屏幕镜像，轮询 `/pty`，卡片解析不了的对话框靠它 + ▲▼⏎⎋ 兜底。
- 新依赖：`@xterm/headless` + `@xterm/addon-serialize`（服务器），`@xterm/xterm`
  vendored 进 `public/vendor/`（客户端）。`redeploy.cmd`：双击即「停旧服务器+起新代码」
  （服务器无法边服务边自重启，所以做成独立可双击脚本）。`package.json` 0.2.5 → 0.3.0。

## 验证

- `node test-permission.mjs` —— 8 组、**26 检查全过**（无对话框→null / 标准 Bash 框全字段 /
  `❯` 跟随选中 / 无标记→null / 散文→null / 单选项→null / **Write/Edit 横线式对话框：
  body 不吞欢迎屏、option 3 不吞页脚** / 受保护路径对话框）。
- `node test-autowake.mjs` / `test-stuck-detection.mjs` / `test-state-snapshot.mjs` /
  `test-waiting-detection.mjs` —— 回归全过。
- **端到端实测（关键）**：在 :7879 起改造后服务器，脚本驱动一个真实 claude 2.1.143 会话 ——
  - 清掉文件夹信任对话框。
  - 发「创建文件 liedown-e2e.txt」。`echo` 那种内置「安全命令」即使 default 模式也不弹（claude
    设计如此），所以改用文件写入。
  - claude 弹出 Write 权限对话框 → `sessSummary` 6 秒内解析出 `permission`。
  - 解析结果干净：`question` = "Do you want to create liedown-e2e.txt?"，
    `body` = ["Create file","liedown-e2e.txt","1 approved-via-card"]，3 个选项。
  - `POST /permission {option:1}` → 服务器走菜单确认 → claude 真的写了文件
    （`⎿ Wrote 1 line`）。**VERDICT: PASS。**
  - （第一次实测 body 把整屏欢迎框都吞了 + option 3 吞了页脚 —— 当场修 `permission.mjs`、
    补单测、再实测，第二遍 body 干净。）

## 验收对照（交接文档第 7 节）

1/2/3. 触发工具调用 → 执行前手机弹卡片显示 tool+input → 允许执行/拒绝不执行 —— 端到端实测 PASS。
4. 无 TTY、无 auto 分类器介入 —— ✅ `--permission-mode default` 让分类器退出。
5. 通道断开默认 deny —— ✅ 天然：没批准对话框就停着，什么都不执行，服务器不崩。
6. 受保护路径写入走操作员审批 —— ✅ 与任何对话框同一条路径，`test-permission.mjs` 第 8 组验。

## 后续

- **部署**：服务器无法边服务边自重启，且本会话本身就是运行中服务器（PID 9892）的 PTY 子进程
  —— 由本会话杀服务器会杀掉本会话自己。两条路：① 老板回到电脑前双击 `redeploy.cmd`；
  ② 本会话起一个 detached 后继进程接管（会终结本对话 + 当时所有 PTY 会话，各自 `claude
  --resume`）。
- **手机端验收**：部署后起一个会触发 `Bash(ssh …)` 的真实任务，确认卡片 + allow/deny。
- **已知边界**：解析器只认工具权限对话框（"Do you want to…"）。首次文件夹信任对话框、
  plan 菜单不进卡片 —— 靠 🖥 镜像兜底。内置「安全命令」（echo/ls 等）default 模式也不弹
  —— claude 自身设计，不是这里的缺口。
- **产品层启示**：「重启服务器」对躺床上的老板根本不是一步可做的操作。下一版该做一个
  UI 里的「重新部署」按钮（它本身要先随某版部署上去，鸡生蛋，但值得做）。
