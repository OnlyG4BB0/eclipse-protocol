import Phaser from 'phaser';
import { SPRITE_H, SPRITE_W } from '../../config';
import { getSuitColor, getVisorColor, type SuitColorDef, type VisorColorDef } from '../../content/cosmetics';
import type { SuitLook } from '../../types';
import { ShelfPacker, type AtlasRect } from './atlasLayout';
import { addStaticCanvasTexture } from '../canvasTexture';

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

  private outlineMask: Uint8Array | null = null;

  constructor(w: number, h: number, willReadFrequently = false) {
    this.w = w;
    this.h = h;
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.canvas.getContext('2d', { willReadFrequently });
    if (!ctx) throw new Error('2D canvas unavailable');
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.w, this.h);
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
    const w = this.w;
    const h = this.h;
    const img = this.ctx.getImageData(0, 0, w, h);
    const d = img.data;
    const [or, og, ob] = hexToRgb(outlineColor);
    if (!this.outlineMask) this.outlineMask = new Uint8Array(w * h);
    const mask = this.outlineMask;
    for (let i = 0; i < w * h; i++) mask[i] = (d[i * 4 + 3] ?? 0) > 20 ? 1 : 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (mask[i] === 1) continue;
        const near =
          (x > 0 && mask[i - 1] === 1) ||
          (x < w - 1 && mask[i + 1] === 1) ||
          (y > 0 && mask[i - w] === 1) ||
          (y < h - 1 && mask[i + w] === 1);
        if (!near) continue;
        const idx = i * 4;
        d[idx] = or;
        d[idx + 1] = og;
        d[idx + 2] = ob;
        d[idx + 3] = 255;
      }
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

function drawBackLayer(
  pc: PixelCanvas,
  back: string,
  cx: number,
  baseTop: number,
  suit: SuitColorDef,
  visor: VisorColorDef,
  pose: PoseParams,
  frame: number,
): void {
  const bpX = cx - 14;
  const bpY = baseTop + 13;

  switch (back) {
    case 'jetpack': {
      pc.roundedRect(bpX - 2, bpY, 5, 19, 2, '#334155');
      pc.roundedRect(bpX + 3, bpY + 1, 5, 18, 2, '#475569');
      pc.rect(bpX - 1, bpY + 4, 3, 2, '#f59e0b');
      pc.rect(bpX + 4, bpY + 4, 3, 2, '#f59e0b');
      const fl = frame % 2 === 0 ? 5 : 3;
      pc.rect(bpX - 1, bpY + 19, 3, fl, '#38bdf8');
      pc.rect(bpX + 4, bpY + 19, 3, fl - 1, '#00f5d4');
      break;
    }
    case 'cloak': {
      const sway = frame % 2 === 0 ? -1 : 1;
      pc.roundedRect(cx - 15 + sway, baseTop + 12, 13, 27, 3, '#11131a');
      pc.rect(cx - 14 + sway, baseTop + 37, 3, 4, '#090a0f');
      pc.rect(cx - 9 + sway, baseTop + 38, 3, 3, '#090a0f');
      break;
    }
    case 'wings': {
      const flap = frame % 2 === 0 ? -1 : 1;
      pc.line(cx - 8, baseTop + 19, cx - 21, baseTop + 10 + flap, visor.glow);
      pc.line(cx - 8, baseTop + 21, cx - 20, baseTop + 16 + flap, visor.core);
      pc.line(cx - 8, baseTop + 24, cx - 18, baseTop + 22 + flap, visor.glow);
      pc.line(cx + 8, baseTop + 19, cx + 20, baseTop + 11 - flap, visor.glow);
      pc.line(cx + 8, baseTop + 22, cx + 18, baseTop + 18 - flap, visor.core);
      break;
    }
    case 'cryo_tank': {
      pc.roundedRect(bpX, bpY - 1, 8, 19, 3, '#1e293b');
      pc.roundedRect(bpX + 1, bpY + 2, 6, 13, 2, '#06b6d4');
      pc.px(bpX + 3, bpY + 4 + (frame % 6), '#cffafe');
      break;
    }
    case 'katana': {
      pc.line(cx - 16, baseTop + 4, cx + 11, baseTop + 32, '#1e293b');
      pc.line(cx - 15, baseTop + 4, cx - 10, baseTop + 9, '#ef4444');
      pc.px(cx - 11, baseTop + 9, '#fbbf24');
      break;
    }
    default: {
      // Standard EVA Oxygen Pack
      pc.roundedRect(bpX, bpY, 8, 18, 2, suit.deep);
      pc.roundedRect(bpX + 1, bpY + 1, 6, 15, 2, suit.shadow);
      pc.rect(bpX + 2, bpY + 3, 3, 4, '#1e293b');
      pc.rect(bpX + 2, bpY + 4, 2, 2, pose.ledOn ? visor.glow : visor.dark);
      pc.rect(bpX + 2, bpY + 10, 3, 5, '#475569');
      if (pose.thrusterFlame) {
        pc.rect(bpX + 2, bpY + 18, 3, 3, '#38bdf8');
        pc.px(bpX + 3, bpY + 21, '#e0f2fe');
      }
      break;
    }
  }
}

