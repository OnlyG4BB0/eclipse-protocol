import Phaser from 'phaser';
import { loadPrefs, TILE_SIZE } from '../../config';
import type { MapDef } from '../../content/maps/types';
import { castVisionRay, type NavGrid } from '../../game/collision';
import type { SabotageKind } from '../../types';

export class Lighting2D {
  private readonly map: MapDef;
  private readonly nav: NavGrid;
  private readonly ambientGlows: Phaser.GameObjects.Container;
  private readonly fogGraphics: Phaser.GameObjects.Graphics;
  private readonly alarmOverlay: Phaser.GameObjects.Rectangle;
  private readonly polyGeom: Phaser.Geom.Polygon;
  private readonly mask: Phaser.Display.Masks.GeometryMask;
  private readonly maskGraphics: Phaser.GameObjects.Graphics;
  private time = 0;

  // Optimization: dirty-check viewer state so standing still performs 0 raycasts!
  private lastX = -9999;
  private lastY = -9999;
  private lastRad = -1;
  private lastDoorSig = '';
  private lastRayCount = 0;

  constructor(scene: Phaser.Scene, map: MapDef, nav: NavGrid) {
    this.map = map;
    this.nav = nav;

    this.ambientGlows = scene.add.container(0, 0).setDepth(320);
    for (const rm of map.rooms) {
      const cx = (rm.col + rm.w * 0.5) * TILE_SIZE;
      const cy = (rm.row + rm.h * 0.5) * TILE_SIZE;
      const rad = Math.max(rm.w, rm.h) * TILE_SIZE * 0.55;
      const glow = scene.add
        .circle(cx, cy, rad, rm.lightColor, rm.lightIntensity ?? 0.16)
        .setBlendMode(Phaser.BlendModes.ADD);
      this.ambientGlows.add(glow);
    }

    this.maskGraphics = scene.make.graphics({ x: 0, y: 0 });
    this.mask = this.maskGraphics.createGeometryMask();
    this.mask.setInvertAlpha(true);

    const worldW = map.cols * TILE_SIZE;
    const worldH = map.rows * TILE_SIZE;

    this.fogGraphics = scene.add.graphics().setDepth(450);
    this.fogGraphics.fillStyle(0x03050c, 0.86);
    this.fogGraphics.fillRect(-400, -400, worldW + 800, worldH + 800);
    this.fogGraphics.setMask(this.mask);

    this.alarmOverlay = scene.add
      .rectangle(0, 0, worldW + 800, worldH + 800, 0xff1e4d, 0)
      .setOrigin(0, 0)
      .setPosition(-400, -400)
      .setDepth(460);

    this.polyGeom = new Phaser.Geom.Polygon();
  }

  private rayCountForQuality(): number {
    const q = loadPrefs().quality;
    if (q === 'performance') return 56;
    if (q === 'balanced') return 84;
    return 128;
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

    if (isGhost) {
      if (this.fogGraphics.visible) this.fogGraphics.setVisible(false);
    } else {
      if (!this.fogGraphics.visible) this.fogGraphics.setVisible(true);
      const rayCount = this.rayCountForQuality();
      const doorSig = closedDoors.size > 0 ? [...closedDoors].sort().join(',') : '';

      const moved =
        Math.abs(viewerX - this.lastX) > 1.2 ||
        Math.abs(viewerY - this.lastY) > 1.2 ||
        Math.abs(visionRadius - this.lastRad) > 1 ||
        doorSig !== this.lastDoorSig ||
        rayCount !== this.lastRayCount;

      if (moved) {
        this.lastX = viewerX;
        this.lastY = viewerY;
        this.lastRad = visionRadius;
        this.lastDoorSig = doorSig;
        this.lastRayCount = rayCount;

        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i < rayCount; i++) {
          const angle = (i / rayCount) * Math.PI * 2;
          pts.push(castVisionRay(this.nav, this.map, viewerX, viewerY, angle, visionRadius, closedDoors));
        }
        this.polyGeom.setTo(pts);

        this.maskGraphics.clear();
        this.maskGraphics.fillStyle(0xffffff, 1);
        this.maskGraphics.fillPoints(this.polyGeom.points, true);
      }
    }

    if (sabotage === 'meltdown') {
      const pulse = (Math.sin(this.time * 7.5) + 1) * 0.5;
      this.alarmOverlay.setFillStyle(0xff1744, 0.06 + pulse * 0.16);
    } else if (sabotage === 'blackout') {
      this.alarmOverlay.setFillStyle(0x02030a, 0.22);
    } else {
      this.alarmOverlay.setFillStyle(0x000000, 0);
    }
  }

  destroy(): void {
    this.ambientGlows.destroy(true);
    this.fogGraphics.destroy();
    this.maskGraphics.destroy();
    this.alarmOverlay.destroy();
  }
}
