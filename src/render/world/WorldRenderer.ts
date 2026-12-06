import Phaser from 'phaser';
import { loadPrefs } from '../../config';
import type { MapDef, PropDef } from '../../content/maps/types';
import { getActiveSeason } from '../../content/season';
import { buildNavGrid, tileCenter, type NavGrid } from '../../game/collision';
import type { QualityPreset, SeasonTheme } from '../../types';
import { ParticlePool } from '../fx/ParticlePool';
import { ensureSharedWorldTextures } from '../pixel/SpriteForge';
import { UITheme } from '../ui/Theme';
import { BlastDoorView } from './DoorView';
import { T, WORLD_OVERLAY_DEPTH, depthForBase, makeCanvas } from './Draw3D';
import { LightShafts, planLightSpots } from './LightShafts';
import { createPropLive, drawPropBody, propSpec, type PropSpec } from './Props3D';
import { animatedItemPos, setItemVisible, type AnimatedWorldItem, type FadeRef } from './WorldAnim';
import {
  BAKE_TOP,
  bakeWorld,
  computeLowWallOccluders,
  computeTallWallOccluders,
  computeWallField,
  computeWindowSpans,
  type OccluderSpan,
} from './WorldBake';
import { addStaticCanvasTexture } from '../canvasTexture';

export type { AnimatedWorldItem } from './WorldAnim';

/**
 * 2.5D world renderer.
 *
 * Static geometry (void backdrop, floors, decals, light pools, soft cast shadows, double-height
 * walls with cornices / seams / glowing baseboards, wall windows) is baked ONCE into a few large
 * canvas textures (split in <= 2048 px chunks). Extruded props are baked into a small atlas and
 * shown as one depth-sorted image each. Only animated parts stay live (and are culled off-screen):
 * prop overlays, blast doors, volumetric light shafts, markers and pooled particles.
 *
 * Depth scheme (shared with ActorView: `100 + y * 0.1`):
 *   1        baked world (floor + walls)
 *   3..12    floor overlays (med-scan pad, stage spots, door warning glow, vents)
 *   84..85   footstep dust
 *   100+     actors / corpses / props / doors / CCTV / low-wall occluders sorted by their ground
 *            contact line (112x76 maps reach ~282)
 *   292      markers + ambient pooled particles (WORLD_OVERLAY_DEPTH, above every actor)
 *   296      light shafts (below Lighting2D glows at 320 and the fog at 450)
 */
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
  /** Particle pool owned by the world (ambient motes, bubbles, door sparks, shaft dust). */
  fx: ParticlePool;
  /** 3D blast doors by id. */
  doors: Map<string, BlastDoorView>;
  /** Volumetric ceiling light shafts. */
  shafts: LightShafts;
  updateAnimations: (scene: Phaser.Scene, map: MapDef, clock: number, dt: number) => void;
  destroy: () => void;
};

/* ------------------------------------------------------------------ */
/* Texture cache                                                       */
/* ------------------------------------------------------------------ */

const TEX_PREFIX = 'w3d_';
const BAKE_VERSION = 5;
const CHUNK = 2048;
const CHUNK_OVERLAP = 2;
const PROP_PAD = 14;
const ATLAS_W = 2048;
const ATLAS_MAX_H = 2048;
const CULL_MARGIN = 160;

/** Cheap content signature so cached bakes are invalidated when a map's layout changes. */
function mapSignature(map: MapDef): string {
  const parts: number[] = [map.cols, map.rows, map.wallPalette.wallFace, map.wallPalette.baseboard];
  for (const r of map.rooms) parts.push(r.col, r.row, r.w, r.h, r.chamfer ?? 0, r.tint, r.lightColor, r.name.length);
  for (const c of map.corridors) parts.push(c.col, c.row, c.w, c.h);
  for (const p of map.props) parts.push(p.col, p.row, p.w, p.h, p.kind.length, p.glowColor ?? 0, p.solid ? 1 : 0);
  for (const d of map.doors) parts.push(d.col, d.row, d.w, d.h);
  for (const s of map.sensors) parts.push(s.col, s.row, s.w, s.h);
  let h = 2166136261;
  for (const v of parts) {
    h ^= v | 0;
    h = Math.imul(h, 16777619);
  }
  return `${map.id}_${map.cols}x${map.rows}_${(h >>> 0).toString(36)}_v${BAKE_VERSION}`;
}