function drawTorsoPattern(
  pc: PixelCanvas,
  pattern: string,
  cx: number,
  torsoY: number,
  suit: SuitColorDef,
  visor: VisorColorDef,
  frame: number,
): void {
  switch (pattern) {
    case 'stripes':
      pc.rect(cx - 8, torsoY + 3, 16, 2, suit.trim);
      pc.rect(cx - 8, torsoY + 9, 16, 2, suit.deep);
      break;
    case 'circuits':
      pc.line(cx - 6, torsoY + 4, cx - 2, torsoY + 4, visor.glow);
      pc.line(cx - 2, torsoY + 4, cx - 2, torsoY + 11, visor.glow);
      pc.px(cx - 6, torsoY + 9, frame % 2 === 0 ? visor.core : visor.glow);
      break;
    case 'nebula':
      pc.px(cx - 5, torsoY + 4, '#ffffff');
      pc.px(cx + 3, torsoY + 3, '#f0abfc');
      pc.px(cx - 2, torsoY + 10, '#67e8f9');
      pc.px(cx + 5, torsoY + 11, '#ffffff');
      break;
    case 'camo':
      pc.rect(cx - 7, torsoY + 3, 4, 3, suit.deep);
      pc.rect(cx - 1, torsoY + 7, 5, 4, suit.deep);
      pc.rect(cx - 6, torsoY + 10, 3, 3, suit.trim);
      break;
    case 'mecha':
      pc.rect(cx - 5, torsoY + 3, 11, 9, suit.trim);
      pc.rect(cx - 3, torsoY + 5, 7, 5, suit.shadow);
      pc.px(cx - 6, torsoY + 3, '#475569');
      pc.px(cx + 6, torsoY + 3, '#475569');
      break;
    case 'frayed':
      pc.rect(cx - 9, torsoY + 14, 19, 5, '#11131a');
      pc.px(cx - 8, torsoY + 19, '#11131a');
      pc.px(cx - 3, torsoY + 20, '#11131a');
      pc.px(cx + 2, torsoY + 19, '#11131a');
      pc.px(cx + 7, torsoY + 20, '#11131a');
      break;
    default:
      break;
  }
}

function drawNeckLayer(pc: PixelCanvas, neck: string, cx: number, torsoY: number, visor: VisorColorDef): void {
  switch (neck) {
    case 'guard_tie':
      // Black security tie + shiny yellow badge!
      pc.rect(cx, torsoY + 1, 2, 10, '#0f172a');
      pc.px(cx, torsoY + 11, '#0f172a');
      pc.rect(cx - 6, torsoY + 4, 4, 4, '#facc15');
      pc.px(cx - 5, torsoY + 5, '#fef9c3');
      break;
    case 'bowtie_black':
      pc.rect(cx - 4, torsoY + 1, 3, 3, '#0f172a');
      pc.rect(cx + 2, torsoY + 1, 3, 3, '#0f172a');
      pc.rect(cx - 1, torsoY + 2, 3, 2, '#334155');
      break;
    case 'bowtie_purple':
      pc.rect(cx - 4, torsoY + 1, 3, 3, '#7e22ce');
      pc.rect(cx + 2, torsoY + 1, 3, 3, '#7e22ce');
      pc.rect(cx - 1, torsoY + 2, 3, 2, '#c084fc');
      break;
    case 'scarf':
      pc.rect(cx - 9, torsoY, 19, 4, '#e11d48');
      pc.rect(cx - 8, torsoY + 4, 4, 7, '#be123c');
      break;
    case 'rope_belt':
      pc.rect(cx - 9, torsoY + 12, 19, 3, '#a16207');
      pc.rect(cx + 2, torsoY + 15, 2, 6, '#ca8a04');
      break;
    case 'energy_collar':
      pc.rect(cx - 8, torsoY, 17, 2, visor.glow);
      pc.rect(cx - 4, torsoY, 9, 1, '#ffffff');
      break;
    default:
      break;
  }
}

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
      pc.rect(hx - 6, hy - 10, 3, 3, frame % 2 === 0 ? visor.glow : visor.core);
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
      break;
    }
    case 'horns': {
      pc.line(hx - 7, hy + 1, hx - 11, hy - 6, '#e2e8f0');
      pc.line(hx + 7, hy + 1, hx + 11, hy - 6, '#e2e8f0');
      break;
    }
    case 'crystal': {
      pc.rect(hx, hy - 8, 4, 7, '#ff2a6d');
      pc.rect(hx + 1, hy - 10, 2, 3, frame % 2 === 0 ? '#ff8fab' : '#ffffff');
      break;
    }
    case 'captain': {
      pc.rect(hx - 8, hy - 2, 18, 3, '#0f172a');
      pc.roundedRect(hx - 7, hy - 7, 15, 6, 2, '#f8fafc');
      pc.rect(hx - 1, hy - 5, 4, 2, '#fbbf24');
      break;
    }
    case 'guard_cap': {
      pc.rect(hx - 8, hy - 2, 19, 3, '#0f172a');
      pc.roundedRect(hx - 7, hy - 7, 16, 6, 2, '#3b1566');
      pc.rect(hx + 1, hy - 5, 4, 3, '#facc15');
      break;
    }
    case 'spring_mech': {
      // Asymmetric rabbit-mech ears + golden mask + emerald cyber eyes + closed dark smile line!
      pc.roundedRect(hx - 7, hy - 12, 4, 12, 1, '#c7a03c');
      pc.rect(hx - 6, hy - 10, 2, 8, '#8c6b1c');
      // Bent right ear
      pc.roundedRect(hx + 4, hy - 9, 4, 9, 1, '#c7a03c');
      pc.roundedRect(hx + 7, hy - 10, 4, 4, 1, '#a67f26');
      // Mask faceplate over visor
      pc.roundedRect(hx - 8, hy + 1, 18, 15, 4, '#d9b44a');
      pc.rect(hx - 5, hy + 5, 5, 4, '#090d14');
      pc.rect(hx + 3, hy + 5, 5, 4, '#090d14');
      pc.rect(hx - 3, hy + 6, 2, 2, '#22c55e');
      pc.rect(hx + 5, hy + 6, 2, 2, '#22c55e');
      // Snout & dark closed smile (no teeth!)
      pc.roundedRect(hx - 4, hy + 10, 10, 5, 2, '#f0d67a');
      pc.rect(hx, hy + 10, 3, 2, '#1e293b');
      pc.line(hx - 3, hy + 13, hx + 5, hy + 13, '#2e2109');
      break;
    }
    case 'ghost_mask': {
      // Black hood + iconic elongated white ghost mask
      pc.roundedRect(hx - 10, hy - 2, 22, 19, 6, '#11131a');
      pc.roundedRect(hx - 6, hy + 2, 14, 14, 5, '#f8fafc');
      pc.rect(hx - 4, hy + 5, 4, 3, '#05070f');
      pc.rect(hx + 3, hy + 5, 4, 3, '#05070f');
      pc.roundedRect(hx, hy + 10, 4, 5, 2, '#05070f');
      break;
    }
    case 'fredbear':
    case 'freddy': {
      const isGold = helmet === 'fredbear';
      const fur = isGold ? '#d4a634' : '#7a4b2a';
      const muzzle = isGold ? '#f0cf6e' : '#a86f46';
      const hatCol = isGold ? '#7e22ce' : '#11131a';
      const bandCol = isGold ? '#c084fc' : '#475569';
      // Bear ears
      pc.ellipse(hx - 8, hy + 1, 3.2, 3.2, fur);
      pc.ellipse(hx + 9, hy + 1, 3.2, 3.2, fur);
      // Top hat
      pc.rect(hx - 5, hy - 3, 12, 2, hatCol);
      pc.rect(hx - 3, hy - 9, 8, 6, hatCol);
      pc.rect(hx - 3, hy - 4, 8, 1, bandCol);
      // Bear face over visor
      pc.roundedRect(hx - 8, hy + 2, 18, 14, 4, fur);
      pc.rect(hx - 4, hy + 5, 3, 3, '#090d14');
      pc.rect(hx + 4, hy + 5, 3, 3, '#090d14');
      pc.px(hx - 3, hy + 6, isGold ? '#22c55e' : '#38bdf8');
      pc.px(hx + 5, hy + 6, isGold ? '#22c55e' : '#38bdf8');
      pc.roundedRect(hx - 4, hy + 9, 10, 6, 2, muzzle);
      pc.rect(hx, hy + 9, 3, 2, '#090d14');
      break;
    }
    case 'oni': {
      pc.roundedRect(hx - 8, hy + 2, 18, 14, 4, '#991b1b');
      pc.line(hx - 6, hy + 1, hx - 11, hy - 7, '#f8fafc');
      pc.line(hx + 7, hy + 1, hx + 12, hy - 7, '#f8fafc');
      pc.rect(hx - 4, hy + 6, 4, 2, '#fbbf24');
      pc.rect(hx + 3, hy + 6, 4, 2, '#fbbf24');
      pc.rect(hx - 3, hy + 11, 8, 2, '#fef2f2');
      break;
    }
    default:
      break;
  }
}

