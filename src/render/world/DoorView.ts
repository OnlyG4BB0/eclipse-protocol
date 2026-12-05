import Phaser from 'phaser';
import type { DoorDef, MapDef } from '../../content/maps/types';
import type { ParticlePool } from '../fx/ParticlePool';
import { T, depthForBase, mix, shade } from './Draw3D';

/**
 * Blast doors in the same orthographic 2.5D projection as walls and props:
 * a lit door frame (jambs + lintel) and two armoured panels that slide into the walls.
 *
 *  - 'h' doors sit in a horizontal wall: their south-facing FRONT faces carry the detail.
 *  - 'v' doors sit in a vertical wall: seen from above, so their lit TOP faces carry the detail
 *    and only the south end shows a front face.
 *
 * An 'h' door is one depth-sorted Graphics whose base sits on the door plane. A 'v' door is long
 * along y, so a single base cannot sort it against an operative walking THROUGH it; it is split
 * into layers instead:
 *  - floor  — the retracted panels' guide groove, at floor depth (always under actors);
 *  - north  — north jamb + its lamp + the north panel, sorted by the north panel's south edge;
 *  - main   — south panel, sealed seam and south jamb, sorted by the south end of the footprint.
 * Layers are only re-tessellated while the panels move; a floor warning glow pulses while sealed.
 */

/** Floor-level layer of vertical doors (above floor decals, under footstep dust and actors). */
const DOOR_FLOOR_DEPTH = 4.5;

/** Panel height (px above the floor). Jambs and lintel rise a little higher. */
export const DOOR_H = 32;
const FRAME_EXTRA = 5;
const CLOSE_SPEED = 6.5; // 1 / seconds to slam shut
const OPEN_SPEED = 3.2; // 1 / seconds to retract

type DoorColors = {
  frameTop: number;
  frameFront: number;
  panelTop: number;
  panelFront: number;
  rib: number;
  hazard: number;
  hazardDark: number;
  alarm: number;
  ok: number;
};

function doorColors(map: MapDef): DoorColors {
  const pal = map.wallPalette;
  const gothic = map.backdrop === 'gothic_storm';
  return {
    frameTop: shade(pal.wallTopTrim, 0.12),
    frameFront: shade(mix(pal.wallFace, pal.wallTopTrim, 0.35), -0.05),
    panelTop: gothic ? 0x4a3a52 : shade(mix(pal.wallFace, 0x64748b, 0.45), 0.1),
    panelFront: gothic ? 0x30243a : mix(pal.wallFaceDark, 0x334155, 0.5),
    rib: gothic ? 0x8b6a9e : shade(pal.wallTopTrim, -0.1),
    hazard: gothic ? 0xb45309 : 0xf59e0b,
    hazardDark: 0x11131c,
    alarm: 0xff2a6d,
    ok: 0x38ef7d,
  };
}

export class BlastDoorView {
  readonly def: DoorDef;
  /** Main layer (the whole door for 'h' doors). */
  readonly gfx: Phaser.GameObjects.Graphics;
  /** 'v' doors only: floor groove layer and north jamb / north panel layer. */
  private readonly floorGfx: Phaser.GameObjects.Graphics | null;
  private readonly northGfx: Phaser.GameObjects.Graphics | null;
  /** Centre of the door (world px), for culling. */
  readonly cx: number;
  readonly cy: number;
  private readonly colors: DoorColors;
  private readonly glows: (Phaser.GameObjects.Image | Phaser.GameObjects.Ellipse)[] = [];
  private progress = 0;
  private target = 0;
  private dirty = true;
  private slammed = true;
  private readonly phase: number;

  constructor(scene: Phaser.Scene, def: DoorDef, map: MapDef) {
    this.def = def;
    this.colors = doorColors(map);
    this.cx = (def.col + def.w / 2) * T;
    this.cy = (def.row + def.h / 2) * T;
    this.phase = (def.col * 0.71 + def.row * 0.37) % (Math.PI * 2);
    const base = def.orientation === 'h' ? def.row * T + T / 2 + 5 : (def.row + def.h) * T + 4;
    this.gfx = scene.add.graphics().setDepth(depthForBase(base));
    if (def.orientation === 'v') {
      this.floorGfx = scene.add.graphics().setDepth(DOOR_FLOOR_DEPTH);
      this.northGfx = scene.add.graphics().setDepth(depthForBase(def.row * T + 3));
    } else {
      this.floorGfx = null;
      this.northGfx = null;
    }

    // floor warning glow on both sides of the door (only while sealed)
    const soft = scene.textures.exists('fx_soft');
    const spots: [number, number, number, number][] =
      def.orientation === 'h'
        ? [
            [this.cx, def.row * T - 2, def.w * T * 1.5, T * 1.4],
            [this.cx, (def.row + 1) * T + 4, def.w * T * 1.5, T * 1.4],
          ]
        : [
            [def.col * T - 4, this.cy, T * 1.6, def.h * T * 1.25],
            [(def.col + 1) * T + 4, this.cy, T * 1.6, def.h * T * 1.25],
          ];
    for (const [x, y, w, h] of spots) {
      const g = soft
        ? scene.add.image(x, y, 'fx_soft').setDisplaySize(w, h).setTint(this.colors.alarm)
        : scene.add.ellipse(x, y, w, h, this.colors.alarm, 1);
      g.setBlendMode(Phaser.BlendModes.ADD).setDepth(4).setAlpha(0).setVisible(false);
      this.glows.push(g);
    }
    this.redraw();
  }

