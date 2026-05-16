#!/usr/bin/env node
// sloth-promo-cuts — 5s 9:16 brand intro from one hero image.
// See template.json for slot schema and limitations.
//
// Usage:
//   node render.mjs --hero <path> --title "<text>" --subtitle "<text>" \
//                   [--caption "<text>"] --output <path.mp4>
//
// Env overrides:
//   FFMPEG_PATH                   - path to ffmpeg binary
//   LIEDOWN_VIDEO_FONT_BOLD       - path to bold/title font
//   LIEDOWN_VIDEO_FONT_REGULAR    - path to regular/caption font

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
  // Common bundled locations to probe (relative to project root or template dir)
  const here = dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const projectRoot = resolve(here, '..', '..', '..');
  const candidates = [
    join(projectRoot, 'node_modules', 'ffmpeg-static', platform() === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
    // task workspaces sometimes have their own scratch install
    join(process.cwd(), 'scratch', 'node_modules', 'ffmpeg-static', platform() === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  return platform() === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
}

function findFonts() {
  const bold = process.env.LIEDOWN_VIDEO_FONT_BOLD;
  const reg = process.env.LIEDOWN_VIDEO_FONT_REGULAR;
  if (bold && reg && existsSync(bold) && existsSync(reg)) return { bold, regular: reg };
  // Workspace-local override (per-task font drops)
  const localBold = join(process.cwd(), 'scratch', 'font.ttc');
  const localReg = join(process.cwd(), 'scratch', 'font-reg.ttc');
  if (existsSync(localBold) && existsSync(localReg)) return { bold: localBold, regular: localReg };
  // Platform defaults — pick CJK-capable system fonts
  if (platform() === 'win32') {
    const yahei = 'C:/Windows/Fonts/msyh.ttc';
    const yaheiBold = 'C:/Windows/Fonts/msyhbd.ttc';
    if (existsSync(yahei)) return { bold: existsSync(yaheiBold) ? yaheiBold : yahei, regular: yahei };
  }
  if (platform() === 'darwin') {
    const pf = '/System/Library/Fonts/PingFang.ttc';
    if (existsSync(pf)) return { bold: pf, regular: pf };
  }
  // Linux fallback — try common Noto CJK locations
  for (const p of ['/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc']) {
    if (existsSync(p)) return { bold: p, regular: p };
  }
  return null;
}

// drawtext requires escaping of \, :, ', and special chars used by the parser.
function escDraw(s) {
  return String(s)
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%')
    .replace(/,/g, '\\,');
}

function buildFilter({ fontBold, fontReg, title, subtitle, caption }) {
  const T = escDraw(title);
  const S = escDraw(subtitle);
  const C = escDraw(caption || '');
  const FB = fontBold.replace(/\\/g, '/');
  const FR = fontReg.replace(/\\/g, '/');

  const captionLine = caption
    ? `,drawtext=fontfile=${FR}:text='${C}':fontcolor=#9ad7ff:fontsize=48:x=(w-text_w)/2:y=1410:shadowcolor=black@0.78:shadowx=2:shadowy=3`
    : '';

  return [
    `[0:v]split=6[a0][a1][a2][a3][a4][a5];`,

    `[a0]scale=1920:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='1+0.06*on/21':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,trim=duration=0.7,setpts=PTS-STARTPTS,format=yuv420p[s0];`,

    `[a1]split=2[a1raw][a1crop];`,
    `[a1raw]scale=1920:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:3,colorchannelmixer=rr=0.25:gg=0.25:bb=0.3[c1bg];`,
    `[a1crop]crop=320:160:140:170,scale=1100:550,zoompan=z='1+0.05*on/21':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x540:fps=30[c1fg];`,
    `[c1bg][c1fg]overlay=0:(H-h)/2:shortest=1,trim=duration=0.7,setpts=PTS-STARTPTS,format=yuv420p[s1];`,

    `[a2]scale=1920:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='1+0.04*on/21':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,drawtext=fontfile=${FB}:text='${T}':fontcolor=white:fontsize=92:x=(w-text_w)/2:y=1340:shadowcolor=black@0.78:shadowx=3:shadowy=4,trim=duration=0.7,setpts=PTS-STARTPTS,format=yuv420p[s2];`,

    `[a3]split=2[a3raw][a3crop];`,
    `[a3raw]scale=1920:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=40:3,colorchannelmixer=rr=0.25:gg=0.25:bb=0.3[c3bg];`,
    `[a3crop]crop=320:200:140:280,scale=1100:687,zoompan=z='1+0.05*on/21':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x675:fps=30[c3fg];`,
    `[c3bg][c3fg]overlay=0:(H-h)/2:shortest=1,trim=duration=0.7,setpts=PTS-STARTPTS,format=yuv420p[s3];`,

    `[a4]scale=1920:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='1+0.04*on/21':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,drawtext=fontfile=${FB}:text='${S}':fontcolor=#ffd86b:fontsize=84:x=(w-text_w)/2:y=1480:shadowcolor=black@0.78:shadowx=3:shadowy=4,trim=duration=0.7,setpts=PTS-STARTPTS,format=yuv420p[s4];`,

    `[a5]scale=1920:1920:force_original_aspect_ratio=increase,crop=1080:1920,zoompan=z='1+0.07*on/45':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,drawtext=fontfile=${FB}:text='${T}':fontcolor=white:fontsize=92:x=(w-text_w)/2:y=1280:shadowcolor=black@0.78:shadowx=3:shadowy=4${captionLine},trim=duration=1.5,setpts=PTS-STARTPTS,format=yuv420p[s5];`,

    `[s0][s1][s2][s3][s4][s5]concat=n=6:v=1:a=0,fade=t=in:st=0:d=0.15,fade=t=out:st=4.7:d=0.3[v];`,

    `[1:a]volume='0.75*exp(-11*mod(t,0.7))':eval=frame[k];`,
    `[2:a]volume='0.45*exp(-28*mod(t,0.7))':eval=frame[kc];`,
    `[3:a]highpass=f=5500,volume='0.32*exp(-50*mod(t-0.35,0.7))':eval=frame[h];`,
    `[4:a]volume='0.20*exp(-3*mod(t,1.4))':eval=frame[b1];`,
    `[5:a]volume='0.20*exp(-3*mod(t-0.7,1.4))':eval=frame[b2];`,
    `[k][kc][h][b1][b2]amix=inputs=5:duration=longest:normalize=0,alimiter=limit=0.95[a]`,
  ].join('\n');
}

function runFfmpeg({ ffmpeg, hero, filterScript, output }) {
  return new Promise((resolveP, reject) => {
    const args = [
      '-y',
      '-loop', '1', '-t', '5', '-framerate', '30', '-i', hero,
      '-f', 'lavfi', '-t', '5', '-i', 'sine=f=60',
      '-f', 'lavfi', '-t', '5', '-i', 'sine=f=200',
      '-f', 'lavfi', '-t', '5', '-i', 'anoisesrc=color=white:amplitude=0.5',
      '-f', 'lavfi', '-t', '5', '-i', 'sine=f=65.41',
      '-f', 'lavfi', '-t', '5', '-i', 'sine=f=98',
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
  if (!args.title) errs.push('--title "<text>" required');
  if (!args.subtitle) errs.push('--subtitle "<text>" required');
  if (!args.output) errs.push('--output <path.mp4> required');
  if (errs.length) { console.error('sloth-promo-cuts:\n  ' + errs.join('\n  ')); process.exit(2); }
  if (!existsSync(args.hero)) { console.error(`sloth-promo-cuts: hero image not found: ${args.hero}`); process.exit(2); }

  const ffmpeg = findFfmpeg();
  const fonts = findFonts();
  if (!fonts) { console.error('sloth-promo-cuts: no CJK-capable font found. Set LIEDOWN_VIDEO_FONT_BOLD + LIEDOWN_VIDEO_FONT_REGULAR.'); process.exit(3); }

  mkdirSync(dirname(resolve(args.output)), { recursive: true });

  const filterScript = buildFilter({
    fontBold: fonts.bold,
    fontReg: fonts.regular,
    title: args.title,
    subtitle: args.subtitle,
    caption: args.caption || '',
  });

  await runFfmpeg({ ffmpeg, hero: args.hero, filterScript, output: args.output });
  console.log(args.output);
}

main().catch((e) => { console.error(e.message || String(e)); process.exit(1); });