function drawHandProp(pc: PixelCanvas, hand: string, ax: number, ay: number, frame: number): void {
  switch (hand) {
    case 'plasma_axe': {
      // Wooden/tactical handle + gold/crimson axe head with gleaming silver edge!
      pc.line(ax - 1, ay + 6, ax + 5, ay - 9, '#78350f');
      pc.px(ax - 1, ay + 7, '#d97706');
      pc.roundedRect(ax + 2, ay - 10, 6, 7, 2, '#ef4444');
      pc.rect(ax + 3, ay - 9, 3, 5, '#fbbf24');
      pc.line(ax + 8, ay - 10, ax + 8, ay - 4, frame % 2 === 0 ? '#ffffff' : '#cbd5e1');
      break;
    }
    case 'void_blade': {
      pc.rect(ax, ay + 2, 2, 4, '#1e293b');
      pc.line(ax + 1, ay + 1, ax + 5, ay - 8, '#e2e8f0');
      pc.px(ax + 5, ay - 8, '#ffffff');
      break;
    }
    case 'mic': {
      pc.rect(ax, ay - 2, 2, 7, '#334155');
      pc.ellipse(ax + 1, ay - 4, 2.6, 2.6, '#cbd5e1');
      pc.px(ax + 1, ay - 5, '#ffffff');
      break;
    }
    case 'scanner': {
      pc.roundedRect(ax - 1, ay - 2, 6, 7, 1, '#1e293b');
      pc.rect(ax, ay - 1, 4, 3, frame % 2 === 0 ? '#38ef7d' : '#86efac');
      break;
    }
    case 'torch': {
      pc.rect(ax, ay, 6, 3, '#334155');
      pc.rect(ax + 6, ay - 1, 3, 5, '#fde047');
      break;
    }
    case 'eclipse_cube': {
      const hover = frame % 2 === 0 ? -1 : 1;
      pc.roundedRect(ax, ay - 6 + hover, 6, 6, 1, '#ff2a6d');
      pc.rect(ax + 2, ay - 4 + hover, 2, 2, '#ffffff');
      break;
    }
    default:
      break;
  }
}

