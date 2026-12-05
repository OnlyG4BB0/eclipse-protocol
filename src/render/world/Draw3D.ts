import { TILE_SIZE } from '../../config';

/**
 * Shared helpers for the 2.5D "orthographic oblique" look.
 *
 * Projection: a point at ground position (x, y) and height z is drawn at screen (x, y - z).
 * Consequences used everywhere in the world renderer:
 *  - a box standing on footprint (x, y, w, d) with height h shows a TOP face at (x, y - h, w, d)
 *    and a FRONT (south-facing) face at (x, y + d - h, w, h);
 *  - the ground contact line of anything is its footprint's south edge (y + d), which is
 *    also the value used for depth sorting (actors use `100 + y * 0.1`).
 *
 * Lighting convention: one key light from the top-left (north-west), high above.
 * Top faces are lit, front faces are shaded and get darker toward the floor,
 * and every shadow is cast toward the south-east.
 */

export const T = TILE_SIZE;

/** Shadow offset per pixel of height (light from the top-left). */
export const SHADOW_DX = 0.4;
export const SHADOW_DY = 0.3;

/** Depth sorting identical to ActorView (`100 + y * 0.1`). */
export function depthForBase(baseY: number): number {
  return 100 + baseY * 0.1;
}

/**
 * World depth bands (all world objects share one camera, so these must stay consistent):
 *  -   1 .. 15   floor chunks, floor decals, non-solid props, vents, door floor glow
 *  -  ~84 .. 85  footstep dust (on the floor, under everything standing)
 *  - 100 .. ~283 y-sorted band: actors, corpses, solid props, wall-face occluders, doors
 *               (`depthForBase`, 112×76 maps reach 100 + 1824 * 0.1 = 282.4)
 *  - 292         world overlays that must read above every actor (markers, ambient particles)
 *  - 296 .. 297  light shafts + their dust
 *  - 320         additive room glows, 450+ fog of war / tracker / ability shockwaves
 */
export const WORLD_OVERLAY_DEPTH = 292;

