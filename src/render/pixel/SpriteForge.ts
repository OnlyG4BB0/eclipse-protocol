import Phaser from 'phaser';
import { SPRITE_H, SPRITE_W } from '../../config';
import { getSuitColor, getVisorColor, type SuitColorDef, type VisorColorDef } from '../../content/cosmetics';
import type { SuitLook } from '../../types';

const OUTLINE = '#080b14';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

class PixelCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly w: number;
  readonly h: number;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;
  }

  px(x: number, y: number, color: string): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= this.w || iy >= this.h) return;
    this.ctx.fillStyle = color;
    this.ctx.fillRect(ix, iy, 1, 1);
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);
    if (iw <= 0 || ih <= 0) return;
    this.ctx.fillStyle = color;
    this.ctx.fillRect(ix, iy, iw, ih);
  }

  roundedRect(x: number, y: number, w: number, h: number, r: number, color: string): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);
    this.ctx.fillStyle = color;
    for (let py = 0; py < ih; py++) {
      for (let px = 0; px < iw; px++) {
        const dx = px < r ? r - px - 0.5 : px >= iw - r ? px - (iw - r) + 0.5 : 0;
        const dy = py < r ? r - py - 0.5 : py >= ih - r ? py - (ih - r) + 0.5 : 0;
        if (dx * dx + dy * dy <= r * r + 0.25) {
          this.ctx.fillRect(ix + px, iy + py, 1, 1);
        }
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, color: string): void {
    const minX = Math.floor(cx - rx - 1);
    const maxX = Math.ceil(cx + rx + 1);
    const minY = Math.floor(cy - ry - 1);
    const maxY = Math.ceil(cy + ry + 1);
    this.ctx.fillStyle = color;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const nx = (x + 0.5 - cx) / rx;
        const ny = (y + 0.5 - cy) / ry;
        if (nx * nx + ny * ny <= 1.0) {
          this.ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, color: string): void {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;
    while (true) {
      this.px(ix0, iy0, color);
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        ix0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        iy0 += sy;
      }
    }
  }

  applyOutline(outlineColor = OUTLINE): void {
    const img = this.ctx.getImageData(0, 0, this.w, this.h);
    const d = img.data;
    const [or, og, ob] = hexToRgb(outlineColor);
    const toOutline: [number, number][] = [];

    const hasAlpha = (x: number, y: number): boolean => {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
      return (d[(y * this.w + x) * 4 + 3] ?? 0) > 20;
    };

    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (hasAlpha(x, y)) continue;
        if (hasAlpha(x - 1, y) || hasAlpha(x + 1, y) || hasAlpha(x, y - 1) || hasAlpha(x, y + 1)) {
          toOutline.push([x, y]);
        }
      }
    }

    for (const [x, y] of toOutline) {
      const idx = (y * this.w + x) * 4;
      d[idx] = or;
      d[idx + 1] = og;
      d[idx + 2] = ob;
      d[idx + 3] = 255;
    }
    this.ctx.putImageData(img, 0, 0);
  }
}

type PoseParams = {
  bobY: number;
  shiftX?: number;
  leftLegY: number;
  leftLegX: number;
  rightLegY: number;
  rightLegX: number;
  leftArmY: number;
  rightArmY: number;
  leftArmRaised?: boolean;
  rightArmRaised?: boolean;
  waving?: boolean;
  scanning?: boolean;
  thrusterFlame?: boolean;
  visorSweep?: number;
  ghostFrame?: number;
  crouch?: number;
  ledOn?: boolean;
};

