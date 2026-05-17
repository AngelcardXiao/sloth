# Dev log — 2026-05-17 — v0.2.5 auto-wake (自愈)

## 背景

老板用 Lie-Down 跑了一个 yoga-cardpunch 会话改东西，又卡死了。原话：
> "昨天你迭代了很多次，依然卡死没有任何提示啊！"

v0.2.1→v0.2.4 一整天做的全是**检测**：检测到 stuck 就在快照文件里写一行、UI 画个红点。
但老板是躺着工作、手机扣在一边的 —— 红点画给空气看。检测 ≠ 自愈，更 ≠ 主动提示。
这就是"迭代很多次依然卡死没提示"的真相。老板明确选了「全自动唤醒」。

## 调查 / 发现

事故现场（会话 `5e895eba`，pid 28424，14:27 起）：

- Lie-Down 服务器本身健康（pid 9892，:7878 正常服务）。卡的是它里面那个 claude 会话。
- 翻转录（70 行）：最后一个真实事件是 `[14:29:41] Read 工具结果返回`。之后 30+ 分钟全静默。
- claude 拿到 tool_result 后**本该发起下一轮推理**，但请求发出去再没回来。
  CPU 21s / 33min ≈ 一直阻塞在 socket 等待 —— 不是忙循环，是干等。
- **不是权限弹窗**：权限等待会留一个没结果的 `tool_use`；这里 tool_result 是齐的、
  缺的是下一轮 assistant turn。

根因类别：**Claude Code 的流式推理请求挂死，客户端无超时/重试，永久干等。**
在终端前的人会按 Esc 重发；躺着工作没人在终端前 —— 所以服务器得替他按。

## 改动

新增 v0.2.5「auto-wake」：服务器心跳里，对 stuck 会话自动 Esc + 继续。

- `src/autowake.mjs`（新）—— `planAutoWake(state, ctx)` 纯函数，决策是否 nudge。
  - `AUTOWAKE_MAX = 3`：3 次 nudge 仍无进展 → `escalated`，不再 nudge，交回老板。
  - `AUTOWAKE_COOLDOWN_MS = 2min`：两次 nudge 最小间隔（兜底 nudge 没落地、stuck 持续为真
    时不会每 20s 猛敲）。
  - "nudge 生效"判据 = 此后出现一条 ts 晚于 nudge 的 **assistant turn**（真输出，不是回显的
    按键）。生效即把计数清零 —— 独立 hang 之间有进展就永远有新预算；从不应答 nudge 的会话
    才会爬到 MAX 升级。
- `src/sessions.mjs`：Session 加 `autoWakeCount` / `autoWakeAt` 两个字段，跨心跳携带。
- `server.mjs`：
  - `autoWake(s)`：`sendKey('escape')`，4s 后 `send('继续')`（留时间让 TUI 回到 prompt）。
  - 心跳里：算出最近一条 assistant turn 的 `progressTs` → 调 `planAutoWake` → 回写计数 →
    `plan.nudge` 就执行 `autoWake` → stuck 时把 `autoWake` 摘要塞进 `summ`。
- `src/state-snapshot.mjs`：`statusLine` 按 `summ.autoWake` 如实渲染，不黑箱：
  - 刚 stuck：`⚠️ STUCK … auto-wake will nudge it`
  - 恢复中：`⚠️ STUCK — auto-woke N× … Watching for a reply`
  - 升级：`🆘 STUCK — auto-wake gave up … claude --resume`
- `package.json` 0.2.4 → 0.2.5；`CHANGELOG.md` 加条目。

## 验证

- `node test-autowake.mjs` —— 9 组、26 检查全过（健康不 nudge / 首次 stuck nudge /
  冷却内不重复 / 冷却后再 nudge / MAX 后升级 / 有进展清零 / 清零后新 hang 拿新预算 /
  升级后又有进展会反升级 / 快照三态文案）。
- `node test-stuck-detection.mjs`、`node test-state-snapshot.mjs` —— 回归全过。
- `node --check` server.mjs / sessions.mjs / autowake.mjs / state-snapshot.mjs —— 全过。
- **尚未在运行中的服务器上实测**：部署 v0.2.5 要重启服务器（会杀掉 PTY 子会话），
  而老板当时有一个活会话 `415d9638` 正在用，没擅自重启。等老板到一个 break 再重启。

## 后续

- **部署**：到 break 时 `cd "H:\Lie-Down Work Mode"; npm start` 重启服务器（旧进程先停）。
  重启会杀掉当时所有 PTY 子会话，之后各自 `claude --resume`。
- **v0.2.6（建议）—— 锁屏推送**：auto-wake 解决了常见单次 hang（自愈，老板无感）。
  但 auto-wake **升级**（3 次无效）时，老板仍然只能靠主动看 UI 才知道 —— 这是
  "没有任何提示"剩下的另一半。真正的解法是 Web Push（service worker + VAPID，
  iOS PWA 需加到主屏）。backlog 里"锁屏推送"就是这件事。建议作为 v0.2.6。
- 部署后观察真实 hang 上 auto-wake 的命中率，再决定 MAX / cooldown 要不要调。
