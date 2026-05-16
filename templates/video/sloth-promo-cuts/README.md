# `sloth-promo-cuts`

5-second 9:16 brand intro built from a single hero image. Six hard cuts (full → macro → full+title → macro → full+subtitle → final hold), drum-synced beat (kick + hihat + alternating bass), drawtext title/subtitle/caption.

## Quick use

```bash
node render.mjs \
  --hero in/mascot.png \
  --title "Lie-Down Work Mode" \
  --subtitle "躺床上 · 把活干完" \
  --caption "AI 路由 · 替代 50 个 app" \
  --output out/intro.mp4
```

## Slots

See `template.json` for the authoritative schema. Required: `--hero`, `--title`, `--subtitle`, `--output`. Optional: `--caption`.

## Requirements

- **ffmpeg** with `libx264`, `aac`, `lavfi` enabled. Resolved in this order:
  1. `$FFMPEG_PATH`
  2. `<project>/node_modules/ffmpeg-static/ffmpeg(.exe)`
  3. `<cwd>/scratch/node_modules/ffmpeg-static/ffmpeg(.exe)`
  4. system `PATH`
- **CJK-capable font** for `drawtext`. Resolved in this order:
  1. `$LIEDOWN_VIDEO_FONT_BOLD` + `$LIEDOWN_VIDEO_FONT_REGULAR`
  2. `<cwd>/scratch/font.ttc` + `<cwd>/scratch/font-reg.ttc`
  3. Windows: `C:/Windows/Fonts/msyhbd.ttc` + `msyh.ttc`
  4. macOS: `/System/Library/Fonts/PingFang.ttc`
  5. Linux: `/usr/share/fonts/.../NotoSansCJK-*.ttc`

## Honest limitations

- Single-image source — every cut is a zoomed region of the same picture. Reads as "animated still", not real cinematography.
- Audio is synthesized via `lavfi` (sine + noise) — sounds like demo BGM, never like a real track.
- Text uses `drawtext` snap-ins — no keyframe animation.

**Use it for**: project intros, MVP demos, README hero clips. **Don't use it for**: production marketing video.

## Source-image guidance

The macro crops are hard-coded to (320×160 around y=170) for the eye/glasses region and (320×200 around y=280) for the mouth/lower-face region, sized for a roughly 600×600 square hero with a face-forward focal point. A markedly different composition will land the macro shots on the wrong area.
