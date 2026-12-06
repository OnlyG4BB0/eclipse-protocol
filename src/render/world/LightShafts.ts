import Phaser from 'phaser';
import type { MapDef } from '../../content/maps/types';
import type { NavGrid } from '../../game/collision';
import type { QualityPreset } from '../../types';
import type { ParticlePool } from '../fx/ParticlePool';
import { T, makeCanvas, shade } from './Draw3D';
import { addStaticCanvasTexture } from '../canvasTexture';

/** Volumetric light shafts sit above every actor but below Lighting2D glows (320) and fog (450). */
export const SHAFT_DEPTH = 296;
export const SHAFT_TEXTURE = 'w3dfx_shaft';

/** Shafts tilt so their top leans toward the top-left: same key light as the shadows. */
const SHAFT_TILT = 0.2;

export type LightSpot = {
  /** Ground point (world px) where the shaft lands. */
  x: number;
  y: number;
  color: number;
  /** Relative intensity (room.lightIntensity normalised around 1). */
  strength: number;
  roomIdx: number;
  /** 0 = most central shaft of its room; lower ranks survive lower quality presets. */
  rank: number;
  phase: number;
};

export function maxShaftsPerRoom(q: QualityPreset): number {
  if (q === 'performance') return 0;
  if (q === 'balanced') return 2;
  return 4;
}

/** Deterministic ceiling-lamp placement for every room (data-driven, any map size). */
export function planLightSpots(map: MapDef, nav: NavGrid): LightSpot[] {
  const spots: LightSpot[] = [];
  const walk = (c: number, r: number): boolean =>
    c >= 0 && r >= 0 && c < nav.cols && r < nav.rows && nav.walkableBase[r * nav.cols + c] === 1;

  map.rooms.forEach((rm, roomIdx) => {
    const area = rm.w * rm.h;
    const n = Math.max(1, Math.min(4, Math.round(area / 95)));
    const cand: { c: number; r: number }[] = [];
    if (n === 4 && rm.w >= 12 && rm.h >= 12) {
      for (const fy of [0.36, 0.7]) for (const fx of [0.3, 0.7]) cand.push({ c: rm.col + rm.w * fx, r: rm.row + rm.h * fy });
    } else if (rm.w >= rm.h) {
      for (let i = 0; i < n; i++) cand.push({ c: rm.col + (rm.w * (i + 0.5)) / n, r: rm.row + rm.h * 0.52 });
    } else {
      for (let i = 0; i < n; i++) cand.push({ c: rm.col + rm.w * 0.5, r: rm.row + (rm.h * (i + 0.5)) / n });
    }

    const roomCx = rm.col + rm.w / 2;
    const roomCy = rm.row + rm.h / 2;
    const placed: LightSpot[] = [];
    for (const p of cand) {
      let best: { c: number; r: number } | null = null;
      // spiral search for a free floor tile inside this room (avoids solid props)
      for (let rad = 0; rad <= 4 && !best; rad++) {
        for (let dy = -rad; dy <= rad && !best; dy++) {
          for (let dx = -rad; dx <= rad && !best; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
            const c = Math.floor(p.c) + dx;
            const r = Math.floor(p.r) + dy;
            if (!walk(c, r)) continue;
            if ((nav.roomIdx[r * nav.cols + c] ?? -1) !== roomIdx) continue;
            best = { c, r };
          }
        }
      }
      if (!best) continue;
      const intensity = rm.lightIntensity ?? 0.18;
      placed.push({
        x: (best.c + 0.5) * T,
        y: (best.r + 0.5) * T,
        color: rm.lightColor,
        strength: Math.max(0.7, Math.min(1.6, intensity / 0.18)),
        roomIdx,
        rank: 0,
        phase: (best.c * 0.37 + best.r * 0.61) % (Math.PI * 2),
      });
    }
    placed
      .sort(
        (a, b) =>
          Math.hypot(a.x / T - roomCx, a.y / T - roomCy) - Math.hypot(b.x / T - roomCx, b.y / T - roomCy),
      )
      .forEach((s, i) => {
        s.rank = i;
        spots.push(s);
      });
  });
  return spots;
}

