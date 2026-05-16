# `templates/video/` — Short-Video Template Library

**For AI executors (claude / future generic-session agents)** — you are reading this because the user asked you to make a short video. **Don't hand-roll an ffmpeg filter graph from zero.** Check this directory first.

## Contract

Every template is a directory under `templates/video/<name>/` containing:

| File | Purpose |
| --- | --- |
| `template.json` | Slot schema + metadata. Read this first to decide if the template fits. |
| `render.mjs` | Self-contained Node ESM script that takes CLI flags → renders an mp4 to `--output`. |
| `README.md` | Human-readable usage notes. |
| `preview.mp4` *(optional)* | Sample output so users can see what they're picking. |

## How to use a template (executor's checklist)

```
1. ls templates/video/                          → list available templates
2. cat templates/video/<name>/template.json     → check `best_for`, `limitations`, `slots`
3. Pick the template whose `best_for` matches the user's intent
4. Map user's `in/` files + INTENT text → template slots
5. node templates/video/<name>/render.mjs <flags> --output out/<name>.mp4
6. If no template fits well, prefer "honestly tell user what's missing" over hand-rolling a worse version
```

## What this library is **not** (yet)

The current templates are seeded from a single-image hero source + ffmpeg `lavfi` synthesized audio. They produce **demo-grade** output — fine for project intros, MVPs, internal demos. They are **not production-grade marketing video output**. To get there we need (tracked separately):

- **Multi-asset pipeline**: image-gen API to expand 1 hero → N poses; stock B-roll fetch
- **Real BGM library**: no-copyright track collection indexed by mood/tempo, not synthesized chords
- **Animated text**: ASS/SSA subtitle keyframes instead of `drawtext` snap-ins
- **Transition effects**: whoosh/glitch/zoom punch transitions between cuts

If a user explicitly wants production quality, **say so honestly** rather than shipping a demo-grade output and pretending.

## Adding a new template

1. Find a viral format on TikTok / Reels / Shorts trending board
2. Reverse-engineer the structure (cuts, beats, transitions, text positioning)
3. Build `render.mjs` that takes parameterized slots and emits the format
4. Write `template.json` with honest `best_for` + `limitations`
5. Generate a `preview.mp4` so the registry has a sample
6. Don't commit copyrighted fonts/music — read fonts from system paths, document required env vars

## Roadmap (5 seed templates)

- [x] `sloth-promo-cuts` — multi-cut hero-image promo with drum sync (current MVP)
- [ ] `douyin-beat-drop` — 抖音卡点跳切，高对比文字
- [ ] `reels-bigtype` — Insta Reels 大字报极简白底
- [ ] `shorts-hook-zoom` — YouTube Shorts 推镜钩子开场
- [ ] `minimal-logo-reveal` — 极简白底 logo 落版