function drawOperativeFrame(
  pc: PixelCanvas,
  suit: SuitColorDef,
  visor: VisorColorDef,
  look: SuitLook,
  pose: PoseParams,
  frameIdx: number,
): void {
  pc.clear();
  const cx = 24 + (pose.shiftX ?? 0);
  const baseTop = 16 + pose.bobY + (pose.crouch ?? 0);

  // 1. Back / Backpack / Cloak / Wings
  drawBackLayer(pc, look.back, cx, baseTop, suit, visor, pose, frameIdx);

  // 2. Legs & Boots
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

  // 3. Armored Torso + Pattern + Neck Accessory
  const torsoY = baseTop + 14;
  pc.roundedRect(cx - 9, torsoY, 19, 18, 4, suit.shadow);
  pc.roundedRect(cx - 8, torsoY + 1, 16, 15, 3, suit.primary);
  pc.roundedRect(cx - 6, torsoY + 2, 11, 8, 2, suit.highlight);
  drawTorsoPattern(pc, look.pattern, cx, torsoY, suit, visor, frameIdx);
  pc.rect(cx - 8, torsoY + 13, 17, 3, '#1e293b');
  pc.rect(cx - 1, torsoY + 13, 4, 3, '#94a3b8');
  if (look.neck === 'none') {
    pc.rect(cx + 1, torsoY + 5, 5, 4, '#0f172a');
    pc.rect(cx + 2, torsoY + 6, 3, 2, visor.glow);
  }
  drawNeckLayer(pc, look.neck, cx, torsoY, visor);

  // 4. Right / Back Arm (+ Hand Prop!)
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
    drawHandProp(pc, look.hand, cx + 11, raY + 7, frameIdx);
  }

  // 5. Helmet Dome + Visor / Eye Style
  const headY = baseTop - 2;
  pc.roundedRect(cx - 10, headY, 21, 18, 6, suit.shadow);
  pc.roundedRect(cx - 9, headY + 1, 18, 15, 5, suit.primary);
  pc.roundedRect(cx - 7, headY + 2, 11, 6, 3, suit.highlight);
  pc.rect(cx - 5, headY + 2, 5, 2, suit.trim);

  pc.roundedRect(cx - 3, headY + 5, 14, 9, 3, '#0b101d');
  if (visor.eyeStyle === 'animatronic' || visor.eyeStyle === 'void_eyes') {
    pc.roundedRect(cx - 2, headY + 6, 12, 7, 2, '#070910');
    pc.rect(cx, headY + 8, 3, 3, visor.glow);
    pc.rect(cx + 6, headY + 8, 3, 3, visor.glow);
    pc.px(cx + 1, headY + 8, '#ffffff');
    pc.px(cx + 7, headY + 8, '#ffffff');
  } else {
    pc.roundedRect(cx - 2, headY + 6, 12, 7, 2, visor.dark);
    pc.roundedRect(cx - 1, headY + 6, 10, 5, 2, visor.glow);
    pc.rect(cx, headY + 7, 4, 2, visor.core);
    if (pose.visorSweep !== undefined && pose.visorSweep >= 0 && pose.visorSweep <= 8) {
      pc.line(cx - 1 + pose.visorSweep, headY + 6, cx - 2 + pose.visorSweep, headY + 11, '#ffffff');
    }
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

  // 7. Helmet / Collab Mask Layer
  drawHelmetAccessory(pc, look.helmet, cx, headY, frameIdx, suit, visor);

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
}

function drawDeathCollapseFrame(pc: PixelCanvas, suit: SuitColorDef, visor: VisorColorDef, frameIdx: number): void {
  pc.clear();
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
}

function drawParasiteFrame(pc: PixelCanvas, suit: SuitColorDef, frameIdx: number, lunging = false): void {
  pc.clear();
  const cx = lunging ? 34 + (frameIdx % 2) * 2 : 32;
  const bob = frameIdx % 2 === 0 ? 0 : -1;
  const top = 14 + bob;

  const sway = Math.round(Math.sin((frameIdx / 4) * Math.PI) * 4);
  const sway2 = Math.round(Math.cos((frameIdx / 4) * Math.PI) * 3);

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

  const stride = Math.round(Math.sin((frameIdx / 4) * Math.PI) * 3);
  pc.roundedRect(cx - 8 - stride, top + 36, 7, 12, 2, suit.deep);
  pc.roundedRect(cx + 2 + stride, top + 36, 7, 12, 2, suit.shadow);

  pc.roundedRect(cx - 11, top + 18, 22, 20, 4, suit.shadow);
  pc.roundedRect(cx - 7, top + 20, 15, 14, 3, '#240046');
  const mawOpen = lunging || frameIdx % 4 >= 2 ? 6 : 4;
  pc.ellipse(cx + 1, top + 27, mawOpen, 6, '#590d22');
  for (let y = top + 22; y <= top + 31; y += 3) {
    pc.px(cx - 2, y, '#ffe5ec');
    pc.px(cx + 4, y + 1, '#ffe5ec');
  }

  pc.roundedRect(cx - 11, top, 22, 19, 6, suit.primary);
  pc.roundedRect(cx - 4, top + 4, 14, 11, 3, '#10002b');
  pc.rect(cx - 2, top + 7, 3, 2, frameIdx % 2 === 0 ? '#ff2a6d' : '#ff8fab');
  pc.rect(cx + 4, top + 6, 3, 3, '#ffb703');
  pc.rect(cx + 2, top + 11, 3, 2, '#ff2a6d');
  pc.px(cx + 5, top + 7, '#ffffff');

  pc.roundedRect(cx - 14, top + 21, 5, 12, 2, '#3c096c');
  pc.roundedRect(cx + 10, top + 20, 6, 12, 2, '#ff2a6d');

  pc.applyOutline(OUTLINE);
}

