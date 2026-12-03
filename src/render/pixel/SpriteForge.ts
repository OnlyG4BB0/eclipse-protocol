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

/** Pixel-accurate canvas helper (zero anti-aliasing blur). */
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

  /** Automatically adds a crisp 1px pixel-art outline around all non-transparent pixels. */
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
  leftLegY: number;
  leftLegX: number;
  rightLegY: number;
  rightLegX: number;
  leftArmY: number;
  rightArmY: number;
  scanning?: boolean;
  scanFrame?: number;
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
      break;
    }
    case 'commander': {
      pc.rect(hx - 5, hy - 4, 12, 3, '#d4af37');
      pc.rect(hx - 3, hy - 7, 8, 3, '#ffe066');
      pc.rect(hx - 1, hy - 9, 4, 2, '#fff7cc');
      break;
    }
    case 'halo': {
      const hover = frame % 2 === 0 ? 0 : -1;
      pc.ellipse(hx + 1, hy - 7 + hover, 9, 2.4, visor.glow);
      pc.ellipse(hx + 1, hy - 7 + hover, 6, 1.1, '#080b14');
      break;
    }
    case 'nvg': {
      pc.rect(hx - 6, hy + 1, 14, 4, '#1e293b');
      pc.rect(hx - 4, hy + 2, 3, 2, '#38ef7d');
      pc.rect(hx + 1, hy + 2, 3, 2, '#38ef7d');
      pc.rect(hx + 6, hy + 2, 2, 2, '#38ef7d');
      break;
    }
    case 'biohazard': {
      pc.roundedRect(hx - 3, hy + 12, 11, 6, 2, '#334155');
      pc.rect(hx - 2, hy + 14, 3, 3, '#eab308');
      pc.rect(hx + 5, hy + 14, 3, 3, '#eab308');
      break;
    }
    case 'drone': {
      const dy = Math.round(Math.sin((frame / 3) * Math.PI) * 2);
      const dx = hx - 14;
      const by = hy + 2 + dy;
      pc.roundedRect(dx, by, 7, 5, 2, '#cbd5e1');
      pc.rect(dx + 1, by + 1, 5, 2, suit.primary);
      pc.rect(dx + 4, by + 2, 2, 2, visor.glow);
      pc.px(dx + 1, by + 5, '#38bdf8');
      pc.px(dx + 5, by + 5, '#38bdf8');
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
      pc.rect(hx + 1, hy - 10, 2, 3, '#ff8fab');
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
  const cx = 24;
  const baseTop = 16 + pose.bobY + (pose.crouch ?? 0);

  // 1. Oxygen EVA Backpack (behind left side in 3/4 view facing right)
  const bpX = cx - 14;
  const bpY = baseTop + 13;
  pc.roundedRect(bpX, bpY, 8, 18, 2, suit.deep);
  pc.roundedRect(bpX + 1, bpY + 1, 6, 15, 2, suit.shadow);
  pc.rect(bpX + 2, bpY + 3, 3, 4, '#1e293b');
  pc.rect(bpX + 2, bpY + 4, 2, 2, pose.ledOn ? visor.glow : visor.dark);
  pc.rect(bpX + 2, bpY + 10, 3, 5, '#475569');

  // 2. Legs / Boots (unless ghost)
  if (pose.ghostFrame === undefined) {
    // Left (back-ish) leg
    const llx = cx - 7 + pose.leftLegX;
    const lly = baseTop + 30 + pose.leftLegY;
    pc.roundedRect(llx, lly, 6, 10, 2, suit.shadow);
    pc.rect(llx + 1, lly + 1, 3, 5, suit.primary);
    // Boot
    pc.roundedRect(llx - 1, lly + 7, 8, 4, 1, '#1e293b');
    pc.rect(llx, lly + 8, 6, 1, '#475569');

    // Right (front-ish) leg
    const rlx = cx + 2 + pose.rightLegX;
    const rly = baseTop + 30 + pose.rightLegY;
    pc.roundedRect(rlx, rly, 6, 10, 2, suit.primary);
    pc.rect(rlx + 1, rly + 1, 3, 5, suit.highlight);
    // Boot
    pc.roundedRect(rlx - 1, rly + 7, 8, 4, 1, '#1e293b');
    pc.rect(rlx + 1, rly + 8, 6, 1, '#64748b');
  } else {
    // Spectral astral trail
    const wave = frameIdx % 2 === 0 ? -1 : 1;
    pc.ellipse(cx, baseTop + 32, 8, 5, suit.primary);
    pc.ellipse(cx + wave, baseTop + 36, 6, 4, suit.shadow);
    pc.ellipse(cx - wave, baseTop + 40, 3.5, 3, visor.glow);
  }

  // 3. Torso + Armored Chestplate
  const torsoY = baseTop + 14;
  pc.roundedRect(cx - 9, torsoY, 19, 18, 4, suit.shadow);
  pc.roundedRect(cx - 8, torsoY + 1, 16, 15, 3, suit.primary);
  pc.roundedRect(cx - 6, torsoY + 2, 11, 8, 2, suit.highlight);
  // Tactical belt & harness
  pc.rect(cx - 8, torsoY + 13, 17, 3, '#1e293b');
  pc.rect(cx - 1, torsoY + 13, 4, 3, '#94a3b8');
  // Chest core badge
  pc.rect(cx + 1, torsoY + 5, 5, 4, '#0f172a');
  pc.rect(cx + 2, torsoY + 6, 3, 2, visor.glow);

  // 4. Back/Right Arm
  const raY = torsoY + 3 + pose.rightArmY;
  if (pose.scanning) {
    // Raised arm holding holographic scanner
    pc.roundedRect(cx + 7, torsoY + 2, 8, 5, 2, suit.primary);
    pc.rect(cx + 12, torsoY + 1, 4, 3, '#334155');
  } else {
    pc.roundedRect(cx + 8, raY, 5, 11, 2, suit.shadow);
    pc.rect(cx + 9, raY + 8, 4, 3, '#1e293b');
  }

  // 5. Helmet (2.5D rounded dome with rim light + visor)
  const headY = baseTop - 2;
  pc.roundedRect(cx - 10, headY, 21, 18, 6, suit.shadow);
  pc.roundedRect(cx - 9, headY + 1, 18, 15, 5, suit.primary);
  pc.roundedRect(cx - 7, headY + 2, 11, 6, 3, suit.highlight);
  pc.rect(cx - 5, headY + 2, 5, 2, suit.trim);

  // Visor Frame & Glass (shifted slightly right for 3/4 perspective)
  pc.roundedRect(cx - 3, headY + 5, 14, 9, 3, '#0b101d');
  pc.roundedRect(cx - 2, headY + 6, 12, 7, 2, visor.dark);
  pc.roundedRect(cx - 1, headY + 6, 10, 5, 2, visor.glow);
  // Crisp diagonal specular highlight on visor
  pc.rect(cx, headY + 7, 4, 2, visor.core);
  pc.px(cx + 5, headY + 7, visor.core);
  pc.px(cx - 1, headY + 9, visor.core);

  // 6. Left (foreground) Arm
  const laY = torsoY + 3 + pose.leftArmY;
  pc.roundedRect(cx - 11, laY, 5, 11, 2, suit.primary);
  pc.rect(cx - 10, laY + 1, 3, 5, suit.highlight);
  pc.rect(cx - 11, laY + 8, 5, 3, '#1e293b');

  // 7. Helmet Accessory
  drawHelmetAccessory(pc, helmet, cx, headY, frameIdx, suit, visor);

  // Outline character cleanly before adding additive-like holo FX
  pc.applyOutline(OUTLINE);

  // 8. Holographic Wrist Scanner Beam (if scanning)
  if (pose.scanning) {
    const sf = pose.scanFrame ?? 0;
    pc.line(cx + 14, torsoY + 1, cx + 19, torsoY - 5, visor.glow);
    pc.line(cx + 14, torsoY + 1, cx + 20, torsoY + 4, visor.glow);
    pc.rect(cx + 17, torsoY - 4 + (sf % 3) * 3, 5, 1, visor.core);
  }

  return pc.canvas;
}

