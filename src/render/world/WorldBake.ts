import type { FloorPattern, MapDef } from '../../content/maps/types';
import type { NavGrid } from '../../game/collision';
import { UITheme } from '../ui/Theme';
import { SHADOW_DX, SHADOW_DY, T, css, hash2, hazard, lightPool, makeCanvas, mix, rr, shade } from './Draw3D';
import type { LightSpot } from './LightShafts';
import { drawPropFloorDecal, drawPropShadow, propGlow, propSpec, type WorldTheme } from './Props3D';

/**
 * Static world bake: void backdrop, floors, decals, light pools, soft shadows,
 * double-height walls and wall-mounted windows, all in ONE canvas.
 *
 * Wall model: every non-floor tile touching floor (8-neighbourhood) is a wall block.
 * Its height depends on how much free space lies north of it, so that tall walls never
 * cover walkable floor (gameplay stays readable):
 *   - TALL (48 px, two tiles)  : the classic north wall / side walls
 *   - MID  (24 px)             : thin walls with floor two tiles north
 *   - LOW  (14 px)             : south walls (floor directly north). These are the only
 *                                blocks that overlap walkable floor, so they are re-drawn
 *                                above actors as depth-sorted crops of this same texture.
 */

export const WALL_TALL = 48;
export const WALL_MID = 24;
export const WALL_LOW = 14;
/** Extra canvas space above row 0 for wall caps that rise above the map. */
export const BAKE_TOP = 3 * T;

export type WallField = {
  cols: number;
  rows: number;
  floor: Uint8Array;
  rim: Uint8Array;
  height: Uint8Array;
};

export function computeWallField(nav: NavGrid): WallField {
  const { cols, rows, floor } = nav;
  const rim = new Uint8Array(cols * rows);
  const height = new Uint8Array(cols * rows);
  const isF = (c: number, r: number): boolean =>
    c >= 0 && r >= 0 && c < cols && r < rows && floor[r * cols + c] === 1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (isF(c, r)) continue;
      let touches = false;
      for (let dr = -1; dr <= 1 && !touches; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if ((dc !== 0 || dr !== 0) && isF(c + dc, r + dr)) {
            touches = true;
            break;
          }
        }
      }
      if (!touches) continue;
      const i = r * cols + c;
      rim[i] = 1;
      height[i] = isF(c, r - 1) ? WALL_LOW : isF(c, r - 2) ? WALL_MID : WALL_TALL;
    }
  }
  return { cols, rows, floor, rim, height };
}

function fieldAccess(f: WallField): {
  isF: (c: number, r: number) => boolean;
  isRim: (c: number, r: number) => boolean;
  hOf: (c: number, r: number) => number;
} {
  const inB = (c: number, r: number): boolean => c >= 0 && r >= 0 && c < f.cols && r < f.rows;
  return {
    isF: (c, r) => inB(c, r) && f.floor[r * f.cols + c] === 1,
    isRim: (c, r) => inB(c, r) && f.rim[r * f.cols + c] === 1,
    hOf: (c, r) => (inB(c, r) && f.rim[r * f.cols + c] === 1 ? f.height[r * f.cols + c]! : 0),
  };
}

export type OccluderSpan = { x: number; y: number; w: number; h: number; baseY: number };

/** Horizontal runs of LOW walls: they must be drawn over actors standing just north of them. */
export function computeLowWallOccluders(f: WallField): OccluderSpan[] {
  const { hOf } = fieldAccess(f);
  const out: OccluderSpan[] = [];
  for (let r = 0; r < f.rows; r++) {
    let c = 0;
    while (c < f.cols) {
      if (hOf(c, r) !== WALL_LOW) {
        c++;
        continue;
      }
      const c0 = c;
      while (c < f.cols && hOf(c, r) === WALL_LOW) c++;
      out.push({ x: c0 * T, y: r * T - WALL_LOW, w: (c - c0) * T, h: T + WALL_LOW, baseY: (r + 1) * T });
    }
  }
  return out;
}

/**
 * MID / TALL rim tiles whose raised cap (and face) an operative can overlap from the side: side-wall
 * columns and the corner pillars of south walls. Their caps are baked under the actors, so an
 * operative hugging a west / east wall would poke over the wall tops in front of it; these crops are
 * re-drawn y-sorted on the tile's ground edge instead. A tile qualifies when walkable floor lies in a
 * horizontally adjacent column within the rows its cap rises over. Runs of equal tiles in a row are
 * merged into one span.
 */
export function computeTallWallOccluders(f: WallField): OccluderSpan[] {
  const { isF, hOf } = fieldAccess(f);
  const out: OccluderSpan[] = [];
  const qualifies = (c: number, r: number): boolean => {
    const h = hOf(c, r);
    if (h !== WALL_MID && h !== WALL_TALL) return false;
    const rise = Math.ceil(h / T) + 1;
    for (let rr = r - rise; rr <= r; rr++) if (isF(c - 1, rr) || isF(c + 1, rr)) return true;
    return false;
  };
  for (let r = 0; r < f.rows; r++) {
    let c = 0;
    while (c < f.cols) {
      if (!qualifies(c, r)) {
        c++;
        continue;
      }
      const h = hOf(c, r);
      const face = hOf(c, r + 1) < h;
      const c0 = c;
      c++;
      while (c < f.cols && qualifies(c, r) && hOf(c, r) === h && (hOf(c, r + 1) < h) === face) c++;
      const top = r * T - h;
      const bottom = face ? (r + 1) * T : top + T;
      out.push({ x: c0 * T, y: top, w: (c - c0) * T, h: bottom - top, baseY: (r + 1) * T });
    }
  }
  return out;
}

export type WindowSpan = { x0: number; x1: number; base: number; h: number };