/** Keeps GPU memory bounded: only the current map's baked textures stay cached. */
function purgeOtherWorldTextures(scene: Phaser.Scene, keepPrefix: string): void {
  for (const key of scene.textures.getTextureKeys()) {
    if (key.startsWith(TEX_PREFIX) && !key.startsWith(keepPrefix)) scene.textures.remove(key);
  }
}

function displayFontReady(): boolean {
  try {
    return typeof document !== 'undefined' && !!document.fonts && document.fonts.check(`800 11px ${UITheme.fontDisplay}`);
  } catch {
    return false;
  }
}

type Chunk = { key: string; x: number; y: number; w: number; h: number; coreW: number; coreH: number };

function chunkRects(W: number, H: number, keyBase: string): Chunk[] {
  const out: Chunk[] = [];
  // Step by CHUNK - overlap so a chunk INCLUDING its overlap never exceeds CHUNK px
  // (GPUs with MAX_TEXTURE_SIZE 2048 reject a 2050 px texture).
  const core = CHUNK - CHUNK_OVERLAP;
  for (let y = 0, j = 0; y < H; y += core, j++) {
    for (let x = 0, i = 0; x < W; x += core, i++) {
      const coreW = Math.min(core, W - x);
      const coreH = Math.min(core, H - y);
      out.push({
        key: `${keyBase}${i}_${j}`,
        x,
        y,
        // a 2 px overlap hides seams between chunks at fractional camera zoom
        w: Math.min(W - x, coreW + CHUNK_OVERLAP),
        h: Math.min(H - y, coreH + CHUNK_OVERLAP),
        coreW,
        coreH,
      });
    }
  }
  return out;
}

type PropCell = { prop: PropDef; spec: PropSpec; idx: number; w: number; h: number; x: number; y: number; page: number };

/** Shelf-packs the extruded props into atlas pages (deterministic, so cached pages can be reused). */
function packProps(map: MapDef): { cells: PropCell[]; pages: { w: number; h: number }[] } {
  const cells: PropCell[] = [];
  map.props.forEach((prop, idx) => {
    const spec = propSpec(prop);
    if (spec.floor || spec.wall) return;
    cells.push({
      prop,
      spec,
      idx,
      w: Math.ceil(prop.w * T + PROP_PAD * 2),
      h: Math.ceil(spec.top + prop.h * T + PROP_PAD * 2),
      x: 0,
      y: 0,
      page: 0,
    });
  });
  const order = [...cells].sort((a, b) => b.h - a.h || b.w - a.w || a.idx - b.idx);
  const pages: { w: number; h: number }[] = [];
  let page = 0;
  let x = 0;
  let y = 0;
  let shelfH = 0;
  let usedW = 0;
  for (const c of order) {
    const w = Math.min(c.w, ATLAS_W);
    if (x + w > ATLAS_W) {
      x = 0;
      y += shelfH + 2;
      shelfH = 0;
    }
    if (y + c.h > ATLAS_MAX_H) {
      pages[page] = { w: usedW, h: y };
      page++;
      x = 0;
      y = 0;
      shelfH = 0;
      usedW = 0;
    }
    c.x = x;
    c.y = y;
    c.page = page;
    x += w + 2;
    usedW = Math.max(usedW, x);
    shelfH = Math.max(shelfH, c.h);
  }
  if (order.length > 0) pages[page] = { w: usedW, h: y + shelfH };
  return { cells, pages };
}

/* ------------------------------------------------------------------ */
/* Markers & decorations                                               */
/* ------------------------------------------------------------------ */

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
  c.setDepth(WORLD_OVERLAY_DEPTH);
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