export function rgbOf(c: number): [number, number, number] {
  return [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
}

export function css(c: number, a = 1): string {
  const [r, g, b] = rgbOf(c);
  return a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a.toFixed(3)})`;
}

/** f > 0 lightens toward white, f < 0 darkens toward black. */
export function shade(c: number, f: number): number {
  const [r, g, b] = rgbOf(c);
  const k = (v: number): number =>
    Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  return (k(r) << 16) | (k(g) << 8) | k(b);
}

export function mix(a: number, b: number, t: number): number {
  const [ar, ag, ab] = rgbOf(a);
  const [br, bg, bb] = rgbOf(b);
  const l = (p: number, q: number): number => Math.round(p + (q - p) * t);
  return (l(ar, br) << 16) | (l(ag, bg) << 8) | l(ab, bb);
}

/** Deterministic hash in [0, 1). */
export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w));
  canvas.height = Math.max(1, Math.ceil(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D non disponibile');
  return { canvas, ctx };
}

/** Rounded-rect path. `mask` bits: 1 = top-left, 2 = top-right, 4 = bottom-right, 8 = bottom-left. */
export function rr(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  mask = 15,
): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  const tl = mask & 1 ? k : 0;
  const tr = mask & 2 ? k : 0;
  const br = mask & 4 ? k : 0;
  const bl = mask & 8 ? k : 0;
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

export type BoxFaces = {
  x: number;
  w: number;
  /** Top face rectangle: (x, topY, w, d). */
  topY: number;
  d: number;
  /** Front face rectangle: (x, frontY, w, h). */
  frontY: number;
  h: number;
};

export type BoxOpts = {
  radius?: number;
  /** Extra brightness of the lit top face (0..1). */
  topLight?: number;
};

/**
 * Extruded box: lit top + shaded vertical front.
 * (x, y, w, d) is the ground footprint (already shifted up by any elevation), h the height.
 */
export function drawBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  d: number,
  h: number,
  top: number,
  front: number,
  o: BoxOpts = {},
): BoxFaces {
  const r = o.radius ?? 0;
  const topY = y - h;
  const frontY = y + d - h;

  if (h > 0) {
    ctx.save();
    rr(ctx, x, frontY, w, h, r, 12);
    ctx.clip();
    const g = ctx.createLinearGradient(0, frontY, 0, frontY + h);
    g.addColorStop(0, css(shade(front, 0.1)));
    g.addColorStop(0.45, css(front));
    g.addColorStop(1, css(shade(front, -0.45)));
    ctx.fillStyle = g;
    ctx.fillRect(x, frontY, w, h);
    ctx.fillStyle = 'rgba(0,0,0,0.32)';
    ctx.fillRect(x + w - 2, frontY, 2, h);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(x, frontY, 1, h);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x, frontY + h - 1, w, 1);
    ctx.restore();
  }

  ctx.save();
  rr(ctx, x, topY, w, d, r, 15);
  ctx.clip();
  const lift = o.topLight ?? 0.16;
  const tg = ctx.createLinearGradient(x, topY, x + w * 0.4, topY + d * 1.3);
  tg.addColorStop(0, css(shade(top, lift)));
  tg.addColorStop(1, css(shade(top, -0.08)));
  ctx.fillStyle = tg;
  ctx.fillRect(x, topY, w, d);
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  ctx.fillRect(x, topY, w, 1);
  ctx.fillRect(x, topY, 1, d);
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x + w - 1, topY, 1, d);
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(x, topY + d - 1, w, 1);
  ctx.restore();

  return { x, w, topY, d, frontY, h };
}

/** Path of the visible side band of a vertical cylinder (between z0 and z1). */
export function cylSidePath(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  z0: number,
  z1: number,
): void {
  const yb = cy - z0;
  const yt = cy - z1;
  ctx.beginPath();
  ctx.moveTo(cx - rx, yt);
  ctx.lineTo(cx - rx, yb);
  ctx.ellipse(cx, yb, rx, ry, 0, Math.PI, 0, true);
  ctx.lineTo(cx + rx, yt);
  ctx.ellipse(cx, yt, rx, ry, 0, 0, Math.PI, false);
  ctx.closePath();
}

/**
 * Vertical cylinder (oblique projection: the top disc keeps the footprint ellipse).
 * (cx, cy) is the ground centre of the footprint, z0..z1 the vertical extent.
 */
export function drawCylinder(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  z0: number,
  z1: number,
  side: number,
  top: number,
): void {
  const yb = cy - z0;
  const yt = cy - z1;
  if (z1 > z0) {
    cylSidePath(ctx, cx, cy, rx, ry, z0, z1);
    const g = ctx.createLinearGradient(cx - rx, 0, cx + rx, 0);
    g.addColorStop(0, css(shade(side, -0.12)));
    g.addColorStop(0.28, css(shade(side, 0.24)));
    g.addColorStop(0.6, css(side));
    g.addColorStop(1, css(shade(side, -0.55)));
    ctx.fillStyle = g;
    ctx.fill();
    // contact line
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, yb, rx, ry, 0, Math.PI * 0.05, Math.PI * 0.95, false);
    ctx.stroke();
  }
  const tg = ctx.createRadialGradient(cx - rx * 0.35, yt - ry * 0.35, 1, cx, yt, Math.max(rx, ry));
  tg.addColorStop(0, css(shade(top, 0.22)));
  tg.addColorStop(1, css(shade(top, -0.06)));
  ctx.fillStyle = tg;
  ctx.beginPath();
  ctx.ellipse(cx, yt, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.ellipse(cx, yt, rx - 0.5, ry - 0.5, 0, Math.PI * 0.9, Math.PI * 1.75, false);
  ctx.stroke();
}

/** Diagonal hazard stripes clipped to a rectangle. */
export function hazard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  a = 0.9,
  c1 = '#f59e0b',
  c2 = '#11131c',
  step = 5,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.globalAlpha *= a;
  ctx.fillStyle = c2;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = c1;
  for (let i = -h; i < w + h; i += step * 2) {
    ctx.beginPath();
    ctx.moveTo(x + i, y + h);
    ctx.lineTo(x + i + step, y + h);
    ctx.lineTo(x + i + step + h, y);
    ctx.lineTo(x + i + h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Runs `fn` with a coloured canvas glow (shadowBlur), then resets it. */
export function withGlow(ctx: CanvasRenderingContext2D, color: number, blur: number, fn: () => void): void {
  ctx.save();
  ctx.shadowColor = css(color, 0.9);
  ctx.shadowBlur = blur;
  fn();
  ctx.restore();
}

/** Soft additive light pool (radial gradient squashed to an ellipse). */
export function lightPool(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  color: number,
  alpha: number,
): void {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, css(color, alpha));
  g.addColorStop(0.45, css(color, alpha * 0.45));
  g.addColorStop(1, css(color, 0));
  ctx.fillStyle = g;
  ctx.fillRect(-rx, -rx, rx * 2, rx * 2);
  ctx.restore();
}