/** Panoramic windows are mounted on the tall north wall face right above the prop's row. */
export function computeWindowSpans(map: MapDef, f: WallField): WindowSpan[] {
  const { isF, hOf } = fieldAccess(f);
  const out: WindowSpan[] = [];
  for (const p of map.props) {
    if (p.kind !== 'window_pano') continue;
    let cur: WindowSpan | null = null;
    for (let c = p.col; c < p.col + p.w; c++) {
      let r = Math.min(p.row, f.rows - 1);
      while (r > 0 && isF(c, r - 1)) r--;
      const ok = isF(c, r) && hOf(c, r - 1) === WALL_TALL;
      const base = r * T;
      if (ok && cur && cur.base === base && cur.x1 === c * T) {
        cur.x1 += T;
      } else {
        if (cur && cur.x1 - cur.x0 >= 2 * T) out.push(cur);
        cur = ok ? { x0: c * T, x1: (c + 1) * T, base, h: WALL_TALL } : null;
      }
    }
    if (cur && cur.x1 - cur.x0 >= 2 * T) out.push(cur);
  }
  return out;
}

/* ------------------------------------------------------------------ */

/** Global floor brightness lift (see drawFloorTile). */
const FLOOR_LIFT = 0.06;
/** Wall caps: lift of the palette's wallTop and how much of the trim colour is mixed in. */
const CAP_LIFT = 0.3;
const CAP_TRIM_MIX = 0.22;

function corridorTints(theme: WorldTheme): [number, number] {
  switch (theme) {
    case 'gothic_storm':
      return [0x241d31, 0x1f1829];
    case 'deep_abyss':
      return [0x142d3b, 0x112733];
    case 'neon_night':
      return [0x211b3b, 0x1c1633];
    default:
      return [0x1c2840, 0x182237];
  }
}

function drawFloorTile(
  ctx: CanvasRenderingContext2D,
  pattern: FloorPattern,
  c: number,
  r: number,
  x: number,
  y: number,
  tint: number,
  tintAlt: number,
): void {
  const checker = (c + r) % 2 === 0;
  const n = hash2(c, r, 3);
  // FLOOR_LIFT: the map tints were tuned under the old near-opaque fog; lift them so the floor keeps
  // some contrast against wall caps and the void once the fog only dims it.
  ctx.fillStyle = css(shade(checker ? tint : tintAlt, FLOOR_LIFT + (n - 0.5) * 0.06));
  ctx.fillRect(x, y, T, T);

  switch (pattern) {
    case 'deck_metal': {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(x + 1, y + 1, T - 2, 1);
      ctx.fillRect(x + 1, y + 1, 1, T - 2);
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(x, y + T - 1, T, 1);
      ctx.fillRect(x + T - 1, y, 1, T);
      if ((c + r * 2) % 3 === 0) {
        ctx.fillStyle = 'rgba(148,163,184,0.32)';
        ctx.fillRect(x + 3, y + 3, 2, 2);
        ctx.fillRect(x + T - 5, y + T - 5, 2, 2);
      }
      if (n > 0.93) {
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(x + 6, y + 10, 9, 1);
      }
      break;
    }
    case 'lab_hex': {
      ctx.fillStyle = 'rgba(0, 245, 212, 0.07)';
      ctx.fillRect(x, y, T, 1);
      ctx.fillRect(x, y, 1, T);
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(x + 1, y + 1, T - 2, 1);
      if ((c * 3 + r * 5) % 7 === 0) {
        ctx.fillStyle = 'rgba(0, 245, 212, 0.13)';
        ctx.fillRect(x + 8, y + 8, 8, 8);
        ctx.fillStyle = 'rgba(0, 245, 212, 0.2)';
        ctx.fillRect(x + 8, y + 8, 8, 1);
      }
      break;
    }
    case 'grate_dark': {
      ctx.fillStyle = 'rgba(4, 6, 14, 0.6)';
      for (let gy = 4; gy < T - 2; gy += 6) ctx.fillRect(x + 3, y + gy, T - 6, 3);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
      for (let gy = 4; gy < T - 2; gy += 6) ctx.fillRect(x + 3, y + gy + 3, T - 6, 1);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.fillRect(x, y, T, 1);
      break;
    }
    case 'marble_obsidian': {
      ctx.fillStyle = 'rgba(192, 132, 252, 0.08)';
      if (r % 2 === 0) ctx.fillRect(x, y, T, 1);
      if ((c + Math.floor(r / 2)) % 2 === 0) ctx.fillRect(x, y, 1, T);
      if ((c * 11 + r * 7) % 13 === 0) {
        ctx.fillStyle = 'rgba(232, 121, 249, 0.14)';
        ctx.fillRect(x + 5, y + 9, 10, 1);
        ctx.fillRect(x + 11, y + 10, 6, 1);
        ctx.fillRect(x + 16, y + 11, 3, 1);
      }
      break;
    }
    case 'wood_arcane': {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      ctx.fillRect(x, y + 7, T, 1);
      ctx.fillRect(x, y + 15, T, 1);
      ctx.fillRect(x, y + 23, T, 1);
      ctx.fillStyle = 'rgba(255, 200, 140, 0.05)';
      ctx.fillRect(x, y + 8, T, 1);
      ctx.fillRect(x, y + 16, T, 1);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
      if ((c + r) % 3 === 0) ctx.fillRect(x + 12, y, 1, 8);
      if ((c + r) % 3 === 1) ctx.fillRect(x + 5, y + 8, 1, 7);
      break;
    }
    case 'bio_moss': {
      ctx.fillStyle = 'rgba(56, 239, 125, 0.1)';
      if ((c * 5 + r * 3) % 4 === 0) {
        ctx.fillRect(x + 4, y + 6, 4, 3);
        ctx.fillRect(x + 14, y + 15, 5, 4);
      }
      if ((c * 7 + r * 11) % 9 === 0) {
        ctx.fillStyle = '#38ef7d';
        ctx.fillRect(x + 11, y + 10, 2, 2);
      }
      break;
    }
    case 'hydro_steel': {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.09)';
      ctx.fillRect(x + 1, y + 1, T - 2, 1);
      ctx.fillStyle = 'rgba(3, 12, 20, 0.38)';
      ctx.fillRect(x, y + T - 2, T, 2);
      if (n > 0.8) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.fillRect(x + 4, y + 12, 12, 3);
      }
      break;
    }
    case 'hazard_bay': {
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.fillRect(x, y + T - 1, T, 1);
      ctx.fillRect(x + T - 1, y, 1, T);
      if (r % 6 === 0) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.22)';
        ctx.fillRect(x, y + 2, 10, 3);
      }
      break;
    }
    case 'arcade_check': {
      const bright = (c + r) % 2 === 0;
      ctx.fillStyle = bright ? 'rgba(192, 132, 252, 0.14)' : 'rgba(255, 42, 109, 0.08)';
      ctx.fillRect(x + 1, y + 1, T - 2, T - 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.fillRect(x, y + T - 1, T, 1);
      ctx.fillRect(x + T - 1, y, 1, T);
      break;
    }
    case 'corridor_tech': {
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      ctx.fillRect(x + 1, y + 1, T - 2, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.24)';
      ctx.fillRect(x, y + T - 1, T, 1);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.06)';
      ctx.fillRect(x + 10, y + 10, 4, 4);
      break;
    }
  }
}

