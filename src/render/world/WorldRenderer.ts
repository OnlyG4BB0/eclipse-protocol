import Phaser from 'phaser';
import { TILE_SIZE } from '../../config';
import type { DoorDef, FloorPattern, MapDef, PropDef } from '../../content/maps/types';
import { buildNavGrid, tileCenter, type NavGrid } from '../../game/collision';
import { ensureSharedWorldTextures } from '../pixel/SpriteForge';
import { UITheme } from '../ui/Theme';

function hexCss(num: number): string {
  return `#${num.toString(16).padStart(6, '0')}`;
}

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
  pulseObjs: { obj: Phaser.GameObjects.Arc | Phaser.GameObjects.Ellipse; baseAlpha: number; speed: number }[];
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

  // 1. Exterior Void / Cosmos / Abyss Backdrop
  ctx.fillStyle = hexCss(map.wallPalette.voidBg);
  ctx.fillRect(0, 0, worldW, worldH);

  //Deterministic cosmic stars / abyssal plankton in void tiles
  let seed = map.id === 'helios' ? 1337 : map.id === 'erebus' ? 4201 : 9001;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 420; i++) {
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

  // 2. Render Floors + 2.5D Wall Drop Shadows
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

      // 2.5D Ambient Occlusion Shadow from north & west walls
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

  // 3. Render 2.5D Walls (any void tile bordering a floor tile in 8-neighborhood)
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
        // 2.5D South-facing Wall Elevation (top trim + armored bulkhead face + glowing LED baseboard!)
        ctx.fillStyle = hexCss(map.wallPalette.wallTop);
        ctx.fillRect(x, y, T, 6);
        ctx.fillStyle = hexCss(map.wallPalette.wallTopTrim);
        ctx.fillRect(x, y + 5, T, 2);

        ctx.fillStyle = hexCss(c % 2 === 0 ? map.wallPalette.wallFace : map.wallPalette.wallFaceDark);
        ctx.fillRect(x, y + 7, T, T - 10);

        // Panel seam & rivets
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(x + T - 1, y + 7, 1, T - 10);
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.fillRect(x + 3, y + 10, 2, 2);

        // Emissive Baseboard Strip
        ctx.fillStyle = '#090d18';
        ctx.fillRect(x, y + T - 3, T, 3);
        ctx.fillStyle = hexCss(map.wallPalette.baseboard);
        ctx.fillRect(x + 2, y + T - 2, T - 4, 1);
      } else {
        // Roof / Structural Bulkhead Top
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

  // 4. Sensor Laser Strips (for Villa Erebus)
  for (const sens of map.sensors) {
    const sx = sens.col * T;
    const sy = sens.row * T;
    const sw = sens.w * T;
    const sh = sens.h * T;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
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
  pulseObjs: BuiltWorld['pulseObjs'],
): Phaser.GameObjects.Container {
  const T = TILE_SIZE;
  const px = prop.col * T;
  const py = prop.row * T;
  const pw = prop.w * T;
  const ph = prop.h * T;

  const g = scene.add.graphics();
  const children: Phaser.GameObjects.GameObject[] = [g];

  // Soft ground shadow
  if (prop.kind !== 'window_pano' && prop.kind !== 'med_scanner') {
    g.fillStyle(0x02040a, 0.52);
    g.fillRoundedRect(3, 5, pw, ph, 5);
  }

  switch (prop.kind) {
    case 'window_pano': {
      // Panoramic armored viewport embedded on the north wall face!
      g.fillStyle(0x050816, 0.96);
      g.fillRoundedRect(0, -T + 8, pw, T - 10, 3);
      g.fillStyle(0x38bdf8, 0.22);
      g.fillRect(3, -T + 10, pw - 6, 4);
      g.fillStyle(0xff2a6d, 0.55);
      g.fillCircle(pw * 0.72, -T + 14, 3.5);
      g.fillStyle(0x050816, 1);
      g.fillCircle(pw * 0.72 + 1, -T + 14, 2.5);
      g.lineStyle(2, 0x475569, 1);
      g.strokeRoundedRect(0, -T + 8, pw, T - 10, 3);
      break;
    }
    case 'holo_table': {
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(0, 4, pw, ph - 4, 10);
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(4, 2, pw - 8, ph - 10, 8);
      g.lineStyle(2, prop.glowColor ?? 0x00f5d4, 0.85);
      g.strokeRoundedRect(6, 5, pw - 12, ph - 16, 6);

      const holo = scene.add.ellipse(pw / 2, ph / 2 - 3, pw * 0.56, ph * 0.42, prop.glowColor ?? 0x00f5d4, 0.28);
      children.push(holo);
      pulseObjs.push({ obj: holo, baseAlpha: 0.28, speed: 3.2 });
      break;
    }
    case 'reactor_core': {
      g.fillStyle(0x111827, 1);
      g.fillCircle(pw / 2, ph / 2, Math.min(pw, ph) * 0.46);
      g.lineStyle(3, 0x475569, 1);
      g.strokeCircle(pw / 2, ph / 2, Math.min(pw, ph) * 0.46);
      const core = scene.add.circle(pw / 2, ph / 2, Math.min(pw, ph) * 0.28, prop.glowColor ?? 0xa855f7, 0.78);
      const inner = scene.add.circle(pw / 2, ph / 2, Math.min(pw, ph) * 0.14, 0xffffff, 0.9);
      children.push(core, inner);
      pulseObjs.push({ obj: core, baseAlpha: 0.65, speed: 5.0 });
      break;
    }
    case 'cryo_pod': {
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(2, 0, pw - 4, ph, 8);
      g.fillStyle(prop.glowColor ?? 0x00f5d4, 0.35);
      g.fillRoundedRect(6, 6, pw - 12, ph - 16, 6);
      g.fillStyle(0xe2e8f0, 0.55);
      g.fillRect(8, 10, 4, ph - 26);
      g.lineStyle(2, 0x64748b, 1);
      g.strokeRoundedRect(2, 0, pw - 4, ph, 8);
      break;
    }
    case 'med_scanner': {
      g.fillStyle(0x0f172a, 0.9);
      g.fillEllipse(pw / 2, ph / 2, pw - 4, ph - 8);
      g.lineStyle(2, 0x38ef7d, 0.75);
      g.strokeEllipse(pw / 2, ph / 2, pw - 8, ph - 12);
      const pad = scene.add.ellipse(pw / 2, ph / 2, pw * 0.5, ph * 0.45, 0x38ef7d, 0.2);
      children.push(pad);
      pulseObjs.push({ obj: pad, baseAlpha: 0.2, speed: 2.6 });
      break;
    }
    case 'console_wide': {
      g.fillStyle(0x1e293b, 1);
      g.fillRoundedRect(0, 2, pw, ph - 2, 5);
      g.fillStyle(0x334155, 1);
      g.fillRoundedRect(2, 0, pw - 4, ph - 10, 4);
      const screens = Math.max(2, Math.floor(pw / 26));
      const sw = (pw - 12) / screens;
      for (let i = 0; i < screens; i++) {
        g.fillStyle(prop.glowColor ?? 0x00f5d4, 0.75);
        g.fillRoundedRect(6 + i * sw + 2, 4, sw - 4, Math.min(14, ph - 18), 2);
      }
      break;
    }
    case 'server_rack': {
      g.fillStyle(0x0f172a, 1);
      g.fillRoundedRect(0, 0, pw, ph, 4);
      g.lineStyle(1.5, 0x334155, 1);
      g.strokeRoundedRect(0, 0, pw, ph, 4);
      for (let x = 6; x < pw - 6; x += 10) {
        g.fillStyle(0x38bdf8, 0.85);
        g.fillRect(x, 6, 4, 2);
        g.fillStyle(0xffb703, 0.85);
        g.fillRect(x, 12, 3, 2);
      }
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
      for (let x = 8; x < pw - 8; x += 14) {
        g.fillStyle(0x0f172a, 1);
        g.fillRect(x, 11, 8, ph - 16);
        g.fillStyle(0x38ef7d, 0.9);
        g.fillRect(x + 2, 14, 4, 4);
      }
      break;
    }
    case 'bookshelf_arcane': {
      g.fillStyle(0x2b1d28, 1);
      g.fillRoundedRect(0, 0, pw, ph, 3);
      const colors = [0xf59e0b, 0xa855f7, 0x38bdf8, 0xf43f5e, 0x38ef7d];
      for (let x = 5; x < pw - 6; x += 7) {
        g.fillStyle(colors[x % colors.length]!, 0.8);
        g.fillRect(x, 5, 4, 12);
        g.fillRect(x, 22, 4, 12);
      }
      g.lineStyle(1.5, 0x78350f, 1);
      g.strokeRoundedRect(0, 0, pw, ph, 3);
      break;
    }
    case 'bio_vat': {
      g.fillStyle(0x132a2e, 1);
      g.fillCircle(pw / 2, ph / 2, Math.min(pw, ph) * 0.45);
      const vat = scene.add.circle(pw / 2, ph / 2, Math.min(pw, ph) * 0.34, prop.glowColor ?? 0x38ef7d, 0.5);
      children.push(vat);
      pulseObjs.push({ obj: vat, baseAlpha: 0.45, speed: 2.8 });
      g.lineStyle(2.5, 0x475569, 1);
      g.strokeCircle(pw / 2, ph / 2, Math.min(pw, ph) * 0.45);
      break;
    }
    case 'sonar_dish': {
      g.fillStyle(0x0f2436, 1);
      g.fillRoundedRect(0, 2, pw, ph - 2, 10);
      g.lineStyle(2, 0x00f5d4, 0.8);
      g.strokeCircle(pw / 2, ph / 2, Math.min(pw, ph) * 0.36);
      g.strokeCircle(pw / 2, ph / 2, Math.min(pw, ph) * 0.18);
      const ping = scene.add.circle(pw / 2, ph / 2, Math.min(pw, ph) * 0.32, 0x00f5d4, 0.24);
      children.push(ping);
      pulseObjs.push({ obj: ping, baseAlpha: 0.24, speed: 4.0 });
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
    // Subtle threshold tracks when open
    g.fillStyle(0x334155, 0.45);
    g.fillRect(x, y, w, h);
    return;
  }

  // Heavy sealed bulkhead with hazard beacon!
  g.fillStyle(0x0f172a, 0.98);
  g.fillRect(x, y, w, h);
  g.fillStyle(0xef4444, 0.85);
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
  const ring = scene.add.circle(0, 0, 11, color, 0.22).setStrokeStyle(1.8, color, 0.95);
  const txt = scene.add
    .text(0, 0, symbol, {
      fontFamily: UITheme.fontMono,
      fontSize: '12px',
      fontStyle: '700',
      color: '#ffffff',
      stroke: '#05070f',
      strokeThickness: 3,
    })
    .setOrigin(0.5);
  const c = scene.add.container(x, y, [ring, txt]);
  c.setDepth(240);
  scene.tweens.add({
    targets: c,
    y: y - 4,
    duration: 750,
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

  const bakedKey = `baked_map_${map.id}_v1`;
  if (!scene.textures.exists(bakedKey)) {
    const canvas = bakeMapCanvas(map, nav);
    const tex = scene.textures.addCanvas(bakedKey, canvas);
    tex?.setFilter(Phaser.Textures.FilterMode.NEAREST);
  }

  const created: Phaser.GameObjects.GameObject[] = [];
  const baseImg = scene.add.image(0, 0, bakedKey).setOrigin(0, 0).setDepth(1);
  created.push(baseImg);

  // Subtle floor room labels
  for (const rm of map.rooms) {
    const cx = (rm.col + rm.w * 0.5) * T;
    const cy = (rm.row + rm.h - 1.3) * T;
    const lbl = scene.add
      .text(cx, cy, rm.name.toUpperCase(), {
        fontFamily: UITheme.fontDisplay,
        fontSize: '10px',
        fontStyle: '700',
        color: '#94a3b8',
      })
      .setOrigin(0.5)
      .setAlpha(0.32)
      .setDepth(5);
    created.push(lbl);
  }

  const pulseObjs: BuiltWorld['pulseObjs'] = [];
  for (const prop of map.props) {
    created.push(createPropObject(scene, prop, pulseObjs));
  }

  // Vents
  const ventSprites = new Map<string, Phaser.GameObjects.Image>();
  for (const v of map.vents) {
    const pos = tileCenter(v.col, v.row);
    const img = scene.add.image(pos.x, pos.y, 'prop_vent_closed').setDepth(15);
    ventSprites.set(v.id, img);
    created.push(img);
  }

  // CCTV Cameras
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

  // Task Beacons (visibility toggled based on local player's assigned tasks)
  const taskMarkers = new Map<string, Phaser.GameObjects.Container>();
  for (const t of map.tasks) {
    const pos = tileCenter(t.col, t.row);
    const marker = makeWorldBadge(scene, pos.x, pos.y - 8, 0xffb703, '!');
    marker.setVisible(false);
    taskMarkers.set(t.id, marker);
    created.push(marker);
  }

  // Sabotage Markers
  const sabotageMarkers = new Map<string, Phaser.GameObjects.Container>();
  for (const s of map.sabotages) {
    const pos = tileCenter(s.col, s.row);
    const marker = makeWorldBadge(scene, pos.x, pos.y - 10, 0xff2a6d, '⚠');
    marker.setVisible(false);
    sabotageMarkers.set(s.kind, marker);
    created.push(marker);
  }

  // Surveillance Marker
  const survPos = tileCenter(map.surveillance.col, map.surveillance.row);
  const surveillanceMarker = makeWorldBadge(scene, survPos.x, survPos.y - 12, 0x38bdf8, '◉');
  created.push(surveillanceMarker);

  // Emergency Button Marker
  const emPos = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
  const emergencyMarker = makeWorldBadge(scene, emPos.x, emPos.y - 14, 0xff2a6d, '★');
  created.push(emergencyMarker);

  return {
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
    pulseObjs,
    destroy: () => {
      for (const obj of created) obj.destroy();
    },
  };
}

export function updateWorldDoors(world: BuiltWorld, map: MapDef, closedDoorIds: ReadonlySet<string>): void {
  for (const d of map.doors) {
    const g = world.doorGraphics.get(d.id);
    if (g) drawDoorState(g, d, closedDoorIds.has(d.id));
  }
}