const WALK_LEG_L: readonly [number, number][] = [
  [-3, -2], [-2, -3], [0, -1], [2, 0], [3, -1], [2, -2], [0, -1], [-2, 0],
];
const WALK_LEG_R: readonly [number, number][] = [
  [3, -1], [2, -2], [0, -1], [-2, 0], [-3, -2], [-2, -3], [0, -1], [2, 0],
];
const WALK_BOB: readonly number[] = [0, -1, -2, 0, 0, -1, -2, 0];
const WALK_ARM: readonly number[] = [-3, -1, 1, 3, 3, 1, -1, -3];

// ---------------------------------------------------------------------------
// Operative animation catalogue
// ---------------------------------------------------------------------------

export type OperativeAnim =
  | 'idle'
  | 'walk'
  | 'scan'
  | 'wave'
  | 'dance'
  | 'ghost'
  | 'death'
  | 'corpse'
  | 'parasite'
  | 'lunge';

export type OperativeAnimSpec = {
  readonly anim: OperativeAnim;
  readonly count: number;
  readonly frameRate: number;
  readonly repeat: number;
};

/** Every animation generated per look, with frame counts and playback settings. */
export const OPERATIVE_ANIMS: readonly OperativeAnimSpec[] = [
  { anim: 'idle', count: 8, frameRate: 9, repeat: -1 },
  { anim: 'walk', count: 8, frameRate: 15, repeat: -1 },
  { anim: 'scan', count: 6, frameRate: 10, repeat: -1 },
  { anim: 'wave', count: 6, frameRate: 10, repeat: -1 },
  { anim: 'dance', count: 6, frameRate: 11, repeat: -1 },
  { anim: 'ghost', count: 6, frameRate: 8, repeat: -1 },
  { anim: 'death', count: 6, frameRate: 11, repeat: 0 },
  { anim: 'corpse', count: 4, frameRate: 4, repeat: -1 },
  { anim: 'parasite', count: 8, frameRate: 13, repeat: -1 },
  { anim: 'lunge', count: 6, frameRate: 15, repeat: -1 },
];

const ANIM_COUNT: Readonly<Record<OperativeAnim, number>> = {
  idle: 8,
  walk: 8,
  scan: 6,
  wave: 6,
  dance: 6,
  ghost: 6,
  death: 6,
  corpse: 4,
  parasite: 8,
  lunge: 6,
};

const DEATH_W = 64;
const DEATH_H = 52;
const PARASITE_W = 64;
const PARASITE_H = 68;

/** 0 = standing operative, 1 = death collapse, 2 = parasite form. */
type FrameKind = 0 | 1 | 2;
type FrameSpec = {
  readonly name: string;
  readonly anim: OperativeAnim;
  readonly idx: number;
  readonly kind: FrameKind;
  readonly w: number;
  readonly h: number;
};

/** Frames that are actually drawn (corpse frames re-use the death_3 / death_4 regions). */
const DRAWN_FRAMES: readonly FrameSpec[] = (() => {
  const out: FrameSpec[] = [];
  for (const spec of OPERATIVE_ANIMS) {
    if (spec.anim === 'corpse') continue;
    const kind: FrameKind = spec.anim === 'death' ? 1 : spec.anim === 'parasite' || spec.anim === 'lunge' ? 2 : 0;
    const w = kind === 0 ? SPRITE_W : kind === 1 ? DEATH_W : PARASITE_W;
    const h = kind === 0 ? SPRITE_H : kind === 1 ? DEATH_H : PARASITE_H;
    for (let i = 0; i < spec.count; i++) out.push({ name: `${spec.anim}_${i}`, anim: spec.anim, idx: i, kind, w, h });
  }
  return out;
})();
const CORPSE_SOURCE_DEATH_FRAME: readonly number[] = [3, 4, 3, 4];

function poseFor(anim: OperativeAnim, i: number): PoseParams {
  switch (anim) {
    case 'walk': {
      const [llx, lly] = WALK_LEG_L[i]!;
      const [rlx, rly] = WALK_LEG_R[i]!;
      return {
        bobY: WALK_BOB[i]!,
        leftLegX: llx,
        leftLegY: lly,
        rightLegX: rlx,
        rightLegY: rly,
        leftArmY: WALK_ARM[i]!,
        rightArmY: -WALK_ARM[i]!,
        thrusterFlame: i === 1 || i === 5,
        ledOn: i % 2 === 0,
      };
    }
    case 'scan':
      return {
        bobY: i % 2 === 0 ? 0 : 1,
        leftLegX: 0,
        leftLegY: 0,
        rightLegX: 0,
        rightLegY: 0,
        leftArmY: 0,
        rightArmY: -2,
        scanning: true,
        ledOn: true,
      };
    case 'wave':
      return {
        bobY: i % 2 === 0 ? -1 : 0,
        leftLegX: 0,
        leftLegY: 0,
        rightLegX: 0,
        rightLegY: 0,
        leftArmY: 0,
        rightArmY: 0,
        waving: true,
        ledOn: true,
      };
    case 'dance':
      return {
        bobY: i % 2 === 0 ? -3 : 1,
        shiftX: i < 3 ? -2 : 2,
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
      };
    case 'ghost':
      return {
        bobY: Math.round(Math.sin((i / 3) * Math.PI) * 1.5),
        leftLegX: 0,
        leftLegY: 0,
        rightLegX: 0,
        rightLegY: 0,
        leftArmY: 0,
        rightArmY: 0,
        ghostFrame: i,
        ledOn: true,
      };
    case 'idle':
    default: {
      const bobY = i >= 3 && i <= 5 ? 1 : 0;
      return {
        bobY,
        leftLegX: 0,
        leftLegY: 0,
        rightLegX: 0,
        rightLegY: 0,
        leftArmY: bobY,
        rightArmY: 0,
        visorSweep: i < 5 ? i * 2 : -1,
        ledOn: i < 4,
      };
    }
  }
}

