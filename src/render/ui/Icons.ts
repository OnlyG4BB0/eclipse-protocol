import Phaser from 'phaser';
import { addStaticCanvasTexture } from '../canvasTexture';

/**
 * Crisp vector icon set for ECLIPSE PROTOCOL.
 *
 * Icons are authored on a 24×24 grid as SVG path data and rasterised once with Canvas2D (Path2D) into
 * white textures at the device's real pixel density, then tinted at runtime. One texture per
 * (icon, pixel size) pair — no per-frame vector tessellation, no extra draw calls beyond a single Image.
 */
export type IconName =
  | 'kill'
  | 'report'
  | 'use'
  | 'vent'
  | 'sabotage'
  | 'map'
  | 'settings'
  | 'chat'
  | 'vote'
  | 'skip'
  | 'mic'
  | 'micOff'
  | 'task'
  | 'emergency'
  | 'ability'
  | 'door'
  | 'camera'
  | 'back'
  | 'play'
  | 'pause'
  | 'close'
  | 'check'
  | 'plus'
  | 'minus'
  | 'chevronLeft'
  | 'chevronRight'
  | 'copy'
  | 'link'
  | 'user'
  | 'bot'
  | 'crown'
  | 'wifi'
  | 'shuffle'
  | 'sound'
  | 'soundOff'
  | 'fullscreen'
  | 'download'
  | 'armory'
  | 'info'
  | 'skull'
  | 'star'
  | 'send'
  | 'eye'
  | 'lock'
  | 'clock'
  | 'exit'
  | 'shield'
  | 'wave'
  | 'alert'
  | 'dance'
  | 'scan'
  | 'users'
  | 'palette'
  | 'ring';

type Mode = 'stroke' | 'fill' | 'clear' | 'clearStroke';
type Op = { d: string; m?: Mode; w?: number };

