import Phaser from 'phaser';
import { loadPrefs, TILE_SIZE } from '../../config';
import type { MapDef } from '../../content/maps/types';
import type { NavGrid } from '../../game/collision';
import type { QualityPreset, SabotageKind } from '../../types';
import { ensureSharedWorldTextures } from '../pixel/SpriteForge';
import { VisionCaster } from './visionCast';

const FOG_COLOR = 0x03050c;
const FOG_ALPHA = 0.86;
/** Soft falloff (px) at the edge of the vision radius (centred on the radius). */
const FEATHER_RADIUS = 46;
/** Soft falloff (px) where a ray is stopped by a wall or door. */
const FEATHER_WALL = 14;
const MAX_RAYS = 192;
const PREFS_REFRESH_SEC = 2;

/**
 * Soft, stencil-free fog of war.
 *
 * The darkness is a triangle mesh drawn by ONE reused Graphics object in the normal sprite
 * batch: for every ray we emit a feathered band (vertex alpha 0 → FOG_ALPHA) starting where
 * the ray stops, then a solid band out to a far ring that covers the whole camera view.
 * Inside the visibility polygon nothing is drawn at all. Compared with the old inverted
 * GeometryMask this needs no stencil pass, no extra framebuffer and no batch flush, and the
 * vision edge is soft instead of razor sharp.
 *
 * The mesh is rebuilt only when the viewer, radius, closed doors, ray budget or camera size
 * change; ray results live in preallocated typed arrays so a rebuild allocates nothing.
 */
export class Lighting2D {
  private readonly scene: Phaser.Scene;
  private readonly caster: VisionCaster;
  private readonly glows: Phaser.GameObjects.Image[] = [];
  private readonly glowBaseAlpha: number[] = [];
  private readonly fog: Phaser.GameObjects.Graphics;
  private readonly alarmOverlay: Phaser.GameObjects.Rectangle;

  private readonly dirX = new Float32Array(MAX_RAYS);
  private readonly dirY = new Float32Array(MAX_RAYS);
  private readonly innerX = new Float32Array(MAX_RAYS);
  private readonly innerY = new Float32Array(MAX_RAYS);
  private readonly outerX = new Float32Array(MAX_RAYS);
  private readonly outerY = new Float32Array(MAX_RAYS);
  private readonly farX = new Float32Array(MAX_RAYS);
  private readonly farY = new Float32Array(MAX_RAYS);
  private dirCount = 0;
  private readonly triOffsets = new Int32Array(MAX_RAYS * 4);
  private triCursor = 0;
  private meshRayCount = 0;
  private readonly useGradient: boolean;

  private time = 0;
  private quality: QualityPreset;
  private prefsTimer = PREFS_REFRESH_SEC;
  private glowMode: 'normal' | 'blackout' | 'meltdown' | '' = '';

  // Dirty-check state: standing still performs 0 raycasts and 0 mesh rebuilds.
  private lastX = -9999;
  private lastY = -9999;
  private lastRad = -1;
  private lastRayCount = 0;
  private lastFarRadius = 0;
  private lastDoorSet: ReadonlySet<string> | null = null;
  private lastDoorSize = -1;

  constructor(scene: Phaser.Scene, map: MapDef, nav: NavGrid) {
    this.scene = scene;
    this.caster = new VisionCaster(nav, map);
    this.useGradient = scene.game.renderer.type === Phaser.WEBGL;
    this.quality = loadPrefs().quality;
    ensureSharedWorldTextures(scene);

    // Cheap ambient room light: one soft radial sprite per room, additive, single texture.
    for (const rm of map.rooms) {
      const cx = (rm.col + rm.w * 0.5) * TILE_SIZE;
      const cy = (rm.row + rm.h * 0.5) * TILE_SIZE;
      const rad = Math.max(rm.w, rm.h) * TILE_SIZE * 0.62;
      const baseAlpha = Math.min(0.42, (rm.lightIntensity ?? 0.16) * 1.6);
      const glow = scene.add
        .image(cx, cy, 'fx_soft')
        .setTint(rm.lightColor)
        .setAlpha(baseAlpha)
        .setDisplaySize(rad * 2, rad * 2 * 0.82)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(320);
      this.glows.push(glow);
      this.glowBaseAlpha.push(baseAlpha);
    }

    this.fog = scene.add.graphics().setDepth(450);

    const worldW = map.cols * TILE_SIZE;
    const worldH = map.rows * TILE_SIZE;
    this.alarmOverlay = scene.add
      .rectangle(-400, -400, worldW + 800, worldH + 800, 0xff1e4d, 0)
      .setOrigin(0, 0)
      .setDepth(460)
      .setVisible(false);
  }