function drawHelmetAccessory(
  pc: PixelCanvas,
  helmet: string,
  hx: number,
  hy: number,
  frame: number,
  suit: SuitColorDef,
  visor: VisorColorDef,
): void {
  switch (helmet) {
    case 'antenna': {
      pc.rect(hx - 6, hy - 7, 2, 7, '#64748b');
      pc.px(hx - 5, hy - 8, '#cbd5e1');
      const blink = frame % 2 === 0 ? visor.glow : visor.core;
      pc.rect(hx - 6, hy - 10, 3, 3, blink);
      if (frame % 4 === 0) {
        pc.px(hx - 8, hy - 11, visor.glow);
        pc.px(hx - 2, hy - 11, visor.glow);
      }
      break;
    }
    case 'commander': {
      pc.rect(hx - 5, hy - 4, 12, 3, '#d4af37');
      pc.rect(hx - 3, hy - 7, 8, 3, '#ffe066');
      pc.rect(hx - 1, hy - 9, 4, 2, frame % 3 === 0 ? '#ffffff' : '#fff7cc');
      break;
    }
    case 'halo': {
      const hover = Math.round(Math.sin((frame / 4) * Math.PI) * 1.5);
      pc.ellipse(hx + 1, hy - 7 + hover, 9, 2.4, visor.glow);
      pc.ellipse(hx + 1, hy - 7 + hover, 6, 1.1, '#080b14');
      break;
    }
    case 'nvg': {
      pc.rect(hx - 6, hy + 1, 14, 4, '#1e293b');
      const gCol = frame % 4 === 0 ? '#bbf7d0' : '#38ef7d';
      pc.rect(hx - 4, hy + 2, 3, 2, gCol);
      pc.rect(hx + 1, hy + 2, 3, 2, gCol);
      pc.rect(hx + 6, hy + 2, 2, 2, gCol);
      break;
    }
    case 'biohazard': {
      pc.roundedRect(hx - 3, hy + 12, 11, 6, 2, '#334155');
      pc.rect(hx - 2, hy + 14, 3, 3, '#eab308');
      pc.rect(hx + 5, hy + 14, 3, 3, '#eab308');
      break;
    }
    case 'drone': {
      const dy = Math.round(Math.sin((frame / 3) * Math.PI) * 2.5);
      const dx = hx - 15;
      const by = hy + 1 + dy;
      pc.roundedRect(dx, by, 7, 5, 2, '#cbd5e1');
      pc.rect(dx + 1, by + 1, 5, 2, suit.primary);
      pc.rect(dx + 4, by + 2, 2, 2, visor.glow);
      pc.px(dx + 1, by + 5, frame % 2 === 0 ? '#38bdf8' : '#ffffff');
      pc.px(dx + 5, by + 5, frame % 2 === 1 ? '#38bdf8' : '#ffffff');
      break;
    }
    case 'horns': {
      pc.line(hx - 7, hy + 1, hx - 11, hy - 6, '#e2e8f0');
      pc.line(hx - 6, hy + 1, hx - 10, hy - 5, '#94a3b8');
      pc.line(hx + 7, hy + 1, hx + 11, hy - 6, '#e2e8f0');
      pc.line(hx + 6, hy + 1, hx + 10, hy - 5, '#94a3b8');
      break;
    }
    case 'crystal': {
      pc.rect(hx, hy - 8, 4, 7, '#ff2a6d');
      pc.rect(hx + 1, hy - 10, 2, 3, frame % 2 === 0 ? '#ff8fab' : '#ffffff');
      pc.px(hx + 1, hy - 7, '#ffffff');
      break;
    }
    case 'captain': {
      pc.rect(hx - 8, hy - 2, 18, 3, '#0f172a');
      pc.roundedRect(hx - 7, hy - 7, 15, 6, 2, '#f8fafc');
      pc.rect(hx - 1, hy - 5, 4, 2, '#fbbf24');
      break;
    }
    default:
      break;
  }
}

