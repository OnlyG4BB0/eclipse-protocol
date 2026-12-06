import Phaser from 'phaser';
import { TILE_SIZE } from '../../config';
import type { MapDef, RoomDef } from '../../content/maps/types';
import { iconResolution } from './Icons';
import { addStaticCanvasTexture } from '../canvasTexture';

/**
 * Procedural map thumbnails rendered from MapDef data (rooms, corridors, doors, vents) into a cached
 * canvas texture. Works with any map size because everything is derived from cols/rows at runtime.
 */
export type MapThumbStyle = 'card' | 'minimap' | 'full';

export type MapThumbInfo = {
  key: string;
  /** Logical size of the texture (display it at exactly this size). */
  width: number;
  height: number;
  /** Logical pixels per tile. */
  tileScale: number;
  /** Logical offset of tile (0,0) inside the thumbnail. */
  offX: number;
  offY: number;
};

function rgba(color: number, alpha: number): string {
  return `rgba(${(color >> 16) & 0xff}, ${(color >> 8) & 0xff}, ${color & 0xff}, ${alpha})`;
}

function lighten(color: number, t: number): number {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  return (
    (Math.round(r + (255 - r) * t) << 16) | (Math.round(g + (255 - g) * t) << 8) | Math.round(b + (255 - b) * t)
  );
}

function roomPath(ctx: CanvasRenderingContext2D, rm: RoomDef, s: number, ox: number, oy: number): void {
  const x = ox + rm.col * s;
  const y = oy + rm.row * s;
  const w = rm.w * s;
  const h = rm.h * s;
  const ch = Math.min((rm.chamfer ?? 0) * s, w / 3, h / 3);
  ctx.beginPath();
  if (ch > 0.5) {
    ctx.moveTo(x + ch, y);
    ctx.lineTo(x + w - ch, y);
    ctx.lineTo(x + w, y + ch);
    ctx.lineTo(x + w, y + h - ch);
    ctx.lineTo(x + w - ch, y + h);
    ctx.lineTo(x + ch, y + h);
    ctx.lineTo(x, y + h - ch);
    ctx.lineTo(x, y + ch);
    ctx.closePath();
  } else {
    ctx.rect(x, y, w, h);
  }
}

/** Computes the fit transform without rendering (useful for overlays drawn on top of a thumbnail). */
export function mapThumbLayout(map: MapDef, w: number, h: number, pad = 6): Omit<MapThumbInfo, 'key'> {
  const s = Math.min((w - pad * 2) / map.cols, (h - pad * 2) / map.rows);
  return {
    width: w,
    height: h,
    tileScale: s,
    offX: (w - map.cols * s) / 2,
    offY: (h - map.rows * s) / 2,
  };
}

/** Converts a world position (pixels) to thumbnail-local logical coordinates. */
export function worldToThumb(info: Omit<MapThumbInfo, 'key'>, wx: number, wy: number): { x: number; y: number } {
  return {
    x: info.offX + (wx / TILE_SIZE) * info.tileScale,
    y: info.offY + (wy / TILE_SIZE) * info.tileScale,
  };
}

/** Converts a tile coordinate (tile centre) to thumbnail-local logical coordinates. */
export function tileToThumb(info: Omit<MapThumbInfo, 'key'>, col: number, row: number): { x: number; y: number } {
  return {
    x: info.offX + (col + 0.5) * info.tileScale,
    y: info.offY + (row + 0.5) * info.tileScale,
  };
}