// Scratch canvases re-used for every frame (one per frame size) instead of 60+ throwaway canvases per look.
let scratchOperative: PixelCanvas | null = null;
let scratchDeath: PixelCanvas | null = null;
let scratchParasite: PixelCanvas | null = null;

function drawFrameSpec(spec: FrameSpec, suit: SuitColorDef, visor: VisorColorDef, look: SuitLook): PixelCanvas {
  if (spec.kind === 1) {
    scratchDeath ??= new PixelCanvas(DEATH_W, DEATH_H, true);
    drawDeathCollapseFrame(scratchDeath, suit, visor, spec.idx);
    return scratchDeath;
  }
  if (spec.kind === 2) {
    scratchParasite ??= new PixelCanvas(PARASITE_W, PARASITE_H, true);
    drawParasiteFrame(scratchParasite, suit, spec.idx, spec.anim === 'lunge');
    return scratchParasite;
  }
  scratchOperative ??= new PixelCanvas(SPRITE_W, SPRITE_H, true);
  drawOperativeFrame(scratchOperative, suit, visor, look, poseFor(spec.anim, spec.idx), spec.idx);
  return scratchOperative;
}

// ---------------------------------------------------------------------------
// Shared atlas pages
// ---------------------------------------------------------------------------
//
// Every look's frames are packed into shared 1024x1024 canvas pages (≈3 looks per page),
// so a whole lobby of operatives renders from a handful of GPU textures instead of 64
// separate textures per look. For each look we register:
//   - texture `baseKey` with named frames 'idle_0' … 'lunge_5' (+ 'corpse_0..3'),
//   - compatibility textures `${baseKey}_idle_0` etc. (frame '__BASE') for legacy callers.
// All of them share the page's TextureSource, i.e. the very same WebGL texture, so they
// never cost an extra upload or texture bind.

const ATLAS_PAGE_SIZE = 1024;
const ATLAS_GUTTER = 2;

type AtlasPage = {
  readonly key: string;
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly packer: ShelfPacker;
  texture: Phaser.Textures.Texture | null;
  dirty: boolean;
};

type AtlasState = {
  readonly pages: AtlasPage[];
  flushQueued: boolean;
};

const atlasStates = new WeakMap<Phaser.Textures.TextureManager, AtlasState>();

function getAtlasState(mgr: Phaser.Textures.TextureManager): AtlasState {
  let st = atlasStates.get(mgr);
  if (!st) {
    st = { pages: [], flushQueued: false };
    atlasStates.set(mgr, st);
  }
  return st;
}

function createAtlasPage(mgr: Phaser.Textures.TextureManager, state: AtlasState): AtlasPage {
  let n = state.pages.length;
  while (mgr.exists(`__op_atlas_${n}`)) n++;
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_PAGE_SIZE;
  canvas.height = ATLAS_PAGE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.imageSmoothingEnabled = false;
  const page: AtlasPage = {
    key: `__op_atlas_${n}`,
    canvas,
    ctx,
    packer: new ShelfPacker(ATLAS_PAGE_SIZE, ATLAS_PAGE_SIZE, ATLAS_GUTTER),
    texture: null,
    dirty: false,
  };
  state.pages.push(page);
  return page;
}