function drawCorpseFrame(suit: SuitColorDef, visor: VisorColorDef, frameIdx: number): HTMLCanvasElement {
  const pc = new PixelCanvas(64, 48);
  // Slumped suit on floor with cracked visor & glowing cosmic core
  pc.ellipse(32, 34, 22, 7, 'rgba(4,6,14,0.55)');
  // Legs sideways
  pc.roundedRect(10, 26, 14, 6, 2, suit.shadow);
  pc.roundedRect(12, 31, 14, 6, 2, suit.primary);
  pc.roundedRect(6, 26, 5, 6, 1, '#1e293b');
  pc.roundedRect(8, 31, 5, 6, 1, '#1e293b');
  // Torso breached
  pc.roundedRect(22, 23, 18, 13, 4, suit.primary);
  pc.roundedRect(24, 25, 12, 6, 2, suit.highlight);
  // Cosmic wound / assimilation crystal
  pc.ellipse(35, 29, 4, 3, '#4c0519');
  pc.rect(34, 27, 3, 4, frameIdx % 2 === 0 ? '#ff2a6d' : '#f43f5e');
  pc.px(35, 26, '#fda4af');
  // Fallen Helmet
  pc.roundedRect(39, 21, 16, 14, 5, suit.primary);
  pc.roundedRect(44, 24, 9, 7, 2, visor.dark);
  pc.line(46, 25, 51, 30, '#ff2a6d');
  pc.px(48, 26, frameIdx % 2 === 0 ? visor.core : '#ff2a6d');

  pc.applyOutline(OUTLINE);
  return pc.canvas;
}