function drawOperativeFrame(
  suit: SuitColorDef,
  visor: VisorColorDef,
  helmet: string,
  pose: PoseParams,
  frameIdx: number,
): HTMLCanvasElement {
  const pc = new PixelCanvas(SPRITE_W, SPRITE_H);
  const cx = 24 + (pose.shiftX ?? 0);
  const baseTop = 16 + pose.bobY + (pose.crouch ?? 0);

  // 1. EVA Oxygen Backpack + Thruster flame on sprint/dance
  const bpX = cx - 14;
  const bpY = baseTop + 13;
  pc.roundedRect(bpX, bpY, 8, 18, 2, suit.deep);
  pc.roundedRect(bpX + 1, bpY + 1, 6, 15, 2, suit.shadow);
  pc.rect(bpX + 2, bpY + 3, 3, 4, '#1e293b');
  pc.rect(bpX + 2, bpY + 4, 2, 2, pose.ledOn ? visor.glow : visor.dark);
  pc.rect(bpX + 2, bpY + 10, 3, 5, '#475569');
  if (pose.thrusterFlame) {
    pc.rect(bpX + 2, bpY + 18, 3, 3, '#38bdf8');
    pc.px(bpX + 3, bpY + 21, '#e0f2fe');
  }

  // 2. Legs & Armored Boots
  if (pose.ghostFrame === undefined) {
    const llx = cx - 7 + pose.leftLegX;
    const lly = baseTop + 30 + pose.leftLegY;
    pc.roundedRect(llx, lly, 6, 10, 2, suit.shadow);
    pc.rect(llx + 1, lly + 1, 3, 5, suit.primary);
    pc.roundedRect(llx - 1, lly + 7, 8, 4, 1, '#1e293b');
    pc.rect(llx, lly + 8, 6, 1, '#475569');

    const rlx = cx + 2 + pose.rightLegX;
    const rly = baseTop + 30 + pose.rightLegY;
    pc.roundedRect(rlx, rly, 6, 10, 2, suit.primary);
    pc.rect(rlx + 1, rly + 1, 3, 5, suit.highlight);
    pc.roundedRect(rlx - 1, rly + 7, 8, 4, 1, '#1e293b');
    pc.rect(rlx + 1, rly + 8, 6, 1, '#64748b');
  } else {
    const wave = Math.round(Math.sin((frameIdx / 3) * Math.PI) * 2);
    pc.ellipse(cx, baseTop + 32, 8, 5, suit.primary);
    pc.ellipse(cx + wave, baseTop + 37, 6, 4, suit.shadow);
    pc.ellipse(cx - wave, baseTop + 42, 3.5, 3, visor.glow);
  }

  // 3. Armored Torso
  const torsoY = baseTop + 14;
  pc.roundedRect(cx - 9, torsoY, 19, 18, 4, suit.shadow);
  pc.roundedRect(cx - 8, torsoY + 1, 16, 15, 3, suit.primary);
  pc.roundedRect(cx - 6, torsoY + 2, 11, 8, 2, suit.highlight);
  pc.rect(cx - 8, torsoY + 13, 17, 3, '#1e293b');
  pc.rect(cx - 1, torsoY + 13, 4, 3, '#94a3b8');
  pc.rect(cx + 1, torsoY + 5, 5, 4, '#0f172a');
  pc.rect(cx + 2, torsoY + 6, 3, 2, visor.glow);

  // 4. Right / Back Arm
  const raY = torsoY + 3 + pose.rightArmY;
  if (pose.scanning) {
    pc.roundedRect(cx + 7, torsoY + 2, 8, 5, 2, suit.primary);
    pc.rect(cx + 12, torsoY + 1, 4, 3, '#334155');
  } else if (pose.waving) {
    const waveShift = frameIdx % 2 === 0 ? -2 : 2;
    pc.roundedRect(cx + 8, torsoY - 5, 5, 11, 2, suit.primary);
    pc.roundedRect(cx + 10 + waveShift, torsoY - 9, 5, 5, 2, '#1e293b');
  } else if (pose.rightArmRaised) {
    pc.roundedRect(cx + 8, torsoY - 7, 5, 11, 2, suit.primary);
    pc.rect(cx + 8, torsoY - 8, 5, 3, '#1e293b');
  } else {
    pc.roundedRect(cx + 8, raY, 5, 11, 2, suit.shadow);
    pc.rect(cx + 9, raY + 8, 4, 3, '#1e293b');
  }

  // 5. Helmet Dome + Animated Visor Reflection Sweep
  const headY = baseTop - 2;
  pc.roundedRect(cx - 10, headY, 21, 18, 6, suit.shadow);
  pc.roundedRect(cx - 9, headY + 1, 18, 15, 5, suit.primary);
  pc.roundedRect(cx - 7, headY + 2, 11, 6, 3, suit.highlight);
  pc.rect(cx - 5, headY + 2, 5, 2, suit.trim);

  pc.roundedRect(cx - 3, headY + 5, 14, 9, 3, '#0b101d');
  pc.roundedRect(cx - 2, headY + 6, 12, 7, 2, visor.dark);
  pc.roundedRect(cx - 1, headY + 6, 10, 5, 2, visor.glow);
  pc.rect(cx, headY + 7, 4, 2, visor.core);
  if (pose.visorSweep !== undefined && pose.visorSweep >= 0 && pose.visorSweep <= 8) {
    pc.line(cx - 1 + pose.visorSweep, headY + 6, cx - 2 + pose.visorSweep, headY + 11, '#ffffff');
  }

  // 6. Left / Foreground Arm
  const laY = torsoY + 3 + pose.leftArmY;
  if (pose.leftArmRaised) {
    pc.roundedRect(cx - 12, torsoY - 7, 5, 11, 2, suit.primary);
    pc.rect(cx - 12, torsoY - 8, 5, 3, '#1e293b');
  } else {
    pc.roundedRect(cx - 11, laY, 5, 11, 2, suit.primary);
    pc.rect(cx - 10, laY + 1, 3, 5, suit.highlight);
    pc.rect(cx - 11, laY + 8, 5, 3, '#1e293b');
  }

  // 7. Helmet Accessory
  drawHelmetAccessory(pc, helmet, cx, headY, frameIdx, suit, visor);

  pc.applyOutline(OUTLINE);

  // 8. Post-outline Holographic FX
  if (pose.scanning) {
    pc.line(cx + 14, torsoY + 1, cx + 21, torsoY - 7, visor.glow);
    pc.line(cx + 14, torsoY + 1, cx + 22, torsoY + 5, visor.glow);
    const barY = torsoY - 5 + (frameIdx % 4) * 3;
    pc.rect(cx + 18, barY, 5, 1, '#ffffff');
    pc.rect(cx + 19, barY + 2, 4, 1, visor.core);
  }
  if (pose.waving) {
    const r = 2 + (frameIdx % 3) * 2;
    pc.px(cx + 16 + r, torsoY - 12, visor.glow);
    pc.px(cx + 18 + r, torsoY - 9, visor.core);
  }

  return pc.canvas;
}