/** Nearest walkable tile of `roomIdx` around (c, r), or null. */
function freeTileNear(nav: NavGrid, roomIdx: number, c: number, r: number): { c: number; r: number } | null {
  for (let rad = 0; rad <= 4; rad++) {
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== rad) continue;
        const cc = c + dx;
        const rr = r + dy;
        if (cc < 0 || rr < 0 || cc >= nav.cols || rr >= nav.rows) continue;
        const i = rr * nav.cols + cc;
        if (nav.walkableBase[i] === 1 && nav.roomIdx[i] === roomIdx) return { c: cc, r: rr };
      }
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* buildWorld                                                          */
/* ------------------------------------------------------------------ */

type Fadeable = {
  img: Phaser.GameObjects.Image;
  fade: FadeRef;
  x0: number;
  x1: number;
  yTop: number;
  yBase: number;
};

export function buildWorld(scene: Phaser.Scene, map: MapDef): BuiltWorld {
  ensureSharedWorldTextures(scene);
  const nav = buildNavGrid(map);
  const worldW = map.cols * T;
  const worldH = map.rows * T;
  const created: Phaser.GameObjects.GameObject[] = [];

  const sig = mapSignature(map);
  const prefix = `${TEX_PREFIX}${sig}_`;
  purgeOtherWorldTextures(scene, prefix);

  const field = computeWallField(nav);
  const spots = planLightSpots(map, nav);
  const windows = computeWindowSpans(map, field);

  // ---- baked floor + walls (chunked) ----
  const labels = displayFontReady();
  // Only one label variant of this map stays resident (a cold start may have baked the other one).
  const otherVariant = `${prefix}world_${labels ? 'n' : 'l'}_`;
  for (const key of scene.textures.getTextureKeys()) if (key.startsWith(otherVariant)) scene.textures.remove(key);
  const bakeH = worldH + BAKE_TOP;
  const chunks = chunkRects(worldW, bakeH, `${prefix}world_${labels ? 'l' : 'n'}_`);
  if (!chunks.every((ch) => scene.textures.exists(ch.key))) {
    const full = bakeWorld(map, nav, field, { spots, windows, labels });
    for (const ch of chunks) {
      if (scene.textures.exists(ch.key)) continue;
      const { canvas, ctx } = makeCanvas(ch.w, ch.h);
      ctx.drawImage(full, ch.x, ch.y, ch.w, ch.h, 0, 0, ch.w, ch.h);
      addStaticCanvasTexture(scene, ch.key, canvas)?.setFilter(Phaser.Textures.FilterMode.NEAREST);
    }
    full.width = 1;
    full.height = 1;
  }
  for (const ch of chunks) {
    // '__BASE' explicitly: adding crop frames below changes a texture's default frame
    created.push(scene.add.image(ch.x, ch.y - BAKE_TOP, ch.key, '__BASE').setOrigin(0, 0).setDepth(1));
  }

  // ---- wall parts re-drawn above actors (y-sorted crops of the same baked texture) ----
  // Low south walls (actors north of them), plus side-wall columns / corner pillars whose raised caps
  // an operative hugging a west or east wall overlaps. Culled to the camera in updateAnimations.
  const occluders: { img: Phaser.GameObjects.Image; x0: number; y0: number; x1: number; y1: number }[] = [];
  const addOccluders = (spans: OccluderSpan[], tag: string): void => {
    spans.forEach((o, i) => {
      const oy0 = o.y + BAKE_TOP;
      const oy1 = oy0 + o.h;
      chunks.forEach((ch, k) => {
        const ix0 = Math.max(o.x, ch.x);
        const ix1 = Math.min(o.x + o.w, ch.x + ch.coreW);
        const iy0 = Math.max(oy0, ch.y);
        const iy1 = Math.min(oy1, ch.y + ch.coreH);
        if (ix1 <= ix0 || iy1 <= iy0) return;
        const tex = scene.textures.get(ch.key);
        const frame = `${tag}${i}_${k}`;
        if (!tex.has(frame)) tex.add(frame, 0, ix0 - ch.x, iy0 - ch.y, ix1 - ix0, iy1 - iy0);
        const img = scene.add
          .image(ix0, iy0 - BAKE_TOP, ch.key, frame)
          .setOrigin(0, 0)
          .setDepth(depthForBase(o.baseY));
        created.push(img);
        occluders.push({ img, x0: ix0, y0: iy0 - BAKE_TOP, x1: ix1, y1: iy1 - BAKE_TOP });
      });
    });
  };
  addOccluders(computeLowWallOccluders(field), 'o');
  addOccluders(computeTallWallOccluders(field), 't');
  let occCullX = Number.NaN;
  let occCullY = Number.NaN;
  let occCullW = -1;

  // ---- room names (live fallback when the display font was not ready for the bake) ----
  if (!labels) {
    for (const rm of map.rooms) {
      const lbl = scene.add
        .text((rm.col + rm.w * 0.5) * T, (rm.row + rm.h - 1.35) * T, rm.name.toUpperCase(), {
          fontFamily: UITheme.fontDisplay,
          fontSize: '10px',
          fontStyle: '700',
          color: '#94a3b8',
          resolution: 2,
        })
        .setOrigin(0.5)
        .setAlpha(0.3)
        .setDepth(5);
      created.push(lbl);
    }
  }

  // ---- extruded props (atlas) + live overlays ----
  const animatedItems: AnimatedWorldItem[] = [];
  const fadeables: Fadeable[] = [];
  const { cells, pages } = packProps(map);
  const atlasKey = (page: number): string => `${prefix}props_${page}`;
  const theme = map.backdrop;
  pages.forEach((pg, page) => {
    const key = atlasKey(page);
    if (scene.textures.exists(key)) return;
    const { canvas, ctx } = makeCanvas(pg.w, pg.h);
    for (const c of cells) {
      if (c.page !== page) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(c.x, c.y, c.w, c.h);
      ctx.clip();
      ctx.translate(c.x + PROP_PAD, c.y + PROP_PAD + c.spec.top);
      drawPropBody(ctx, c.prop, theme);
      ctx.restore();
    }
    const tex = addStaticCanvasTexture(scene, key, canvas);
    if (tex) {
      tex.setFilter(Phaser.Textures.FilterMode.NEAREST);
      for (const c of cells) if (c.page === page) tex.add(`p${c.idx}`, 0, c.x, c.y, c.w, c.h);
    }
  });
  const cellByIdx = new Map<number, PropCell>();
  for (const c of cells) cellByIdx.set(c.idx, c);

  map.props.forEach((prop, idx) => {
    const px = prop.col * T;
    const py = prop.row * T;
    const pw = prop.w * T;
    const ph = prop.h * T;
    const solid = prop.solid === true;
    const depth = solid ? depthForBase(py + ph) : 12;
    const cell = cellByIdx.get(idx);
    let img: Phaser.GameObjects.Image | null = null;
    if (cell) {
      const key = atlasKey(cell.page);
      if (scene.textures.exists(key) && scene.textures.get(key).has(`p${idx}`)) {
        img = scene.add
          .image(px - PROP_PAD, py - cell.spec.top - PROP_PAD, key, `p${idx}`)
          .setOrigin(0, 0)
          .setDepth(depth);
        created.push(img);
      }
    }
    const local: AnimatedWorldItem[] = [];
    createPropLive(scene, prop, depth, local, created);
    if (img && cell && solid && cell.spec.top >= 40) {
      const fade: FadeRef = { v: 1 };
      for (const it of local) it.fade = fade;
      fadeables.push({ img, fade, x0: px - 4, x1: px + pw + 4, yTop: py - cell.spec.top, yBase: py + ph - 4 });
    }
    for (const it of local) animatedItems.push(it);
  });

  // ---- vents ----
  const ventSprites = new Map<string, Phaser.GameObjects.Image>();
  for (const v of map.vents) {
    const pos = tileCenter(v.col, v.row);
    const img = scene.add.image(pos.x, pos.y, 'prop_vent_closed').setDepth(15);
    ventSprites.set(v.id, img);
    created.push(img);
  }

  // ---- CCTV cameras (gentle pan) ----
  const cameraSprites: Phaser.GameObjects.Image[] = [];
  for (const cam of map.cameras) {
    const pos = tileCenter(cam.col, cam.row);
    // Wall-mounted: sorts with the south edge of its tile so actors further south pass in front.
    const img = scene.add.image(pos.x, pos.y - 10, 'prop_cam_off').setDepth(depthForBase(pos.y + T * 0.5));
    cameraSprites.push(img);
    created.push(img);
  }

  // ---- 3D blast doors ----
  const doors = new Map<string, BlastDoorView>();
  const doorGraphics = new Map<string, Phaser.GameObjects.Graphics>();
  for (const door of map.doors) {
    const view = new BlastDoorView(scene, door, map);
    doors.set(door.id, view);
    doorGraphics.set(door.id, view.gfx);
  }

  // ---- markers ----
  const taskMarkers = new Map<string, Phaser.GameObjects.Container>();
  for (const t of map.tasks) {
    const pos = tileCenter(t.col, t.row);
    const marker = makeWorldBadge(scene, pos.x, pos.y - 8, 0xffb703, '!');
    // Anchored to the console's own depth (not the overlay band), so an operative standing in front
    // of the console covers the badge instead of having a '!' painted over their head.
    marker.setDepth(depthForBase(pos.y + T * 0.5) + 0.01);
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
  emergencyMarker.setDepth(depthForBase(emPos.y + T * 0.5) + 0.01);
  created.push(emergencyMarker);

  // ---- seasonal lanterns (Halloween pumpkins / winter frost lanterns) ----
  let season: SeasonTheme = getActiveSeason();
  if (season !== 'none') {
    const col = season === 'halloween' ? 0xff7b00 : 0x67e8f9;
    map.rooms.slice(0, 8).forEach((rm, roomIdx) => {
      const t = freeTileNear(nav, roomIdx, rm.col + 2, rm.row + 2);
      if (!t) return;
      const dx = (t.c + 0.5) * T;
      const dy = (t.r + 0.5) * T;
      const d = depthForBase(dy + 6);
      const shadow = scene.add.ellipse(dx + 2, dy + 6, 16, 6, 0x02040a, 0.45).setDepth(3);
      const body = scene.add.circle(dx, dy - 4, 6.5, col, 0.92).setStrokeStyle(2, 0x090d18).setDepth(d);
      const shine = scene.add.circle(dx - 2, dy - 6.5, 1.8, 0xffffff, 0.75).setDepth(d + 0.001);
      const aura = scene.add
        .circle(dx, dy - 4, 22, col, 0.18)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(d + 0.002);
      created.push(shadow, body, shine, aura);
      animatedItems.push({ kind: 'pulse', obj: aura, baseAlpha: 0.18, speed: 3.1, phase: roomIdx });
    });
  }

  // ---- volumetric light shafts + particle pool ----
  let quality: QualityPreset = loadPrefs().quality;
  const shafts = new LightShafts(scene, spots, quality);
  const fx = new ParticlePool(scene, 192, WORLD_OVERLAY_DEPTH);

  // per-item culling state (positions are static: computed once)
  let itemX = new Float32Array(0);
  let itemY = new Float32Array(0);
  let itemOn = new Uint8Array(0);
  const syncItemCache = (items: AnimatedWorldItem[]): void => {
    if (itemX.length === items.length) return;
    itemX = new Float32Array(items.length);
    itemY = new Float32Array(items.length);
    itemOn = new Uint8Array(items.length).fill(1);
    for (let i = 0; i < items.length; i++) {
      const p = animatedItemPos(items[i]!);
      itemX[i] = p.x;
      itemY[i] = p.y;
    }
  };
  syncItemCache(animatedItems);

  let prefsTimer = 1;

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
    fx,
    doors,
    shafts,
    updateAnimations(sc, mapDef, clock, dt) {
      const cam = sc.cameras.main;
      const view = cam.worldView;
      const vx0 = view.x - CULL_MARGIN;
      const vy0 = view.y - CULL_MARGIN;
      const vx1 = view.right + CULL_MARGIN;
      const vy1 = view.bottom + CULL_MARGIN * 1.5;

      // preferences are read from storage: poll them, never per frame
      prefsTimer -= dt;
      if (prefsTimer <= 0) {
        prefsTimer = 1;
        const q = loadPrefs().quality;
        if (q !== quality) {
          quality = q;
          shafts.setQuality(q);
        }
        season = getActiveSeason();
      }

      // 0. wall occluder crops: re-cull only after the camera moved a little (hundreds of crops)
      if (!(Math.abs(view.x - occCullX) < 24 && Math.abs(view.y - occCullY) < 24 && view.width === occCullW)) {
        occCullX = view.x;
        occCullY = view.y;
        occCullW = view.width;
        for (let i = 0; i < occluders.length; i++) {
          const o = occluders[i]!;
          const on = o.x1 > vx0 && o.x0 < vx1 && o.y1 > vy0 && o.y0 < vy1;
          if (o.img.visible !== on) o.img.setVisible(on);
        }
      }

      // 1. x-ray fade of tall props hiding the local player (camera centre follows them)
      const mx = cam.midPoint.x;
      const my = cam.midPoint.y;
      for (let i = 0; i < fadeables.length; i++) {
        const f = fadeables[i]!;
        const inside = mx > f.x0 && mx < f.x1 && my < f.yBase && my > f.yTop - 6;
        const target = inside ? 0.42 : 1;
        if (f.fade.v === target) continue;
        const k = Math.min(1, dt * 9);
        f.fade.v += (target - f.fade.v) * k;
        if (Math.abs(f.fade.v - target) < 0.01) f.fade.v = target;
        f.img.setAlpha(f.fade.v);
      }

      // 2. live prop animations (culled)
      const items = this.animatedItems;
      syncItemCache(items);
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        const x = itemX[i]!;
        const y = itemY[i]!;
        const on = x > vx0 && x < vx1 && y > vy0 && y < vy1;
        if ((itemOn[i] === 1) !== on) {
          itemOn[i] = on ? 1 : 0;
          setItemVisible(item, on);
        }
        if (!on) continue;
        const fade = item.fade ? item.fade.v : 1;
        switch (item.kind) {
          case 'pulse': {
            const amp = Math.min(0.14, item.baseAlpha * 0.45);
            item.obj.setAlpha((item.baseAlpha + Math.sin(clock * item.speed + (item.phase ?? 0)) * amp) * fade);
            break;
          }
          case 'spin':
            item.obj.rotation += item.speed * dt;
            if (item.fade && item.obj.alpha !== fade) item.obj.setAlpha(fade);
            break;
          case 'reactor_arcs': {
            const g = item.gfx;
            g.clear();
            if (Math.sin(clock * 14) > -0.25) {
              const a1 = clock * 4.5;
              const a2 = a1 + 1.1;
              const am = (a1 + a2) * 0.5;
              const jitter = Math.sin(clock * 37) * 0.18;
              const x1 = item.cx + Math.cos(a1) * item.r;
              const y1 = item.cy + Math.sin(a1) * item.r * 0.55;
              const xm = item.cx + Math.cos(am + jitter) * item.r * 0.5;
              const ym = item.cy + Math.sin(am + jitter) * item.r * 0.3;
              const x2 = item.cx + Math.cos(a2) * item.r;
              const y2 = item.cy + Math.sin(a2) * item.r * 0.55;
              g.lineStyle(3, item.color, 0.35 * fade);
              g.lineBetween(x1, y1, xm, ym);
              g.lineBetween(xm, ym, x2, y2);
              g.lineStyle(1.2, 0xf5e9ff, 0.95 * fade);
              g.lineBetween(x1, y1, xm, ym);
              g.lineBetween(xm, ym, x2, y2);
            }
            break;
          }
          case 'led_blink': {
            const rects = item.rects;
            for (let k = 0; k < rects.length; k++) {
              const lit = Math.sin(clock * 4.2 + item.phase + k * 1.9) > -0.15;
              const a = (lit ? 0.95 : 0.18) * fade;
              const r = rects[k]!;
              if (r.alpha !== a) r.setAlpha(a);
            }
            break;
          }
          case 'bubble_box': {
            item.timer -= dt;
            if (item.timer <= 0) {
              item.timer = 0.45 + Math.random() * 0.7;
              const life = 0.85 + Math.random() * 0.3;
              fx.emit(
                'fx_bubble',
                item.x + Math.random() * item.w,
                item.y,
                (Math.random() - 0.5) * 6,
                -item.h / life,
                life,
                item.color,
                0.85 * fade,
                0.5 + Math.random() * 0.3,
                0,
                0.75,
                item.depth ?? 215,
              );
            }
            break;
          }
          case 'flicker': {
            const n = Math.sin(clock * 13 + item.phase) * 0.5 + Math.sin(clock * 7.3 + item.phase * 2) * 0.5;
            item.obj.setAlpha(item.baseAlpha * (0.8 + 0.2 * n) * fade);
            break;
          }
          case 'sway': {
            const s = clock * item.speed + item.phase;
            item.obj.rotation = item.base + Math.sin(s) * item.amp;
            item.obj.setAlpha(item.baseAlpha * (0.85 + 0.15 * Math.sin(s * 1.7)) * fade);
            break;
          }
        }
      }

      // 3. CCTV sweep
      const cams = this.cameraSprites;
      for (let i = 0; i < cams.length; i++) cams[i]!.rotation = Math.sin(clock * 1.4 + i * 1.7) * 0.28;

      // 4. blast doors (panels slide; redraw only while moving)
      doors.forEach((d) => {
        const on = d.cx > vx0 && d.cx < vx1 && d.cy > vy0 && d.cy < vy1;
        d.update(dt, clock, on, fx);
      });

      // 5. volumetric shafts (+ dust motes on the high preset)
      shafts.update(clock, dt, view.x, view.y, view.right, view.bottom, fx);

      // 6. ambient seasonal / backdrop particles, quality-scaled
      this.ambientTimer -= dt;
      if (this.ambientTimer <= 0) {
        this.ambientTimer = quality === 'performance' ? 0.9 : quality === 'balanced' ? 0.42 : 0.24;
        const px = view.x + Math.random() * view.width;
        const py = view.y + Math.random() * view.height;
        const r = Math.random();
        if (season === 'winter') {
          fx.emit('fx_pixel', px, py - 24, (Math.random() - 0.5) * 18, 32, 1.7, 0xe0f2fe, 0.75, 1.1, 0, 0.8);
        } else if (season === 'halloween') {
          fx.emit('fx_spark', px, py + 20, (Math.random() - 0.5) * 10, -42, 1.35, r > 0.5 ? 0xff7b00 : 0xc084fc, 0.72, 0.85, 0, 0.4, -1, 0, true);
        } else if (mapDef.backdrop === 'deep_abyss') {
          fx.emit('fx_bubble', px, py + 30, (Math.random() - 0.5) * 14, -52, 1.8, 0xcffafe, 0.55, 0.9 + Math.random() * 0.6, 0, 1.2);
        } else if (mapDef.backdrop === 'gothic_storm') {
          fx.emit('fx_spark', px, py, (Math.random() - 0.5) * 20, -22, 1.5, r > 0.5 ? 0xc084fc : 0x38ef7d, 0.6, 0.75, 0, 0.3, -1, 0, true);
        } else if (mapDef.backdrop === 'neon_night') {
          fx.emit('fx_spark', px, py, (Math.random() - 0.5) * 20, -22, 1.5, r > 0.5 ? 0xff2a6d : 0x00f5d4, 0.6, 0.75, 0, 0.3, -1, 0, true);
        } else {
          fx.emit('fx_pixel', px, py, 34, 13, 1.1, r > 0.7 ? 0x00f5d4 : 0x93c5fd, 0.6, 1.1, 0, 0.6);
        }
      }

      fx.update(dt);
    },
    destroy: () => {
      for (const obj of created) obj.destroy();
      created.length = 0;
      doors.forEach((d) => d.destroy());
      doors.clear();
      doorGraphics.clear();
      shafts.destroy();
      fx.destroy();
    },
  };

  return worldObj;
}

export function updateWorldDoors(
  _scene: Phaser.Scene,
  world: BuiltWorld,
  map: MapDef,
  closedDoorIds: ReadonlySet<string>,
  _prevClosed: ReadonlySet<string>,
): void {
  for (const d of map.doors) {
    // the slam sparks fire from the door itself when its panels meet (BlastDoorView.update)
    world.doors.get(d.id)?.setClosed(closedDoorIds.has(d.id));
  }
}
