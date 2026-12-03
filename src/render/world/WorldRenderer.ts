import Phaser from 'phaser';
import { loadPrefs, TILE_SIZE } from '../../config';
import type { DoorDef, FloorPattern, MapDef, PropDef } from '../../content/maps/types';
import { getActiveSeason } from '../../content/season';
import { buildNavGrid, tileCenter, type NavGrid } from '../../game/collision';
import { ensureSharedWorldTextures } from '../pixel/SpriteForge';
import { UITheme } from '../ui/Theme';

function hexCss(num: number): string {
  return `#${num.toString(16).padStart(6, '0')}`;
}

export type AnimatedWorldItem =
  | { kind: 'pulse'; obj: Phaser.GameObjects.Arc | Phaser.GameObjects.Ellipse; baseAlpha: number; speed: number }
  | { kind: 'spin'; obj: Phaser.GameObjects.Graphics | Phaser.GameObjects.Container; speed: number }
  | { kind: 'reactor_arcs'; gfx: Phaser.GameObjects.Graphics; cx: number; cy: number; r: number; color: number }
  | { kind: 'led_blink'; rects: Phaser.GameObjects.Rectangle[]; phase: number }
  | { kind: 'bubble_box'; x: number; y: number; w: number; h: number; color: number; timer: number };

export type BuiltWorld = {
  nav: NavGrid;
  worldW: number;
  worldH: number;
  ventSprites: Map<string, Phaser.GameObjects.Image>;
  cameraSprites: Phaser.GameObjects.Image[];
  doorGraphics: Map<string, Phaser.GameObjects.Graphics>;
  taskMarkers: Map<string, Phaser.GameObjects.Container>;
  sabotageMarkers: Map<string, Phaser.GameObjects.Container>;
  surveillanceMarker: Phaser.GameObjects.Container;
  emergencyMarker: Phaser.GameObjects.Container;
  animatedItems: AnimatedWorldItem[];
  ambientTimer: number;
  updateAnimations: (scene: Phaser.Scene, map: MapDef, clock: number, dt: number) => void;
  destroy: () => void;
};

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
  const T = TILE_SIZE;
  const checker = (c + r) % 2 === 0;
  ctx.fillStyle = hexCss(checker ? tint : tintAlt);
  ctx.fillRect(x, y, T, T);

  switch (pattern) {
    case 'deck_metal': {
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(x + 1, y + 1, T - 2, 1);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(x, y + T - 1, T, 1);
      ctx.fillRect(x + T - 1, y, 1, T);
      if ((c + r * 2) % 3 === 0) {
        ctx.fillStyle = 'rgba(148,163,184,0.35)';
        ctx.fillRect(x + 3, y + 3, 2, 2);
        ctx.fillRect(x + T - 5, y + T - 5, 2, 2);
      }
      break;
    }
    case 'lab_hex': {
      ctx.fillStyle = 'rgba(0, 245, 212, 0.07)';
      ctx.fillRect(x, y, T, 1);
      ctx.fillRect(x, y, 1, T);
      if ((c * 3 + r * 5) % 7 === 0) {
        ctx.fillStyle = 'rgba(0, 245, 212, 0.14)';
        ctx.fillRect(x + 8, y + 8, 8, 8);
      }
      break;
    }
    case 'grate_dark': {
      ctx.fillStyle = 'rgba(4, 6, 14, 0.55)';
      for (let gy = 4; gy < T - 2; gy += 6) {
        ctx.fillRect(x + 3, y + gy, T - 6, 3);
      }
      ctx.fillStyle = 'rgba(148, 163, 184, 0.16)';
      ctx.fillRect(x, y, T, 1);
      break;
    }
    case 'marble_obsidian': {
      ctx.fillStyle = 'rgba(192, 132, 252, 0.08)';
      if (r % 2 === 0) ctx.fillRect(x, y, T, 1);
      if ((c + Math.floor(r / 2)) % 2 === 0) ctx.fillRect(x, y, 1, T);
      if ((c * 11 + r * 7) % 13 === 0) {
        ctx.fillStyle = 'rgba(232, 121, 249, 0.12)';
        ctx.fillRect(x + 5, y + 9, 10, 1);
        ctx.fillRect(x + 11, y + 10, 6, 1);
      }
      break;
    }
    case 'wood_arcane': {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.fillRect(x, y + 7, T, 1);
      ctx.fillRect(x, y + 15, T, 1);
      ctx.fillRect(x, y + 23, T, 1);
      if ((c + r) % 3 === 0) ctx.fillRect(x + 12, y, 1, 8);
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
      ctx.fillStyle = 'rgba(3, 12, 20, 0.35)';
      ctx.fillRect(x, y + T - 2, T, 2);
      break;
    }
    case 'hazard_bay': {
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x, y + T - 1, T, 1);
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
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x, y + T - 1, T, 1);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.07)';
      ctx.fillRect(x + 10, y + 10, 4, 4);
      break;
    }
  }
}

