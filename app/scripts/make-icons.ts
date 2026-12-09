/**
 * 生成 PWA 图标到 public/icons/：深色底 + 暖橙亮线 + 放大镜。
 * 用法：npm run icons
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';

const OUT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/icons');

const BG_FROM = '#1B1420';
const BG_TO = '#120D16';
const ACCENT = '#E95420';

function draw(ctx: SKRSContext2D, size: number, maskable: boolean): void {
  // maskable 图标四周要留安全区，主体缩到 60%
  const inset = maskable ? size * 0.2 : size * 0.08;
  const box = size - inset * 2;

  if (!maskable) {
    const radius = size * 0.22;
    ctx.beginPath();
    ctx.moveTo(radius, 0);
    ctx.arcTo(size, 0, size, size, radius);
    ctx.arcTo(size, size, 0, size, radius);
    ctx.arcTo(0, size, 0, 0, radius);
    ctx.arcTo(0, 0, size, 0, radius);
    ctx.closePath();
    const bg = ctx.createLinearGradient(0, 0, size, size);
    bg.addColorStop(0, BG_FROM);
    bg.addColorStop(1, BG_TO);
    ctx.fillStyle = bg;
    ctx.fill();
  } else {
    const bg = ctx.createLinearGradient(0, 0, size, size);
    bg.addColorStop(0, BG_FROM);
    bg.addColorStop(1, BG_TO);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size, size);
  }

  const cx = inset + box * 0.44;
  const cy = inset + box * 0.44;
  const r = box * 0.26;

  ctx.lineCap = 'round';
  ctx.strokeStyle = ACCENT;
  ctx.shadowColor = 'rgba(233, 84, 32, 0.75)';
  ctx.shadowBlur = box * 0.09;
  ctx.lineWidth = box * 0.075;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx + r * 0.75, cy + r * 0.75);
  ctx.lineTo(cx + r * 1.55, cy + r * 1.55);
  ctx.stroke();

  // 词条亮线
  ctx.shadowBlur = box * 0.06;
  ctx.lineWidth = box * 0.035;
  ctx.beginPath();
  ctx.moveTo(inset + box * 0.08, inset + box * 0.9);
  ctx.lineTo(inset + box * 0.92, inset + box * 0.9);
  ctx.stroke();
}

const TARGETS: { file: string; size: number; maskable: boolean }[] = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'maskable-512.png', size: 512, maskable: true },
  { file: 'apple-touch-icon.png', size: 180, maskable: true },
];

mkdirSync(OUT_DIR, { recursive: true });
for (const target of TARGETS) {
  const canvas = createCanvas(target.size, target.size);
  const ctx = canvas.getContext('2d');
  draw(ctx, target.size, target.maskable);
  writeFileSync(path.join(OUT_DIR, target.file), canvas.toBuffer('image/png'));
  console.log(`已生成 ${target.file}（${target.size}×${target.size}）`);
}
