# v0.6.0 — 异常推送（一句话：session 卡住 / auto-wake 救不回，主动推到锁屏）

日期：2026-05-20  
分支：main（待推 v0.6.0）  
提交：（待生成）

## 为什么是「异常推送」而不是「Stop hook 任务完成」

原计划 v0.6.0 = 接 Claude Code 的 Stop hook 做「任务完成通知」。两条用户反馈把方向掰正了：

1. memory `push-serves-long-tasks`：推送服务「长任务跑完、人不在屏幕前」，不是高频短交互。
2. memory `user-workflow-quality-controller`：用户当前 = 3 session 并行主动巡视 + 实时纠错。
   让她敢离开屏幕的前提 = **AI 跑歪了能自报**，不是「跑完通知一下」。

→ 触发源价值排序：**异常/卡住 > 完成 > 权限对话框**。所以 v0.6.0 先做异常，完成推送降级到 v0.6.1。

## 为什么不需要 hook（避开 settings.json 授权卡点）

实测发现 `~/.claude/settings.json` 里**根本没注册任何 hook**，`hooks/liedown-status.mjs`
从没被触发过、`H:\.liedown\sessions\` 是空的。但这不影响 v0.6.0：

**异常信号服务器心跳早就在算了，全是纯服务器端 PTY/transcript 分析，不靠 hook：**
- `sessSummary()` 已经返回 `summ.status === 'stuck'` + `summ.stuckMinutes`（transcript 静默 > 8min）
- 心跳里 `planAutoWake()` 已经返回 `plan.escalated`（auto-wake 重试到上限没救回）

我只要在这两个**已有的触发点**挂上 v0.5.0 的 `sendNotification`。零 hook、零 settings.json 改动。
这正是 memory `feasibility-lenses`：低确定性方案（改 user-global settings）直接绕开，
选确定性最高的（复用已有信号）。

## 实现

| 文件 | 改动 |
| --- | --- |
| `src/notify.mjs`（新） | 纯函数 `planAnomalyPush(prev, {status, escalated})` → `{push, kind, next}`。无副作用，可单测（仿 `planAutoWake` 的模式） |
| `test-notify.mjs`（新） | 6 组 12 断言，把 session 生命周期串过状态机：健康不推 / 首次 stuck 推一次 / 升级推一次 / 冷启动直接 escalated / 恢复后 relapse 再推 / 不降级 |
| `server.mjs` | import `planAnomalyPush`；新增 `maybePushAnomaly(s, summ)` + `_anomalyPush` Map；心跳里 `summ.autoWake` 填好后调用 |

### 状态机（per-session，节流核心）

每个 stuck 周期最多推两次：

```
null ──stuck──▶ 'stuck'(推「卡住了」) ──escalated──▶ 'escalated'(推「auto-wake 救不回」)
  ▲                                                          │
  └──────────────── status 离开 stuck（恢复）────────────────┘
```

- 恢复（status 非 stuck）→ 清回 null → 之后再 stuck = 新周期，重新推
- escalated 是 stuck 的严格升级；plain-stuck beat 不会把 escalated 降级回去（Test 6 防御）
- 冷启动直接 escalated（第一次见到就过了重试上限）也推一次（Test 4）

### 推送文案（带 session 名，对应多 session 并行）

memory `user-workflow-quality-controller` 要求多源信号要能一眼区分是哪个程序在叫：

- stuck：`⚠ <目录名> — gone quiet` / "No movement for N min — it may have hung. Auto-wake is trying to revive it."
- escalated：`⚠ <目录名> — auto-wake gave up` / "Auto-retry hit its limit and the session is still stuck. It needs you to step in."
- `tag: 'anomaly-' + sessionId` —— 同一 session 的 stuck→escalated 更新同一张卡（不堆叠）；
  不同 session 各自独立 tag（不互相覆盖）

## 测试

- `test-notify.mjs` 12/12 过
- `test-push.mjs`（v0.5.0）9/9 仍过
- `test-autowake.mjs` ALL PASS
- `node --check server.mjs` 通过

## 已知 limit / 后续

- **文案是英文** —— 跟 v0.5.0 一致。服务器端发推送时不知道用户语言偏好，统一加 i18n 是后续。
- **「长任务正常完成」推送 = v0.6.1** —— 要新增「本轮任务起点→完成点」时长追踪，
  比异常推送复杂；按「宁愿漏推不要滥推」先不混进来。
- **stuck 判定 = transcript 静默 8min** —— 沿用 v0.2.4/v0.2.5 的阈值，没动。
- **仍未部署** —— v0.5.0 + v0.6.0 一起等用户方便时重启带上（运行中的是 v0.4.2）。

## 验收（部署后）

1. 手机先按 v0.5.0 流程开启锁屏推送（加主屏幕 → 开启）。
2. 让某个 session 故意卡死（比如发一个会 hang 的任务，或断网让 inference 卡住）。
3. 8 分钟后锁屏应收到 `⚠ <目录名> — gone quiet`。
4. auto-wake 重试到上限仍没救回 → 收到 `⚠ <目录名> — auto-wake gave up`。
5. 点通知跳回对应 session。