function bakeMapCanvas(map: MapDef, nav: NavGrid): HTMLCanvasElement {
  const T = TILE_SIZE;
  const worldW = map.cols * T;
  const worldH = map.rows * T;
  const canvas = document.createElement('canvas');
  canvas.width = worldW;
  canvas.height = worldH;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = hexCss(map.wallPalette.voidBg);
  ctx.fillRect(0, 0, worldW, worldH);

  let seed = map.id === 'helios' ? 1337 : map.id === 'erebus' ? 4201 : 9001;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 460; i++) {
    const sx = Math.floor(rand() * worldW);
    const sy = Math.floor(rand() * worldH);
    const sz = rand() > 0.84 ? 2 : 1;
    if (map.backdrop === 'space_eclipse') {
      ctx.fillStyle = rand() > 0.8 ? '#ff4d7d' : rand() > 0.5 ? '#93c5fd' : '#e2e8f0';
    } else if (map.backdrop === 'gothic_storm') {
      ctx.fillStyle = rand() > 0.7 ? '#c084fc' : '#64748b';
    } else {
      ctx.fillStyle = rand() > 0.65 ? '#00f5d4' : '#0284c7';
    }
    ctx.fillRect(sx, sy, sz, sz);
  }

  const isFloor = (c: number, r: number): boolean => {
    if (c < 0 || r < 0 || c >= map.cols || r >= map.rows) return false;
    return nav.floor[r * map.cols + c] === 1;
  };

  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      if (!isFloor(c, r)) continue;
      const x = c * T;
      const y = r * T;
      const rIdx = nav.roomIdx[r * map.cols + c] ?? -1;
      const rm = rIdx >= 0 ? map.rooms[rIdx] : undefined;
      if (rm) {
        drawFloorTile(ctx, rm.floor, c, r, x, y, rm.tint, rm.tintAlt);
      } else {
        drawFloorTile(ctx, 'corridor_tech', c, r, x, y, 0x162033, 0x131b2c);
      }

      if (!isFloor(c, r - 1)) {
        ctx.fillStyle = 'rgba(2, 4, 12, 0.52)';
        ctx.fillRect(x, y, T, 7);
        ctx.fillStyle = 'rgba(2, 4, 12, 0.24)';
        ctx.fillRect(x, y + 7, T, 5);
      }
      if (!isFloor(c - 1, r)) {
        ctx.fillStyle = 'rgba(2, 4, 12, 0.32)';
        ctx.fillRect(x, y, 4, T);
      }
    }
  }

  const touchesFloor = (c: number, r: number): boolean => {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dc === 0 && dr === 0) continue;
        if (isFloor(c + dc, r + dr)) return true;
      }
    }
    return false;
  };

  for (let r = 0; r < map.rows; r++) {
    for (let c = 0; c < map.cols; c++) {
      if (isFloor(c, r)) continue;
      const x = c * T;
      const y = r * T;
      const southIsFloor = isFloor(c, r + 1);
      const nearFloor = touchesFloor(c, r) || touchesFloor(c, r + 1);
      if (!nearFloor) continue;

      if (southIsFloor) {
        ctx.fillStyle = hexCss(map.wallPalette.wallTop);
        ctx.fillRect(x, y, T, 6);
        ctx.fillStyle = hexCss(map.wallPalette.wallTopTrim);
        ctx.fillRect(x, y + 5, T, 2);

        ctx.fillStyle = hexCss(c % 2 === 0 ? map.wallPalette.wallFace : map.wallPalette.wallFaceDark);
        ctx.fillRect(x, y + 7, T, T - 10);

        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(x + T - 1, y + 7, 1, T - 10);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x + 3, y + 10, 2, 2);

        ctx.fillStyle = '#090d18';
        ctx.fillRect(x, y + T - 3, T, 3);
        ctx.fillStyle = hexCss(map.wallPalette.baseboard);
        ctx.fillRect(x + 2, y + T - 2, T - 4, 1);
      } else {
        ctx.fillStyle = hexCss(map.wallPalette.wallTop);
        ctx.fillRect(x, y, T, T);
        if (isFloor(c, r - 1)) {
          ctx.fillStyle = hexCss(map.wallPalette.wallTopTrim);
          ctx.fillRect(x, y, T, 3);
        }
        if (isFloor(c - 1, r)) {
          ctx.fillStyle = hexCss(map.wallPalette.wallTopTrim);
          ctx.fillRect(x, y, 2, T);
        }
        if (isFloor(c + 1, r)) {
          ctx.fillStyle = hexCss(map.wallPalette.wallTopTrim);
          ctx.fillRect(x + T - 2, y, 2, T);
        }
      }
    }
  }

  for (const sens of map.sensors) {
    const sx = sens.col * T;
    const sy = sens.row * T;
    const sw = sens.w * T;
    const sh = sens.h * T;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.fillRect(sx, sy, sw, sh);
    ctx.fillStyle = '#38bdf8';
    if (sens.w >= sens.h) {
      ctx.fillRect(sx, sy + Math.floor(sh / 2), sw, 2);
    } else {
      ctx.fillRect(sx + Math.floor(sw / 2), sy, 2, sh);
    }
  }

  return canvas;
}