function drawParasiteFrame(suit: SuitColorDef, frameIdx: number, attacking = false): HTMLCanvasElement {
  const pc = new PixelCanvas(64, 68);
  const cx = 32;
  const bob = frameIdx % 2 === 0 ? 0 : -1;
  const top = 14 + bob;

  // Writhing cosmic tendrils behind body
  const sway = Math.round(Math.sin((frameIdx / 6) * Math.PI * 2) * 3);
  pc.line(cx - 8, top + 24, cx - 20, top + 14 + sway, '#7b2cbf');
  pc.line(cx - 8, top + 25, cx - 19, top + 15 + sway, '#ff2a6d');
  pc.line(cx - 7, top + 30, cx - 22, top + 28 - sway, '#5a189a');
  pc.line(cx + 8, top + 22, cx + 21, top + 11 - sway, '#ff2a6d');
  if (attacking) {
    pc.line(cx + 8, top + 26, cx + 28, top + 22, '#ff2a6d');
    pc.line(cx + 8, top + 27, cx + 28, top + 23, '#fda4af');
  }

  // Legs
  const stride = Math.round(Math.sin((frameIdx / 8) * Math.PI * 2) * 3);
  pc.roundedRect(cx - 8 - stride, top + 36, 7, 12, 2, suit.deep);
  pc.roundedRect(cx + 2 + stride, top + 36, 7, 12, 2, suit.shadow);

  // Torn Suit Torso + Split Cosmic Maw
  pc.roundedRect(cx - 11, top + 18, 22, 20, 4, suit.shadow);
  pc.roundedRect(cx - 7, top + 20, 15, 14, 3, '#240046');
  pc.ellipse(cx + 1, top + 27, 5, 6, '#590d22');
  // Jagged pixel fangs
  for (let y = top + 22; y <= top + 31; y += 3) {
    pc.px(cx - 2, y, '#ffe5ec');
    pc.px(cx + 4, y + 1, '#ffe5ec');
  }

  // Cracked Helmet + Multi-eyed Parasite Head
  pc.roundedRect(cx - 11, top, 22, 19, 6, suit.primary);
  pc.roundedRect(cx - 4, top + 4, 14, 11, 3, '#10002b');
  // Three glowing crimson-amber eyes
  pc.rect(cx - 2, top + 7, 3, 2, '#ff2a6d');
  pc.rect(cx + 4, top + 6, 3, 3, '#ffb703');
  pc.rect(cx + 2, top + 11, 3, 2, '#ff2a6d');
  pc.px(cx + 5, top + 7, '#ffffff');

  // Claws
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
const WALK_ARM: readonly number[] = [-2, -1, 1, 2, 2, 1, -1, -2];

function registerCanvasTexture(scene: Phaser.Scene, key: string, canvas: HTMLCanvasElement): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.addCanvas(key, canvas);
  tex?.setFilter(Phaser.Textures.FilterMode.NEAREST);
}