/** Soft additive trapezoid: narrow at the ceiling, wide on the floor, faint dusty streaks. */
export function ensureShaftTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(SHAFT_TEXTURE)) return;
  const W = 96;
  const H = 192;
  const { canvas, ctx } = makeCanvas(W, H);
  const smooth = (e0: number, e1: number, v: number): number => {
    const t = Math.max(0, Math.min(1, (v - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < H; y++) {
    const t = y / (H - 1);
    const half = 9 + (W / 2 - 9) * Math.pow(t, 0.9);
    const a = smooth(0, 0.16, t) * (1 - smooth(0.78, 1, t)) * (0.5 + 0.5 * (1 - t));
    const g = ctx.createLinearGradient(W / 2 - half, 0, W / 2 + half, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.28, `rgba(255,255,255,${(a * 0.55).toFixed(3)})`);
    g.addColorStop(0.5, `rgba(255,255,255,${a.toFixed(3)})`);
    g.addColorStop(0.72, `rgba(255,255,255,${(a * 0.55).toFixed(3)})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, W, 1);
  }
  // god-ray streaks
  ctx.globalCompositeOperation = 'lighter';
  const streaks = [-0.55, -0.22, 0.12, 0.4, 0.68];
  for (const s of streaks) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.08)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 2 + s * 8, 0);
    ctx.lineTo(W / 2 + s * (W / 2 - 4), H);
    ctx.stroke();
  }
  const tex = addStaticCanvasTexture(scene, SHAFT_TEXTURE, canvas);
  tex?.setFilter(Phaser.Textures.FilterMode.LINEAR);
}

type ShaftView = {
  spot: LightSpot;
  img: Phaser.GameObjects.Image;
  baseAlpha: number;
  moteTimer: number;
};

/** Live, gently animated volumetric shafts (one image each, additive, quality-scaled). */
export class LightShafts {
  private readonly scene: Phaser.Scene;
  private readonly spots: readonly LightSpot[];
  private views: ShaftView[] = [];
  private quality: QualityPreset;

  constructor(scene: Phaser.Scene, spots: readonly LightSpot[], quality: QualityPreset) {
    this.scene = scene;
    this.spots = spots;
    this.quality = quality;
    ensureShaftTexture(scene);
    this.rebuild();
  }

  private rebuild(): void {
    for (const v of this.views) v.img.destroy();
    this.views = [];
    const max = maxShaftsPerRoom(this.quality);
    if (max <= 0) return;
    for (const spot of this.spots) {
      if (spot.rank >= max) continue;
      const tint = shade(spot.color, 0.35);
      const img = this.scene.add
        .image(spot.x, spot.y + 8, SHAFT_TEXTURE)
        .setOrigin(0.5, 1)
        .setTint(tint)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(SHAFT_DEPTH)
        .setRotation(-SHAFT_TILT)
        .setScale((2.9 * T) / 96, 150 / 192);
      const baseAlpha = Math.min(0.3, 0.15 * spot.strength);
      img.setAlpha(baseAlpha);
      this.views.push({ spot, img, baseAlpha, moteTimer: Math.random() });
    }
  }

  setQuality(q: QualityPreset): void {
    if (q === this.quality) return;
    this.quality = q;
    this.rebuild();
  }

  update(
    clock: number,
    dt: number,
    vx0: number,
    vy0: number,
    vx1: number,
    vy1: number,
    pool: ParticlePool | null,
  ): void {
    const motes = this.quality === 'high' && pool !== null;
    for (let i = 0; i < this.views.length; i++) {
      const v = this.views[i]!;
      const s = v.spot;
      const on = s.x > vx0 - 80 && s.x < vx1 + 80 && s.y > vy0 - 40 && s.y < vy1 + 200;
      if (v.img.visible !== on) v.img.setVisible(on);
      if (!on) continue;
      const breathe = 0.82 + 0.12 * Math.sin(clock * 0.8 + s.phase) + 0.06 * Math.sin(clock * 2.3 + s.phase * 2);
      v.img.setAlpha(v.baseAlpha * breathe);
      v.img.scaleX = ((2.9 * T) / 96) * (1 + 0.035 * Math.sin(clock * 0.55 + s.phase));
      if (motes && pool) {
        v.moteTimer -= dt;
        if (v.moteTimer <= 0) {
          v.moteTimer = 0.45 + Math.random() * 0.5;
          const h = 20 + Math.random() * 100;
          // follow the tilted shaft: higher motes are further to the left
          const mx = s.x - Math.sin(SHAFT_TILT) * h + (Math.random() - 0.5) * (18 + h * 0.15);
          pool.emit(
            'fx_pixel',
            mx,
            s.y - h,
            (Math.random() - 0.5) * 5,
            4 + Math.random() * 5,
            2.2 + Math.random() * 1.4,
            shade(s.color, 0.6),
            0.55,
            0.32 + Math.random() * 0.18,
            0,
            0.12,
            SHAFT_DEPTH + 1,
            0,
            true,
          );
        }
      }
    }
  }

  destroy(): void {
    for (const v of this.views) v.img.destroy();
    this.views = [];
  }
}