function createPropObject(
  scene: Phaser.Scene,
  prop: PropDef,
  animatedItems: AnimatedWorldItem[],
): Phaser.GameObjects.Container {
  const T = TILE_SIZE;
  const px = prop.col * T;
  const py = prop.row * T;
  const pw = prop.w * T;
  const ph = prop.h * T;

  const g = scene.add.graphics();
  const children: Phaser.GameObjects.GameObject[] = [g];

  if (prop.kind !== 'window_pano' && prop.kind !== 'med_scanner') {
    g.fillStyle(0x02040a, 0.52);
    g.fillRoundedRect(3, 5, pw, ph, 5);
  }

  switch (prop.kind) {
    case 'window_pano': {
      g.fillStyle(0x050816, 0.96);
      g.fillRoundedRect(0, -T + 8, pw, T - 10, 3);
      g.fillStyle(0x38bdf8, 0.22);
      g.fillRect(3, -T + 10, pw - 6, 4);
      const flare = scene.add.circle(pw * 0.72, -T + 14, 5, 0xff2a6d, 0.65);
      const disc = scene.add.circle(pw * 0.72 + 1, -T + 14, 3.2, 0x050816, 1);
      g.lineStyle(2, 0x475569, 1);
      g.strokeRoundedRect(0, -T + 8, pw, T - 10, 3);
      children.push(flare, disc);
      animatedItems.push({ kind: 'pulse', obj: flare, baseAlpha: 0.55, speed: 2.8 });
      break;
    }
    case 'holo_table': {
      const accent = prop.glowColor ?? 0x00f5d4;
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(0, 4, pw, ph - 4, 10);
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(4, 2, pw - 8, ph - 10, 8);
      g.lineStyle(2, accent, 0.85);
      g.strokeRoundedRect(6, 5, pw - 12, ph - 16, 6);

      // Rotating wireframe holographic station ring hovering over table!
      const holo = scene.add.ellipse(pw / 2, ph / 2 - 4, pw * 0.58, ph * 0.44, accent, 0.22);
      const spinner = scene.add.graphics({ x: pw / 2, y: ph / 2 - 8 });
      spinner.lineStyle(1.8, accent, 0.9);
      spinner.strokeCircle(0, 0, 16);
      spinner.lineBetween(-16, 0, 16, 0);
      spinner.lineBetween(0, -16, 0, 16);
      spinner.fillStyle(0xffffff, 0.9);
      spinner.fillCircle(0, 0, 3);

      children.push(holo, spinner);
      animatedItems.push({ kind: 'pulse', obj: holo, baseAlpha: 0.24, speed: 3.4 });
      animatedItems.push({ kind: 'spin', obj: spinner, speed: 1.25 });
      break;
    }
    case 'reactor_core': {
      const accent = prop.glowColor ?? 0xa855f7;
      const rad = Math.min(pw, ph) * 0.46;
      g.fillStyle(0x111827, 1);
      g.fillCircle(pw / 2, ph / 2, rad);
      g.lineStyle(3, 0x475569, 1);
      g.strokeCircle(pw / 2, ph / 2, rad);

      // Counter-spinning plasma containment rings + crackling arcs!
      const ringA = scene.add.graphics({ x: pw / 2, y: ph / 2 });
      ringA.lineStyle(2.5, accent, 0.85);
      ringA.beginPath();
      ringA.arc(0, 0, rad * 0.78, 0, Math.PI * 1.35);
      ringA.strokePath();

      const ringB = scene.add.graphics({ x: pw / 2, y: ph / 2 });
      ringB.lineStyle(2, 0x38bdf8, 0.85);
      ringB.beginPath();
      ringB.arc(0, 0, rad * 0.56, Math.PI * 0.4, Math.PI * 1.75);
      ringB.strokePath();

      const core = scene.add.circle(pw / 2, ph / 2, rad * 0.42, accent, 0.82);
      const inner = scene.add.circle(pw / 2, ph / 2, rad * 0.2, 0xffffff, 0.95);
      const arcs = scene.add.graphics();

      children.push(ringA, ringB, core, inner, arcs);
      animatedItems.push({ kind: 'spin', obj: ringA, speed: 2.1 });
      animatedItems.push({ kind: 'spin', obj: ringB, speed: -2.8 });
      animatedItems.push({ kind: 'pulse', obj: core, baseAlpha: 0.68, speed: 5.5 });
      animatedItems.push({ kind: 'reactor_arcs', gfx: arcs, cx: pw / 2, cy: ph / 2, r: rad * 0.85, color: accent });
      break;
    }
    case 'cryo_pod': {
      const accent = prop.glowColor ?? 0x00f5d4;
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(2, 0, pw - 4, ph, 8);
      g.fillStyle(accent, 0.35);
      g.fillRoundedRect(6, 6, pw - 12, ph - 16, 6);
      g.fillStyle(0xe2e8f0, 0.55);
      g.fillRect(8, 10, 4, ph - 26);
      g.lineStyle(2, 0x64748b, 1);
      g.strokeRoundedRect(2, 0, pw - 4, ph, 8);
      animatedItems.push({
        kind: 'bubble_box',
        x: px + 10,
        y: py + ph - 16,
        w: pw - 20,
        h: ph - 22,
        color: accent,
        timer: Math.random() * 0.8,
      });
      break;
    }
    case 'med_scanner': {
      g.fillStyle(0x0f172a, 0.9);
      g.fillEllipse(pw / 2, ph / 2, pw - 4, ph - 8);
      g.lineStyle(2, 0x38ef7d, 0.8);
      g.strokeEllipse(pw / 2, ph / 2, pw - 8, ph - 12);
      const pad = scene.add.ellipse(pw / 2, ph / 2, pw * 0.56, ph * 0.48, 0x38ef7d, 0.24);
      const cross = scene.add.graphics({ x: pw / 2, y: ph / 2 });
      cross.lineStyle(1.5, 0x38ef7d, 0.7);
      cross.lineBetween(-10, 0, 10, 0);
      cross.lineBetween(0, -10, 0, 10);
      children.push(pad, cross);
      animatedItems.push({ kind: 'pulse', obj: pad, baseAlpha: 0.24, speed: 3.1 });
      animatedItems.push({ kind: 'spin', obj: cross, speed: 0.9 });
      break;
    }
    case 'console_wide': {
      const accent = prop.glowColor ?? 0x00f5d4;
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(0, 2, pw, ph - 2, 5);
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(2, 0, pw - 4, ph - 10, 4);
      const screens = Math.max(2, Math.floor(pw / 26));
      const sw = (pw - 12) / screens;
      const leds: Phaser.GameObjects.Rectangle[] = [];
      for (let i = 0; i < screens; i++) {
        g.fillStyle(accent, 0.75);
        g.fillRoundedRect(6 + i * sw + 2, 4, sw - 4, Math.min(14, ph - 18), 2);
        const bar = scene.add.rectangle(6 + i * sw + 8, 9, Math.max(6, sw - 16), 3, 0xffffff, 0.85).setOrigin(0, 0.5);
        leds.push(bar);
        children.push(bar);
      }
      animatedItems.push({ kind: 'led_blink', rects: leds, phase: Math.random() * 10 });
      break;
    }
    case 'server_rack': {
      g.fillStyle(0x0f172a, 1);
      g.fillRoundedRect(0, 0, pw, ph, 4);
      g.lineStyle(1.5, 0x334155, 1);
      g.strokeRoundedRect(0, 0, pw, ph, 4);
      const leds: Phaser.GameObjects.Rectangle[] = [];
      for (let x = 6; x < pw - 6; x += 10) {
        const l1 = scene.add.rectangle(x, 7, 4, 2, 0x38bdf8, 0.95).setOrigin(0, 0.5);
        const l2 = scene.add.rectangle(x, 14, 3, 2, 0xffb703, 0.95).setOrigin(0, 0.5);
        leds.push(l1, l2);
        children.push(l1, l2);
      }
      animatedItems.push({ kind: 'led_blink', rects: leds, phase: Math.random() * 10 });
      break;
    }
    case 'cargo_crate': {
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(0, 0, pw, ph, 4);
      g.fillStyle(0x475569, 1);
      g.fillRoundedRect(2, 2, pw - 4, ph - 10, 3);
      g.fillStyle(0xf59e0b, 0.85);
      g.fillRect(6, ph - 7, pw - 12, 3);
      g.lineStyle(1.5, 0x0f172a, 1);
      g.strokeRoundedRect(0, 0, pw, ph, 4);
      break;
    }
    case 'power_breaker': {
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(0, 0, pw, ph, 4);
      g.fillStyle(0xf59e0b, 0.9);
      g.fillRect(4, 3, pw - 8, 4);
      const leds: Phaser.GameObjects.Rectangle[] = [];
      for (let x = 8; x < pw - 8; x += 14) {
        g.fillStyle(0x0f172a, 1);
        g.fillRect(x, 11, 8, ph - 16);
        const diode = scene.add.rectangle(x + 4, 16, 4, 4, 0x38ef7d, 0.95);
        leds.push(diode);
        children.push(diode);
      }
      animatedItems.push({ kind: 'led_blink', rects: leds, phase: Math.random() * 10 });
      break;
    }
    case 'bookshelf_arcane': {
      g.fillStyle(0x2b1d28, 1);
      g.fillRoundedRect(0, 0, pw, ph, 3);
      const colors = [0xf59e0b, 0xa855f7, 0x38bdf8, 0xf43f5e, 0x38ef7d];
      for (let x = 5; x < pw - 6; x += 7) {
        g.fillStyle(colors[x % colors.length]!, 0.85);
        g.fillRect(x, 5, 4, 12);
        g.fillRect(x, 22, 4, 12);
      }
      g.lineStyle(1.5, 0x78350f, 1);
      g.strokeRoundedRect(0, 0, pw, ph, 3);
      break;
    }
    case 'bio_vat': {
      const accent = prop.glowColor ?? 0x38ef7d;
      g.fillStyle(0x132a2e, 1);
      g.fillCircle(pw / 2, ph / 2, Math.min(pw, ph) * 0.45);
      const vat = scene.add.circle(pw / 2, ph / 2, Math.min(pw, ph) * 0.34, accent, 0.55);
      children.push(vat);
      animatedItems.push({ kind: 'pulse', obj: vat, baseAlpha: 0.48, speed: 3.2 });
      animatedItems.push({
        kind: 'bubble_box',
        x: px + pw * 0.28,
        y: py + ph * 0.72,
        w: pw * 0.44,
        h: ph * 0.45,
        color: accent,
        timer: Math.random(),
      });
      g.lineStyle(2.5, 0x475569, 1);
      g.strokeCircle(pw / 2, ph / 2, Math.min(pw, ph) * 0.45);
      break;
    }
    case 'sonar_dish': {
      const rad = Math.min(pw, ph) * 0.38;
      g.fillStyle(0x0f2436, 1);
      g.fillRoundedRect(0, 2, pw, ph - 2, 10);
      g.lineStyle(2, 0x00f5d4, 0.8);
      g.strokeCircle(pw / 2, ph / 2, rad);
      g.strokeCircle(pw / 2, ph / 2, rad * 0.5);

      // Rotating live acoustic sweep arm!
      const sweep = scene.add.graphics({ x: pw / 2, y: ph / 2 });
      sweep.lineStyle(2.5, 0x00f5d4, 0.95);
      sweep.lineBetween(0, 0, rad, 0);
      sweep.fillStyle(0x00f5d4, 0.22);
      sweep.slice(0, 0, rad, -0.55, 0, false);
      sweep.fillPath();

      const ping = scene.add.circle(pw / 2, ph / 2, rad * 0.82, 0x00f5d4, 0.22);
      children.push(ping, sweep);
      animatedItems.push({ kind: 'pulse', obj: ping, baseAlpha: 0.22, speed: 4.0 });
      animatedItems.push({ kind: 'spin', obj: sweep, speed: 2.2 });
      break;
    }
    case 'arcade_cab': {
      const accent = prop.glowColor ?? 0x00f5d4;
      g.fillStyle(0x161124, 1);
      g.fillRoundedRect(0, 0, pw, ph, 5);
      g.lineStyle(2, accent, 0.9);
      g.strokeRoundedRect(2, 2, pw - 4, ph - 4, 4);
      const cabs = Math.max(1, Math.floor(pw / 38));
      const cw = (pw - 12) / cabs;
      const leds: Phaser.GameObjects.Rectangle[] = [];
      for (let i = 0; i < cabs; i++) {
        const scr = scene.add
          .rectangle(8 + i * cw + cw * 0.45, ph * 0.42, cw - 10, ph * 0.45, i % 2 === 0 ? accent : 0xff2a6d, 0.85);
        leds.push(scr);
        children.push(scr);
      }
      animatedItems.push({ kind: 'led_blink', rects: leds, phase: Math.random() * 10 });
      break;
    }
    case 'stage_lights': {
      g.fillStyle(0x2a0f2e, 1);
      g.fillRoundedRect(0, 0, pw, ph, 6);
      g.fillStyle(0x7e22ce, 0.9);
      g.fillRect(4, 3, pw - 8, 8);
      const spotColors = [0xff2a6d, 0x00f5d4, 0xffb703, 0xc084fc];
      for (let i = 0; i < 4; i++) {
        const sx = (pw / 5) * (i + 1);
        const cone = scene.add.ellipse(sx, ph + 16, 48, 34, spotColors[i]!, 0.24).setBlendMode(Phaser.BlendModes.ADD);
        children.push(cone);
        animatedItems.push({ kind: 'pulse', obj: cone, baseAlpha: 0.24, speed: 2.5 + i * 0.6 });
      }
      break;
    }
    case 'pillar_25d': {
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(2, 0, pw - 4, ph, 6);
      g.fillStyle(0x64748b, 1);
      g.fillRoundedRect(4, 2, pw - 8, ph - 12, 4);
      break;
    }
  }

  const container = scene.add.container(px, py, children);
  container.setDepth(prop.kind === 'med_scanner' || prop.kind === 'window_pano' ? 12 : 95 + (py + ph) * 0.1);
  return container;
}