function drawBackdrop(ctx: CanvasRenderingContext2D, map: MapDef, W: number, H: number): void {
  ctx.fillStyle = css(map.wallPalette.voidBg);
  ctx.fillRect(0, -BAKE_TOP, W, H + BAKE_TOP);
  const theme = map.backdrop;
  const hazes: [number, number, number, number, number][] =
    theme === 'gothic_storm'
      ? [[0.25, 0.3, 0.45, 0x7e22ce, 0.08], [0.75, 0.7, 0.5, 0x0f766e, 0.05], [0.6, 0.15, 0.3, 0xc084fc, 0.05]]
      : theme === 'deep_abyss'
        ? [[0.3, 0.2, 0.55, 0x0e7490, 0.09], [0.7, 0.8, 0.5, 0x1e3a8a, 0.08]]
        : theme === 'neon_night'
          ? [[0.2, 0.7, 0.5, 0xff2a6d, 0.07], [0.8, 0.25, 0.5, 0x00f5d4, 0.05], [0.5, 0.5, 0.35, 0x7c3aed, 0.05]]
          : [[0.72, 0.22, 0.5, 0xff2a6d, 0.06], [0.2, 0.75, 0.55, 0x1d4ed8, 0.07], [0.45, 0.45, 0.3, 0x93c5fd, 0.03]];
  // Nebula hazes are perfectly smooth: paint them at 1/8 resolution and upscale (much cheaper
  // than full-size radial gradients on software-rasterised canvases).
  const LR = 8;
  const haze = makeCanvas(Math.ceil(W / LR), Math.ceil((H + BAKE_TOP) / LR));
  haze.ctx.scale(1 / LR, 1 / LR);
  haze.ctx.translate(0, BAKE_TOP);
  for (const [fx, fy, fr, col, a] of hazes) {
    const cx = fx * W;
    const cy = fy * H;
    const rad = fr * Math.max(W, H);
    const g = haze.ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, css(col, a));
    g.addColorStop(1, css(col, 0));
    haze.ctx.fillStyle = g;
    haze.ctx.fillRect(0, -BAKE_TOP, W, H + BAKE_TOP);
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(haze.canvas, 0, -BAKE_TOP, haze.canvas.width * LR, haze.canvas.height * LR);
  ctx.restore();
  haze.canvas.width = 1;
  const count = Math.round(460 * ((map.cols * map.rows) / (72 * 50)));
  let seed = 0;
  for (let i = 0; i < map.id.length; i++) seed = (seed * 31 + map.id.charCodeAt(i)) >>> 0;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const sx = Math.floor(rand() * W);
    const sy = Math.floor(rand() * (H + BAKE_TOP)) - BAKE_TOP;
    const big = rand() > 0.86;
    const pick = rand();
    if (theme === 'space_eclipse') ctx.fillStyle = pick > 0.85 ? '#ff4d7d' : pick > 0.5 ? '#93c5fd' : '#e2e8f0';
    else if (theme === 'gothic_storm') ctx.fillStyle = pick > 0.7 ? '#c084fc' : '#64748b';
    else if (theme === 'neon_night') ctx.fillStyle = pick > 0.6 ? '#ff2a6d' : pick > 0.3 ? '#00f5d4' : '#a78bfa';
    else ctx.fillStyle = pick > 0.65 ? '#00f5d4' : '#0284c7';
    ctx.globalAlpha = 0.35 + rand() * 0.65;
    ctx.fillRect(sx, sy, big ? 2 : 1, big ? 2 : 1);
  }
  ctx.globalAlpha = 1;
}

/* ------------------------------ walls ------------------------------ */

type Glow = { x: number; y: number; w: number; h: number; color: number };