export function ensureMapThumbnail(
  scene: Phaser.Scene,
  map: MapDef,
  w: number,
  h: number,
  style: MapThumbStyle = 'card',
): MapThumbInfo {
  const pad = style === 'minimap' ? 4 : 8;
  const layout = mapThumbLayout(map, w, h, pad);
  const res = iconResolution(scene);
  const key = `ui_mapthumb_${map.id}_${map.cols}x${map.rows}_${Math.round(w)}x${Math.round(h)}_${style}_${res}`;
  const info: MapThumbInfo = { key, ...layout };
  if (scene.textures.exists(key)) return info;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * res));
  canvas.height = Math.max(1, Math.round(h * res));
  const ctx = canvas.getContext('2d');
  if (!ctx) return info;
  ctx.scale(res, res);

  const s = layout.tileScale;
  const ox = layout.offX;
  const oy = layout.offY;
  const accent = map.wallPalette.baseboard;

  // faint blueprint dot grid
  if (style !== 'minimap') {
    ctx.fillStyle = rgba(accent, 0.07);
    const step = Math.max(6, s * 4);
    for (let gx = ox; gx <= ox + map.cols * s; gx += step) {
      for (let gy = oy; gy <= oy + map.rows * s; gy += step) {
        ctx.fillRect(gx, gy, 1, 1);
      }
    }
  }

  // corridors (under rooms) with a soft outer halo so the silhouette reads at tiny sizes
  const corridorFill = style === 'full' ? '#1b2a4b' : '#18243f';
  ctx.fillStyle = rgba(accent, style === 'minimap' ? 0.1 : 0.14);
  for (const cor of map.corridors) {
    const halo = Math.max(0.8, s * 0.45);
    ctx.fillRect(ox + cor.col * s - halo, oy + cor.row * s - halo, cor.w * s + halo * 2, cor.h * s + halo * 2);
  }
  ctx.fillStyle = corridorFill;
  for (const cor of map.corridors) {
    ctx.fillRect(ox + cor.col * s, oy + cor.row * s, cor.w * s, cor.h * s);
  }

  // rooms
  const strokeW = style === 'full' ? 2 : style === 'card' ? 1.25 : 1;
  for (const rm of map.rooms) {
    roomPath(ctx, rm, s, ox, oy);
    ctx.fillStyle = rgba(lighten(rm.tint, style === 'full' ? 0.14 : 0.18), 1);
    ctx.fill();
    ctx.fillStyle = rgba(rm.lightColor, style === 'minimap' ? 0.16 : 0.12);
    ctx.fill();
    ctx.lineWidth = strokeW;
    ctx.strokeStyle = rgba(rm.lightColor, 0.85);
    ctx.stroke();
  }

  // doors
  ctx.fillStyle = style === 'full' ? 'rgba(226, 232, 240, 0.95)' : 'rgba(203, 213, 225, 0.85)';
  for (const d of map.doors) {
    const minPx = style === 'minimap' ? 1 : 1.5;
    const dw = Math.max(minPx, d.w * s);
    const dh = Math.max(minPx, d.h * s);
    ctx.fillRect(ox + d.col * s + (d.w * s - dw) / 2, oy + d.row * s + (d.h * s - dh) / 2, dw, dh);
  }

  if (style === 'full') {
    // vents
    for (const v of map.vents) {
      const cx = ox + (v.col + 0.5) * s;
      const cy = oy + (v.row + 0.5) * s;
      ctx.fillStyle = 'rgba(139, 92, 246, 0.85)';
      ctx.fillRect(cx - s * 0.6, cy - s * 0.45, s * 1.2, s * 0.9);
    }
  }

  if (style !== 'minimap') {
    // emergency console marker
    const ex = ox + (map.emergencyPos[0] + 0.5) * s;
    const ey = oy + (map.emergencyPos[1] + 0.5) * s;
    ctx.fillStyle = 'rgba(255, 42, 109, 0.95)';
    ctx.beginPath();
    ctx.arc(ex, ey, Math.max(2, s * (style === 'full' ? 0.9 : 1.1)), 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = addStaticCanvasTexture(scene, key, canvas);
  tex?.setFilter(Phaser.Textures.FilterMode.LINEAR);
  return info;
}

/** Adds the thumbnail as an Image with its top-left at (x, y). */
export function addMapThumbnail(
  scene: Phaser.Scene,
  map: MapDef,
  x: number,
  y: number,
  w: number,
  h: number,
  style: MapThumbStyle = 'card',
): { image: Phaser.GameObjects.Image; info: MapThumbInfo } {
  const info = ensureMapThumbnail(scene, map, w, h, style);
  const image = scene.add.image(x, y, info.key).setOrigin(0, 0).setDisplaySize(w, h);
  return { image, info };
}