function drawDoorState(g: Phaser.GameObjects.Graphics, door: DoorDef, closed: boolean): void {
  g.clear();
  const T = TILE_SIZE;
  const x = door.col * T;
  const y = door.row * T;
  const w = door.w * T;
  const h = door.h * T;

  if (!closed) {
    g.fillStyle(0x334155, 0.45);
    g.fillRect(x, y, w, h);
    return;
  }

  g.fillStyle(0x0f172a, 0.98);
  g.fillRect(x, y, w, h);
  g.fillStyle(0xef4444, 0.88);
  if (door.orientation === 'h') {
    for (let sx = x + 4; sx < x + w - 6; sx += 14) {
      g.fillRect(sx, y + 4, 8, h - 8);
    }
  } else {
    for (let sy = y + 4; sy < y + h - 6; sy += 14) {
      g.fillRect(x + 4, sy, w - 8, 8);
    }
  }
  g.lineStyle(2, 0xff2a6d, 1);
  g.strokeRect(x, y, w, h);
}

function makeWorldBadge(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  symbol: string,
): Phaser.GameObjects.Container {
  const ring = scene.add.circle(0, 0, 12, color, 0.22).setStrokeStyle(2, color, 0.95);
  const txt = scene.add
    .text(0, 0, symbol, {
      fontFamily: UITheme.fontMono,
      fontSize: '12px',
      fontStyle: '700',
      color: '#ffffff',
      stroke: '#05070f',
      strokeThickness: 3,
      resolution: 2,
    })
    .setOrigin(0.5);
  const c = scene.add.container(x, y, [ring, txt]);
  c.setDepth(240);
  scene.tweens.add({
    targets: c,
    y: y - 5,
    duration: 720,
    yoyo: true,
    repeat: -1,
    ease: 'Sine.easeInOut',
  });
  return c;
}