/** Circle path helper (SVG arc pair). */
function c(cx: number, cy: number, r: number): string {
  return `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
}

/** Rounded rectangle path helper. */
function rr(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;
}

function gearPath(): string {
  const teeth = 8;
  const ro = 10.4;
  const ri = 7.6;
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a0 = (i / teeth) * Math.PI * 2;
    const half = (Math.PI / teeth) * 0.46;
    const step = Math.PI / teeth;
    const p = (ang: number, r: number): string =>
      `${(12 + Math.cos(ang) * r).toFixed(2)} ${(12 + Math.sin(ang) * r).toFixed(2)}`;
    pts.push(p(a0 - half - 0.1, ri), p(a0 - half, ro), p(a0 + half, ro), p(a0 + half + 0.1, ri));
    pts.push(p(a0 + step, ri - 0.2));
  }
  return `M${pts.join('L')}z`;
}

const HAND: Op[] = [
  { d: 'M6.6 12.2h11.6v4.6a5 5 0 0 1-5 5h-1.6a5 5 0 0 1-5-5z', m: 'fill' },
  { d: 'M8.3 13V8.2', w: 2.7 },
  { d: 'M11.2 12.6V4.6', w: 2.7 },
  { d: 'M14.1 12.6V5.2', w: 2.7 },
  { d: 'M17 13V7.6', w: 2.7 },
  { d: 'M7 16.2L4.4 13.2', w: 2.7 },
];

const MIC: Op[] = [
  { d: rr(9, 2.5, 6, 12, 3), m: 'fill' },
  { d: 'M5.5 11a6.5 6.5 0 0 0 13 0' },
  { d: 'M12 17.5V21' },
  { d: 'M8.5 21h7' },
];

const SPEAKER: Op = { d: 'M3 9.2h3.8L12 5v14l-5.2-4.2H3z', m: 'fill' };

const ICONS: Record<IconName, Op[]> = {
  kill: [
    { d: 'M6.4 3.2C9.2 8 9.6 14.2 5.8 20.8', w: 2.6 },
    { d: 'M12 2.4c2.5 5.6 2.5 12.6 0 19.2', w: 2.6 },
    { d: 'M17.6 3.2C14.8 8 14.4 14.2 18.2 20.8', w: 2.6 },
  ],
  report: [
    { d: 'M3 9.8v4.4a1 1 0 0 0 1 1h2.2l7.3 4.4V4.4L6.2 8.8H4a1 1 0 0 0-1 1z', m: 'fill' },
    { d: 'M16.6 9a4 4 0 0 1 0 6' },
    { d: 'M19.2 6.4a8 8 0 0 1 0 11.2' },
    { d: 'M6.8 15.4l1.4 5h2.6l-1-4.2' },
  ],
  use: HAND,
  vent: [
    { d: rr(3, 5.5, 18, 13, 2.2) },
    { d: 'M7.4 9v6' },
    { d: 'M10.5 9v6' },
    { d: 'M13.5 9v6' },
    { d: 'M16.6 9v6' },
  ],
  sabotage: [{ d: 'M13.6 2L4.4 13.6h6.2L9.4 22l10.2-12.2h-6.4z', m: 'fill' }],
  map: [
    { d: 'M3 6.4l6-2.9 6 2.9 6-2.9v14.2l-6 2.9-6-2.9-6 2.9z' },
    { d: 'M9 3.5v14.2' },
    { d: 'M15 6.4v14.2' },
  ],
  settings: [
    { d: gearPath(), m: 'fill' },
    { d: c(12, 12, 3.2), m: 'clear' },
  ],
  chat: [
    { d: 'M4.5 4.5h15a1.5 1.5 0 0 1 1.5 1.5v9.5a1.5 1.5 0 0 1-1.5 1.5h-7.6L7 21v-4H4.5A1.5 1.5 0 0 1 3 15.5V6a1.5 1.5 0 0 1 1.5-1.5z' },
    { d: c(8.2, 10.8, 1.2), m: 'fill' },
    { d: c(12, 10.8, 1.2), m: 'fill' },
    { d: c(15.8, 10.8, 1.2), m: 'fill' },
  ],
  vote: [
    { d: 'M7.5 12.5V3.5h9v9' },
    { d: 'M9.8 8.2l1.6 1.6 3-3.1' },
    { d: 'M3 12.5h18v7.2a1.3 1.3 0 0 1-1.3 1.3H4.3A1.3 1.3 0 0 1 3 19.7z', m: 'fill' },
    { d: 'M8 15.6h8', m: 'clearStroke', w: 2 },
  ],
  skip: [
    { d: 'M5 5.2v13.6a.8.8 0 0 0 1.2.7L16 13a1.2 1.2 0 0 0 0-2L6.2 4.5A.8.8 0 0 0 5 5.2z', m: 'fill' },
    { d: rr(17, 4.5, 2.8, 15, 1.2), m: 'fill' },
  ],
  mic: MIC,
  micOff: [
    ...MIC,
    { d: 'M3.8 3.8l16.4 16.4', m: 'clearStroke', w: 5 },
    { d: 'M3.8 3.8l16.4 16.4' },
  ],
  task: [
    { d: rr(5, 4.5, 14, 17, 2) },
    { d: rr(8.6, 2.5, 6.8, 4, 1.4), m: 'fill' },
    { d: 'M8.4 11.4l1.6 1.6 2.8-2.8' },
    { d: 'M14.4 11.8h2' },
    { d: 'M8.4 16.8h8' },
  ],
  emergency: [
    { d: 'M6 17.5v-5.3a6 6 0 0 1 12 0v5.3z', m: 'fill' },
    { d: rr(3.5, 18, 17, 3.2, 1), m: 'fill' },
    { d: 'M9.4 12.2a2.6 2.6 0 0 1 2.6-2.6', m: 'clearStroke', w: 1.7 },
    { d: 'M12 1.8v2.2' },
    { d: 'M4.3 4.7l1.6 1.6' },
    { d: 'M19.7 4.7l-1.6 1.6' },
  ],
  ability: [
    { d: 'M11 3l2 7.1 7 2-7 2-2 7-2-7-7-2 7-2z', m: 'fill' },
    { d: 'M19 2.2l.75 2.1 2.05.7-2.05.75L19 7.8l-.75-2.05L16.2 5l2.05-.7z', m: 'fill' },
  ],
  door: [
    { d: 'M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17' },
    { d: 'M3 21h18' },
    { d: c(14.6, 12.4, 1.3), m: 'fill' },
  ],
  camera: [
    { d: 'M3.4 8.2l12.8-3.6 2.2 6.6L5.6 14.8z', m: 'fill' },
    { d: c(15, 8.6, 1.3), m: 'clear' },
    { d: 'M18.6 7.8l2.4-.8v4.6l-1.6.5' },
    { d: 'M9.6 13.4l1 3.8H5.6' },
    { d: 'M4.2 14.8v6' },
  ],
  back: [{ d: 'M19.5 12H5' }, { d: 'M11 5l-7 7 7 7' }],
  play: [{ d: 'M7 4.7v14.6a1 1 0 0 0 1.5.86l12.1-7.3a1 1 0 0 0 0-1.72L8.5 3.84A1 1 0 0 0 7 4.7z', m: 'fill' }],
  pause: [
    { d: rr(5.5, 4, 4.6, 16, 1.3), m: 'fill' },
    { d: rr(13.9, 4, 4.6, 16, 1.3), m: 'fill' },
  ],
  close: [{ d: 'M6 6l12 12' }, { d: 'M18 6L6 18' }],
  check: [{ d: 'M4.5 12.6l5 5L19.6 7', w: 2.6 }],
  plus: [{ d: 'M12 5v14' }, { d: 'M5 12h14' }],
  minus: [{ d: 'M5 12h14' }],
  chevronLeft: [{ d: 'M15 5l-7 7 7 7', w: 2.6 }],
  chevronRight: [{ d: 'M9 5l7 7-7 7', w: 2.6 }],
  copy: [
    { d: rr(9, 8.5, 11.5, 12.5, 1.6) },
    { d: 'M15.5 5.5V4.6A1.6 1.6 0 0 0 13.9 3H5.1A1.6 1.6 0 0 0 3.5 4.6v8.8A1.6 1.6 0 0 0 5.1 15h.9' },
  ],
  link: [
    { d: 'M10 14a4.4 4.4 0 0 0 6.3 0l3-3A4.4 4.4 0 0 0 13 4.8l-1.3 1.3' },
    { d: 'M14 10a4.4 4.4 0 0 0-6.3 0l-3 3A4.4 4.4 0 0 0 11 19.2l1.3-1.3' },
  ],
  user: [{ d: c(12, 8, 4), m: 'fill' }, { d: 'M4 21a8 8 0 0 1 16 0z', m: 'fill' }],
  users: [
    { d: c(9, 8, 3.6), m: 'fill' },
    { d: 'M2.5 20.5a6.5 6.5 0 0 1 13 0z', m: 'fill' },
    { d: 'M15.5 4.6a3.6 3.6 0 0 1 0 6.8' },
    { d: 'M17.6 14.2a6.5 6.5 0 0 1 4 6.3' },
  ],
  bot: [
    { d: rr(4, 8.5, 16, 12, 2.5), m: 'fill' },
    { d: c(9, 14.2, 1.7), m: 'clear' },
    { d: c(15, 14.2, 1.7), m: 'clear' },
    { d: 'M12 8.5V5' },
    { d: c(12, 3.8, 1.5), m: 'fill' },
    { d: 'M2 13v3.5' },
    { d: 'M22 13v3.5' },
  ],
  crown: [{ d: 'M3 7.5l4.6 4.2L12 4.5l4.4 7.2L21 7.5 19 19H5z', m: 'fill' }, { d: 'M5 21h14', w: 2 }],
  wifi: [
    { d: 'M2.5 9a14 14 0 0 1 19 0' },
    { d: 'M5.8 12.6a9.4 9.4 0 0 1 12.4 0' },
    { d: 'M9.2 16.1a4.6 4.6 0 0 1 5.6 0' },
    { d: c(12, 19.6, 1.4), m: 'fill' },
  ],
  shuffle: [
    { d: 'M3 7h3.6c5.2 0 5.6 10 10.8 10H21' },
    { d: 'M18 14l3 3-3 3' },
    { d: 'M3 17h3.6c1.5 0 2.6-.8 3.5-2' },
    { d: 'M13.9 9c.9-1.2 2-2 3.5-2H21' },
    { d: 'M18 4l3 3-3 3' },
  ],
  sound: [SPEAKER, { d: 'M15.6 8.6a4.8 4.8 0 0 1 0 6.8' }, { d: 'M18.4 5.8a8.8 8.8 0 0 1 0 12.4' }],
  soundOff: [SPEAKER, { d: 'M16 9.5l5 5' }, { d: 'M21 9.5l-5 5' }],
  fullscreen: [{ d: 'M4 9V4h5' }, { d: 'M20 9V4h-5' }, { d: 'M4 15v5h5' }, { d: 'M20 15v5h-5' }],
  download: [{ d: 'M12 3.5v11.5' }, { d: 'M7 10.5l5 5 5-5' }, { d: 'M4.5 20h15' }],
  armory: [
    { d: 'M3.8 14.4a8.2 8.2 0 0 1 16.4 0v3.8a2.3 2.3 0 0 1-2.3 2.3H6.1a2.3 2.3 0 0 1-2.3-2.3z', m: 'fill' },
    { d: rr(6.6, 11.6, 10.8, 4.6, 2.1), m: 'clear' },
    { d: 'M14.6 12.6h1.4', w: 1.4 },
  ],
  palette: [
    { d: 'M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.6-2.1-.5-1.3.3-2.4 1.7-2.4H18a3 3 0 0 0 3-3C21 7 17 3 12 3z', m: 'fill' },
    { d: c(7.6, 11.4, 1.5), m: 'clear' },
    { d: c(10, 7.2, 1.5), m: 'clear' },
    { d: c(15, 7.4, 1.5), m: 'clear' },
  ],
  info: [{ d: c(12, 12, 9.5), m: 'fill' }, { d: 'M12 11v6', m: 'clearStroke', w: 2.4 }, { d: c(12, 7.6, 1.4), m: 'clear' }],
  skull: [
    { d: 'M12 2.8c-4.5 0-8.2 3.2-8.2 7.6 0 2.4 1.1 4.3 3 5.5V19a1 1 0 0 0 1 1h8.4a1 1 0 0 0 1-1v-3.1c1.9-1.2 3-3.1 3-5.5 0-4.4-3.7-7.6-8.2-7.6z', m: 'fill' },
    { d: c(8.9, 11, 2.1), m: 'clear' },
    { d: c(15.1, 11, 2.1), m: 'clear' },
    { d: 'M10.4 17v3.2', m: 'clearStroke', w: 1.4 },
    { d: 'M13.6 17v3.2', m: 'clearStroke', w: 1.4 },
  ],
  star: [{ d: 'M12 2.6l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3L12 17.1l-5.7 3 1.1-6.3-4.6-4.5 6.4-.9z', m: 'fill' }],
  send: [
    { d: 'M21.2 2.8L2.8 10.4l7.6 3.2 3.2 7.6z', m: 'fill' },
    { d: 'M10.4 13.6l10.8-10.8', m: 'clearStroke', w: 1.6 },
  ],
  eye: [{ d: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z' }, { d: c(12, 12, 3.2), m: 'fill' }],
  lock: [{ d: rr(4.5, 10.5, 15, 11, 2), m: 'fill' }, { d: 'M8 10.5V7.4a4 4 0 0 1 8 0v3.1' }, { d: 'M12 14.6v2.8', m: 'clearStroke', w: 2 }],
  clock: [{ d: c(12, 12, 9) }, { d: 'M12 7v5.2l3.4 2' }],
  exit: [{ d: 'M13.5 4H6.2A1.2 1.2 0 0 0 5 5.2v13.6A1.2 1.2 0 0 0 6.2 20h7.3' }, { d: 'M10 12h11' }, { d: 'M17 8l4 4-4 4' }],
  shield: [{ d: 'M12 2.4l8 3.1v6.1c0 5-3.4 8.8-8 10-4.6-1.2-8-5-8-10V5.5z', m: 'fill' }],
  wave: [...HAND, { d: 'M18.8 2.6a4.6 4.6 0 0 1 2.8 3.6' }, { d: 'M2.6 7.2a5 5 0 0 1 2.6-3.2' }],
  alert: [
    { d: 'M10.3 3.6a2 2 0 0 1 3.4 0l8.1 14.1A2 2 0 0 1 20.1 21H3.9a2 2 0 0 1-1.7-3.3z', m: 'fill' },
    { d: 'M12 9v5.2', m: 'clearStroke', w: 2.4 },
    { d: c(12, 17.4, 1.35), m: 'clear' },
  ],
  dance: [
    { d: c(7.4, 18, 3), m: 'fill' },
    { d: c(17.4, 15.6, 3), m: 'fill' },
    { d: 'M10.4 18V5.4l10-2.4v12.6' },
    { d: 'M10.4 9l10-2.4' },
  ],
  ring: [{ d: c(12, 12, 7.6), w: 2.4 }],
  scan: [
    { d: c(12, 12, 9) },
    { d: c(12, 12, 4.8) },
    { d: 'M12 12l6.4-6.4' },
    { d: c(16.2, 10.2, 1.5), m: 'fill' },
  ],
};

/** Pixel-density multiplier so icons are rasterised at the real on-screen resolution (1×–2×). */
export function iconResolution(scene: Phaser.Scene): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  const displayScale = scene.scale.displayScale?.x || 1; // game px per CSS px
  const factor = dpr / Math.max(0.0001, displayScale);
  return Math.max(1, Math.min(2, Math.ceil(factor * 2) / 2));
}

/** Ensures the icon texture exists at the given logical size and returns its key. */
export function ensureIcon(scene: Phaser.Scene, name: IconName, size: number): string {
  const res = iconResolution(scene);
  const px = Math.max(8, Math.round(size * res));
  const key = `ui_ic_${name}_${px}`;
  if (scene.textures.exists(key)) return key;

  const canvas = document.createElement('canvas');
  // 1px padding on each side so anti-aliased strokes never clip
  const pad = Math.max(1, Math.round(px * 0.04));
  canvas.width = px + pad * 2;
  canvas.height = px + pad * 2;
  const ctx = canvas.getContext('2d');
  if (!ctx) return key;
  ctx.translate(pad, pad);
  ctx.scale(px / 24, px / 24);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#ffffff';

  for (const op of ICONS[name]) {
    const path = new Path2D(op.d);
    const mode = op.m ?? 'stroke';
    ctx.globalCompositeOperation = mode === 'clear' || mode === 'clearStroke' ? 'destination-out' : 'source-over';
    if (mode === 'fill' || mode === 'clear') {
      ctx.fill(path);
    } else {
      ctx.lineWidth = op.w ?? 2.1;
      ctx.stroke(path);
    }
  }
  ctx.globalCompositeOperation = 'source-over';

  const tex = addStaticCanvasTexture(scene, key, canvas);
  tex?.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return key;
}

/** Adds a tinted vector icon image centred at (x, y) with the given logical size. */
export function addIcon(
  scene: Phaser.Scene,
  x: number,
  y: number,
  name: IconName,
  size: number,
  tint = 0xffffff,
): Phaser.GameObjects.Image {
  const key = ensureIcon(scene, name, size);
  const img = scene.add.image(x, y, key);
  const src = scene.textures.get(key).getSourceImage() as HTMLCanvasElement;
  const pad = (src.width - Math.round(size * iconResolution(scene))) / 2;
  const scale = size / Math.max(1, src.width - pad * 2);
  img.setScale(scale);
  img.setTint(tint);
  return img;
}

/** Swaps an existing icon image to another glyph keeping its logical size. */
export function setIcon(img: Phaser.GameObjects.Image, name: IconName, size: number): void {
  const key = ensureIcon(img.scene, name, size);
  if (img.texture.key === key) return;
  img.setTexture(key);
  const src = img.scene.textures.get(key).getSourceImage() as HTMLCanvasElement;
  const pad = (src.width - Math.round(size * iconResolution(img.scene))) / 2;
  img.setScale(size / Math.max(1, src.width - pad * 2));
}

export const ALL_ICONS: readonly IconName[] = Object.keys(ICONS) as IconName[];