function drawDeathCollapseFrame(suit: SuitColorDef, visor: VisorColorDef, frameIdx: number): HTMLCanvasElement {
  const pc = new PixelCanvas(64, 52);
  // Frame 0..5: standing shock -> visor crack -> tendrils -> fall -> slump into corpse
  if (frameIdx === 0) {
    pc.roundedRect(22, 10, 20, 18, 5, suit.primary);
    pc.roundedRect(24, 28, 16, 16, 3, suit.shadow);
    pc.rect(28, 15, 11, 7, '#ff2a6d');
    pc.line(26, 13, 40, 23, '#ffffff');
  } else if (frameIdx === 1) {
    pc.roundedRect(26, 15, 20, 17, 5, suit.primary);
    pc.roundedRect(22, 30, 17, 14, 3, suit.shadow);
    pc.line(18, 28, 44, 18, '#ff2a6d');
    pc.line(20, 34, 48, 26, '#c084fc');
  } else if (frameIdx === 2) {
    pc.roundedRect(18, 25, 18, 13, 4, suit.shadow);
    pc.roundedRect(34, 21, 17, 15, 5, suit.primary);
    pc.rect(40, 25, 9, 6, '#ff2a6d');
    pc.px(30, 20, '#fda4af');
    pc.px(46, 17, '#ff2a6d');
  } else {
    // Fallen corpse pose with sparking visor & pulsing SOS beacon
    pc.ellipse(32, 38, 22, 7, 'rgba(4,6,14,0.55)');
    pc.roundedRect(10, 29, 14, 6, 2, suit.shadow);
    pc.roundedRect(12, 34, 14, 6, 2, suit.primary);
    pc.roundedRect(6, 29, 5, 6, 1, '#1e293b');
    pc.roundedRect(8, 34, 5, 6, 1, '#1e293b');
    pc.roundedRect(22, 26, 18, 13, 4, suit.primary);
    pc.roundedRect(24, 28, 12, 6, 2, suit.highlight);
    pc.ellipse(35, 32, 4, 3, '#4c0519');
    pc.rect(34, 30, 3, 4, frameIdx % 2 === 0 ? '#ff2a6d' : '#fda4af');
    pc.roundedRect(39, 24, 16, 14, 5, suit.primary);
    pc.roundedRect(44, 27, 9, 7, 2, visor.dark);
    pc.line(46, 28, 51, 33, '#ff2a6d');
    if (frameIdx % 2 === 0) {
      pc.px(49, 23, '#38bdf8');
      pc.px(52, 25, '#ffffff');
    } else {
      pc.px(47, 22, '#ff2a6d');
    }
  }
  pc.applyOutline(OUTLINE);
  return pc.canvas;
}