  get isClosed(): boolean {
    return this.target === 1;
  }

  setClosed(closed: boolean, instant = false): void {
    const t = closed ? 1 : 0;
    if (t === this.target && !instant) return;
    this.target = t;
    this.slammed = !closed;
    if (instant) {
      this.progress = t;
      this.slammed = true;
    }
    this.dirty = true;
  }

  /** Advances the panel animation; redraws only while visible and changed. */
  update(dt: number, clock: number, onScreen: boolean, pool: ParticlePool | null): void {
    if (this.progress !== this.target) {
      const speed = this.target > this.progress ? CLOSE_SPEED : OPEN_SPEED;
      const step = speed * dt;
      this.progress =
        this.target > this.progress ? Math.min(this.target, this.progress + step) : Math.max(this.target, this.progress - step);
      this.dirty = true;
      if (this.progress === 1 && !this.slammed) {
        this.slammed = true;
        if (pool && onScreen) this.emitSlam(pool);
      }
    }
    if (this.gfx.visible !== onScreen) {
      this.gfx.setVisible(onScreen);
      this.floorGfx?.setVisible(onScreen);
      this.northGfx?.setVisible(onScreen);
    }
    const sealed = this.progress > 0.98;
    for (let i = 0; i < this.glows.length; i++) {
      const g = this.glows[i]!;
      const show = sealed && onScreen;
      if (g.visible !== show) g.setVisible(show);
      if (show) g.setAlpha(0.2 + 0.12 * Math.sin(clock * 4.2 + this.phase + i * 0.6));
    }
    if (onScreen && this.dirty) this.redraw();
  }

  private emitSlam(pool: ParticlePool): void {
    const d = this.def;
    const depth = this.gfx.depth + 0.05;
    const c = this.colors;
    if (d.orientation === 'h') {
      const sy = d.row * T + T / 2 + 4;
      for (let i = 0; i < 7; i++) {
        const y = sy - Math.random() * DOOR_H;
        pool.emit('fx_spark', this.cx, y, (Math.random() - 0.5) * 110, -20 - Math.random() * 40, 0.35 + Math.random() * 0.2, i % 2 ? c.hazard : 0xffe4a8, 0.95, 0.7, 160, 0.3, depth, 1.5, true);
      }
      for (let i = 0; i < 6; i++) {
        const x = d.col * T + Math.random() * d.w * T;
        pool.emit('fx_pixel', x, sy + 2, (Math.random() - 0.5) * 30, -6 - Math.random() * 10, 0.55, 0x94a3b8, 0.5, 1.8, -10, 3.2, depth, 2);
      }
    } else {
      const sx = d.col * T + T / 2;
      for (let i = 0; i < 7; i++) {
        pool.emit('fx_spark', sx, this.cy - DOOR_H, (Math.random() - 0.5) * 70, -30 - Math.random() * 50, 0.35 + Math.random() * 0.2, i % 2 ? c.hazard : 0xffe4a8, 0.95, 0.7, 170, 0.3, depth, 1.5, true);
      }
      for (let i = 0; i < 6; i++) {
        const y = d.row * T + Math.random() * d.h * T;
        pool.emit('fx_pixel', sx + (i % 2 ? 8 : -8), y, (i % 2 ? 1 : -1) * (8 + Math.random() * 14), -4, 0.55, 0x94a3b8, 0.5, 1.8, -10, 3.2, depth, 2);
      }
    }
  }

  /* ----------------------------- drawing ----------------------------- */

