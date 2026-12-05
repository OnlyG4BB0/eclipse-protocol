import { describe, expect, it } from 'vitest';
import { TILE_SIZE } from '../src/config';
import { MAP_LIST } from '../src/content/maps';
import { buildNavGrid, hasLineOfSight, isTileOpaque, tileCenter, type NavGrid } from '../src/game/collision';
import type { MapDef } from '../src/content/maps/types';
import { ShelfPacker, type AtlasRect } from '../src/render/pixel/atlasLayout';
import { VISION_EDGE_PUSH, VisionCaster } from '../src/render/world/visionCast';

function overlaps(a: AtlasRect, b: AtlasRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Same frame mix SpriteForge packs per look: 40 operative, 6 death, 14 parasite frames. */
const LOOK_SIZES = [
  ...Array.from({ length: 40 }, () => ({ w: 48, h: 64 })),
  ...Array.from({ length: 6 }, () => ({ w: 64, h: 52 })),
  ...Array.from({ length: 14 }, () => ({ w: 64, h: 68 })),
];

describe('ShelfPacker (operative atlas pages)', () => {
  it('packs several looks per 1024 page without overlaps, inside bounds, with gutters', () => {
    const packer = new ShelfPacker(1024, 1024, 2);
    const all: AtlasRect[] = [];
    let looks = 0;
    for (;;) {
      const rects = packer.packAll(LOOK_SIZES);
      if (!rects) break;
      looks++;
      expect(rects).toHaveLength(LOOK_SIZES.length);
      all.push(...rects);
    }
    expect(looks).toBeGreaterThanOrEqual(3);
    for (const r of all) {
      expect(r.x).toBeGreaterThanOrEqual(2);
      expect(r.y).toBeGreaterThanOrEqual(2);
      expect(r.x + r.w).toBeLessThanOrEqual(1024 - 2);
      expect(r.y + r.h).toBeLessThanOrEqual(1024 - 2);
    }
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        // Grow one rect by the gutter: neighbours must never touch (no NEAREST bleeding).
        expect(overlaps({ x: a.x - 1, y: a.y - 1, w: a.w + 2, h: a.h + 2 }, b)).toBe(false);
      }
    }
  });

  it('is all-or-nothing: a group that does not fit leaves the packer untouched', () => {
    const packer = new ShelfPacker(256, 140, 2);
    const first = packer.packAll([{ w: 100, h: 60 }]);
    expect(first).not.toBeNull();
    const before = packer.usedHeight;
    expect(packer.packAll([{ w: 100, h: 60 }, { w: 100, h: 60 }, { w: 100, h: 60 }, { w: 100, h: 60 }])).toBeNull();
    expect(packer.usedHeight).toBe(before);
    expect(packer.packAll([{ w: 100, h: 60 }])).not.toBeNull();
  });
});

/**
 * Exact-enough reference: marches the ray in 1/8 px steps against `isTileOpaque`.
 * (`castVisionRay` in game/collision samples every 6 px and can step over a tile corner the
 * ray only grazes, so it is not precise enough to validate an exact DDA.)
 */
function fineRay(nav: NavGrid, map: MapDef, ox: number, oy: number, dx: number, dy: number, R: number): number {
  for (let t = 0; t < R; t += 0.125) {
    if (isTileOpaque(nav, map, Math.floor((ox + dx * t) / TILE_SIZE), Math.floor((oy + dy * t) / TILE_SIZE))) return t;
  }
  return R;
}

describe('VisionCaster (fog of war rays)', () => {
  for (const map of MAP_LIST) {
    it(`${map.id}: agrees with an exact ray march / line of sight from the spawn`, () => {
      const nav = buildNavGrid(map);
      const caster = new VisionCaster(nav, map);
      caster.setClosedDoors(new Set());
      const o = tileCenter(map.spawn[0], map.spawn[1]);
      const R = 300;
      for (let i = 0; i < 180; i++) {
        const a = ((i + 0.5) / 180) * Math.PI * 2;
        const dx = Math.cos(a);
        const dy = Math.sin(a);
        const d = caster.castOne(o.x, o.y, dx, dy, R);
        expect(d).toBeGreaterThan(0);
        expect(d).toBeLessThanOrEqual(R);

        const wall = fineRay(nav, map, o.x, o.y, dx, dy, R);
        if (caster.lastHit === 0) {
          // Clear ray: no wall before R (a wall whose pushed edge reaches R counts as clear; also a north wall whose 2.5D face is lit up to the radius).
          expect(wall).toBeGreaterThan(dy < 0 ? R - 2.5 * TILE_SIZE : R - VISION_EDGE_PUSH - 0.5);
        } else {
          // The DDA stops on exactly the first opaque tile the ray touches...
          const hit = d - VISION_EDGE_PUSH;
          if (dy >= 0) expect(Math.abs(hit - wall)).toBeLessThanOrEqual(0.5);
          // ...and looking north the wall-face extension may only push further, never shorter.
          else expect(hit).toBeGreaterThanOrEqual(wall - 0.5);
        }
        // Everything strictly before the first wall is in line of sight. (A north-facing wall
        // just inside R may be reported as a clear ray: its lit face reaches the radius.)
        const seen = Math.max(0, Math.min(caster.lastHit ? d - VISION_EDGE_PUSH : d, wall) - 2);
        expect(hasLineOfSight(nav, map, o.x, o.y, o.x + dx * seen, o.y + dy * seen)).toBe(true);
      }
    });
  }

  it('closed doors block rays and reopen cleanly', () => {
    const map = MAP_LIST.find((m) => m.doors.length > 0)!;
    const nav = buildNavGrid(map);
    const caster = new VisionCaster(nav, map);
    const door = map.doors[0]!;
    const c = door.col + Math.floor(door.w / 2);
    const r = door.row + Math.floor(door.h / 2);
    expect(caster.isOpaque(c, r)).toBe(nav.floor[r * nav.cols + c] === 0);
    caster.setClosedDoors(new Set([door.id]));
    expect(caster.isOpaque(c, r)).toBe(true);
    caster.setClosedDoors(new Set());
    expect(caster.isOpaque(c, r)).toBe(nav.floor[r * nav.cols + c] === 0);
  });

  it('never allocates per ray (returns plain numbers)', () => {
    const map = MAP_LIST[0]!;
    const caster = new VisionCaster(buildNavGrid(map), map);
    const o = tileCenter(map.spawn[0], map.spawn[1]);
    expect(typeof caster.castOne(o.x, o.y, 1, 0, 200)).toBe('number');
    expect(caster.castOne(o.x, o.y, Number.NaN, Number.NaN, 200)).toBeLessThanOrEqual(200);
  });
});
