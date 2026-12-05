import Phaser from 'phaser';
import type { MapDef, PropDef } from '../../content/maps/types';
import {
  SHADOW_DX,
  SHADOW_DY,
  T,
  css,
  cylSidePath,
  drawBox,
  drawCylinder,
  hash2,
  hazard,
  mix,
  rr,
  shade,
  withGlow,
} from './Draw3D';
import { SHAFT_DEPTH, SHAFT_TEXTURE } from './LightShafts';
import type { AnimatedWorldItem } from './WorldAnim';

export type WorldTheme = MapDef['backdrop'];

/**
 * Per-kind 3D metrics (pixels).
 *  body   : main extrusion height (drives shadow length and occlusion)
 *  top    : highest point above the ground (atlas cell headroom)
 *  shadow : height used for the cast shadow
 */
export type PropSpec = {
  body: number;
  top: number;
  shadow: number;
  round: boolean;
  /** Flat floor decal baked into the floor texture (no extrusion). */
  floor: boolean;
  /** Mounted on the north wall face, baked with the walls. */
  wall: boolean;
};

export function propSpec(p: PropDef): PropSpec {
  const s = (body: number, top: number, shadow = body, round = false): PropSpec => ({
    body,
    top,
    shadow,
    round,
    floor: false,
    wall: false,
  });
  switch (p.kind) {
    case 'window_pano':
      return { body: 0, top: 0, shadow: 0, round: false, floor: false, wall: true };
    case 'med_scanner':
      return { body: 3, top: 3, shadow: 3, round: true, floor: true, wall: false };
    case 'holo_table':
      return s(16, 22);
    case 'reactor_core':
      return s(50, 52, 50, true);
    case 'cryo_pod':
      return s(50, 52);
    case 'server_rack':
      return s(50, 54);
    case 'console_wide':
      return s(36, 40, 26);
    case 'cargo_crate':
      return s(38, 40, 32);
    case 'power_breaker':
      return s(38, 42);
    case 'bookshelf_arcane':
      return s(56, 64);
    case 'bio_vat':
      return s(44, 48, 44, true);
    case 'sonar_dish':
      return s(16, 28, 14);
    case 'arcade_cab':
      return s(46, 52, 40);
    case 'stage_lights':
      return s(12, 72, 14);
    case 'pillar_25d':
      return s(72, 74);
    default:
      return s(24, 26);
  }
}

type Mat = {
  metalTop: number;
  metalFront: number;
  darkTop: number;
  darkFront: number;
  trim: number;
  accent: number;
};

export function materials(theme: WorldTheme): Mat {
  switch (theme) {
    case 'gothic_storm':
      return { metalTop: 0x4c3d55, metalFront: 0x33263c, darkTop: 0x2b2032, darkFront: 0x1b1421, trim: 0x8b6a9e, accent: 0xc084fc };
    case 'deep_abyss':
      return { metalTop: 0x305863, metalFront: 0x1f3c46, darkTop: 0x18323b, darkFront: 0x0f2229, trim: 0x4f8a96, accent: 0x22d3ee };
    case 'neon_night':
      return { metalTop: 0x3d315e, metalFront: 0x281e40, darkTop: 0x201933, darkFront: 0x140f22, trim: 0x7c5cc4, accent: 0xff2a6d };
    default:
      return { metalTop: 0x3c4d6e, metalFront: 0x27334c, darkTop: 0x1e2739, darkFront: 0x131a2a, trim: 0x5b7bb0, accent: 0x38bdf8 };
  }
}

function crateColors(theme: WorldTheme): { top: number; front: number; band: number } {
  switch (theme) {
    case 'gothic_storm':
      return { top: 0x6e4c2f, front: 0x4b331f, band: 0xb45309 };
    case 'deep_abyss':
      return { top: 0x3f646a, front: 0x2a474d, band: 0xf59e0b };
    case 'neon_night':
      return { top: 0x48386f, front: 0x302552, band: 0x00f5d4 };
    default:
      return { top: 0x4d5d7a, front: 0x35425c, band: 0xf59e0b };
  }
}

/* ------------------------------------------------------------------ */
/* Shared layouts (used both by the baked body and the live overlays)  */
/* ------------------------------------------------------------------ */

function rackLayout(pw: number): { n: number; rw: number; gap: number } {
  const n = Math.max(1, Math.round(pw / 36));
  const gap = 3;
  return { n, gap, rw: (pw - (n - 1) * gap) / n };
}

function consoleLayout(pw: number): { ns: number; sw: number; screenY: number; screenH: number } {
  const ns = Math.max(2, Math.floor((pw - 6) / 30));
  return { ns, sw: (pw - 10) / ns, screenY: -28, screenH: 17 };
}

function breakerLayout(pw: number): { nb: number; uw: number } {
  const nb = Math.max(2, Math.floor((pw - 8) / 14));
  return { nb, uw: (pw - 8) / nb };
}

function arcadeLayout(pw: number, ph: number): { nc: number; cw: number; bodyD: number } {
  const nc = Math.max(1, Math.round(pw / 40));
  return { nc, cw: pw / nc, bodyD: Math.round(ph * 0.6) };
}

function stageLayout(pw: number): { xs: number[]; colors: number[] } {
  const ns = Math.max(2, Math.min(6, Math.floor((pw - 40) / 40) + 1));
  const xs: number[] = [];
  for (let k = 0; k < ns; k++) xs.push(20 + ((pw - 40) * (k + 0.5)) / ns);
  return { xs, colors: [0xff2a6d, 0x00f5d4, 0xffb703, 0xc084fc] };
}