  private rayCountForQuality(): number {
    if (this.quality === 'performance') return 72;
    if (this.quality === 'balanced') return 112;
    return 160;
  }

  private ensureDirections(count: number): void {
    if (count === this.dirCount) return;
    this.dirCount = count;
    // Half-step offset keeps rays off the exact grid axes (avoids corner-grazing flicker).
    for (let i = 0; i < count; i++) {
      const a = ((i + 0.5) / count) * Math.PI * 2;
      this.dirX[i] = Math.cos(a);
      this.dirY[i] = Math.sin(a);
    }
  }

  private farRadius(): number {
    const cam = this.scene.cameras.main;
    const zoom = cam.zoom || 1;
    // Full view diagonal (not half) also covers camera lag / clamping at the map borders.
    return Math.ceil(Math.hypot(cam.width / zoom, cam.height / zoom) + 256);
  }

  private rebuildFog(vx: number, vy: number, radius: number, count: number, farR: number): void {
    const caster = this.caster;
    for (let i = 0; i < count; i++) {
      const dx = this.dirX[i]!;
      const dy = this.dirY[i]!;
      const d = caster.castOne(vx, vy, dx, dy, radius);
      // Free rays fade over [radius - F/2, radius + F/2]. A wall hit inside that band must follow the
      // same radial falloff (never fully lit past where its neighbours already fade), otherwise walls
      // near the vision edge show bright notches.
      const freeInner = Math.max(0, radius - FEATHER_RADIUS * 0.5);
      const freeOuter = radius + FEATHER_RADIUS * 0.5;
      let inner: number;
      let outer: number;
      if (caster.lastHit === 1) {
        inner = Math.min(d, freeInner);
        outer = Math.max(inner + 4, Math.min(d + FEATHER_WALL, freeOuter));
      } else {
        inner = freeInner;
        outer = freeOuter;
      }
      this.innerX[i] = vx + dx * inner;
      this.innerY[i] = vy + dy * inner;
      this.outerX[i] = vx + dx * outer;
      this.outerY[i] = vy + dy * outer;
      this.farX[i] = vx + dx * farR;
      this.farY[i] = vy + dy * farR;
    }

    const fresh = count !== this.meshRayCount;
    if (fresh) {
      // (Re)build the command layout once per ray budget; afterwards only coordinates change.
      this.meshRayCount = count;
      const g = this.fog;
      const c = FOG_COLOR;
      const A = FOG_ALPHA;
      g.clear();
      this.triCursor = 0;
      // WebGL fillTriangle maps vertices (v0, v1, v2) to gradient corners (TL, TR, BL).
      // The Canvas renderer cannot draw vertex gradients: use a half-dark step there instead.
      if (this.useGradient) g.fillGradientStyle(c, c, c, c, 0, 0, A, A);
      else g.fillStyle(c, A * 0.55);
      this.emitFeatherA(count, true);
      if (this.useGradient) g.fillGradientStyle(c, c, c, c, 0, A, A, A);
      this.emitFeatherB(count, true);
      g.fillStyle(c, A);
      this.emitSolid(count, true);
      return;
    }
    this.triCursor = 0;
    this.emitFeatherA(count, false);
    this.emitFeatherB(count, false);
    this.emitSolid(count, false);
  }

  /**
   * Writes one triangle. In build mode it is appended through the Graphics API and its
   * offset recorded; otherwise the existing command is patched in place, so steady-state
   * rebuilds neither grow nor reallocate the Graphics command buffer.
   */
  private tri(build: boolean, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): void {
    const k = this.triCursor++;
    const cb = this.fog.commandBuffer as number[];
    if (build) {
      this.triOffsets[k] = cb.length + 1;
      this.fog.fillTriangle(x0, y0, x1, y1, x2, y2);
      return;
    }
    const o = this.triOffsets[k]!;
    cb[o] = x0;
    cb[o + 1] = y0;
    cb[o + 2] = x1;
    cb[o + 3] = y1;
    cb[o + 4] = x2;
    cb[o + 5] = y2;
  }

  /** Feather band, first half of each quad: inner_i (alpha 0), inner_j (0), outer_i (A). */
  private emitFeatherA(count: number, build: boolean): void {
    const ix = this.innerX;
    const iy = this.innerY;
    const ox = this.outerX;
    const oy = this.outerY;
    for (let i = 0; i < count; i++) {
      const j = i + 1 === count ? 0 : i + 1;
      this.tri(build, ix[i]!, iy[i]!, ix[j]!, iy[j]!, ox[i]!, oy[i]!);
    }
  }