  /** Box with footprint (x, y, w, d) spanning heights z0..z1: shaded front + lit top. */
  private box(
    x: number,
    y: number,
    w: number,
    d: number,
    z0: number,
    z1: number,
    top: number,
    front: number,
    g: Phaser.GameObjects.Graphics = this.gfx,
  ): void {
    const fh = z1 - z0;
    const fy = y + d - z1;
    if (fh > 0 && w > 0) {
      // front: three bands, lighter at the top, darker toward the floor
      const b1 = Math.max(1, Math.round(fh * 0.3));
      const b2 = Math.max(1, Math.round(fh * 0.4));
      g.fillStyle(shade(front, 0.08), 1);
      g.fillRect(x, fy, w, b1);
      g.fillStyle(front, 1);
      g.fillRect(x, fy + b1, w, b2);
      g.fillStyle(shade(front, -0.3), 1);
      g.fillRect(x, fy + b1 + b2, w, fh - b1 - b2);
      g.fillStyle(0x000000, 0.3);
      g.fillRect(x + w - 1, fy, 1, fh);
      g.fillStyle(0x000000, 0.5);
      g.fillRect(x, fy + fh - 1, w, 1);
    }
    if (w > 0 && d > 0) {
      const ty = y - z1;
      g.fillStyle(top, 1);
      g.fillRect(x, ty, w, d);
      g.fillStyle(0xffffff, 0.22);
      g.fillRect(x, ty, w, 1);
      g.fillRect(x, ty, 1, d);
      g.fillStyle(0xffffff, 0.12);
      g.fillRect(x, ty + d - 1, w, 1);
    }
  }

  /** Diagonal hazard stripes inside a vertical band. */
  private stripes(x: number, y: number, w: number, h: number): void {
    const g = this.gfx;
    const c = this.colors;
    g.fillStyle(c.hazardDark, 1);
    g.fillRect(x, y, w, h);
    g.fillStyle(c.hazard, 0.95);
    for (let yy = y; yy < y + h; yy += 6) {
      const y0 = yy;
      const y1 = Math.min(y + h, yy + 3);
      if (y1 <= y0) break;
      g.fillPoints(
        [
          { x, y: Math.min(y + h, y0 + 3) },
          { x: x + w, y: y0 },
          { x: x + w, y: y1 },
          { x, y: Math.min(y + h, y1 + 3) },
        ],
        true,
      );
    }
  }

  private redraw(): void {
    this.dirty = false;
    this.gfx.clear();
    this.floorGfx?.clear();
    this.northGfx?.clear();
    if (this.def.orientation === 'h') this.drawH();
    else this.drawV();
  }

  private drawH(): void {
    const d = this.def;
    const c = this.colors;
    const g = this.gfx;
    const p = this.progress;
    const x0 = d.col * T;
    const x1 = (d.col + d.w) * T;
    const fy = d.row * T + T / 2 - 4;
    const fd = 8;
    const H = DOOR_H;
    const top = H + FRAME_EXTRA;

    // rear jamb faces & panel recesses (drawn first, behind the panels)
    const inner0 = x0 + 3;
    const inner1 = x1 - 3;
    const half = (inner1 - inner0) / 2;
    const pw = Math.round(half * p);

    if (p > 0.001) {
      // left panel
      this.panelH(inner0, fy + 1, pw, fd - 2, H, true);
      // right panel
      this.panelH(inner1 - pw, fy + 1, pw, fd - 2, H, false);
      if (p > 0.98) {
        // sealed seam glow
        g.fillStyle(c.alarm, 0.9);
        g.fillRect(inner0 + half - 1, fy + fd - 1 - H + 4, 2, H - 8);
      }
    }

    // jambs
    this.box(x0 - 4, fy - 1, 7, fd + 2, 0, top, c.frameTop, c.frameFront);
    this.box(x1 - 3, fy - 1, 7, fd + 2, 0, top, c.frameTop, c.frameFront);
    // lintel
    this.box(x0 - 4, fy - 1, x1 - x0 + 8, fd + 2, H, top, c.frameTop, c.frameFront);
    // lintel status lamps
    const lampY = fy + fd + 1 - top + 1;
    const lamp = this.target === 1 ? c.alarm : c.ok;
    for (const lx of [x0 + 6, x1 - 9]) {
      g.fillStyle(0x05070f, 1);
      g.fillRect(lx - 1, lampY, 5, 3);
      g.fillStyle(lamp, 1);
      g.fillRect(lx, lampY + 1, 3, 1);
    }
    // jamb guide rails (where the panels slide)
    g.fillStyle(0x000000, 0.45);
    g.fillRect(x0 + 2, fy + fd + 1 - H, 1, H - 1);
    g.fillRect(x1 - 3, fy + fd + 1 - H, 1, H - 1);
  }