/** Re-uploads pages that received new looks — once per rendered frame, right before rendering. */
function queueAtlasFlush(game: Phaser.Game, state: AtlasState): void {
  if (state.flushQueued) return;
  state.flushQueued = true;
  game.events.once(Phaser.Core.Events.PRE_RENDER, () => {
    state.flushQueued = false;
    for (const page of state.pages) {
      if (!page.dirty || !page.texture) continue;
      page.dirty = false;
      page.texture.source[0]?.update();
      // A canvas re-upload resets the GL filter to the game default (LINEAR): restore crisp pixels.
      page.texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
  });
}

/** Registers a texture that shares an existing TextureSource (same GL texture, no upload). */
function createSharedTexture(
  mgr: Phaser.Textures.TextureManager,
  key: string,
  source: Phaser.Textures.TextureSource,
): Phaser.Textures.Texture {
  const tex = new Phaser.Textures.Texture(mgr, key, [] as HTMLCanvasElement[]);
  tex.source.push(source);
  (mgr.list as Record<string, Phaser.Textures.Texture>)[key] = tex;
  return tex;
}

/**
 * Safety net against unbounded atlas growth: once more than `maxPages` pages exist, drops every
 * operative texture, page and animation so looks are regenerated on demand. Only call this from a
 * scene that has no live operative sprites yet (MenuScene.create, before it builds anything), and
 * with every other scene that shows operatives stopped. Returns true when it reset the atlas.
 */
export function resetOperativeAtlasIfLarge(scene: Phaser.Scene, maxPages = 8): boolean {
  const mgr = scene.textures;
  const state = atlasStates.get(mgr);
  if (!state || state.pages.length <= maxPages) return false;
  for (const other of scene.scene.manager.getScenes(true)) {
    if (other !== scene && other.sys.settings.key !== 'MenuScene') return false;
  }
  const list = mgr.list as Record<string, Phaser.Textures.Texture>;
  // Look and compatibility textures only borrow a page's TextureSource: unregister them without
  // destroying it, then destroy each page once (which frees the shared GL texture).
  for (const key of Object.keys(list)) {
    if (key.startsWith('op_')) delete list[key];
  }
  for (const page of state.pages) {
    if (mgr.exists(page.key)) mgr.remove(page.key);
  }
  state.pages.length = 0;
  state.flushQueued = false;
  const anims = scene.anims as unknown as { anims: Phaser.Structs.Map<string, Phaser.Animations.Animation> };
  for (const key of anims.anims.keys()) {
    if (key.startsWith('op_')) scene.anims.remove(key);
  }
  return true;
}

/** Stable texture key for a look (also the prefix of its animation keys). */
export function operativeLookKey(look: SuitLook): string {
  return `op_${look.suit}_${look.pattern}_${look.visor}_${look.helmet}_${look.neck}_${look.hand}_${look.back}`;
}

/** Animation key for a look generated by `ensureOperativeTextures` (e.g. `${baseKey}_walk`). */
export function operativeAnimKey(baseKey: string, anim: OperativeAnim): string {
  return `${baseKey}_${anim}`;
}

/**
 * Texture key + frame name for one operative frame, generating the look if needed:
 * `scene.add.sprite(x, y, f.key, f.frame)` / `sprite.setTexture(f.key, f.frame)`.
 * `idx` wraps around the animation length.
 */
export function operativeFrame(
  scene: Phaser.Scene,
  look: SuitLook,
  anim: OperativeAnim,
  idx = 0,
): { key: string; frame: string } {
  const key = ensureOperativeTextures(scene, look);
  const n = ANIM_COUNT[anim];
  const i = ((Math.floor(idx) % n) + n) % n;
  return { key, frame: `${anim}_${i}` };
}

function ensureOperativeAnims(scene: Phaser.Scene, baseKey: string): void {
  for (const spec of OPERATIVE_ANIMS) {
    const animKey = operativeAnimKey(baseKey, spec.anim);
    if (scene.anims.exists(animKey)) continue;
    const frames: Phaser.Types.Animations.AnimationFrame[] = [];
    for (let i = 0; i < spec.count; i++) frames.push({ key: baseKey, frame: `${spec.anim}_${i}` });
    scene.anims.create({ key: animKey, frames, frameRate: spec.frameRate, repeat: spec.repeat });
  }
}

/**
 * Generates (once per look) every animation frame of an operative into a shared atlas page
 * and registers the `${baseKey}_<anim>` animations. Returns `baseKey`, which is a texture
 * whose frames are named `<anim>_<i>` (see `operativeFrame`). Legacy `${baseKey}_<anim>_<i>`
 * texture keys keep resolving too, at no extra GPU cost.
 */
export function ensureOperativeTextures(scene: Phaser.Scene, look: SuitLook): string {
  const baseKey = operativeLookKey(look);
  const mgr = scene.textures;
  if (mgr.exists(baseKey)) {
    ensureOperativeAnims(scene, baseKey);
    return baseKey;
  }

  const state = getAtlasState(mgr);
  let page = state.pages[state.pages.length - 1];
  let rects = page ? page.packer.packAll(DRAWN_FRAMES) : null;
  if (!page || !rects) {
    page = createAtlasPage(mgr, state);
    rects = page.packer.packAll(DRAWN_FRAMES);
  }
  if (!rects) throw new Error('Operative atlas page too small');

  const suit = getSuitColor(look.suit);
  const visor = getVisorColor(look.visor);
  for (let i = 0; i < DRAWN_FRAMES.length; i++) {
    const spec = DRAWN_FRAMES[i]!;
    const r = rects[i]!;
    const pc = drawFrameSpec(spec, suit, visor, look);
    page.ctx.drawImage(pc.canvas, 0, 0, spec.w, spec.h, r.x, r.y, spec.w, spec.h);
  }

  if (!page.texture) {
    // First look on a fresh page: the initial upload already contains its frames.
    const created = mgr.create(page.key, page.canvas);
    if (!created) throw new Error(`Atlas key clash: ${page.key}`);
    created.setFilter(Phaser.Textures.FilterMode.NEAREST);
    page.texture = created;
  } else {
    page.dirty = true;
    queueAtlasFlush(scene.game, state);
  }

  const source = page.texture.source[0]!;
  const lookTex = createSharedTexture(mgr, baseKey, source);
  const deathRects: AtlasRect[] = [];
  for (let i = 0; i < DRAWN_FRAMES.length; i++) {
    const spec = DRAWN_FRAMES[i]!;
    const r = rects[i]!;
    lookTex.add(spec.name, 0, r.x, r.y, r.w, r.h);
    if (spec.anim === 'death') deathRects[spec.idx] = r;
    const compatKey = `${baseKey}_${spec.name}`;
    if (!mgr.exists(compatKey)) createSharedTexture(mgr, compatKey, source).add('__BASE', 0, r.x, r.y, r.w, r.h);
  }
  for (let i = 0; i < CORPSE_SOURCE_DEATH_FRAME.length; i++) {
    const r = deathRects[CORPSE_SOURCE_DEATH_FRAME[i]!]!;
    lookTex.add(`corpse_${i}`, 0, r.x, r.y, r.w, r.h);
    const compatKey = `${baseKey}_corpse_${i}`;
    if (!mgr.exists(compatKey)) createSharedTexture(mgr, compatKey, source).add('__BASE', 0, r.x, r.y, r.w, r.h);
  }

  ensureOperativeAnims(scene, baseKey);
  return baseKey;
}

// ---------------------------------------------------------------------------
// Shared world / FX textures
// ---------------------------------------------------------------------------

function registerCanvasTexture(
  scene: Phaser.Scene,
  key: string,
  canvas: HTMLCanvasElement,
  filter: Phaser.Textures.FilterMode = Phaser.Textures.FilterMode.NEAREST,
): void {
  if (scene.textures.exists(key)) return;
  const tex = addStaticCanvasTexture(scene, key, canvas);
  tex?.setFilter(filter);
}

function softCanvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx);
  return c;
}