function crateCells(p: PropDef): { x: number; y: number; w: number; d: number; h: number }[] {
  const pw = p.w * T;
  const ph = p.h * T;
  const nx = Math.max(1, Math.round(pw / 48));
  const ny = Math.max(1, Math.round(ph / 48));
  const cw = pw / nx;
  const chh = ph / ny;
  const out: { x: number; y: number; w: number; d: number; h: number }[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const hgt = [22, 30, 38][Math.floor(hash2(p.col + i, p.row + j, 7) * 3)] ?? 30;
      out.push({ x: i * cw + 1, y: j * chh + 1, w: cw - 2, d: chh - 2, h: hgt });
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Shadows & floor decals (baked into the floor texture)               */
/* ------------------------------------------------------------------ */

/** Fills the cast-shadow silhouette (opaque) — blurred & composited by the floor bake. */
export function drawPropShadow(s: CanvasRenderingContext2D, p: PropDef): void {
  const spec = propSpec(p);
  if (spec.wall) return;
  const x = p.col * T;
  const y = p.row * T;
  const w = p.w * T;
  const d = p.h * T;
  const sx = spec.shadow * SHADOW_DX;
  const sy = spec.shadow * SHADOW_DY;
  if (spec.round) {
    const cx = x + w / 2;
    const cy = y + d / 2;
    for (let k = 0; k <= 6; k++) {
      const t = k / 6;
      s.beginPath();
      s.ellipse(cx + sx * t, cy + sy * t, w / 2 - 2, d / 2 - 2, 0, 0, Math.PI * 2);
      s.fill();
    }
    return;
  }
  const i = 1;
  s.beginPath();
  s.moveTo(x + i, y + i);
  s.lineTo(x + w - i, y + i);
  s.lineTo(x + w - i + sx, y + i + sy);
  s.lineTo(x + w - i + sx, y + d - i + sy);
  s.lineTo(x + i + sx, y + d - i + sy);
  s.lineTo(x + i, y + d - i);
  s.closePath();
  s.fill();
}

/** Floor-level props (MedScan pad) and glow pools under emissive machines. */
export function drawPropFloorDecal(ctx: CanvasRenderingContext2D, p: PropDef, theme: WorldTheme): void {
  if (p.kind !== 'med_scanner') return;
  const m = materials(theme);
  const accent = p.glowColor ?? 0x38ef7d;
  const x = p.col * T;
  const y = p.row * T;
  const pw = p.w * T;
  const ph = p.h * T;
  const cx = x + pw / 2;
  const cy = y + ph / 2;
  const rx = pw / 2 - 2;
  const ry = ph / 2 - 3;
  drawCylinder(ctx, cx, cy, rx, ry, 0, 3, m.darkFront, m.darkTop);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy - 3, rx - 4, ry - 4, 0, 0, Math.PI * 2);
  ctx.clip();
  const g = ctx.createRadialGradient(cx, cy - 3, 1, cx, cy - 3, rx);
  g.addColorStop(0, css(shade(accent, -0.55)));
  g.addColorStop(1, css(shade(accent, -0.82)));
  ctx.fillStyle = g;
  ctx.fillRect(cx - rx, cy - ry - 3, rx * 2, ry * 2);
  ctx.strokeStyle = css(accent, 0.14);
  ctx.lineWidth = 1;
  for (let gx = cx - rx; gx < cx + rx; gx += 6) {
    ctx.beginPath();
    ctx.moveTo(gx, cy - ry - 3);
    ctx.lineTo(gx, cy + ry);
    ctx.stroke();
  }
  for (let gy = cy - ry - 3; gy < cy + ry; gy += 6) {
    ctx.beginPath();
    ctx.moveTo(cx - rx, gy);
    ctx.lineTo(cx + rx, gy);
    ctx.stroke();
  }
  ctx.restore();
  withGlow(ctx, accent, 8, () => {
    ctx.strokeStyle = css(accent, 0.85);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy - 3, rx - 3, ry - 3, 0, 0, Math.PI * 2);
    ctx.stroke();
  });
  ctx.fillStyle = css(accent, 0.75);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    ctx.fillRect(cx + Math.cos(a) * (rx - 7) - 1, cy - 3 + Math.sin(a) * (ry - 7) - 1, 2, 2);
  }
}

/* ------------------------------------------------------------------ */
/* Extruded bodies (drawn into the props atlas)                        */
/* ------------------------------------------------------------------ */

/**
 * Draws the prop body with the footprint's top-left at (0, 0) of the current transform.
 * The ground contact line is y = p.h * T; everything above ground has negative y.
 */
export function drawPropBody(ctx: CanvasRenderingContext2D, p: PropDef, theme: WorldTheme): void {
  const pw = p.w * T;
  const ph = p.h * T;
  const m = materials(theme);
  switch (p.kind) {
    case 'holo_table':
      return drawHoloTable(ctx, pw, ph, m, p.glowColor ?? 0x00f5d4);
    case 'reactor_core':
      return drawReactor(ctx, pw, ph, m, p.glowColor ?? 0xa855f7);
    case 'cryo_pod':
      return drawCryo(ctx, pw, ph, m, p.glowColor ?? 0x00f5d4);
    case 'server_rack':
      return drawRack(ctx, pw, ph, m, p.glowColor ?? m.accent);
    case 'console_wide':
      return drawConsole(ctx, pw, ph, m, p.glowColor ?? 0x00f5d4);
    case 'cargo_crate':
      return drawCrates(ctx, p, theme);
    case 'power_breaker':
      return drawBreaker(ctx, pw, ph, m, p.glowColor ?? 0xffb703);
    case 'bookshelf_arcane':
      return drawBookshelf(ctx, p, pw, ph, p.glowColor ?? 0xf59e0b);
    case 'bio_vat':
      return drawBioVat(ctx, pw, ph, m, p.glowColor ?? 0x38ef7d);
    case 'sonar_dish':
      return drawSonar(ctx, pw, ph, m, p.glowColor ?? 0x00f5d4);
    case 'arcade_cab':
      return drawArcade(ctx, pw, ph, p.glowColor ?? 0x00f5d4);
    case 'stage_lights':
      return drawStage(ctx, pw, ph, m, p.glowColor ?? 0xc084fc);
    case 'pillar_25d':
      return drawPillar(ctx, pw, ph, m, theme);
    default:
      drawBox(ctx, 0, 2, pw, ph - 4, 24, m.metalTop, m.metalFront, { radius: 3 });
  }
}