export function buildWorld(scene: Phaser.Scene, map: MapDef): BuiltWorld {
  ensureSharedWorldTextures(scene);
  const nav = buildNavGrid(map);
  const T = TILE_SIZE;
  const worldW = map.cols * T;
  const worldH = map.rows * T;

  const bakedKey = `baked_map_${map.id}_v2`;
  if (!scene.textures.exists(bakedKey)) {
    const canvas = bakeMapCanvas(map, nav);
    const tex = scene.textures.addCanvas(bakedKey, canvas);
    tex?.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }

  const created: Phaser.GameObjects.GameObject[] = [];
  const baseImg = scene.add.image(0, 0, bakedKey).setOrigin(0, 0).setDepth(1);
  created.push(baseImg);

  for (const rm of map.rooms) {
    const cx = (rm.col + rm.w * 0.5) * T;
    const cy = (rm.row + rm.h - 1.3) * T;
    const lbl = scene.add
      .text(cx, cy, rm.name.toUpperCase(), {
        fontFamily: UITheme.fontDisplay,
        fontSize: '10px',
        fontStyle: '700',
        color: '#94a3b8',
        resolution: 2,
      })
      .setOrigin(0.5)
      .setAlpha(0.34)
      .setDepth(5);
    created.push(lbl);
  }

  const animatedItems: AnimatedWorldItem[] = [];
  for (const prop of map.props) {
    created.push(createPropObject(scene, prop, animatedItems));
  }

  // Vents
  const ventSprites = new Map<string, Phaser.GameObjects.Image>();
  for (const v of map.vents) {
    const pos = tileCenter(v.col, v.row);
    const img = scene.add.image(pos.x, pos.y, 'prop_vent_closed').setDepth(15);
    ventSprites.set(v.id, img);
    created.push(img);
  }

  // CCTV Cameras with gentle horizontal pan!
  const cameraSprites: Phaser.GameObjects.Image[] = [];
  for (const cam of map.cameras) {
    const pos = tileCenter(cam.col, cam.row);
    const img = scene.add.image(pos.x, pos.y - 10, 'prop_cam_off').setDepth(210);
    cameraSprites.push(img);
    created.push(img);
  }

  // Blast Doors
  const doorGraphics = new Map<string, Phaser.GameObjects.Graphics>();
  for (const door of map.doors) {
    const dg = scene.add.graphics().setDepth(205);
    drawDoorState(dg, door, false);
    doorGraphics.set(door.id, dg);
    created.push(dg);
  }

  const taskMarkers = new Map<string, Phaser.GameObjects.Container>();
  for (const t of map.tasks) {
    const pos = tileCenter(t.col, t.row);
    const marker = makeWorldBadge(scene, pos.x, pos.y - 8, 0xffb703, '!');
    marker.setVisible(false);
    taskMarkers.set(t.id, marker);
    created.push(marker);
  }

  const sabotageMarkers = new Map<string, Phaser.GameObjects.Container>();
  for (const s of map.sabotages) {
    const pos = tileCenter(s.col, s.row);
    const marker = makeWorldBadge(scene, pos.x, pos.y - 10, 0xff2a6d, '⚠');
    marker.setVisible(false);
    sabotageMarkers.set(s.kind, marker);
    created.push(marker);
  }

  const survPos = tileCenter(map.surveillance.col, map.surveillance.row);
  const surveillanceMarker = makeWorldBadge(scene, survPos.x, survPos.y - 12, 0x38bdf8, '◉');
  created.push(surveillanceMarker);

  const emPos = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
  const emergencyMarker = makeWorldBadge(scene, emPos.x, emPos.y - 14, 0xff2a6d, '★');
  created.push(emergencyMarker);

  // Seasonal decorations around central room & corridors (Halloween pumpkins or Winter frost lanterns!)
  const season = getActiveSeason();
  if (season !== 'none') {
    const decorSpots = map.rooms.slice(0, 6);
    for (const rm of decorSpots) {
      const dx = (rm.col + 2.2) * T;
      const dy = (rm.row + 2.2) * T;
      const col = season === 'halloween' ? 0xff7b00 : 0x67e8f9;
      const orb = scene.add.circle(dx, dy, 7, col, 0.88).setStrokeStyle(2, 0x090d18).setDepth(90);
      const aura = scene.add.circle(dx, dy, 22, col, 0.18).setBlendMode(Phaser.BlendModes.ADD).setDepth(89);
      created.push(orb, aura);
      animatedItems.push({ kind: 'pulse', obj: aura, baseAlpha: 0.18, speed: 3.1 });
    }
  }

  const worldObj: BuiltWorld = {
    nav,
    worldW,
    worldH,
    ventSprites,
    cameraSprites,
    doorGraphics,
    taskMarkers,
    sabotageMarkers,
    surveillanceMarker,
    emergencyMarker,
    animatedItems,
    ambientTimer: 0,
    updateAnimations(sc, mapDef, clock, dt) {
      // 1. Update animated props (spinning holograms, plasma arcs, LED blinks, cryo bubbles)
      for (const item of this.animatedItems) {
        if (item.kind === 'pulse') {
          item.obj.setAlpha(item.baseAlpha + Math.sin(clock * item.speed) * 0.14);
        } else if (item.kind === 'spin') {
          item.obj.rotation += item.speed * dt;
        } else if (item.kind === 'reactor_arcs') {
          item.gfx.clear();
          if (Math.sin(clock * 14) > -0.25) {
            item.gfx.lineStyle(1.6, 0xe9d5ff, 0.9);
            const a1 = clock * 4.5;
            const a2 = a1 + 1.1;
            const x1 = item.cx + Math.cos(a1) * item.r;
            const y1 = item.cy + Math.sin(a1) * item.r;
            const mx = item.cx + Math.cos((a1 + a2) * 0.5) * (item.r * 0.55);
            const my = item.cy + Math.sin((a1 + a2) * 0.5) * (item.r * 0.55);
            const x2 = item.cx + Math.cos(a2) * item.r;
            const y2 = item.cy + Math.sin(a2) * item.r;
            item.gfx.lineBetween(x1, y1, mx, my);
            item.gfx.lineBetween(mx, my, x2, y2);
          }
        } else if (item.kind === 'led_blink') {
          item.rects.forEach((rect, idx) => {
            const on = Math.sin(clock * 4.2 + item.phase + idx * 1.9) > -0.15;
            rect.setAlpha(on ? 0.95 : 0.18);
          });
        } else if (item.kind === 'bubble_box') {
          item.timer -= dt;
          if (item.timer <= 0) {
            item.timer = 0.55 + Math.random() * 0.85;
            const bx = item.x + Math.random() * item.w;
            const by = item.y;
            const b = sc.add.image(bx, by, 'fx_bubble').setTint(item.color).setScale(0.75).setDepth(215);
            sc.tweens.add({
              targets: b,
              y: by - item.h,
              alpha: 0,
              duration: 950,
              onComplete: () => b.destroy(),
            });
          }
        }
      }

      // 2. Smoothly sweep security cameras back & forth
      this.cameraSprites.forEach((cam, idx) => {
        cam.rotation = Math.sin(clock * 1.4 + idx * 1.7) * 0.28;
      });

      // 3. Ambient map & seasonal particles throttled cleanly by Graphics Quality preset!
      const q = loadPrefs().quality;
      const activeSeason = getActiveSeason();
      this.ambientTimer -= dt;
      const spawnCadence = q === 'performance' ? 1.15 : q === 'balanced' ? 0.55 : 0.34;
      if (this.ambientTimer <= 0) {
        this.ambientTimer = spawnCadence;
        const cam = sc.cameras.main;
        const vx = cam.worldView.x + Math.random() * cam.worldView.width;
        const vy = cam.worldView.y + Math.random() * cam.worldView.height;

        if (activeSeason === 'winter') {
          const snow = sc.add.image(vx, vy - 24, 'fx_pixel').setTint(0xe0f2fe).setAlpha(0.75).setScale(1.1).setDepth(245);
          sc.tweens.add({
            targets: snow,
            y: vy + 48,
            x: vx + (Math.random() - 0.5) * 32,
            alpha: 0,
            duration: 1650,
            onComplete: () => snow.destroy(),
          });
        } else if (activeSeason === 'halloween') {
          const ember = sc.add
            .image(vx, vy + 20, 'fx_spark')
            .setTint(Math.random() > 0.5 ? 0xff7b00 : 0xc084fc)
            .setAlpha(0.72)
            .setScale(0.85)
            .setDepth(245);
          sc.tweens.add({
            targets: ember,
            y: vy - 38,
            alpha: 0,
            duration: 1350,
            onComplete: () => ember.destroy(),
          });
        } else if (mapDef.backdrop === 'deep_abyss') {
          const b = sc.add.image(vx, vy + 30, 'fx_bubble').setAlpha(0.55).setScale(0.9 + Math.random() * 0.6).setDepth(245);
          sc.tweens.add({
            targets: b,
            y: vy - 65,
            x: vx + (Math.random() - 0.5) * 24,
            alpha: 0,
            duration: 1800,
            onComplete: () => b.destroy(),
          });
        } else if (mapDef.backdrop === 'gothic_storm' || mapDef.backdrop === 'neon_night') {
          const mote = sc.add
            .image(vx, vy, 'fx_spark')
            .setTint(mapDef.backdrop === 'neon_night' ? (Math.random() > 0.5 ? 0xff2a6d : 0x00f5d4) : (Math.random() > 0.5 ? 0xc084fc : 0x38ef7d))
            .setAlpha(0.65)
            .setScale(0.75)
            .setDepth(245);
          sc.tweens.add({
            targets: mote,
            y: vy - 34,
            x: vx + (Math.random() - 0.5) * 32,
            alpha: 0,
            duration: 1500,
            onComplete: () => mote.destroy(),
          });
        } else {
          const star = sc.add
            .image(vx, vy, 'fx_pixel')
            .setTint(Math.random() > 0.7 ? 0x00f5d4 : 0x93c5fd)
            .setAlpha(0.6)
            .setScale(1.1)
            .setDepth(245);
          sc.tweens.add({
            targets: star,
            x: vx + 38,
            y: vy + 14,
            alpha: 0,
            duration: 1100,
            onComplete: () => star.destroy(),
          });
        }
      }
    },
    destroy: () => {
      for (const obj of created) obj.destroy();
    },
  };

  return worldObj;
}

export function updateWorldDoors(
  scene: Phaser.Scene,
  world: BuiltWorld,
  map: MapDef,
  closedDoorIds: ReadonlySet<string>,
  prevClosed: ReadonlySet<string>,
): void {
  for (const d of map.doors) {
    const g = world.doorGraphics.get(d.id);
    const isNowClosed = closedDoorIds.has(d.id);
    if (g) drawDoorState(g, d, isNowClosed);

    // Emit slam smoke burst when a blast door seals shut!
    if (isNowClosed && !prevClosed.has(d.id)) {
      const cx = (d.col + d.w * 0.5) * TILE_SIZE;
      const cy = (d.row + d.h * 0.5) * TILE_SIZE;
      for (let i = 0; i < 6; i++) {
        const puff = scene.add
          .image(cx + (Math.random() - 0.5) * 28, cy + (Math.random() - 0.5) * 16, 'fx_pixel')
          .setTint(0xff4d7d)
          .setScale(1.6)
          .setDepth(250);
        scene.tweens.add({
          targets: puff,
          y: puff.y - 18,
          alpha: 0,
          duration: 380,
          onComplete: () => puff.destroy(),
        });
      }
    }
  }
}