/**
 * Creates the shared prop / particle textures (idempotent per key):
 * fx_pixel, fx_spark, fx_bubble, fx_soft (radial glow), fx_lamp (flat light disc), fx_ring (shockwave ring),
 * fx_shadow (soft contact shadow), fx_note (music note), prop_vent_*, prop_cam_*.
 */
export function ensureSharedWorldTextures(scene: Phaser.Scene): void {
  const has = (k: string): boolean => scene.textures.exists(k);
  const LINEAR = Phaser.Textures.FilterMode.LINEAR;

  if (!has('fx_pixel')) {
    const p = new PixelCanvas(4, 4);
    p.rect(0, 0, 4, 4, '#ffffff');
    registerCanvasTexture(scene, 'fx_pixel', p.canvas);
  }

  if (!has('fx_spark')) {
    const spk = new PixelCanvas(6, 6);
    spk.rect(2, 0, 2, 6, '#ffffff');
    spk.rect(0, 2, 6, 2, '#ffffff');
    registerCanvasTexture(scene, 'fx_spark', spk.canvas);
  }

  if (!has('fx_bubble')) {
    const bub = new PixelCanvas(8, 8);
    bub.ellipse(4, 4, 3.2, 3.2, 'rgba(103, 232, 249, 0.35)');
    bub.px(2, 2, '#ffffff');
    bub.px(3, 2, '#cffafe');
    registerCanvasTexture(scene, 'fx_bubble', bub.canvas);
  }

  if (!has('fx_soft')) {
    const c = softCanvas(64, 64, (ctx) => {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.22, 'rgba(255,255,255,0.78)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.28)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    });
    registerCanvasTexture(scene, 'fx_soft', c, LINEAR);
  }

  if (!has('fx_lamp')) {
    // Broad, flat-topped light disc (the personal light in Lighting2D): even inside, soft rim.
    const c = softCanvas(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.45, 'rgba(255,255,255,0.82)');
      g.addColorStop(0.78, 'rgba(255,255,255,0.32)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    });
    registerCanvasTexture(scene, 'fx_lamp', c, LINEAR);
  }

  if (!has('fx_ring')) {
    const c = softCanvas(64, 64, (ctx) => {
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(32, 32, 27, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,1)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(32, 32, 27, 0, Math.PI * 2);
      ctx.stroke();
    });
    registerCanvasTexture(scene, 'fx_ring', c, LINEAR);
  }

  if (!has('fx_shadow')) {
    const c = softCanvas(64, 32, (ctx) => {
      ctx.translate(32, 16);
      ctx.scale(1, 0.5);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 31);
      g.addColorStop(0, 'rgba(2,4,10,0.95)');
      g.addColorStop(0.55, 'rgba(2,4,10,0.7)');
      g.addColorStop(1, 'rgba(2,4,10,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 31, 0, Math.PI * 2);
      ctx.fill();
    });
    registerCanvasTexture(scene, 'fx_shadow', c, LINEAR);
  }

  if (!has('fx_note')) {
    const n = new PixelCanvas(9, 12);
    n.rect(5, 1, 1, 8, '#ffffff');
    n.rect(6, 1, 2, 1, '#ffffff');
    n.rect(7, 2, 1, 2, '#ffffff');
    n.ellipse(3.5, 8.5, 2.6, 1.9, '#ffffff');
    n.applyOutline('#05070f');
    registerCanvasTexture(scene, 'fx_note', n.canvas);
  }

  for (const open of [false, true]) {
    const key = open ? 'prop_vent_open' : 'prop_vent_closed';
    if (has(key)) continue;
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
    registerCanvasTexture(scene, key, vc.canvas);
  }

  for (const active of [false, true]) {
    const key = active ? 'prop_cam_on' : 'prop_cam_off';
    if (has(key)) continue;
    const cc = new PixelCanvas(24, 20);
    cc.rect(2, 8, 6, 4, '#334155');
    cc.roundedRect(6, 5, 13, 9, 2, '#cbd5e1');
    cc.rect(8, 6, 9, 3, '#f8fafc');
    cc.rect(17, 7, 4, 5, '#0f172a');
    cc.rect(14, 8, 2, 2, active ? '#ff2a6d' : '#38bdf8');
    cc.applyOutline(OUTLINE);
    registerCanvasTexture(scene, key, cc.canvas);
  }
}