function drawParasiteFrame(suit: SuitColorDef, frameIdx: number, lunging = false): HTMLCanvasElement {
  const pc = new PixelCanvas(64, 68);
  const cx = lunging ? 34 + (frameIdx % 2) * 2 : 32;
  const bob = frameIdx % 2 === 0 ? 0 : -1;
  const top = 14 + bob;

  const sway = Math.round(Math.sin((frameIdx / 4) * Math.PI) * 4);
  const sway2 = Math.round(Math.cos((frameIdx / 4) * Math.PI) * 3);

  // 4 Writhing bioluminescent cosmic tendrils
  pc.line(cx - 8, top + 24, cx - 22, top + 11 + sway, '#7b2cbf');
  pc.line(cx - 8, top + 25, cx - 21, top + 12 + sway, '#ff2a6d');
  pc.line(cx - 7, top + 31, cx - 24, top + 29 - sway2, '#5a189a');
  pc.line(cx + 8, top + 20, cx + 22, top + 9 - sway, '#ff2a6d');
  pc.line(cx + 9, top + 26, cx + 24, top + 24 + sway2, '#c084fc');

  if (lunging) {
    const reach = 14 + Math.min(frameIdx, 4) * 3;
    pc.line(cx + 6, top + 25, cx + reach, top + 21, '#ff2a6d');
    pc.line(cx + 6, top + 26, cx + reach, top + 22, '#fda4af');
    pc.line(cx + 6, top + 29, cx + reach - 2, top + 28, '#c084fc');
  }

  // Legs
  const stride = Math.round(Math.sin((frameIdx / 4) * Math.PI) * 3);
  pc.roundedRect(cx - 8 - stride, top + 36, 7, 12, 2, suit.deep);
  pc.roundedRect(cx + 2 + stride, top + 36, 7, 12, 2, suit.shadow);

  // Split Suit Torso + Snapping Cosmic Maw
  pc.roundedRect(cx - 11, top + 18, 22, 20, 4, suit.shadow);
  pc.roundedRect(cx - 7, top + 20, 15, 14, 3, '#240046');
  const mawOpen = lunging || frameIdx % 4 >= 2 ? 6 : 4;
  pc.ellipse(cx + 1, top + 27, mawOpen, 6, '#590d22');
  for (let y = top + 22; y <= top + 31; y += 3) {
    pc.px(cx - 2, y, '#ffe5ec');
    pc.px(cx + 4, y + 1, '#ffe5ec');
  }

  // Shattered Helmet + Pulsing Multi-Eyes
  pc.roundedRect(cx - 11, top, 22, 19, 6, suit.primary);
  pc.roundedRect(cx - 4, top + 4, 14, 11, 3, '#10002b');
  pc.rect(cx - 2, top + 7, 3, 2, frameIdx % 2 === 0 ? '#ff2a6d' : '#ff8fab');
  pc.rect(cx + 4, top + 6, 3, 3, '#ffb703');
  pc.rect(cx + 2, top + 11, 3, 2, '#ff2a6d');
  pc.px(cx + 5, top + 7, '#ffffff');

  // Biomechanical Claws
  pc.roundedRect(cx - 14, top + 21, 5, 12, 2, '#3c096c');
  pc.roundedRect(cx + 10, top + 20, 6, 12, 2, '#ff2a6d');

  pc.applyOutline(OUTLINE);
  return pc.canvas;
}

const WALK_LEG_L: readonly [number, number][] = [
  [-3, -2], [-2, -3], [0, -1], [2, 0], [3, -1], [2, -2], [0, -1], [-2, 0],
];
const WALK_LEG_R: readonly [number, number][] = [
  [3, -1], [2, -2], [0, -1], [-2, 0], [-3, -2], [-2, -3], [0, -1], [2, 0],
];
const WALK_BOB: readonly number[] = [0, -1, -2, 0, 0, -1, -2, 0];
const WALK_ARM: readonly number[] = [-3, -1, 1, 3, 3, 1, -1, -3];

function registerCanvasTexture(scene: Phaser.Scene, key: string, canvas: HTMLCanvasElement): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.addCanvas(key, canvas);
  tex?.setFilter(Phaser.Textures.FilterMode.NEAREST);
}

