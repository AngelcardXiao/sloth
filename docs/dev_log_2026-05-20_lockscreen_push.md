# v0.5.0 — lock-screen Web Push (一句话：手机锁屏下也能收到「claude 等你审批」)

日期：2026-05-20  
分支：main（待推）  
提交：（待生成）

## 为什么做这个 — 北极星视角

memory `north-star-stay-in-bed` 写得很清楚：北极星 = 躺床上把活干完。剩下的痛点
是「啥时候该看」信号 + session 自主性。

v0.3.0 起手机能远程审批，但你必须先 **主动打开** 浏览器 / PWA 才知道有审批要审。
锁屏不知道、推送不来。即使浏览器开着，手机灭屏一会儿后 service worker 都没有，
不可能弹通知。

这一刀做的就是让锁屏知道。

## 实现 — 一句话总览

PWA + service worker + 自实现 Web Push（RFC 8030 + RFC 8291 aes128gcm + RFC 8292 VAPID）。
零外部依赖：项目 `dependencies` 还是那 3 个（xterm/serialize、xterm/headless、node-pty）。
`web-push` npm 包能省 ~150 行加密代码，但要拉 6+ transitive deps，跟项目「克制依赖」
的风格不合（memory `complexity-to-ai-simplicity-to-user`：AI 吸收复杂度）。

## 触发时机 — 这一刀

最小可用版本只接一个触发点：**权限对话框出现**。

- 服务器侧已经在 sessSummary 里 parse 出 perm（v0.3.0），fingerprint = question + options。
- 心跳 + 前端 polling 都会跑 sessSummary，但每个 session 只在 fingerprint 第一次变化
  时推一次。同一个 prompt 不会重复推；新的 prompt 来才推。prompt 消失时清零。
- 单设备最快延迟 = 前端 polling 间隔（2s），心跳兜底 = 20s。

下个版本（v0.6.0）会再接两个：Stop hook（任务完成）+ waiting 检测（AskUserQuestion）。

## 文件清单

| 文件 | 作用 |
| --- | --- |
| `src/push.mjs` | 零依赖 Web Push 实现：VAPID 密钥持久化、订阅 store、aes128gcm 加密、VAPID JWT 签名、send |
| `public/sw.js` | service worker：'push' 事件 → showNotification，'notificationclick' → focus/openWindow |
| `public/manifest.webmanifest` | server 动态生成（iOS Safari 必须有这个才允许 push） |
| `public/icon.svg` | PWA 图标（兼 apple-touch-icon） |
| `server.mjs` | 加三路由 + sw.js/icon/manifest 路由 + maybePushPermission 触发 |
| `public/index.html` | head 链接 manifest/icon、#pushbar 横幅（仅未订阅时显示）、注册 + 订阅 JS |
| `test-push.mjs` | 加密 round-trip 测试：自己加密 → 自己用 spec 反推 → cleartext 必须一致 |

## iOS 注意事项（坑）

iOS 16.4+ 才支持 Web Push，并且只在 **添加到主屏幕** 后从 PWA 启动才允许 subscribe。
直接 Safari 里点开启 = `pushManager.subscribe()` 抛错。
所以前端检测：iOS + 非 standalone → 弹 toast 告诉你先「分享 → 添加到主屏幕」，再从主屏图标进来。

Android / Mac Chrome 没这限制，直接点开启即可。

## 加密协议 — 自实现验证

RFC 8291 aes128gcm：
1. 服务器为每条消息生成一个 ephemeral P-256 keypair（as_public）
2. ECDH(as_private, ua_public) = shared_secret
3. HKDF(auth_secret, shared_secret, "WebPush: info\0" || ua_public || as_public) → IKM (32B)
4. salt = random 16 字节
5. CEK = HKDF(salt, IKM, "Content-Encoding: aes128gcm\0")[:16]
6. NONCE = HKDF(salt, IKM, "Content-Encoding: nonce\0")[:12]
7. plaintext = data || 0x02
8. ciphertext+tag = AES-128-GCM(CEK, NONCE).encrypt(plaintext)
9. body = salt(16) || rs(uint32 BE = 4096) || idlen(1)=65 || as_public(65) || ciphertext+tag

RFC 8292 VAPID：P-256 ECDSA over `{alg:'ES256', typ:'JWT'}.{aud, exp, sub}`。Node 的
`createSign('SHA256').sign({key, dsaEncoding:'ieee-p1363'})` 直接吐 raw r||s，省掉手动
DER → IEEE-P1363 转换（Node 13.2+）。

### `test-push.mjs` —— round-trip 验证

5 个用例 9 个断言全过：
- 短 ASCII round-trip
- 中文 UTF-8 round-trip
- 同一 payload 两次加密：salt + as_public 必须不同（确认每条消息独立 ephemeral）
- 单 record 极限 4079 字节 round-trip
- 超长 payload 必须抛错（不能静默截断）

意思：我们加密的字节 = 浏览器原生 push 解码器期望的字节。

## 已知 limit / 后续

- **iOS 必须先加主屏幕** —— 这是 Apple 的规则，绕不开；前端横幅会引导。
- **payload ≤ 4079 字节** —— 单 record 实现。常见通知文案远小于这个；超长会抛错。
- **触发面只覆盖权限对话框** —— v0.6.0 接 Stop hook + waiting 检测。
- **多设备订阅都会收到** —— 这是想要的；同一用户 N 台设备都推。
- **横幅 dismissed = 1 永久关闭** —— 想再开起来：清浏览器 localStorage 或在地址栏 console
  里 `localStorage.removeItem('liedown.push.dismissed')`。

## 怎么验收

1. 部署：双击 `redeploy.cmd`（或 npm start 重启）。
2. 手机 Safari 打开 `https://<tunnel>/`
3. 顶部蓝条横幅出现：「🔔 锁屏推送 — claude 要审批时直接推到锁屏。」
4. 点【开启】 → iPhone 上首先会弹「先添加到主屏幕」toast
5. 分享 → 添加到主屏幕 → 从主屏图标打开
6. 顶部横幅又出现，再点【开启】 → 弹通知权限对话框 → 允许
7. 横幅消失 + toast「锁屏推送已开启」
8. 灭屏，电脑上让任一 session 触发权限对话框（比如 `Bash(ssh ...)`）
9. 锁屏应收到推送，文案 = "Claude wants permission · <question>"
10. 点通知 → 跳回 PWA，看到 v0.3.0 的审批卡片