  /** One sliding panel of a horizontal door; `leftSide` puts the leading edge on the right. */
  private panelH(x: number, y: number, w: number, d: number, H: number, leftSide: boolean): void {
    if (w <= 0) return;
    const c = this.colors;
    const g = this.gfx;
    this.box(x, y, w, d, 0, H, c.panelTop, c.panelFront);
    const fy = y + d - H;
    // horizontal ribs
    g.fillStyle(0x000000, 0.35);
    g.fillRect(x, fy + Math.round(H * 0.36), w, 1);
    g.fillRect(x, fy + Math.round(H * 0.7), w, 1);
    g.fillStyle(c.rib, 0.5);
    g.fillRect(x, fy + Math.round(H * 0.36) + 1, w, 1);
    g.fillRect(x, fy + Math.round(H * 0.7) + 1, w, 1);
    // rivets
    g.fillStyle(0xffffff, 0.18);
    for (let rx = x + 4; rx < x + w - 3; rx += 8) {
      g.fillRect(rx, fy + 3, 1, 1);
      g.fillRect(rx, fy + H - 4, 1, 1);
    }
    // hazard band on the leading edge
    const bw = Math.min(7, w);
    const bx = leftSide ? x + w - bw : x;
    this.stripes(bx, fy + 2, bw, H - 4);
  }

  private drawV(): void {
    const d = this.def;
    const c = this.colors;
    const g = this.gfx;
    const ng = this.northGfx ?? g;
    const fg = this.floorGfx ?? g;
    const p = this.progress;
    const y0 = d.row * T;
    const y1 = (d.row + d.h) * T;
    const fx = d.col * T + T / 2 - 5;
    const fw = 10;
    const H = DOOR_H;
    const top = H + FRAME_EXTRA;
    const lamp = this.target === 1 ? c.alarm : c.ok;

    const inner0 = y0 + 3;
    const inner1 = y1 - 3;
    const half = (inner1 - inner0) / 2;
    const nh = Math.round(half * p);

    // floor layer: guide groove the panels retract along (always under whoever walks through)
    if (p < 0.999) {
      fg.fillStyle(0x000000, 0.28);
      fg.fillRect(fx + 3, inner0 + nh, fw - 6, inner1 - inner0 - nh * 2);
      fg.fillStyle(0xffffff, 0.06);
      fg.fillRect(fx + 3, inner0 + nh, 1, inner1 - inner0 - nh * 2);
    }

    // north layer: jamb + lamp, then the north panel; sorted by the panel's leading (south) edge
    this.box(fx - 2, y0 - 4, fw + 4, 7, 0, top, c.frameTop, c.frameFront, ng);
    ng.fillStyle(lamp, 1);
    ng.fillRect(fx + 3, y0 - 4 - top + 2, fw - 6, 2);
    if (this.northGfx) this.northGfx.setDepth(depthForBase(Math.max(y0 + 3, inner0 + nh)));

    if (p > 0.001) {
      this.panelV(fx, inner0, fw, nh, H, true, ng);
      this.panelV(fx, inner1 - nh, fw, nh, H, false, g);
      if (p > 0.98) {
        g.fillStyle(c.alarm, 0.95);
        g.fillRect(fx + 2, inner0 + half - H - 1, fw - 4, 2);
      }
    }

    // main layer: south jamb + lamp
    this.box(fx - 2, y1 - 3, fw + 4, 7, 0, top, c.frameTop, c.frameFront, g);
    g.fillStyle(lamp, 1);
    g.fillRect(fx + 3, y1 - 3 - top + 2, fw - 6, 2);
  }

  /** One sliding panel of a vertical door; `north` puts the leading edge at the south end. */
  private panelV(x: number, y: number, w: number, len: number, H: number, north: boolean, g: Phaser.GameObjects.Graphics): void {
    if (len <= 0) return;
    const c = this.colors;
    this.box(x, y, w, len, 0, H, c.panelTop, c.panelFront, g);
    const ty = y - H;
    // top face: centre groove + cross ribs
    g.fillStyle(0x000000, 0.35);
    g.fillRect(x + w / 2 - 0.5, ty + 2, 1, len - 4);
    g.fillStyle(c.rib, 0.5);
    for (let yy = ty + 6; yy < ty + len - 4; yy += 10) g.fillRect(x + 1, yy, w - 2, 1);
    // hazard band on the leading edge
    const bl = Math.min(8, len);
    const by = north ? ty + len - bl : ty;
    g.fillStyle(c.hazardDark, 1);
    g.fillRect(x + 1, by, w - 2, bl);
    g.fillStyle(c.hazard, 0.95);
    for (let xx = x + 1; xx < x + w - 1; xx += 4) g.fillRect(xx, by + ((xx >> 2) % 2 === 0 ? 0 : 4), 2, Math.min(4, bl));
    // east edge in shadow (light from the top-left)
    g.fillStyle(0x000000, 0.3);
    g.fillRect(x + w - 1, ty, 1, len);
  }

  destroy(): void {
    this.gfx.destroy();
    this.floorGfx?.destroy();
    this.northGfx?.destroy();
    for (const g of this.glows) g.destroy();
    this.glows.length = 0;
  }
}