/** Ensures all frames & Phaser animations exist for a given SuitLook, returning the base key. */
export function ensureOperativeTextures(scene: Phaser.Scene, look: SuitLook): string {
  const baseKey = `op_${look.suit}_${look.visor}_${look.helmet}`;
  if (scene.textures.exists(`${baseKey}_idle_0`)) {
    return baseKey;
  }

  const suit = getSuitColor(look.suit);
  const visor = getVisorColor(look.visor);

  // Idle (6 frames)
  for (let i = 0; i < 6; i++) {
    const bobY = i === 2 || i === 3 ? 1 : 0;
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
        leftArmY: i === 3 ? 1 : 0,
        rightArmY: 0,
        ledOn: i < 3,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_idle_${i}`, c);
  }

  // Walk (8 frames)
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
        ledOn: i % 2 === 0,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_walk_${i}`, c);
  }

  // Scan / Task (4 frames)
  for (let i = 0; i < 4; i++) {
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
        scanFrame: i,
        ledOn: true,
      },
      i,
    );
    registerCanvasTexture(scene, `${baseKey}_scan_${i}`, c);
  }

  // Ghost (4 frames)
  for (let i = 0; i < 4; i++) {
    const c = drawOperativeFrame(
      suit,
      visor,
      look.helmet,
      {
        bobY: i % 2 === 0 ? -1 : 1,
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

  // Corpse (2 frames)
  for (let i = 0; i < 2; i++) {
    registerCanvasTexture(scene, `${baseKey}_corpse_${i}`, drawCorpseFrame(suit, visor, i));
  }

  // Mutated Parasite form for this suit color (8 frames)
  for (let i = 0; i < 8; i++) {
    registerCanvasTexture(scene, `${baseKey}_parasite_${i}`, drawParasiteFrame(suit, i, i >= 5));
  }

  const mkAnim = (suffix: string, count: number, frameRate: number): void => {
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
      repeat: -1,
    });
  };

  mkAnim('idle', 6, 7);
  mkAnim('walk', 8, 14);
  mkAnim('scan', 4, 8);
  mkAnim('ghost', 4, 6);
  mkAnim('corpse', 2, 3);
  mkAnim('parasite', 8, 12);

  return baseKey;
}

/** Generates shared world & FX pixel textures once at boot. */
export function ensureSharedWorldTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists('fx_pixel')) return;

  // 1. Crisp 4x4 white pixel for particles
  const p = new PixelCanvas(4, 4);
  p.rect(0, 0, 4, 4, '#ffffff');
  registerCanvasTexture(scene, 'fx_pixel', p.canvas);

  // 2. Vent Grate (closed & open)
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
      // Raised hatch lid + eerie glow inside
      vc.roundedRect(4, 0, 32, 7, 2, '#475569');
      vc.ellipse(20, 16, 10, 5, '#4c0519');
      vc.ellipse(20, 16, 5, 2.5, '#ff2a6d');
    }
    // Corner bolts
    vc.px(5, 7, '#94a3b8');
    vc.px(34, 7, '#94a3b8');
    vc.px(5, 22, '#94a3b8');
    vc.px(34, 22, '#94a3b8');
    vc.applyOutline(OUTLINE);
    registerCanvasTexture(scene, open ? 'prop_vent_open' : 'prop_vent_closed', vc.canvas);
  }

  // 3. Security Camera (idle & active)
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