/** Generates ALL rich HD 2.5D pixel-art animation sets for a given SuitLook. */
export function ensureOperativeTextures(scene: Phaser.Scene, look: SuitLook): string {
  const baseKey = `op_${look.suit}_${look.visor}_${look.helmet}`;
  if (scene.textures.exists(`${baseKey}_idle_0`)) {
    return baseKey;
  }

  const suit = getSuitColor(look.suit);
  const visor = getVisorColor(look.visor);

  // 1. Idle (8 frames — smooth breathing + visor reflection sweep)
  for (let i = 0; i < 8; i++) {
    const bobY = i >= 3 && i <= 5 ? 1 : 0;
    const c = drawOperativeFrame(
      suit,
      visor,
      look.helmet,
      {
        bobY,
        leftLegX: 0,
        leftLegY: 0,
        rightLegX: 0,
        rightLegY: 0,
        leftArmY: bobY,
        rightArmY: 0,
        visorSweep: i < 5 ? i * 2 : -1,
        ledOn: i < 4,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_idle_${i}`, c);
  }

  // 2. Walk / Run (8 frames — stride + thruster micro-sparks)
  for (let i = 0; i < 8; i++) {
    const [llx, lly] = WALK_LEG_L[i]!;
    const [rlx, rly] = WALK_LEG_R[i]!;
    const c = drawOperativeFrame(
      suit,
      visor,
      look.helmet,
      {
        bobY: WALK_BOB[i]!,
        leftLegX: llx,
        leftLegY: lly,
        rightLegX: rlx,
        rightLegY: rly,
        leftArmY: WALK_ARM[i]!,
        rightArmY: -WALK_ARM[i]!,
        thrusterFlame: i === 1 || i === 5,
        ledOn: i % 2 === 0,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_walk_${i}`, c);
  }

  // 3. Holographic Scan / Task (6 frames)
  for (let i = 0; i < 6; i++) {
    const c = drawOperativeFrame(
      suit,
      visor,
      look.helmet,
      {
        bobY: i % 2 === 0 ? 0 : 1,
        leftLegX: 0,
        leftLegY: 0,
        rightLegX: 0,
        rightLegY: 0,
        leftArmY: 0,
        rightArmY: -2,
        scanning: true,
        ledOn: true,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_scan_${i}`, c);
  }

  // 4. Emote: Wave (6 frames)
  for (let i = 0; i < 6; i++) {
    const c = drawOperativeFrame(
      suit,
      visor,
      look.helmet,
      {
        bobY: i % 2 === 0 ? -1 : 0,
        leftLegX: 0,
        leftLegY: 0,
        rightLegX: 0,
        rightLegY: 0,
        leftArmY: 0,
        rightArmY: 0,
        waving: true,
        ledOn: true,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_wave_${i}`, c);
  }

  // 5. Emote: Zero-G Dance (6 frames)
  for (let i = 0; i < 6; i++) {
    const bounce = i % 2 === 0 ? -3 : 1;
    const shift = i < 3 ? -2 : 2;
    const c = drawOperativeFrame(
      suit,
      visor,
      look.helmet,
      {
        bobY: bounce,
        shiftX: shift,
        leftLegX: i % 2 === 0 ? -2 : 1,
        leftLegY: i % 2 === 0 ? -2 : 0,
        rightLegX: i % 2 === 0 ? 2 : -1,
        rightLegY: i % 2 === 1 ? -2 : 0,
        leftArmY: 0,
        rightArmY: 0,
        leftArmRaised: i % 2 === 0,
        rightArmRaised: i % 2 === 1,
        thrusterFlame: i % 2 === 0,
        visorSweep: i * 2,
        ledOn: true,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_dance_${i}`, c);
  }

  // 6. Ghost (6 frames)
  for (let i = 0; i < 6; i++) {
    const c = drawOperativeFrame(
      suit,
      visor,
      look.helmet,
      {
        bobY: Math.round(Math.sin((i / 3) * Math.PI) * 1.5),
        leftLegX: 0,
        leftLegY: 0,
        rightLegX: 0,
        rightLegY: 0,
        leftArmY: 0,
        rightArmY: 0,
        ghostFrame: i,
        ledOn: true,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_ghost_${i}`, c);
  }

  // 7. Death Collapse (6 frames) & Sparking Corpse Loop (4 frames)
  for (let i = 0; i < 6; i++) {
    registerCanvasTexture(scene, `${baseKey}_death_${i}`, drawDeathCollapseFrame(suit, visor, i));
  }
  for (let i = 0; i < 4; i++) {
    registerCanvasTexture(scene, `${baseKey}_corpse_${i}`, drawDeathCollapseFrame(suit, visor, 3 + (i % 2)));
  }

  // 8. Mutated Parasite Idle/Prowl (8 frames) & Lunge Attack (6 frames)
  for (let i = 0; i < 8; i++) {
    registerCanvasTexture(scene, `${baseKey}_parasite_${i}`, drawParasiteFrame(suit, i, false));
  }
  for (let i = 0; i < 6; i++) {
    registerCanvasTexture(scene, `${baseKey}_lunge_${i}`, drawParasiteFrame(suit, i, true));
  }

  const mkAnim = (suffix: string, count: number, frameRate: number, repeat = -1): void => {
    const animKey = `${baseKey}_${suffix}`;
    if (scene.anims.exists(animKey)) return;
    const frames: Phaser.Types.Animations.AnimationFrame[] = [];
    for (let i = 0; i < count; i++) {
      frames.push({ key: `${baseKey}_${suffix}_${i}` });
    }
    scene.anims.create({
      key: animKey,
      frames,
      frameRate,
      repeat,
    });
  };

  mkAnim('idle', 8, 9);
  mkAnim('walk', 8, 15);
  mkAnim('scan', 6, 10);
  mkAnim('wave', 6, 10);
  mkAnim('dance', 6, 11);
  mkAnim('ghost', 6, 8);
  mkAnim('death', 6, 11, 0);
  mkAnim('corpse', 4, 4);
  mkAnim('parasite', 8, 13);
  mkAnim('lunge', 6, 15);

  return baseKey;
}

/** Shared crisp world & particle pixel textures. */
export function ensureSharedWorldTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists('fx_pixel')) return;

  const p = new PixelCanvas(4, 4);
  p.rect(0, 0, 4, 4, '#ffffff');
  registerCanvasTexture(scene, 'fx_pixel', p.canvas);

  const spk = new PixelCanvas(6, 6);
  spk.rect(2, 0, 2, 6, '#ffffff');
  spk.rect(0, 2, 6, 2, '#ffffff');
  registerCanvasTexture(scene, 'fx_spark', spk.canvas);

  const bub = new PixelCanvas(8, 8);
  bub.ellipse(4, 4, 3.2, 3.2, 'rgba(103, 232, 249, 0.35)');
  bub.px(2, 2, '#ffffff');
  bub.px(3, 2, '#cffafe');
  registerCanvasTexture(scene, 'fx_bubble', bub.canvas);

  // Vent Grate (closed & open)
  for (const open of [false, true]) {
    const vc = new PixelCanvas(40, 28);
    vc.roundedRect(2, 4, 36, 22, 3, '#1e293b');
    vc.roundedRect(4, 6, 32, 18, 2, open ? '#05070f' : '#334155');
    if (!open) {
      for (let x = 8; x <= 30; x += 5) {
        vc.rect(x, 8, 3, 14, '#0f172a');
        vc.rect(x + 3, 8, 1, 14, '#64748b');
      }
    } else {
      vc.roundedRect(4, 0, 32, 7, 2, '#475569');
      vc.ellipse(20, 16, 10, 5, '#4c0519');
      vc.ellipse(20, 16, 5, 2.5, '#ff2a6d');
    }
    vc.px(5, 7, '#94a3b8');
    vc.px(34, 7, '#94a3b8');
    vc.px(5, 22, '#94a3b8');
    vc.px(34, 22, '#94a3b8');
    vc.applyOutline(OUTLINE);
    registerCanvasTexture(scene, open ? 'prop_vent_open' : 'prop_vent_closed', vc.canvas);
  }

  // Security Camera (idle & active)
  for (const active of [false, true]) {
    const cc = new PixelCanvas(24, 20);
    cc.rect(2, 8, 6, 4, '#334155');
    cc.roundedRect(6, 5, 13, 9, 2, '#cbd5e1');
    cc.rect(8, 6, 9, 3, '#f8fafc');
    cc.rect(17, 7, 4, 5, '#0f172a');
    cc.rect(14, 8, 2, 2, active ? '#ff2a6d' : '#38bdf8');
    cc.applyOutline(OUTLINE);
    registerCanvasTexture(scene, active ? 'prop_cam_on' : 'prop_cam_off', cc.canvas);
  }
}