function drawCap(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  c: number,
  r: number,
  h: number,
  pal: MapDef['wallPalette'],
  acc: ReturnType<typeof fieldAccess>,
): void {
  // Caps used to be ~wallTop, barely above the void colour: in play every side / south wall read as a
  // black slab. Lift them toward the trim colour so the station's silhouette reads even under the fog.
  const capBase = mix(shade(pal.wallTop, CAP_LIFT), pal.wallTopTrim, CAP_TRIM_MIX);
  ctx.fillStyle = css(shade(capBase, (hash2(c, r, 21) - 0.5) * 0.08));
  ctx.fillRect(x, y, T, T);
  // panel line every other tile for a constructed look
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  if (c % 2 === 0) ctx.fillRect(x, y + 3, 1, T - 6);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  if (c % 2 === 0) ctx.fillRect(x + 1, y + 3, 1, T - 6);
  const exposed = (nc: number, nr: number): boolean => acc.hOf(nc, nr) !== h;
  // An exposed edge faces the station interior when floor lies on that side within the cap's rise
  // (caps float `h` px above their tile, so the floor they border is up to two rows further south).
  const rise = Math.ceil(h / T);
  const interior = (dc: number, dr: number): boolean => {
    for (let k = 0; k <= rise; k++) if (acc.isF(c + dc, r + dr + k)) return true;
    return false;
  };
  const trim = pal.wallTopTrim;
  const rim = pal.baseboard;
  // light from the top-left: north / west rims bright, east rims darker; edges facing the interior
  // also get a thin emissive line in the map's accent colour (the wall-top "rim light").
  if (exposed(c, r - 1)) {
    ctx.fillStyle = css(shade(trim, 0.12));
    ctx.fillRect(x, y, T, 2);
    ctx.fillStyle = interior(0, -1) ? css(rim, 0.7) : 'rgba(255,255,255,0.3)';
    ctx.fillRect(x, y, T, 1);
  }
  if (exposed(c - 1, r)) {
    ctx.fillStyle = css(shade(trim, 0.18));
    ctx.fillRect(x, y, 2, T);
    ctx.fillStyle = interior(-1, 0) ? css(rim, 0.6) : 'rgba(255,255,255,0.24)';
    ctx.fillRect(x, y, 1, T);
  }
  if (exposed(c + 1, r)) {
    ctx.fillStyle = css(shade(trim, -0.12));
    ctx.fillRect(x + T - 2, y, 2, T);
    if (interior(1, 0)) {
      ctx.fillStyle = css(rim, 0.45);
      ctx.fillRect(x + T - 1, y, 1, T);
    }
  }
  if (exposed(c, r + 1) && acc.hOf(c, r + 1) > h) {
    // a taller wall rises right behind this cap's south edge: crisp shadow line
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x, y + T - 2, T, 2);
  }
}