  /** Feather band, second half: inner_j (alpha 0), outer_j (A), outer_i (A). */
  private emitFeatherB(count: number, build: boolean): void {
    const ix = this.innerX;
    const iy = this.innerY;
    const ox = this.outerX;
    const oy = this.outerY;
    for (let i = 0; i < count; i++) {
      const j = i + 1 === count ? 0 : i + 1;
      this.tri(build, ix[j]!, iy[j]!, ox[j]!, oy[j]!, ox[i]!, oy[i]!);
    }
  }

  /** Solid darkness from the feather out to the far ring (two triangles per ray pair). */
  private emitSolid(count: number, build: boolean): void {
    const ox = this.outerX;
    const oy = this.outerY;
    const fx = this.farX;
    const fy = this.farY;
    for (let i = 0; i < count; i++) {
      const j = i + 1 === count ? 0 : i + 1;
      this.tri(build, ox[i]!, oy[i]!, ox[j]!, oy[j]!, fx[i]!, fy[i]!);
      this.tri(build, ox[j]!, oy[j]!, fx[j]!, fy[j]!, fx[i]!, fy[i]!);
    }
  }

  private updateGlows(sabotage: SabotageKind | null): void {
    const mode = sabotage === 'blackout' ? 'blackout' : sabotage === 'meltdown' ? 'meltdown' : 'normal';
    if (mode === 'meltdown') {
      // Lights stutter with the alarm.
      const flick = 0.55 + (Math.sin(this.time * 7.5) + 1) * 0.2;
      for (let i = 0; i < this.glows.length; i++) this.glows[i]!.setAlpha(this.glowBaseAlpha[i]! * flick);
      this.glowMode = mode;
      return;
    }
    if (mode === this.glowMode) return;
    this.glowMode = mode;
    const mul = mode === 'blackout' ? 0.25 : 1;
    for (let i = 0; i < this.glows.length; i++) this.glows[i]!.setAlpha(this.glowBaseAlpha[i]! * mul);
  }

  update(
    viewerX: number,
    viewerY: number,
    visionRadius: number,
    isGhost: boolean,
    closedDoors: ReadonlySet<string>,
    sabotage: SabotageKind | null,
    dt: number,
  ): void {
    this.time += dt;
    this.prefsTimer -= dt;
    if (this.prefsTimer <= 0) {
      // localStorage + JSON parse is far too expensive for every frame.
      this.prefsTimer = PREFS_REFRESH_SEC;
      this.quality = loadPrefs().quality;
    }

    if (closedDoors !== this.lastDoorSet || closedDoors.size !== this.lastDoorSize) {
      this.lastDoorSet = closedDoors;
      this.lastDoorSize = closedDoors.size;
      this.caster.setClosedDoors(closedDoors);
      this.lastRad = -1; // force a fog rebuild
    }

    if (isGhost) {
      if (this.fog.visible) this.fog.setVisible(false);
    } else {
      if (!this.fog.visible) this.fog.setVisible(true);
      const rayCount = Math.min(MAX_RAYS, this.rayCountForQuality());
      const farR = this.farRadius();
      const dirty =
        Math.abs(viewerX - this.lastX) > 0.75 ||
        Math.abs(viewerY - this.lastY) > 0.75 ||
        Math.abs(visionRadius - this.lastRad) > 0.5 ||
        rayCount !== this.lastRayCount ||
        Math.abs(farR - this.lastFarRadius) > 24;

      if (dirty) {
        this.lastX = viewerX;
        this.lastY = viewerY;
        this.lastRad = visionRadius;
        this.lastRayCount = rayCount;
        this.lastFarRadius = farR;
        this.ensureDirections(rayCount);
        this.rebuildFog(viewerX, viewerY, visionRadius, rayCount, farR);
      }
    }

    this.updateGlows(sabotage);

    if (sabotage === 'meltdown') {
      const pulse = (Math.sin(this.time * 7.5) + 1) * 0.5;
      this.alarmOverlay.setFillStyle(0xff1744, 0.06 + pulse * 0.16);
      if (!this.alarmOverlay.visible) this.alarmOverlay.setVisible(true);
    } else if (sabotage === 'blackout') {
      this.alarmOverlay.setFillStyle(0x02030a, 0.22);
      if (!this.alarmOverlay.visible) this.alarmOverlay.setVisible(true);
    } else if (this.alarmOverlay.visible) {
      this.alarmOverlay.setVisible(false);
    }
  }

  destroy(): void {
    for (const g of this.glows) g.destroy();
    this.glows.length = 0;
    this.fog.destroy();
    this.alarmOverlay.destroy();
  }
}
