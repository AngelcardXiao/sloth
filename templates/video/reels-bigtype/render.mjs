#!/usr/bin/env node
// reels-bigtype — 5s 9:16 big-type intro on solid bg.
// See template.json for slots and limitations.

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { platform } from 'node:os';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) { out[key] = true; }
    else { out[key] = next; i++; }
  }
  return out;
}

function findFfmpeg() {
  if (process.env.FFMPEG_PATH && existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  const here = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const projectRoot = resolve(here, '..', '..', '..');
  const candidates = [
    join(projectRoot, 'node_modules', 'ffmpeg-static', platform() === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
    join(process.cwd(), 'scratch', 'node_modules', 'ffmpeg-static', platform() === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return platform() === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
}

function findFonts() {
  const bold = process.env.LIEDOWN_VIDEO_FONT_BOLD;
  const reg = process.env.LIEDOWN_VIDEO_FONT_REGULAR;
  if (bold && reg && existsSync(bold) && existsSync(reg)) return { bold, regular: reg };
  const localBold = join(process.cwd(), 'scratch', 'font.ttc');
  const localReg = join(process.cwd(), 'scratch', 'font-reg.ttc');
  if (existsSync(localBold) && existsSync(localReg)) return { bold: localBold, regular: localReg };
  if (platform() === 'win32') {
    const yahei = 'C:/Windows/Fonts/msyh.ttc';
    const yaheiBold = 'C:/Windows/Fonts/msyhbd.ttc';
    if (existsSync(yahei)) return { bold: existsSync(yaheiBold) ? yaheiBold : yahei, regular: yahei };
  }
  if (platform() === 'darwin') {
    const pf = '/System/Library/Fonts/PingFang.ttc';
    if (existsSync(pf)) return { bold: pf, regular: pf };
  }
  for (const p of ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc']) {
    if (existsSync(p)) return { bold: p, regular: p };
  }
  return null;
}

function escDraw(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%')
    .replace(/,/g, '\\,');
}

// Pick a "dark text" color that contrasts with the bg. Naive: if bg is light, use #1a1410; if dark, use #fff4d6.
function darkTextFor(bgHex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(bgHex || '');
  if (!m) return '#1a1410';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 0xff, g = (n >> 8) & 0xff, b = n & 0xff;
  // Perceived brightness
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 128 ? '#1a1410' : '#fff4d6';
}

function buildFilter({ fontBold, fontReg, word1, word2, title, subtitle, caption, bgColor, accentColor }) {
  const W1 = escDraw(word1);
  const W2 = escDraw(word2);
  const T = escDraw(title);
  const S = escDraw(subtitle);
  const C = escDraw(caption || '');
  const FB = fontBold.replace(/\\/g, '/');
  const FR = fontReg.replace(/\\/g, '/');
  const dark = darkTextFor(bgColor);
  const accent = accentColor;

  // Heuristic font size for HUGE text: shorter strings get bigger
  const sizeFor = (s) => {
    const len = [...String(s)].length;
    if (len <= 2) return 380;
    if (len <= 3) return 320;
    if (len <= 4) return 260;
    return 220;
  };
  const sz1 = sizeFor(word1);
  const sz2 = sizeFor(word2);

  const captionLine = caption
    ? `,drawtext=fontfile=${FR}:text='${C}':fontcolor=${dark}@0.7:fontsize=42:x=(w-text_w)/2:y=1660`
    : '';

  return [
    // Inputs:
    //   0:v = hero image  (used in shots 4-5)
    //   1:v = solid color bg, 5s, generated via color=c source on the lavfi side passed as -i

    // Split hero for the few shots that use it
    `[0:v]split=2[heroA][heroC];`,
    `[heroA]scale=420:420[hero_sm];`,
    `[heroC]scale=720:720[hero_lg];`,

    // Split bg into 5 streams (one per shot)
    `[1:v]split=5[bg0][bg1][bg2][bg3][bg4];`,

    // Shot 0 (0.0-0.9s) — WORD1 huge, slight vertical bounce
    `[bg0]drawtext=fontfile=${FB}:text='${W1}':fontcolor=${dark}:fontsize=${sz1}:x=(w-text_w)/2:y='(h-text_h)/2-120+8*sin(2*PI*t*3)',trim=duration=0.9,setpts=PTS-STARTPTS,format=yuv420p[s0];`,

    // Shot 1 (0.9-1.8s) — WORD2 huge, accent color, rotated/offset feel
    `[bg1]drawtext=fontfile=${FB}:text='${W2}':fontcolor=${accent}:fontsize=${sz2}:x=(w-text_w)/2:y=(h-text_h)/2-80,trim=duration=0.9,setpts=PTS-STARTPTS,format=yuv420p[s1];`,

    // Shot 2 (1.8-2.7s) — both stacked smaller (recap)
    `[bg2]drawtext=fontfile=${FB}:text='${W1}':fontcolor=${dark}:fontsize=180:x=(w-text_w)/2:y=720,drawtext=fontfile=${FB}:text='${W2}':fontcolor=${accent}:fontsize=180:x=(w-text_w)/2:y=940,trim=duration=0.9,setpts=PTS-STARTPTS,format=yuv420p[s2];`,

    // Shot 3 (2.7-3.6s) — small hero appears + TITLE big
    `[bg3][hero_sm]overlay=(W-w)/2:280:shortest=1,drawtext=fontfile=${FB}:text='${T}':fontcolor=${dark}:fontsize=92:x=(w-text_w)/2:y=820,trim=duration=0.9,setpts=PTS-STARTPTS,format=yuv420p[s3];`,

    // Shot 4 (3.6-5.0s) — medium hero + title + subtitle, hold 1.4s with subtle scale-up
    `[bg4][hero_lg]overlay=(W-w)/2:'400-12*t':shortest=1,drawtext=fontfile=${FB}:text='${T}':fontcolor=${dark}:fontsize=88:x=(w-text_w)/2:y=240,drawtext=fontfile=${FB}:text='${S}':fontcolor=${accent}:fontsize=68:x=(w-text_w)/2:y=1500,drawtext=fontfile=${FR}:text='${escDraw('— sloth mode —')}':fontcolor=${dark}@0.5:fontsize=36:x=(w-text_w)/2:y=1600${captionLine},trim=duration=1.4,setpts=PTS-STARTPTS,format=yuv420p[s4];`,

    `[s0][s1][s2][s3][s4]concat=n=5:v=1:a=0,fade=t=in:st=0:d=0.12,fade=t=out:st=4.75:d=0.25[v];`,

    // Audio: bell pluck (sine 880 with fast decay) on each shot entry, plus soft pad
    // Shot entries at t = 0, 0.9, 1.8, 2.7, 3.6  →  use mod(t, 0.9) approx.
    // Use one bell input + envelope per beat
    `[2:a]volume='0.45*exp(-14*mod(t,0.9))':eval=frame[bell];`,
    `[3:a]volume='0.10':eval=frame,afade=t=in:st=0:d=0.4,afade=t=out:st=4.5:d=0.5[pad1];`,
    `[4:a]volume='0.08':eval=frame,afade=t=in:st=0.3:d=0.4,afade=t=out:st=4.5:d=0.5[pad2];`,
    `[5:a]volume='0.06':eval=frame,afade=t=in:st=0.6:d=0.4,afade=t=out:st=4.5:d=0.5[pad3];`,
    `[bell][pad1][pad2][pad3]amix=inputs=4:duration=longest:normalize=0,alimiter=limit=0.95[a]`,
  ].join('\n');
}

function runFfmpeg({ ffmpeg, hero, bgColor, filterScript, output }) {
  return new Promise((resolveP, reject) => {
    const args = [
      '-y',
      '-loop', '1', '-t', '5', '-framerate', '30', '-i', hero,
      '-f', 'lavfi', '-t', '5', '-i', `color=c=${bgColor}:s=1080x1920:r=30`,
      '-f', 'lavfi', '-t', '5', '-i', 'sine=f=880',
      '-f', 'lavfi', '-t', '5', '-i', 'sine=f=523.25',
      '-f', 'lavfi', '-t', '5', '-i', 'sine=f=659.25',
      '-f', 'lavfi', '-t', '5', '-i', 'sine=f=783.99',
      '-filter_complex', filterScript,
      '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30',
      '-c:a', 'aac', '-b:a', '160k',
      '-movflags', '+faststart',
      '-t', '5',
      output,
    ];
    const p = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    p.stderr.on('data', (d) => { stderr += d.toString(); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0) resolveP();
      else reject(new Error(`ffmpeg exited ${code}\n${stderr.split('\n').slice(-15).join('\n')}`));
    });
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const errs = [];
  if (!args.hero) errs.push('--hero <path> required');
  if (!args.word1) errs.push('--word1 "<text>" required');
  if (!args.word2) errs.push('--word2 "<text>" required');
  if (!args.title) errs.push('--title "<text>" required');
  if (!args.subtitle) errs.push('--subtitle "<text>" required');
  if (!args.output) errs.push('--output <path.mp4> required');
  if (errs.length) { console.error('reels-bigtype:\n  ' + errs.join('\n  ')); process.exit(2); }
  if (!existsSync(args.hero)) { console.error(`reels-bigtype: hero image not found: ${args.hero}`); process.exit(2); }

  const ffmpeg = findFfmpeg();
  const fonts = findFonts();
  if (!fonts) { console.error('reels-bigtype: no CJK-capable font found.'); process.exit(3); }

  mkdirSync(dirname(resolve(args.output)), { recursive: true });

  const filterScript = buildFilter({
    fontBold: fonts.bold,
    fontReg: fonts.regular,
    word1: args.word1,
    word2: args.word2,
    title: args.title,
    subtitle: args.subtitle,
    caption: args.caption || '',
    bgColor: args['bg-color'] || '#fff4d6',
    accentColor: args['accent-color'] || '#d35400',
  });

  await runFfmpeg({ ffmpeg, hero: args.hero, bgColor: args['bg-color'] || '#fff4d6', filterScript, output: args.output });
  console.log(args.output);
}

main().catch((e) => { console.error(e.message || String(e)); process.exit(1); });