function drawHoloTable(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  const f = drawBox(ctx, 2, 2, pw - 4, ph - 4, 16, m.metalTop, m.metalFront, { radius: 8 });
  // front: vents + accent strip
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 12; x < pw - 12; x += 8) ctx.fillRect(x, f.frontY + 7, 4, 5);
  withGlow(ctx, accent, 6, () => {
    ctx.fillStyle = css(accent, 0.75);
    ctx.fillRect(10, f.frontY + 3, pw - 20, 1);
  });
  // tabletop: glowing inset bezel + grid
  const ix = 7;
  const iy = f.topY + 5;
  const iw = pw - 14;
  const id = ph - 14;
  ctx.save();
  rr(ctx, ix, iy, iw, id, 6);
  ctx.clip();
  ctx.fillStyle = css(shade(accent, -0.78));
  ctx.fillRect(ix, iy, iw, id);
  ctx.strokeStyle = css(accent, 0.12);
  ctx.lineWidth = 1;
  for (let x = ix + 3; x < ix + iw; x += 6) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, iy);
    ctx.lineTo(x + 0.5, iy + id);
    ctx.stroke();
  }
  for (let y = iy + 3; y < iy + id; y += 6) {
    ctx.beginPath();
    ctx.moveTo(ix, y + 0.5);
    ctx.lineTo(ix + iw, y + 0.5);
    ctx.stroke();
  }
  ctx.restore();
  withGlow(ctx, accent, 8, () => {
    ctx.strokeStyle = css(accent, 0.8);
    ctx.lineWidth = 1.5;
    rr(ctx, ix, iy, iw, id, 6);
    ctx.stroke();
  });
  // emitter
  const ex = pw / 2;
  const ey = f.topY + f.d / 2;
  ctx.fillStyle = css(m.darkTop);
  ctx.beginPath();
  ctx.ellipse(ex, ey, 9, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = css(m.trim, 0.9);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  withGlow(ctx, accent, 10, () => {
    ctx.fillStyle = css(shade(accent, 0.4));
    ctx.beginPath();
    ctx.ellipse(ex, ey, 3.5, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawReactor(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  const cx = pw / 2;
  const cy = ph / 2;
  const rx = pw / 2 - 2;
  const ry = ph / 2 - 2;
  drawCylinder(ctx, cx, cy, rx, ry, 0, 14, m.metalFront, m.metalTop);
  // hazard ring + bolts on the base deck
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy - 14, rx * 0.86, ry * 0.86, 0, 0, Math.PI * 2);
  ctx.ellipse(cx, cy - 14, rx * 0.7, ry * 0.7, 0, 0, Math.PI * 2, true);
  ctx.clip('evenodd');
  hazard(ctx, cx - rx, cy - 14 - ry, rx * 2, ry * 2, 0.55, '#f59e0b', '#151826', 4);
  ctx.restore();
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    ctx.fillRect(cx + Math.cos(a) * rx * 0.93 - 1, cy - 14 + Math.sin(a) * ry * 0.93 - 1, 2, 2);
  }
  // glass containment column
  const grx = rx * 0.5;
  const gry = ry * 0.5;
  withGlow(ctx, accent, 16, () => {
    cylSidePath(ctx, cx, cy, grx, gry, 14, 46);
    const g = ctx.createLinearGradient(cx - grx, 0, cx + grx, 0);
    g.addColorStop(0, css(shade(accent, -0.62)));
    g.addColorStop(0.34, css(shade(accent, 0.15)));
    g.addColorStop(0.5, css(shade(accent, 0.55)));
    g.addColorStop(0.68, css(accent));
    g.addColorStop(1, css(shade(accent, -0.7)));
    ctx.fillStyle = g;
    ctx.fill();
  });
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(cx - grx * 0.55, cy - 44 + gry, 1.5, 26);
  // containment struts
  for (const k of [-0.92, -0.4, 0.4, 0.92]) {
    const sx = cx + grx * k;
    const yb = cy - 14 + gry * Math.sqrt(Math.max(0, 1 - k * k)) - 1;
    ctx.fillStyle = css(shade(m.metalTop, k < 0 ? 0.15 : -0.25));
    ctx.fillRect(sx - 1.5, yb - 32, 3, 32);
  }
  drawCylinder(ctx, cx, cy, rx * 0.64, ry * 0.64, 46, 51, m.metalFront, m.metalTop);
  withGlow(ctx, accent, 10, () => {
    ctx.fillStyle = css(shade(accent, 0.5));
    ctx.beginPath();
    ctx.ellipse(cx, cy - 51, 4, 3, 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawCryo(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  drawBox(ctx, 0, 0, pw, ph, 6, m.darkTop, m.darkFront, { radius: 4 });
  const f = drawBox(ctx, 4, -4, pw - 8, ph - 6, 44, shade(m.metalTop, 0.1), m.metalFront, { radius: 7 });
  // top vents
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let k = 0; k < 3; k++) ctx.fillRect(10, f.topY + 5 + k * 4, pw - 20, 2);
  // glass window
  const gx = 8;
  const gy = f.frontY + 5;
  const gw = pw - 16;
  const gh = 30;
  ctx.save();
  rr(ctx, gx, gy, gw, gh, 5);
  ctx.clip();
  const g = ctx.createLinearGradient(0, gy, 0, gy + gh);
  g.addColorStop(0, css(shade(accent, -0.35)));
  g.addColorStop(1, css(shade(accent, -0.72)));
  ctx.fillStyle = g;
  ctx.fillRect(gx, gy, gw, gh);
  // sleeper silhouette
  ctx.fillStyle = 'rgba(4,10,22,0.55)';
  ctx.beginPath();
  ctx.arc(pw / 2, gy + 8, 3.6, 0, Math.PI * 2);
  ctx.fill();
  rr(ctx, pw / 2 - 5, gy + 12, 10, 18, 4);
  ctx.fill();
  // frost & reflections
  const fr = ctx.createLinearGradient(0, gy + gh - 9, 0, gy + gh);
  fr.addColorStop(0, 'rgba(255,255,255,0)');
  fr.addColorStop(1, 'rgba(230,250,255,0.32)');
  ctx.fillStyle = fr;
  ctx.fillRect(gx, gy, gw, gh);
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gx + 3, gy + 12);
  ctx.lineTo(gx + 12, gy + 2);
  ctx.moveTo(gx + 3, gy + 20);
  ctx.lineTo(gx + 18, gy + 4);
  ctx.stroke();
  ctx.restore();
  withGlow(ctx, accent, 7, () => {
    ctx.strokeStyle = css(shade(accent, 0.1), 0.9);
    ctx.lineWidth = 1.5;
    rr(ctx, gx, gy, gw, gh, 5);
    ctx.stroke();
  });
  // status leds
  const ly = f.frontY + 39;
  const cols = [0x38ef7d, accent, 0xffb703];
  cols.forEach((c, i) => {
    ctx.fillStyle = css(c);
    ctx.fillRect(pw / 2 - 7 + i * 6, ly, 3, 2);
  });
}

function drawRack(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  const L = rackLayout(pw);
  for (let i = 0; i < L.n; i++) {
    const x = i * (L.rw + L.gap);
    const f = drawBox(ctx, x, 2, L.rw, ph - 4, 50, m.darkTop, m.darkFront, { radius: 2 });
    // top: vent grille + cable tray
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    for (let gx = x + 4; gx < x + L.rw - 4; gx += 4) ctx.fillRect(gx, f.topY + 3, 2, Math.max(3, f.d - 8));
    ctx.fillStyle = css(m.trim, 0.35);
    ctx.fillRect(x + 2, f.topY + f.d - 4, L.rw - 4, 1);
    // front bays
    ctx.strokeStyle = css(m.trim, 0.45);
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 2.5, f.frontY + 2.5, L.rw - 5, 45);
    for (let row = 0; row < 6; row++) {
      const by = f.frontY + 5 + row * 7;
      ctx.fillStyle = '#060a13';
      ctx.fillRect(x + 4, by, L.rw - 8, 5);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x + 4, by, L.rw - 8, 1);
      ctx.fillStyle = 'rgba(148,163,184,0.25)';
      for (let gx = x + 14; gx < x + L.rw - 6; gx += 3) ctx.fillRect(gx, by + 2, 1, 2);
      ctx.fillStyle = css(row % 2 === 0 ? accent : 0x38ef7d, 0.35);
      ctx.fillRect(x + 10, by + 2, 2, 2);
    }
  }
}

function drawConsole(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  const desk = drawBox(ctx, 0, 4, pw, ph - 4, 18, m.metalTop, m.metalFront, { radius: 3 });
  // desk front: accent strip, seams, kick plate
  withGlow(ctx, accent, 6, () => {
    ctx.fillStyle = css(accent, 0.8);
    ctx.fillRect(4, desk.frontY + 3, pw - 8, 1);
  });
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let x = 24; x < pw - 4; x += 24) ctx.fillRect(x, desk.frontY + 5, 1, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(0, desk.frontY + 15, pw, 3);
  // monitor bank (sits on the back of the desk)
  const L = consoleLayout(pw);
  const bank = drawBox(ctx, 3, 5 - 18, pw - 6, 7, 24, m.darkTop, m.darkFront, { radius: 2 });
  for (let i = 0; i < L.ns; i++) {
    const sx = 5 + i * L.sw + 1;
    const sw = L.sw - 2;
    const sy = bank.frontY + 2;
    withGlow(ctx, accent, 8, () => {
      const g = ctx.createLinearGradient(0, sy, 0, sy + L.screenH);
      g.addColorStop(0, css(shade(accent, -0.25)));
      g.addColorStop(1, css(shade(accent, -0.65)));
      ctx.fillStyle = g;
      ctx.fillRect(sx, sy, sw, L.screenH);
    });
    // UI: graph line + scanlines
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let k = 0; k <= 6; k++) {
      const gx = sx + 2 + ((sw - 4) * k) / 6;
      const gy = sy + 12 - hash2(i, k, 3) * 5;
      if (k === 0) ctx.moveTo(gx, gy);
      else ctx.lineTo(gx, gy);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = sy + 1; y < sy + L.screenH; y += 2) ctx.fillRect(sx, y, sw, 1);
    // keyboard on the desk top
    ctx.fillStyle = css(shade(m.darkTop, -0.2));
    rr(ctx, sx + 3, -3, sw - 6, 6, 1.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(148,163,184,0.35)';
    for (let kx = sx + 5; kx < sx + sw - 5; kx += 3) {
      ctx.fillRect(kx, -2, 2, 1);
      ctx.fillRect(kx, 0, 2, 1);
    }
  }
  // buttons along the front edge of the desk top
  const btn = [0xff2a6d, 0xffb703, 0x38ef7d, accent];
  for (let x = 8, k = 0; x < pw - 8; x += 11, k++) {
    ctx.fillStyle = css(btn[k % btn.length]!);
    ctx.beginPath();
    ctx.arc(x, desk.topY + desk.d - 5, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCrates(ctx: CanvasRenderingContext2D, p: PropDef, theme: WorldTheme): void {
  const c = crateColors(theme);
  const metal = theme !== 'gothic_storm';
  for (const cell of crateCells(p)) {
    const f = drawBox(ctx, cell.x, cell.y, cell.w, cell.d, cell.h, c.top, c.front, { radius: 2 });
    // top: inset frame + cross straps
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(f.x + 3.5, f.topY + 3.5, f.w - 7, f.d - 7);
    ctx.strokeStyle = css(shade(c.top, 0.25), 0.6);
    ctx.beginPath();
    ctx.moveTo(f.x + 4, f.topY + 4);
    ctx.lineTo(f.x + f.w - 4, f.topY + f.d - 4);
    ctx.moveTo(f.x + f.w - 4, f.topY + 4);
    ctx.lineTo(f.x + 4, f.topY + f.d - 4);
    ctx.stroke();
    // front: slats + band / hazard foot
    ctx.fillStyle = 'rgba(0,0,0,0.2)';
    for (let x = f.x + 6; x < f.x + f.w - 3; x += 6) ctx.fillRect(x, f.frontY + 2, 1, f.h - 4);
    if (metal) {
      hazard(ctx, f.x + 2, f.frontY + f.h - 6, f.w - 4, 4, 0.8);
      ctx.fillStyle = css(c.band, 0.85);
      ctx.fillRect(f.x + 2, f.frontY + Math.round(f.h * 0.32), f.w - 4, 2);
    } else {
      ctx.fillStyle = css(shade(c.front, -0.35));
      ctx.fillRect(f.x + 1, f.frontY + 3, f.w - 2, 2);
      ctx.fillRect(f.x + 1, f.frontY + f.h - 6, f.w - 2, 2);
      ctx.fillStyle = css(c.band, 0.7);
      ctx.fillRect(f.x + 3, f.frontY + 3, 2, 2);
      ctx.fillRect(f.x + f.w - 5, f.frontY + 3, 2, 2);
    }
    // corner brackets
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(f.x + 1, f.frontY + 1, 3, 1);
    ctx.fillRect(f.x + f.w - 4, f.frontY + 1, 3, 1);
  }
}

function drawBreaker(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  const f = drawBox(ctx, 0, 2, pw, ph - 4, 38, m.metalTop, m.metalFront, { radius: 3 });
  // conduits on top
  for (let k = 0; k < 3; k++) {
    const x = 8 + k * 9;
    if (x > pw - 10) break;
    ctx.fillStyle = css(shade(m.metalTop, 0.2));
    rr(ctx, x, f.topY + 1, 5, f.d - 2, 2.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.fillRect(x + 1, f.topY + 2, 1, f.d - 4);
  }
  // warning triangle sticker on top
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.moveTo(pw - 14, f.topY + f.d - 5);
  ctx.lineTo(pw - 6, f.topY + f.d - 5);
  ctx.lineTo(pw - 10, f.topY + f.d - 12);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#11131c';
  ctx.fillRect(pw - 10.5, f.topY + f.d - 10, 1, 3);
  // front: status strip, breaker slots, hazard foot
  withGlow(ctx, accent, 7, () => {
    ctx.fillStyle = css(accent, 0.9);
    ctx.fillRect(4, f.frontY + 3, pw - 8, 2);
  });
  const L = breakerLayout(pw);
  for (let i = 0; i < L.nb; i++) {
    const sx = 4 + i * L.uw + 2;
    ctx.fillStyle = '#080b12';
    rr(ctx, sx, f.frontY + 8, L.uw - 4, 20, 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(sx, f.frontY + 8, L.uw - 4, 1);
    const lx = sx + (L.uw - 4) / 2;
    ctx.fillStyle = css(shade(m.metalTop, 0.35));
    ctx.fillRect(lx - 1.5, f.frontY + 17, 3, 8);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(lx - 2, f.frontY + 16, 4, 2);
  }
  hazard(ctx, 2, f.frontY + 30, pw - 4, 5, 0.85);
}

function drawBookshelf(ctx: CanvasRenderingContext2D, p: PropDef, pw: number, ph: number, accent: number): void {
  const woodTop = 0x5c3b27;
  const woodFront = 0x3f2719;
  const f = drawBox(ctx, 0, 2, pw, ph - 4, 56, woodTop, woodFront, { radius: 2 });
  // top: grain lines
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = f.topY + 4; y < f.topY + f.d - 2; y += 5) ctx.fillRect(2, y, pw - 4, 1);
  // rune circle on top
  const rx = pw / 2;
  const ry = f.topY + f.d / 2;
  withGlow(ctx, accent, 9, () => {
    ctx.strokeStyle = css(accent, 0.75);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(rx, ry, 9, Math.min(9, f.d / 2 - 2), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k * 4 * Math.PI) / 5;
      const px = rx + Math.cos(a) * 7;
      const py = ry + Math.sin(a) * Math.min(7, f.d / 2 - 3);
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
  });
  // candles (bodies; flames are live)
  for (const cx of candleXs(pw)) {
    ctx.fillStyle = '#e7dcc4';
    ctx.fillRect(cx - 1.5, ry - 6, 3, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(cx + 0.5, ry - 6, 1, 6);
  }
  // front: carcass + shelves of books
  const ix = 3;
  const iw = pw - 6;
  ctx.fillStyle = '#170d08';
  ctx.fillRect(ix, f.frontY + 4, iw, 48);
  const palette = [0x9f1239, 0x1e40af, 0x166534, 0xb45309, 0x6b21a8, 0x0f766e, 0x78350f, 0x334155];
  for (let k = 0; k < 4; k++) {
    const shelfBottom = f.frontY + 4 + (k + 1) * 12 - 2;
    let bx = ix + 1;
    let n = 0;
    while (bx < ix + iw - 3) {
      const hv = hash2(p.col * 31 + n, p.row * 17 + k, 11);
      const bw = 3 + Math.floor(hv * 3);
      if (hv < 0.07) {
        bx += 5;
        n++;
        continue;
      }
      const bh = 7 + Math.floor(hash2(n, k, 5) * 4);
      const col = palette[Math.floor(hash2(n, k + p.col, 9) * palette.length)] ?? 0x334155;
      ctx.fillStyle = css(shade(col, -0.1));
      ctx.fillRect(bx, shelfBottom - bh, Math.min(bw, ix + iw - bx), bh);
      ctx.fillStyle = css(shade(col, 0.3), 0.6);
      ctx.fillRect(bx, shelfBottom - bh, 1, bh);
      ctx.fillStyle = 'rgba(255,220,150,0.35)';
      ctx.fillRect(bx, shelfBottom - bh + 2, Math.min(bw, ix + iw - bx), 1);
      bx += bw + (hash2(n, k, 13) < 0.2 ? 1 : 0);
      n++;
    }
    ctx.fillStyle = css(shade(woodTop, 0.15));
    ctx.fillRect(ix, shelfBottom, iw, 2);
  }
  // dividers
  ctx.fillStyle = css(woodFront);
  for (let x = 48; x < pw - 8; x += 48) ctx.fillRect(x - 1, f.frontY + 4, 3, 48);
  ctx.strokeStyle = css(accent, 0.35);
  ctx.lineWidth = 1;
  ctx.strokeRect(1.5, f.frontY + 1.5, pw - 3, 54);
}

export function candleXs(pw: number): number[] {
  const xs = [7, pw - 7];
  if (pw >= 5 * T) xs.splice(1, 0, pw * 0.28);
  return xs;
}

function drawBioVat(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  const cx = pw / 2;
  const cy = ph / 2;
  const rx = pw / 2 - 3;
  const ry = ph / 2 - 3;
  // feed pipes behind
  ctx.fillStyle = css(m.darkFront);
  ctx.fillRect(cx + rx * 0.4, 0, 5, cy);
  drawCylinder(ctx, cx, cy, rx, ry, 0, 10, m.metalFront, m.metalTop);
  // liquid tank
  const lrx = rx * 0.86;
  const lry = ry * 0.86;
  withGlow(ctx, accent, 14, () => {
    cylSidePath(ctx, cx, cy, lrx, lry, 10, 38);
    const g = ctx.createLinearGradient(cx - lrx, 0, cx + lrx, 0);
    g.addColorStop(0, css(shade(accent, -0.6)));
    g.addColorStop(0.3, css(shade(accent, 0.1)));
    g.addColorStop(0.55, css(accent));
    g.addColorStop(1, css(shade(accent, -0.68)));
    ctx.fillStyle = g;
    ctx.fill();
  });
  // glass reflections
  ctx.fillStyle = 'rgba(255,255,255,0.26)';
  ctx.fillRect(cx - lrx * 0.62, cy - 36 + lry, 2, 22);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(cx - lrx * 0.4, cy - 34 + lry, 1, 18);
  // ring cap + liquid surface
  drawCylinder(ctx, cx, cy, rx * 0.94, ry * 0.94, 38, 44, m.metalFront, m.metalTop);
  ctx.fillStyle = css(shade(accent, 0.25));
  ctx.beginPath();
  ctx.ellipse(cx, cy - 44, rx * 0.74, ry * 0.74, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.ellipse(cx - rx * 0.2, cy - 46, rx * 0.25, ry * 0.12, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawSonar(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  const f = drawBox(ctx, 0, 2, pw, ph - 4, 8, m.metalTop, m.metalFront, { radius: 10 });
  withGlow(ctx, accent, 6, () => {
    ctx.fillStyle = css(accent, 0.7);
    ctx.fillRect(10, f.frontY + 3, pw - 20, 1);
  });
  const d = sonarDish(pw, ph);
  // dish rim (raised)
  ctx.fillStyle = css(m.darkFront);
  ctx.beginPath();
  ctx.ellipse(d.cx, d.cy + 4, d.r + 2, d.r + 2, 0, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(d.cx + d.r * 0.2, d.cy + d.r * 0.2, 1, d.cx, d.cy, d.r);
  g.addColorStop(0, css(shade(m.darkTop, -0.4)));
  g.addColorStop(1, css(shade(m.metalTop, 0.1)));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(d.cx, d.cy, d.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = css(shade(m.trim, 0.3));
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = css(accent, 0.35);
  ctx.lineWidth = 1;
  for (const k of [0.33, 0.66]) {
    ctx.beginPath();
    ctx.arc(d.cx, d.cy, d.r * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(d.cx - d.r, d.cy);
  ctx.lineTo(d.cx + d.r, d.cy);
  ctx.moveTo(d.cx, d.cy - d.r);
  ctx.lineTo(d.cx, d.cy + d.r);
  ctx.stroke();
  // receiver mast
  ctx.fillStyle = css(m.trim);
  ctx.fillRect(d.cx - 1, d.cy - 9, 2, 9);
  withGlow(ctx, accent, 8, () => {
    ctx.fillStyle = css(shade(accent, 0.5));
    ctx.beginPath();
    ctx.arc(d.cx, d.cy - 10, 2.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

export function sonarDish(pw: number, ph: number): { cx: number; cy: number; r: number } {
  const r = Math.min(pw, ph - 4) * 0.4;
  return { cx: pw / 2, cy: 2 - 8 + (ph - 4) / 2 - 4, r };
}

function drawArcade(ctx: CanvasRenderingContext2D, pw: number, ph: number, accent: number): void {
  const L = arcadeLayout(pw, ph);
  const cabTop = 0x2b2347;
  const cabFront = 0x1a1430;
  for (let i = 0; i < L.nc; i++) {
    const x = i * L.cw + 2;
    const w = L.cw - 4;
    const tint = i % 2 === 0 ? accent : 0xff2a6d;
    const body = drawBox(ctx, x, 1, w, L.bodyD, 46, cabTop, cabFront, { radius: 3 });
    // side art stripes
    ctx.fillStyle = css(tint, 0.55);
    ctx.fillRect(x + 1, body.frontY + 10, 1, 34);
    ctx.fillRect(x + w - 2, body.frontY + 10, 1, 34);
    // marquee
    withGlow(ctx, tint, 8, () => {
      ctx.fillStyle = css(shade(tint, 0.2));
      ctx.fillRect(x + 3, body.frontY + 2, w - 6, 6);
    });
    ctx.fillStyle = 'rgba(10,6,20,0.6)';
    for (let k = x + 6; k < x + w - 6; k += 4) ctx.fillRect(k, body.frontY + 4, 2, 2);
    // screen bezel (screen itself is live)
    ctx.fillStyle = '#05030a';
    rr(ctx, x + 4, body.frontY + 11, w - 8, 18, 2);
    ctx.fill();
    ctx.strokeStyle = css(shade(cabTop, 0.3));
    ctx.lineWidth = 1;
    ctx.stroke();
    // control panel
    const panel = drawBox(ctx, x, 1 + L.bodyD, w, ph - 2 - L.bodyD, 22, 0x3a3060, 0x221b3a, { radius: 2 });
    const py = panel.topY + panel.d / 2;
    ctx.fillStyle = '#0b0816';
    ctx.beginPath();
    ctx.arc(x + w * 0.3, py, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff2a6d';
    ctx.beginPath();
    ctx.arc(x + w * 0.3, py - 3, 2, 0, Math.PI * 2);
    ctx.fill();
    const btn = [0x00f5d4, 0xffb703, 0xff2a6d];
    btn.forEach((c, k) => {
      ctx.fillStyle = css(c);
      ctx.beginPath();
      ctx.arc(x + w * 0.55 + k * 5, py + (k === 1 ? -1 : 1), 1.7, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = css(tint, 0.7);
    ctx.fillRect(x + 3, panel.frontY + 3, w - 6, 1);
  }
}

export function arcadeScreens(pw: number, ph: number): { x: number; y: number; w: number; h: number; tint: number }[] {
  const L = arcadeLayout(pw, ph);
  const out: { x: number; y: number; w: number; h: number; tint: number }[] = [];
  for (let i = 0; i < L.nc; i++) {
    const x = i * L.cw + 2;
    const w = L.cw - 4;
    const frontY = 1 + L.bodyD - 46;
    out.push({ x: x + 6, y: frontY + 13, w: w - 12, h: 14, tint: i % 2 === 0 ? 0 : 0xff2a6d });
  }
  return out;
}

function drawStage(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, accent: number): void {
  const stageTop = 0x2c1640;
  const stageFront = 0x1b0c27;
  const deck = drawBox(ctx, 0, 2, pw, ph - 4, 10, stageTop, stageFront, { radius: 3 });
  // deck planks
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  for (let x = 12; x < pw; x += 12) ctx.fillRect(x, deck.topY + 1, 1, deck.d - 2);
  withGlow(ctx, accent, 10, () => {
    ctx.fillStyle = css(shade(accent, 0.25));
    ctx.fillRect(2, deck.topY + deck.d - 2, pw - 4, 2);
    ctx.fillRect(2, deck.frontY + deck.h - 3, pw - 4, 1);
  });
  // speakers at the back corners
  for (const sx of [4, pw - 22]) {
    const sp = drawBox(ctx, sx, 4 - 10, 18, 10, 28, m.darkTop, m.darkFront, { radius: 2 });
    ctx.fillStyle = '#05030a';
    ctx.beginPath();
    ctx.arc(sx + 9, sp.frontY + 9, 5, 0, Math.PI * 2);
    ctx.arc(sx + 9, sp.frontY + 21, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = css(m.trim, 0.6);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(sx + 9, sp.frontY + 9, 5, 0, Math.PI * 2);
    ctx.stroke();
  }
  // truss posts + bar
  for (const tx of [26, pw - 30]) drawBox(ctx, tx, 3 - 10, 4, 6, 52, m.metalTop, m.metalFront);
  const bar = drawBox(ctx, 24, 3 - 62, pw - 48, 6, 6, m.metalTop, m.metalFront);
  ctx.strokeStyle = css(shade(m.metalTop, 0.3), 0.8);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 24, k = 0; x < pw - 24; x += 6, k++) {
    ctx.moveTo(x, bar.frontY + (k % 2 === 0 ? 0 : bar.h));
    ctx.lineTo(x + 6, bar.frontY + (k % 2 === 0 ? bar.h : 0));
  }
  ctx.stroke();
  // spotlights hanging under the truss
  const L = stageLayout(pw);
  L.xs.forEach((sx, k) => {
    const lamp = drawBox(ctx, sx - 4, 4 - 46, 8, 5, 8, m.darkTop, m.darkFront, { radius: 1 });
    const c = L.colors[k % L.colors.length]!;
    withGlow(ctx, c, 8, () => {
      ctx.fillStyle = css(shade(c, 0.45));
      ctx.beginPath();
      ctx.arc(sx, lamp.frontY + 5, 2.4, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = css(m.metalFront);
    ctx.fillRect(sx - 0.5, bar.frontY + bar.h, 1, lamp.topY - bar.frontY - bar.h);
  });
}

export function stageSpots(pw: number): { x: number; lensY: number; color: number }[] {
  const L = stageLayout(pw);
  return L.xs.map((x, k) => ({ x, lensY: 4 - 46 + 5 - 8 + 5, color: L.colors[k % L.colors.length]! }));
}

function drawPillar(ctx: CanvasRenderingContext2D, pw: number, ph: number, m: Mat, theme: WorldTheme): void {
  drawBox(ctx, 0, 0, pw, ph, 8, m.metalTop, m.metalFront, { radius: 2 });
  const shaftTop = theme === 'gothic_storm' ? 0x5a4f63 : shade(m.metalTop, -0.1);
  const shaftFront = theme === 'gothic_storm' ? 0x3d3446 : shade(m.metalFront, -0.05);
  const s = drawBox(ctx, 4, 4 - 8, pw - 8, ph - 8, 56, shaftTop, shaftFront, { radius: 3 });
  // fluting
  for (let x = s.x + 3; x < s.x + s.w - 2; x += 4) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(x, s.frontY + 2, 1, s.h - 4);
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(x + 1, s.frontY + 2, 1, s.h - 4);
  }
  if (theme === 'gothic_storm') {
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    for (let y = s.frontY + 8; y < s.frontY + s.h; y += 9) ctx.fillRect(s.x, y, s.w, 1);
    ctx.fillStyle = 'rgba(56,239,125,0.18)';
    ctx.fillRect(s.x + 2, s.frontY + s.h - 7, 6, 5);
  } else if (theme === 'deep_abyss') {
    ctx.fillStyle = 'rgba(180,83,9,0.28)';
    ctx.fillRect(s.x + s.w * 0.6, s.frontY + 10, 2, 26);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let y = s.frontY + 6; y < s.frontY + s.h - 4; y += 12) {
      ctx.fillRect(s.x + 2, y, 1, 1);
      ctx.fillRect(s.x + s.w - 3, y, 1, 1);
    }
  } else {
    const glow = theme === 'neon_night' ? 0xff2a6d : 0x38bdf8;
    withGlow(ctx, glow, 8, () => {
      ctx.fillStyle = css(shade(glow, 0.3));
      if (theme === 'neon_night') {
        ctx.fillRect(s.x, s.frontY + 16, s.w, 2);
        ctx.fillRect(s.x, s.frontY + 38, s.w, 2);
      } else {
        ctx.fillRect(s.x + s.w / 2 - 1, s.frontY + 6, 2, s.h - 12);
      }
    });
  }
  const cap = drawBox(ctx, 0, -64, pw, ph, 8, shade(m.metalTop, 0.08), m.metalFront, { radius: 2 });
  // capital: trim band on the front, inset panel, corner bolts and a ceiling-light socket on top
  ctx.fillStyle = css(shade(m.trim, -0.1), 0.85);
  ctx.fillRect(1, cap.frontY + 2, pw - 2, 2);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(1, cap.frontY + 5, pw - 2, 1);
  const inset = 5;
  ctx.fillStyle = css(shade(m.metalTop, -0.12));
  rr(ctx, inset, cap.topY + inset, pw - inset * 2, cap.d - inset * 2, 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(inset + 0.5, cap.topY + cap.d - inset - 0.5);
  ctx.lineTo(pw - inset - 0.5, cap.topY + cap.d - inset - 0.5);
  ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(inset, cap.topY + inset, pw - inset * 2, 1);
  ctx.fillStyle = 'rgba(203,213,225,0.45)';
  for (const [bx, by] of [
    [2.5, cap.topY + 2.5],
    [pw - 3.5, cap.topY + 2.5],
    [2.5, cap.topY + cap.d - 3.5],
    [pw - 3.5, cap.topY + cap.d - 3.5],
  ] as const) {
    ctx.fillRect(bx, by, 1, 1);
  }
  const lamp = theme === 'gothic_storm' ? 0xc084fc : theme === 'neon_night' ? 0xff2a6d : theme === 'deep_abyss' ? 0x22d3ee : 0x38bdf8;
  withGlow(ctx, lamp, 6, () => {
    ctx.fillStyle = css(shade(lamp, 0.35), 0.9);
    ctx.beginPath();
    ctx.ellipse(pw / 2, cap.topY + cap.d / 2, Math.min(5, pw / 6), Math.min(3.5, cap.d / 6), 0, 0, Math.PI * 2);
    ctx.fill();
  });
}

/* ------------------------------------------------------------------ */
/* Live overlays (animated parts on top of the baked body)            */
/* ------------------------------------------------------------------ */

export function createPropLive(
  scene: Phaser.Scene,
  p: PropDef,
  depth: number,
  items: AnimatedWorldItem[],
  created: Phaser.GameObjects.GameObject[],
): void {
  const gx = p.col * T;
  const gy = p.row * T;
  const pw = p.w * T;
  const ph = p.h * T;
  const D = depth + 0.02;
  const add = <O extends Phaser.GameObjects.GameObject>(o: O): O => {
    created.push(o);
    return o;
  };

  switch (p.kind) {
    case 'holo_table': {
      const accent = p.glowColor ?? 0x00f5d4;
      const ex = gx + pw / 2;
      const ey = gy + 2 - 16 + (ph - 4) / 2;
      const hy = ey - Math.min(22, ph * 0.3) - 6;
      // Anchored at the emitter (drawn in local coords) so camera culling, which reads obj.x/y, sees
      // the beam where it actually is.
      const beam = add(scene.add.graphics({ x: ex, y: ey }).setDepth(D).setBlendMode(Phaser.BlendModes.ADD));
      const R = Math.min(pw * 0.22, 26);
      const bh = hy - ey;
      beam.fillStyle(accent, 0.16);
      beam.fillPoints(
        [
          new Phaser.Geom.Point(-3, 0),
          new Phaser.Geom.Point(3, 0),
          new Phaser.Geom.Point(R, bh),
          new Phaser.Geom.Point(-R, bh),
        ],
        true,
      );
      const holo = add(
        scene.add
          .ellipse(ex, hy, R * 2.2, R * 0.9, accent, 0.2)
          .setDepth(D + 0.001)
          .setBlendMode(Phaser.BlendModes.ADD),
      );
      const rad = Math.max(9, Math.min(20, Math.min(pw, ph) * 0.2));
      const spinner = add(scene.add.graphics({ x: ex, y: hy - rad * 0.4 }).setDepth(D + 0.002));
      spinner.setBlendMode(Phaser.BlendModes.ADD);
      spinner.lineStyle(1.5, accent, 0.95);
      spinner.strokeCircle(0, 0, rad);
      spinner.strokeEllipse(0, 0, rad * 2, rad * 0.75);
      spinner.strokeEllipse(0, 0, rad * 0.75, rad * 2);
      spinner.lineBetween(-rad, 0, rad, 0);
      spinner.fillStyle(0xffffff, 0.9);
      spinner.fillCircle(0, 0, 2.2);
      items.push({ kind: 'pulse', obj: beam, baseAlpha: 0.85, speed: 2.6 });
      items.push({ kind: 'pulse', obj: holo, baseAlpha: 0.22, speed: 3.4 });
      items.push({ kind: 'spin', obj: spinner, speed: 1.1 });
      break;
    }
    case 'reactor_core': {
      const accent = p.glowColor ?? 0xa855f7;
      const cx = gx + pw / 2;
      const cy = gy + ph / 2 - 30;
      const rx = pw / 2 - 2;
      const R = Math.min(pw, ph) / 2 - 2;
      const core = add(
        scene.add
          .ellipse(cx, cy, rx * 0.95, 34, accent, 0.4)
          .setDepth(D)
          .setBlendMode(Phaser.BlendModes.ADD),
      );
      const ringA = add(scene.add.graphics({ x: cx, y: cy }).setDepth(D + 0.001));
      ringA.lineStyle(2.5, accent, 0.85);
      ringA.beginPath();
      ringA.arc(0, 0, R * 0.82, 0, Math.PI * 1.35);
      ringA.strokePath();
      const ringB = add(scene.add.graphics({ x: cx, y: cy + 6 }).setDepth(D + 0.002));
      ringB.lineStyle(2, 0x38bdf8, 0.85);
      ringB.beginPath();
      ringB.arc(0, 0, R * 0.64, Math.PI * 0.4, Math.PI * 1.75);
      ringB.strokePath();
      const arcs = add(scene.add.graphics().setDepth(D + 0.003));
      items.push({ kind: 'pulse', obj: core, baseAlpha: 0.38, speed: 5.5 });
      items.push({ kind: 'spin', obj: ringA, speed: 2.1 });
      items.push({ kind: 'spin', obj: ringB, speed: -2.8 });
      items.push({ kind: 'reactor_arcs', gfx: arcs, cx, cy, r: R * 0.74, color: accent });
      break;
    }
    case 'cryo_pod': {
      const accent = p.glowColor ?? 0x00f5d4;
      const frontY = -4 + (ph - 6) - 44;
      const gyy = gy + frontY + 5;
      const glass = add(
        scene.add
          .rectangle(gx + pw / 2, gyy + 15, pw - 18, 28, accent, 0.12)
          .setDepth(D)
          .setBlendMode(Phaser.BlendModes.ADD),
      );
      items.push({ kind: 'pulse', obj: glass, baseAlpha: 0.12, speed: 1.8, phase: p.col });
      items.push({ kind: 'bubble_box', x: gx + 11, y: gyy + 27, w: pw - 22, h: 24, color: accent, timer: Math.random(), depth: D + 0.001 });
      break;
    }
    case 'server_rack': {
      const L = rackLayout(pw);
      const frontY = 2 + (ph - 4) - 50;
      const accent = p.glowColor ?? 0x38bdf8;
      const cols = [accent, 0x38ef7d, 0xffb703];
      const leds: Phaser.GameObjects.Rectangle[] = [];
      for (let i = 0; i < L.n; i++) {
        const x = gx + i * (L.rw + L.gap);
        for (let row = 0; row < 6; row++) {
          const by = gy + frontY + 5 + row * 7;
          leds.push(add(scene.add.rectangle(x + 6, by + 2, 3, 2, cols[(i + row) % 3]!, 0.95).setOrigin(0, 0).setDepth(D)));
        }
      }
      items.push({ kind: 'led_blink', rects: leds, phase: Math.random() * 10 });
      break;
    }
    case 'console_wide': {
      const L = consoleLayout(pw);
      const bankFrontY = 5 - 18 + 7 - 24;
      const leds: Phaser.GameObjects.Rectangle[] = [];
      for (let i = 0; i < L.ns; i++) {
        const sx = gx + 5 + i * L.sw + 1;
        const sw = L.sw - 2;
        const sy = gy + bankFrontY + 2;
        leds.push(add(scene.add.rectangle(sx + 3, sy + 4, Math.max(5, sw - 10), 2, 0xffffff, 0.85).setOrigin(0, 0.5).setDepth(D)));
        leds.push(add(scene.add.rectangle(sx + 3, sy + 7, Math.max(4, (sw - 10) * 0.55), 1, 0xffffff, 0.7).setOrigin(0, 0.5).setDepth(D)));
      }
      items.push({ kind: 'led_blink', rects: leds, phase: Math.random() * 10 });
      break;
    }
    case 'cargo_crate': {
      const cells = crateCells(p);
      if (cells.length < 2) break;
      let best = cells[0]!;
      for (const c of cells) if (c.h > best.h) best = c;
      const bx = gx + best.x + best.w / 2;
      const by = gy + best.y + best.d / 2 - best.h;
      const beacon = add(scene.add.circle(bx, by, 2.2, 0xffb703, 0.9).setDepth(D));
      const halo = add(scene.add.circle(bx, by, 7, 0xffb703, 0.25).setDepth(D).setBlendMode(Phaser.BlendModes.ADD));
      items.push({ kind: 'pulse', obj: beacon, baseAlpha: 0.75, speed: 4 });
      items.push({ kind: 'pulse', obj: halo, baseAlpha: 0.2, speed: 4 });
      break;
    }
    case 'power_breaker': {
      const L = breakerLayout(pw);
      const frontY = 2 + (ph - 4) - 38;
      const leds: Phaser.GameObjects.Rectangle[] = [];
      for (let i = 0; i < L.nb; i++) {
        const lx = gx + 4 + i * L.uw + 2 + (L.uw - 4) / 2;
        leds.push(add(scene.add.rectangle(lx, gy + frontY + 12, 4, 3, i % 4 === 3 ? 0xff2a6d : 0x38ef7d, 0.95).setDepth(D)));
      }
      items.push({ kind: 'led_blink', rects: leds, phase: Math.random() * 10 });
      break;
    }
    case 'bookshelf_arcane': {
      const accent = p.glowColor ?? 0xf59e0b;
      const topY = 2 - 56;
      const ry = gy + topY + (ph - 4) / 2;
      const rune = add(
        scene.add
          .ellipse(gx + pw / 2, ry, 26, 18, accent, 0.22)
          .setDepth(D)
          .setBlendMode(Phaser.BlendModes.ADD),
      );
      items.push({ kind: 'pulse', obj: rune, baseAlpha: 0.2, speed: 2.2 });
      candleXs(pw).forEach((cx, k) => {
        const fx = gx + cx;
        const fy = ry - 8;
        const flame = add(scene.add.ellipse(fx, fy, 2.6, 4, 0xffd27a, 0.95).setDepth(D + 0.001));
        const glow = add(scene.add.circle(fx, fy, 6, 0xffa94d, 0.28).setDepth(D).setBlendMode(Phaser.BlendModes.ADD));
        items.push({ kind: 'flicker', obj: flame, baseAlpha: 0.95, phase: k * 2.1 + p.col });
        items.push({ kind: 'flicker', obj: glow, baseAlpha: 0.28, phase: k * 2.1 + p.col });
      });
      break;
    }
    case 'bio_vat': {
      const accent = p.glowColor ?? 0x38ef7d;
      const cx = gx + pw / 2;
      const cy = gy + ph / 2;
      const rx = pw / 2 - 3;
      const vat = add(
        scene.add
          .ellipse(cx, cy - 22, rx * 1.4, 26, accent, 0.3)
          .setDepth(D)
          .setBlendMode(Phaser.BlendModes.ADD),
      );
      items.push({ kind: 'pulse', obj: vat, baseAlpha: 0.28, speed: 3.2 });
      items.push({ kind: 'bubble_box', x: cx - rx * 0.55, y: cy - 10, w: rx * 1.1, h: 30, color: accent, timer: Math.random(), depth: D + 0.001 });
      break;
    }
    case 'sonar_dish': {
      const accent = p.glowColor ?? 0x00f5d4;
      const d = sonarDish(pw, ph);
      const cx = gx + d.cx;
      const cy = gy + d.cy;
      const ping = add(scene.add.circle(cx, cy, d.r * 0.85, accent, 0.18).setDepth(D).setBlendMode(Phaser.BlendModes.ADD));
      const sweep = add(scene.add.graphics({ x: cx, y: cy }).setDepth(D + 0.001));
      sweep.setBlendMode(Phaser.BlendModes.ADD);
      sweep.fillStyle(accent, 0.22);
      sweep.slice(0, 0, d.r * 0.94, -0.6, 0, false);
      sweep.fillPath();
      sweep.lineStyle(2, accent, 0.95);
      sweep.lineBetween(0, 0, d.r * 0.94, 0);
      items.push({ kind: 'pulse', obj: ping, baseAlpha: 0.16, speed: 4 });
      items.push({ kind: 'spin', obj: sweep, speed: 2.2 });
      break;
    }
    case 'arcade_cab': {
      const accent = p.glowColor ?? 0x00f5d4;
      arcadeScreens(pw, ph).forEach((s, k) => {
        const scr = add(
          scene.add
            .rectangle(gx + s.x, gy + s.y, s.w, s.h, s.tint || accent, 0.8)
            .setOrigin(0, 0)
            .setDepth(D),
        );
        items.push({ kind: 'flicker', obj: scr, baseAlpha: 0.8, phase: k * 1.7 + p.col });
      });
      break;
    }
    case 'stage_lights': {
      stageSpots(pw).forEach((s, k) => {
        const lx = gx + s.x;
        const ly = gy + s.lensY;
        const groundY = gy + ph + 22 + (k % 2) * 10;
        const len = groundY - ly;
        // pivot on the lamp so the beam sweeps across the floor
        const cone = add(
          scene.add
            .image(lx, ly, SHAFT_TEXTURE)
            .setOrigin(0.5, 0)
            .setTint(s.color)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setDepth(SHAFT_DEPTH)
            .setScale(52 / 96, len / 192)
            .setAlpha(0.3),
        );
        items.push({ kind: 'sway', obj: cone, base: 0, amp: 0.1, speed: 0.9 + k * 0.23, phase: k * 1.3, baseAlpha: 0.3 });
        const spot = add(
          scene.add
            .ellipse(lx, groundY - 4, 46, 18, s.color, 0.2)
            .setDepth(4)
            .setBlendMode(Phaser.BlendModes.ADD),
        );
        items.push({ kind: 'pulse', obj: spot, baseAlpha: 0.2, speed: 2.5 + k * 0.6 });
      });
      break;
    }
    case 'med_scanner': {
      const accent = p.glowColor ?? 0x38ef7d;
      const cx = gx + pw / 2;
      const cy = gy + ph / 2 - 3;
      const pad = add(scene.add.ellipse(cx, cy, pw * 0.56, ph * 0.46, accent, 0.24).setDepth(3).setBlendMode(Phaser.BlendModes.ADD));
      const cross = add(scene.add.graphics({ x: cx, y: cy }).setDepth(3.1));
      cross.lineStyle(1.5, accent, 0.75);
      cross.lineBetween(-10, 0, 10, 0);
      cross.lineBetween(0, -10, 0, 10);
      cross.strokeCircle(0, 0, 5);
      items.push({ kind: 'pulse', obj: pad, baseAlpha: 0.24, speed: 3.1 });
      items.push({ kind: 'spin', obj: cross, speed: 0.9 });
      break;
    }
    default:
      break;
  }
}

/** Mixed colour used for the glow pool under emissive props (baked). */
export function propGlow(p: PropDef): { color: number; strength: number } | null {
  switch (p.kind) {
    case 'reactor_core':
      return { color: p.glowColor ?? 0xa855f7, strength: 0.3 };
    case 'holo_table':
    case 'bio_vat':
    case 'cryo_pod':
    case 'med_scanner':
    case 'sonar_dish':
      return { color: p.glowColor ?? 0x00f5d4, strength: 0.16 };
    case 'console_wide':
    case 'arcade_cab':
    case 'stage_lights':
      return { color: mix(p.glowColor ?? 0x00f5d4, 0xffffff, 0.1), strength: 0.14 };
    case 'power_breaker':
      return { color: p.glowColor ?? 0xffb703, strength: 0.1 };
    default:
      return null;
  }
}