function drawFace(
  ctx: CanvasRenderingContext2D,
  x: number,
  top: number,
  h: number,
  c: number,
  r: number,
  pal: MapDef['wallPalette'],
  theme: WorldTheme,
  acc: ReturnType<typeof fieldAccess>,
  glows: Glow[],
  deferred: (() => void)[],
): void {
  const panel = Math.floor(c / 2);
  const tone = (hash2(panel, r, 5) - 0.5) * 0.08;
  const g = ctx.createLinearGradient(0, top, 0, top + h);
  g.addColorStop(0, css(shade(pal.wallFace, 0.26 + tone)));
  g.addColorStop(0.5, css(shade(mix(pal.wallFace, pal.wallFaceDark, 0.4), 0.08 + tone)));
  g.addColorStop(1, css(shade(pal.wallFaceDark, -0.2)));
  ctx.fillStyle = g;
  ctx.fillRect(x, top, T, h);

  const cor = h >= 40 ? 5 : h >= 20 ? 4 : 3;

  if (theme === 'gothic_storm' && h >= 20) {
    // dressed stone courses
    ctx.fillStyle = 'rgba(0,0,0,0.26)';
    for (let yy = top + cor + 7, k = 0; yy < top + h - 5; yy += 8, k++) {
      ctx.fillRect(x, yy, T, 1);
      const off = (k + r) % 2 === 0 ? 6 : 18;
      ctx.fillRect(x + off, yy - 7, 1, 7);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    for (let yy = top + cor + 8; yy < top + h - 5; yy += 8) ctx.fillRect(x, yy, T, 1);
  } else if (h >= 20) {
    // metal panel seams every two tiles + mid seam
    if (c % 2 === 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.fillRect(x, top + cor + 2, 1, h - cor - 6);
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.fillRect(x + 1, top + cor + 2, 1, h - cor - 6);
    }
    if (h >= 40) {
      const sy = top + Math.round(h * 0.56);
      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      ctx.fillRect(x, sy, T, 1);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x, sy + 1, T, 1);
      ctx.fillStyle = 'rgba(203,213,225,0.28)';
      if (c % 2 === 0) {
        ctx.fillRect(x + 3, top + cor + 4, 1, 1);
        ctx.fillRect(x + 3, sy + 4, 1, 1);
      } else {
        ctx.fillRect(x + T - 4, top + cor + 4, 1, 1);
        ctx.fillRect(x + T - 4, sy + 4, 1, 1);
      }
    }
  }

  // theme ornaments on tall faces, laid out per 2-tile panel (only if the panel is whole)
  const sameFace = (nc: number): boolean =>
    acc.hOf(nc, r) === h && acc.isF(nc, r + 1) && acc.hOf(nc, r + 1) === 0;
  // Ornaments span two tiles: they are deferred until the whole row of faces is painted,
  // otherwise the next tile's background would cut them in half.
  if (h >= 40 && c % 2 === 0 && sameFace(c + 1)) deferred.push(() => {
    const pick = hash2(panel, r, 77);
    const pw = 2 * T;
    const mid = x + T;
    if (theme === 'space_eclipse') {
      if (pick < 0.3) {
        glows.push({ x: mid - 1, y: top + 11, w: 2, h: h - 20, color: pal.baseboard });
      } else if (pick < 0.5) {
        ctx.fillStyle = 'rgba(2,4,12,0.75)';
        ctx.fillRect(x + 8, top + 12, pw - 16, 11);
        ctx.fillStyle = 'rgba(148,163,184,0.25)';
        for (let yy = top + 14; yy < top + 22; yy += 3) ctx.fillRect(x + 9, yy, pw - 18, 1);
      } else if (pick < 0.6) {
        ctx.fillStyle = 'rgba(245,158,11,0.75)';
        ctx.fillRect(x + 10, top + 28, 12, 5);
        ctx.fillStyle = 'rgba(17,19,28,0.9)';
        ctx.fillRect(x + 12, top + 30, 8, 1);
      }
    } else if (theme === 'gothic_storm') {
      if (pick < 0.38) {
        // arched niche with a faint violet glow
        const nx = x + 12;
        const nw = pw - 24;
        const ny = top + 11;
        const nh = h - 18;
        ctx.fillStyle = '#0a0610';
        ctx.beginPath();
        ctx.moveTo(nx, ny + nh);
        ctx.lineTo(nx, ny + nw / 2);
        ctx.arc(nx + nw / 2, ny + nw / 2, nw / 2, Math.PI, 0);
        ctx.lineTo(nx + nw, ny + nh);
        ctx.closePath();
        ctx.fill();
        const ng = ctx.createRadialGradient(nx + nw / 2, ny + nh * 0.6, 0, nx + nw / 2, ny + nh * 0.6, nw);
        ng.addColorStop(0, 'rgba(192,132,252,0.28)');
        ng.addColorStop(1, 'rgba(192,132,252,0)');
        ctx.fillStyle = ng;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.1)';
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (pick < 0.52) {
        ctx.fillStyle = '#3b0764';
        ctx.fillRect(x + 14, top + 8, pw - 28, h - 20);
        ctx.fillStyle = 'rgba(245,158,11,0.75)';
        ctx.fillRect(x + 14, top + 8, pw - 28, 2);
        ctx.beginPath();
        ctx.moveTo(x + 14, top + h - 12);
        ctx.lineTo(mid, top + h - 7);
        ctx.lineTo(x + pw - 14, top + h - 12);
        ctx.fill();
        ctx.fillStyle = 'rgba(192,132,252,0.8)';
        ctx.fillRect(mid - 2, top + 20, 4, 4);
      }
    } else if (theme === 'deep_abyss') {
      if (pick < 0.42) {
        const py = top + Math.round(h * 0.5) + 2;
        ctx.fillStyle = css(shade(pal.wallTopTrim, -0.1));
        ctx.beginPath();
        ctx.arc(mid, py, 9, 0, Math.PI * 2);
        ctx.fill();
        const wg = ctx.createLinearGradient(0, py - 7, 0, py + 7);
        wg.addColorStop(0, '#0e7490');
        wg.addColorStop(1, '#031821');
        ctx.fillStyle = wg;
        ctx.beginPath();
        ctx.arc(mid, py, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(mid - 3, py - 4, 2, 2);
        ctx.fillStyle = 'rgba(203,213,225,0.35)';
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          ctx.fillRect(mid + Math.cos(a) * 8 - 0.5, py + Math.sin(a) * 8 - 0.5, 1, 1);
        }
      } else if (pick < 0.56) {
        ctx.strokeStyle = 'rgba(203,213,225,0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(mid, top + 15, 4, 0, Math.PI * 2);
        ctx.moveTo(mid - 4, top + 15);
        ctx.lineTo(mid + 4, top + 15);
        ctx.moveTo(mid, top + 11);
        ctx.lineTo(mid, top + 19);
        ctx.stroke();
      }
    } else if (theme === 'neon_night') {
      if (pick < 0.32) {
        glows.push({ x: x + 6, y: top + 16, w: pw - 12, h: 2, color: hash2(panel, r, 3) > 0.5 ? 0xff2a6d : 0x00f5d4 });
      } else if (pick < 0.5) {
        const pc = hash2(panel, r, 4) > 0.5 ? 0x7c3aed : 0xbe185d;
        ctx.fillStyle = css(pc, 0.8);
        ctx.fillRect(x + 13, top + 11, pw - 26, h - 22);
        ctx.fillStyle = 'rgba(255,255,255,0.18)';
        ctx.fillRect(x + 15, top + 14, pw - 30, 3);
        ctx.fillRect(x + 15, top + 20, (pw - 30) * 0.6, 2);
      }
    }
  });

  // deep-abyss pipe runs continuously along every tall face
  if (theme === 'deep_abyss' && h >= 40) {
    ctx.fillStyle = css(shade(pal.wallTopTrim, -0.2));
    ctx.fillRect(x, top + 11, T, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(x, top + 11, T, 1);
    if (c % 3 === 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillRect(x + 2, top + 10, 2, 6);
    }
  }

  // cornice (lit top edge) + overhang shadow
  ctx.fillStyle = css(shade(pal.wallTopTrim, 0.16));
  ctx.fillRect(x, top, T, cor);
  ctx.fillStyle = 'rgba(255,255,255,0.38)';
  ctx.fillRect(x, top, T, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(x, top + cor, T, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.fillRect(x, top + cor + 2, T, 2);

  // ambient occlusion toward the floor
  const ao = ctx.createLinearGradient(0, top + h - 12, 0, top + h);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(1, 'rgba(0,0,0,0.4)');
  ctx.fillStyle = ao;
  ctx.fillRect(x, top + h - 12, T, 12);

  // baseboard: dark kick plate + emissive strip
  ctx.fillStyle = 'rgba(5,7,15,0.92)';
  ctx.fillRect(x, top + h - 4, T, 4);
  if (h >= 20) glows.push({ x: x + 1, y: top + h - 3, w: T - 2, h: 1, color: pal.baseboard });
}

function drawWindow(ctx: CanvasRenderingContext2D, w: WindowSpan, pal: MapDef['wallPalette'], theme: WorldTheme): void {
  const top = w.base - w.h;
  const x = w.x0 + 4;
  const width = w.x1 - w.x0 - 8;
  const y = top + 9;
  const hgt = w.h - 20;
  // frame
  ctx.fillStyle = css(shade(pal.wallTopTrim, -0.25));
  rr(ctx, x - 2, y - 2, width + 4, hgt + 4, 3);
  ctx.fill();
  ctx.save();
  rr(ctx, x, y, width, hgt, 2);
  ctx.clip();
  const g = ctx.createLinearGradient(0, y, 0, y + hgt);
  if (theme === 'deep_abyss') {
    g.addColorStop(0, '#0e5b73');
    g.addColorStop(1, '#021019');
  } else if (theme === 'gothic_storm') {
    g.addColorStop(0, '#2e1065');
    g.addColorStop(1, '#07030f');
  } else if (theme === 'neon_night') {
    g.addColorStop(0, '#3b0a4d');
    g.addColorStop(1, '#0a0614');
  } else {
    g.addColorStop(0, '#0b1230');
    g.addColorStop(1, '#020309');
  }
  ctx.fillStyle = g;
  ctx.fillRect(x, y, width, hgt);
  // content
  for (let k = 0; k < width / 5; k++) {
    const sx = x + hash2(k, w.base, 1) * width;
    const sy = y + hash2(k, w.base, 2) * hgt;
    ctx.fillStyle = theme === 'deep_abyss' ? 'rgba(165,243,252,0.35)' : 'rgba(255,255,255,0.7)';
    ctx.fillRect(sx, sy, 1, 1);
  }
  const ex = x + width * 0.7;
  const ey = y + hgt * 0.45;
  if (theme === 'space_eclipse') {
    const cg = ctx.createRadialGradient(ex, ey, 4, ex, ey, 14);
    cg.addColorStop(0, 'rgba(255,77,125,0.9)');
    cg.addColorStop(1, 'rgba(255,42,109,0)');
    ctx.fillStyle = cg;
    ctx.fillRect(ex - 14, ey - 14, 28, 28);
    ctx.fillStyle = '#020309';
    ctx.beginPath();
    ctx.arc(ex + 0.6, ey, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (theme === 'deep_abyss') {
    ctx.fillStyle = 'rgba(165,243,252,0.08)';
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.moveTo(x + 10 + k * 26, y);
      ctx.lineTo(x + 18 + k * 26, y);
      ctx.lineTo(x + 4 + k * 26, y + hgt);
      ctx.lineTo(x - 4 + k * 26, y + hgt);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(2,12,20,0.8)';
    ctx.beginPath();
    ctx.ellipse(x + width * 0.3, y + hgt * 0.6, 5, 2, 0, 0, Math.PI * 2);
    ctx.ellipse(x + width * 0.55, y + hgt * 0.35, 4, 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (theme === 'gothic_storm') {
    ctx.fillStyle = 'rgba(233,213,255,0.85)';
    ctx.beginPath();
    ctx.arc(ex, ey, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(20,10,35,0.7)';
    ctx.fillRect(x, y + hgt * 0.55, width, 3);
    ctx.fillRect(x + width * 0.2, y + hgt * 0.35, width * 0.4, 2);
  } else {
    for (let bx = x; bx < x + width; ) {
      const bw = 6 + Math.floor(hash2(bx, w.base, 6) * 10);
      const bh = 6 + Math.floor(hash2(bx, w.base, 7) * (hgt - 8));
      ctx.fillStyle = '#05030b';
      ctx.fillRect(bx, y + hgt - bh, bw, bh);
      ctx.fillStyle = hash2(bx, w.base, 8) > 0.5 ? 'rgba(255,42,109,0.75)' : 'rgba(0,245,212,0.7)';
      for (let wy = y + hgt - bh + 2; wy < y + hgt - 1; wy += 3) {
        if (hash2(bx, wy, 9) > 0.55) ctx.fillRect(bx + 2, wy, 1, 1);
      }
      bx += bw + 1;
    }
  }
  // glass reflection streaks
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  for (let k = 0; k < width; k += 38) {
    ctx.beginPath();
    ctx.moveTo(x + k + 6, y);
    ctx.lineTo(x + k + 14, y);
    ctx.lineTo(x + k + 2, y + hgt);
    ctx.lineTo(x + k - 6, y + hgt);
    ctx.fill();
  }
  ctx.restore();
  // mullions every two tiles + sill
  ctx.fillStyle = css(shade(pal.wallTopTrim, 0.05));
  for (let mx = w.x0 + 2 * T; mx < w.x1 - T; mx += 2 * T) ctx.fillRect(mx - 1, y - 2, 2, hgt + 4);
  ctx.fillStyle = css(shade(pal.wallTopTrim, 0.25));
  ctx.fillRect(x - 3, y + hgt + 2, width + 6, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(x - 3, y + hgt + 4, width + 6, 1);
}

/**
 * Floor stencil height for a room name: as low in the room as possible, but never under a prop
 * (props are extruded upward, so their screen-space box includes their height).
 */
function labelY(map: MapDef, rm: MapDef['rooms'][number], cx: number, width: number): number {
  const x0 = cx - width / 2;
  const x1 = cx + width / 2;
  const fallback = (rm.row + rm.h - 1.35) * T;
  for (let y = fallback; y > (rm.row + 1.5) * T; y -= T / 2) {
    const y0 = y - 9;
    const y1 = y + 9;
    let hit = false;
    for (const p of map.props) {
      const spec = propSpec(p);
      if (spec.wall) continue;
      const px0 = p.col * T;
      const px1 = (p.col + p.w) * T;
      const py0 = p.row * T - spec.top;
      const py1 = (p.row + p.h) * T + 4;
      if (px0 < x1 && px1 > x0 && py0 < y1 && py1 > y0) {
        hit = true;
        break;
      }
    }
    if (!hit) return y;
  }
  return fallback;
}

/* ------------------------------ bake ------------------------------ */

export type BakeOptions = {
  spots: readonly LightSpot[];
  windows: readonly WindowSpan[];
  /** Paint room names as floor stencils (requires the display font to be loaded). */
  labels: boolean;
};

export function bakeWorld(map: MapDef, nav: NavGrid, f: WallField, opts: BakeOptions): HTMLCanvasElement {
  const W = map.cols * T;
  const H = map.rows * T;
  const { canvas, ctx } = makeCanvas(W, H + BAKE_TOP);
  ctx.translate(0, BAKE_TOP);
  ctx.imageSmoothingEnabled = false;
  const theme = map.backdrop;
  const pal = map.wallPalette;
  const acc = fieldAccess(f);
  const { isF, isRim, hOf } = acc;

  drawBackdrop(ctx, map, W, H);

  // ---- floors ----
  const corIdx = new Int16Array(map.cols * map.rows).fill(-1);
  map.corridors.forEach((cor, idx) => {
    for (let r = cor.row; r < cor.row + cor.h; r++) {
      for (let c = cor.col; c < cor.col + cor.w; c++) {
        if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) continue;
        if (corIdx[r * map.cols + c] === -1) corIdx[r * map.cols + c] = idx;
      }
    }
  });
  const [ct0, ct1] = corridorTints(theme);
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      if (!isF(c, r)) continue;
      const i = r * map.cols + c;
      const rIdx = nav.roomIdx[i] ?? -1;
      const rm = rIdx >= 0 ? map.rooms[rIdx] : undefined;
      if (rm) {
        drawFloorTile(ctx, rm.floor, c, r, c * T, r * T, rm.tint, rm.tintAlt);
      } else {
        const ci = corIdx[i] ?? -1;
        const pat = (ci >= 0 ? map.corridors[ci]?.floor : undefined) ?? 'corridor_tech';
        drawFloorTile(ctx, pat, c, r, c * T, r * T, ct0, ct1);
      }
    }
  }

  // corridor guide lights along the long axis (only on corridor-only tiles)
  for (const cor of map.corridors) {
    const horiz = cor.w >= cor.h;
    const mid = horiz ? cor.row + Math.floor(cor.h / 2) : cor.col + Math.floor(cor.w / 2);
    const len = horiz ? cor.w : cor.h;
    for (let k = 0; k < len; k++) {
      const c = horiz ? cor.col + k : mid;
      const r = horiz ? mid : cor.row + k;
      if (!isF(c, r) || (nav.roomIdx[r * map.cols + c] ?? -1) >= 0) continue;
      if (k % 2 !== 0) continue;
      const x = c * T;
      const y = r * T;
      ctx.fillStyle = css(pal.baseboard, 0.22);
      if (horiz) ctx.fillRect(x + 6, y - 1, 12, 2);
      else ctx.fillRect(x - 1, y + 6, 2, 12);
    }
  }

  // room vignette (darker toward the walls, gives each room volume). Computed per pixel on a
  // 1/4-resolution mask (one ImageData pass, no clipping / gradients) and upscaled smoothly.
  {
    const VS = 4;
    const vw = Math.ceil(W / VS);
    const vh = Math.ceil(H / VS);
    const vig = makeCanvas(vw, vh);
    const img = vig.ctx.createImageData(vw, vh);
    const data = img.data;
    const rcx = map.rooms.map((rm) => (rm.col + rm.w / 2) * T);
    const rcy = map.rooms.map((rm) => (rm.row + rm.h / 2) * T);
    const rrad = map.rooms.map((rm) => Math.max(rm.w, rm.h) * T * 0.72);
    for (let py = 0; py < vh; py++) {
      const wy = (py + 0.5) * VS;
      const r = Math.floor(wy / T);
      for (let px = 0; px < vw; px++) {
        const wx = (px + 0.5) * VS;
        const c = Math.floor(wx / T);
        if (!isF(c, r)) continue;
        const idx = nav.roomIdx[r * map.cols + c] ?? -1;
        if (idx < 0) continue;
        const rad = rrad[idx]!;
        const d = Math.hypot(wx - rcx[idx]!, wy - rcy[idx]!);
        const t = Math.max(0, Math.min(1, (d - rad * 0.35) / (rad * 0.65)));
        data[(py * vw + px) * 4 + 3] = Math.round(t * 0.24 * 255);
      }
    }
    vig.ctx.putImageData(img, 0, 0);
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(vig.canvas, 0, 0, vw * VS, vh * VS);
    ctx.restore();
    vig.canvas.width = 1;
  }

  // ---- floor decals ----
  for (const d of map.doors) {
    const x0 = d.col * T;
    const y0 = d.row * T;
    const w = d.w * T;
    const h = d.h * T;
    if (d.orientation === 'h') {
      hazard(ctx, x0, y0 + 1, w, 3, 0.5);
      hazard(ctx, x0, y0 + T - 4, w, 3, 0.5);
      ctx.fillStyle = '#04060c';
      ctx.fillRect(x0, y0 + T / 2 - 2, w, 4);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x0, y0 + T / 2 + 2, w, 1);
    } else {
      hazard(ctx, x0 + 1, y0, 3, h, 0.5);
      hazard(ctx, x0 + T - 4, y0, 3, h, 0.5);
      ctx.fillStyle = '#04060c';
      ctx.fillRect(x0 + T / 2 - 2, y0, 4, h);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x0 + T / 2 + 2, y0, 1, h);
    }
  }
  for (const sens of map.sensors) {
    const sx = sens.col * T;
    const sy = sens.row * T;
    const sw = sens.w * T;
    const sh = sens.h * T;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.fillRect(sx, sy, sw, sh);
    ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
    for (let k = 0; k < sw; k += 8) {
      ctx.fillRect(sx + k, sy, 4, 1);
      ctx.fillRect(sx + k, sy + sh - 1, 4, 1);
    }
    for (let k = 0; k < sh; k += 8) {
      ctx.fillRect(sx, sy + k, 1, 4);
      ctx.fillRect(sx + sw - 1, sy + k, 1, 4);
    }
    ctx.fillStyle = '#38bdf8';
    if (sens.w >= sens.h) ctx.fillRect(sx + 2, sy + Math.floor(sh / 2), sw - 4, 2);
    else ctx.fillRect(sx + Math.floor(sw / 2), sy + 2, 2, sh - 4);
  }
  for (const p of map.props) drawPropFloorDecal(ctx, p, theme);

  if (opts.labels) {
    for (const rm of map.rooms) {
      const label = rm.name.toUpperCase();
      const cx = (rm.col + rm.w * 0.5) * T;
      ctx.save();
      ctx.font = `800 11px ${UITheme.fontDisplay}`;
      ctx.textBaseline = 'middle';
      const spacing = 2.5;
      let total = 0;
      for (const ch of label) total += ctx.measureText(ch).width + spacing;
      total -= spacing;
      const cy = labelY(map, rm, cx, total + 40);
      let x = cx - total / 2;
      const col = shade(rm.lightColor, 0.35);
      for (const ch of label) {
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillText(ch, x + 1, cy + 1);
        ctx.fillStyle = css(col, 0.3);
        ctx.fillText(ch, x, cy);
        x += ctx.measureText(ch).width + spacing;
      }
      ctx.fillStyle = css(col, 0.22);
      ctx.fillRect(cx - total / 2 - 22, cy, 14, 1);
      ctx.fillRect(cx + total / 2 + 8, cy, 14, 1);
      ctx.restore();
    }
  }

  // ---- light pools under the ceiling lamps and emissive machines ----
  for (const s of opts.spots) {
    lightPool(ctx, s.x, s.y, 2.7 * T, 1.55 * T, shade(s.color, 0.15), 0.13 * s.strength);
  }
  for (const p of map.props) {
    const gl = propGlow(p);
    if (!gl) continue;
    const pw = p.w * T;
    const ph = p.h * T;
    lightPool(ctx, p.col * T + pw / 2, p.row * T + ph * 0.75, Math.max(pw, ph) * 0.8 + T, Math.max(pw, ph) * 0.5 + T * 0.6, gl.color, gl.strength);
  }

  // ---- contact ambient occlusion along every wall edge ----
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      if (!isF(c, r)) continue;
      const x = c * T;
      const y = r * T;
      if (!isF(c, r - 1)) {
        ctx.fillStyle = 'rgba(2,4,12,0.42)';
        ctx.fillRect(x, y, T, 2);
        ctx.fillStyle = 'rgba(2,4,12,0.2)';
        ctx.fillRect(x, y + 2, T, 3);
      }
      if (!isF(c - 1, r)) {
        ctx.fillStyle = 'rgba(2,4,12,0.32)';
        ctx.fillRect(x, y, 2, T);
      }
      if (!isF(c + 1, r)) {
        ctx.fillStyle = 'rgba(2,4,12,0.28)';
        ctx.fillRect(x + T - 2, y, 2, T);
      }
    }
  }

  // ---- soft cast shadows (half-res silhouette -> blurred -> composited) ----
  {
    const S = 1 / 3;
    const sw = Math.ceil(W * S);
    const shh = Math.ceil((H + BAKE_TOP) * S);
    const sil = makeCanvas(sw, shh);
    const s = sil.ctx;
    s.scale(S, S);
    s.translate(0, BAKE_TOP);
    s.fillStyle = '#000';
    for (let r = 0; r < map.rows; r++) {
      for (let c = 0; c < map.cols; c++) {
        if (!isF(c, r)) continue;
        const x = c * T;
        const y = r * T;
        const hn = hOf(c, r - 1);
        const hw = hOf(c - 1, r);
        if (hn > 0) s.fillRect(x, y, T, Math.max(4, hn * SHADOW_DY * 1.15));
        if (hw > 0) s.fillRect(x, y, Math.max(4, hw * SHADOW_DX), T);
        if (hn === 0 && hw === 0) {
          const hd = hOf(c - 1, r - 1);
          if (hd > 0) s.fillRect(x, y, hd * SHADOW_DX * 0.7, hd * SHADOW_DY * 0.7);
        }
      }
    }
    for (const p of map.props) drawPropShadow(s, p);

    const blur = makeCanvas(sw, shh);
    const off = sw + 64;
    blur.ctx.shadowColor = 'rgba(2,4,14,1)';
    blur.ctx.shadowBlur = 5;
    blur.ctx.shadowOffsetX = off;
    blur.ctx.drawImage(sil.canvas, -off, 0);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.58;
    ctx.drawImage(blur.canvas, 0, 0, sw, shh, 0, 0, sw / S, shh / S);
    ctx.restore();
    sil.canvas.width = 1;
    blur.canvas.width = 1;
  }

  // ---- walls (painter's order: north -> south) ----
  const glows: Glow[] = [];
  const deferred: (() => void)[] = [];
  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      if (!isRim(c, r)) continue;
      const h = hOf(c, r);
      const x = c * T;
      const groundBottom = (r + 1) * T;
      const southH = hOf(c, r + 1);
      if (southH < h) drawFace(ctx, x, groundBottom - h, h, c, r, pal, theme, acc, glows, deferred);
      drawCap(ctx, x, r * T - h, c, r, h, pal, acc);
    }
    for (const fn of deferred) fn();
    deferred.length = 0;
  }
  // emissive strips (batched by colour so the glow state changes rarely)
  glows.sort((a, b) => a.color - b.color);
  let cur = -1;
  ctx.save();
  ctx.shadowBlur = 7;
  for (const gl of glows) {
    if (gl.color !== cur) {
      cur = gl.color;
      ctx.shadowColor = css(gl.color, 0.95);
      ctx.fillStyle = css(shade(gl.color, 0.2));
    }
    ctx.fillRect(gl.x, gl.y, gl.w, gl.h);
  }
  ctx.restore();

  for (const w of opts.windows) drawWindow(ctx, w, pal, theme);

  return canvas;
}
