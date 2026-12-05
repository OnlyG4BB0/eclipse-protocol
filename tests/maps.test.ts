import { describe, expect, it } from 'vitest';
import { TILE_SIZE } from '../src/config';
import { MAP_LIST } from '../src/content/maps';
import type { DoorDef, MapDef, RoomDef } from '../src/content/maps/types';
import {
  buildNavGrid,
  canStandAt,
  insideChamferedRoom,
  isTileWalkable,
  moveWithSlide,
  resolveStuckPosition,
  tileCenter,
  type NavGrid,
} from '../src/game/collision';
import { computeSpawnPoints } from '../src/game/setup';
import type { SabotageKind, TaskKind } from '../src/types';

/**
 * Walkable tile counts of the original 72×50 maps (commit aae04b2 / HEAD before the large-scale
 * rebuild). Computed once with buildNavGrid; the rebuilt maps must offer at least twice that area.
 */
const LEGACY_WALKABLE: Record<string, number> = {
  helios: 1517,
  erebus: 1603,
  abyss: 1618,
  security87: 1701,
};

const ALL_TASK_KINDS: readonly TaskKind[] = ['wires', 'oscilloscope', 'keypad', 'biopurge', 'hexshield', 'medscan'];
const ALL_SABOTAGES: readonly SabotageKind[] = ['blackout', 'meltdown', 'comms'];

type Pt = { col: number; row: number };

/** BFS distance field (4-neighbour) over walkable tiles, from a start tile. -1 = unreachable. */
function floodFrom(nav: NavGrid, map: MapDef, start: Pt, closed?: ReadonlySet<string>): Int32Array {
  const dist = new Int32Array(nav.cols * nav.rows).fill(-1);
  if (!isTileWalkable(nav, map, start.col, start.row, closed)) return dist;
  const q: number[] = [start.row * nav.cols + start.col];
  dist[q[0]!] = 0;
  for (let h = 0; h < q.length; h++) {
    const cur = q[h]!;
    const c = cur % nav.cols;
    const r = (cur - c) / nav.cols;
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nc = c + dc;
      const nr = r + dr;
      if (!isTileWalkable(nav, map, nc, nr, closed)) continue;
      const ni = nr * nav.cols + nc;
      if (dist[ni] !== -1) continue;
      dist[ni] = dist[cur]! + 1;
      q.push(ni);
    }
  }
  return dist;
}

function roomAt(nav: NavGrid, map: MapDef, col: number, row: number): RoomDef | null {
  if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return null;
  const idx = nav.roomIdx[row * nav.cols + col]!;
  return idx >= 0 ? map.rooms[idx]! : null;
}

function isFloor(nav: NavGrid, col: number, row: number): boolean {
  if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return false;
  return nav.floor[row * nav.cols + col] === 1;
}

function walkableBase(nav: NavGrid, col: number, row: number): boolean {
  if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return false;
  return nav.walkableBase[row * nav.cols + col] === 1;
}

/** Tiles of a door, plus the room-side and corridor-side neighbour of each door tile. */
function doorSides(door: DoorDef, room: RoomDef): { tiles: Pt[]; inner: Pt[]; outer: Pt[]; ends: Pt[] } | null {
  const tiles: Pt[] = [];
  const inner: Pt[] = [];
  const outer: Pt[] = [];
  const ends: Pt[] = [];
  if (door.orientation === 'h') {
    if (door.h !== 1) return null;
    let dir: number;
    if (door.row === room.row - 1) dir = -1; // door in the north wall, corridor goes up
    else if (door.row === room.row + room.h) dir = 1; // south wall
    else return null;
    if (door.col < room.col || door.col + door.w > room.col + room.w) return null;
    for (let c = door.col; c < door.col + door.w; c++) {
      tiles.push({ col: c, row: door.row });
      inner.push({ col: c, row: door.row - dir });
      outer.push({ col: c, row: door.row + dir });
    }
    ends.push({ col: door.col - 1, row: door.row }, { col: door.col + door.w, row: door.row });
  } else {
    if (door.w !== 1) return null;
    let dir: number;
    if (door.col === room.col - 1) dir = -1; // west wall
    else if (door.col === room.col + room.w) dir = 1; // east wall
    else return null;
    if (door.row < room.row || door.row + door.h > room.row + room.h) return null;
    for (let r = door.row; r < door.row + door.h; r++) {
      tiles.push({ col: door.col, row: r });
      inner.push({ col: door.col - dir, row: r });
      outer.push({ col: door.col + dir, row: r });
    }
    ends.push({ col: door.col, row: door.row - 1 }, { col: door.col, row: door.row + door.h });
  }
  return { tiles, inner, outer, ends };
}

/** Distinct openings (contiguous runs of non-room floor) touching the outside of a room's rectangle. */
function roomExits(nav: NavGrid, map: MapDef, rm: RoomDef): number {
  const ring: Pt[] = [];
  for (let c = rm.col; c < rm.col + rm.w; c++) ring.push({ col: c, row: rm.row - 1 });
  for (let r = rm.row; r < rm.row + rm.h; r++) ring.push({ col: rm.col + rm.w, row: r });
  for (let c = rm.col + rm.w - 1; c >= rm.col; c--) ring.push({ col: c, row: rm.row + rm.h });
  for (let r = rm.row + rm.h - 1; r >= rm.row; r--) ring.push({ col: rm.col - 1, row: r });
  const own = map.rooms.indexOf(rm);
  const open = ring.map((p) => {
    if (!isFloor(nav, p.col, p.row)) return false;
    // must actually touch room floor
    const inside =
      p.row === rm.row - 1
        ? { col: p.col, row: rm.row }
        : p.row === rm.row + rm.h
          ? { col: p.col, row: rm.row + rm.h - 1 }
          : p.col === rm.col - 1
            ? { col: rm.col, row: p.row }
            : { col: rm.col + rm.w - 1, row: p.row };
    return nav.roomIdx[inside.row * nav.cols + inside.col] === own;
  });
  let runs = 0;
  for (let i = 0; i < open.length; i++) {
    if (open[i] && !open[(i - 1 + open.length) % open.length]) runs++;
  }
  if (runs === 0 && open.every(Boolean)) runs = 1;
  return runs;
}

describe('ECLIPSE PROTOCOL — Large-scale map layouts (112×76)', () => {
  for (const map of MAP_LIST) {
    describe(map.name, () => {
      const nav = buildNavGrid(map);
      const spawn: Pt = { col: map.spawn[0], row: map.spawn[1] };
      const fromSpawn = floodFrom(nav, map, spawn);
      const reach = (col: number, row: number): boolean => fromSpawn[row * nav.cols + col]! >= 0;
      const standableAtTile = (col: number, row: number): boolean => {
        const p = tileCenter(col, row);
        return canStandAt(nav, map, p.x, p.y);
      };

      it('is 112×76 with at least 10 distinct, non-overlapping rooms', () => {
        expect(map.cols).toBe(112);
        expect(map.rows).toBe(76);
        expect(map.rooms.length).toBeGreaterThanOrEqual(10);
        const ids = new Set(map.rooms.map((r) => r.id));
        expect(ids.size, 'room ids unique').toBe(map.rooms.length);
        const names = new Set(map.rooms.map((r) => r.name));
        expect(names.size, 'room names unique').toBe(map.rooms.length);
        for (let i = 0; i < map.rooms.length; i++) {
          const a = map.rooms[i]!;
          expect(a.col >= 2 && a.row >= 3 && a.col + a.w <= map.cols - 2 && a.row + a.h <= map.rows - 2, `${a.id} inside bounds`).toBe(true);
          for (let j = i + 1; j < map.rooms.length; j++) {
            const b = map.rooms[j]!;
            const overlap = a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;
            expect(overlap, `${a.id} overlaps ${b.id}`).toBe(false);
          }
        }
      });

      it('rooms are spacious and every room has at least two exits (loops, no dead ends)', () => {
        for (const rm of map.rooms) {
          expect(Math.min(rm.w, rm.h), `${rm.id} min side`).toBeGreaterThanOrEqual(10);
          expect(rm.w * rm.h, `${rm.id} area`).toBeGreaterThanOrEqual(150);
          expect(roomExits(nav, map, rm), `${rm.id} exits`).toBeGreaterThanOrEqual(2);
        }
      });

      it('offers at least twice the walkable area of the legacy 72×50 layout', () => {
        let walk = 0;
        for (let i = 0; i < nav.walkableBase.length; i++) walk += nav.walkableBase[i]!;
        expect(walk).toBeGreaterThanOrEqual(LEGACY_WALKABLE[map.id]! * 2);
      });

      it('every walkable tile is connected to spawn (no unreachable pockets)', () => {
        for (let r = 0; r < nav.rows; r++) {
          for (let c = 0; c < nav.cols; c++) {
            if (!walkableBase(nav, c, r)) continue;
            expect(reach(c, r), `${map.id} tile ${c},${r} reachable`).toBe(true);
          }
        }
      });

      it('has no 1-tile pinch points or slivers that can snag players', () => {
        for (let r = 0; r < nav.rows; r++) {
          for (let c = 0; c < nav.cols; c++) {
            if (!walkableBase(nav, c, r)) continue;
            const horiz = !walkableBase(nav, c - 1, r) && !walkableBase(nav, c + 1, r);
            const vert = !walkableBase(nav, c, r - 1) && !walkableBase(nav, c, r + 1);
            expect(horiz || vert, `${map.id} pinch at ${c},${r}`).toBe(false);
          }
        }
      });

      it('places all 10 spawn points on standable, mutually reachable tiles', () => {
        const pts = computeSpawnPoints(map, 10);
        expect(pts.length).toBe(10);
        const tiles = pts.map((p) => ({ col: Math.floor(p.x / TILE_SIZE), row: Math.floor(p.y / TILE_SIZE) }));
        for (const [i, p] of pts.entries()) {
          expect(canStandAt(nav, map, p.x, p.y), `${map.id} spawn ${i} standable`).toBe(true);
        }
        for (const a of tiles) {
          const dist = floodFrom(nav, map, a);
          for (const b of tiles) expect(dist[b.row * nav.cols + b.col]!, `${map.id} spawn link`).toBeGreaterThanOrEqual(0);
        }
        // The raw ellipse (also used after meetings) must already be clear: no fallback needed.
        const c = tileCenter(spawn.col, spawn.row);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          expect(canStandAt(nav, map, c.x + Math.cos(a) * 46, c.y + Math.sin(a) * 34), `${map.id} meeting ring ${i}`).toBe(true);
          expect(canStandAt(nav, map, c.x + Math.cos(a) * 46, c.y + Math.sin(a) * 33.12), `${map.id} spawn ring ${i}`).toBe(true);
        }
        // Emergency button in the spawn room, close to spawn.
        const [ec, er] = map.emergencyPos;
        expect(roomAt(nav, map, ec, er)?.id, 'emergency in spawn room').toBe(roomAt(nav, map, spawn.col, spawn.row)?.id);
        expect(standableAtTile(ec, er)).toBe(true);
      });

      it('every interactive spot is standable, reachable and labelled with its real room', () => {
        const check = (label: string, col: number, row: number, roomName?: string): void => {
          expect(standableAtTile(col, row), `${label} standable (not on a solid prop / wall)`).toBe(true);
          expect(reach(col, row), `${label} reachable from spawn`).toBe(true);
          if (roomName !== undefined) expect(roomAt(nav, map, col, row)?.name, `${label} room`).toBe(roomName);
        };
        for (const t of map.tasks) check(`task ${t.id}`, t.col, t.row, t.roomName);
        for (const v of map.vents) check(`vent ${v.id}`, v.col, v.row);
        for (const s of map.sabotages) check(`sabotage ${s.kind}`, s.col, s.row, s.roomName);
        check('surveillance', map.surveillance.col, map.surveillance.row, map.surveillance.roomName);
        check('emergency', map.emergencyPos[0], map.emergencyPos[1]);
        for (const cam of map.cameras) check(`camera ${cam.id}`, cam.col, cam.row);

        const kinds = new Set(map.tasks.map((t) => t.kind));
        for (const k of ALL_TASK_KINDS) expect(kinds.has(k), `${map.id} covers task ${k}`).toBe(true);
        const sabs = new Set(map.sabotages.map((s) => s.kind));
        for (const k of ALL_SABOTAGES) expect(sabs.has(k), `${map.id} covers sabotage ${k}`).toBe(true);
        expect(new Set(map.tasks.map((t) => t.id)).size).toBe(map.tasks.length);
        expect(map.tasks.length).toBeGreaterThanOrEqual(14);
      });

      it('vents are linked symmetrically and sit in open floor away from doors', () => {
        const ids = new Set(map.vents.map((v) => v.id));
        for (const v of map.vents) {
          expect(v.links.length).toBeGreaterThan(0);
          for (const l of v.links) {
            expect(ids.has(l), `${v.id} -> ${l} exists`).toBe(true);
            expect(map.vents.find((o) => o.id === l)!.links.includes(v.id), `${l} links back to ${v.id}`).toBe(true);
          }
          for (const d of map.doors) {
            const dc = Math.max(d.col - v.col, 0, v.col - (d.col + d.w - 1));
            const dr = Math.max(d.row - v.row, 0, v.row - (d.row + d.h - 1));
            expect(Math.max(dc, dr), `${v.id} far from door ${d.id}`).toBeGreaterThanOrEqual(3);
          }
        }
      });

      it('sensors and cameras watch real floor; sensors span a whole passage', () => {
        for (const s of map.sensors) {
          for (let r = s.row; r < s.row + s.h; r++)
            for (let c = s.col; c < s.col + s.w; c++) expect(walkableBase(nav, c, r), `${s.id} tile ${c},${r}`).toBe(true);
          if (s.w >= s.h) {
            for (let r = s.row; r < s.row + s.h; r++) {
              expect(isFloor(nav, s.col - 1, r) || isFloor(nav, s.col + s.w, r), `${s.id} spans corridor`).toBe(false);
            }
          } else {
            for (let c = s.col; c < s.col + s.w; c++) {
              expect(isFloor(nav, c, s.row - 1) || isFloor(nav, c, s.row + s.h), `${s.id} spans corridor`).toBe(false);
            }
          }
        }
      });

      it('doors sit on a room boundary, fully span the corridor mouth and keep their frame clear', () => {
        const ids = new Set<string>();
        for (const d of map.doors) {
          expect(ids.has(d.id), `door id ${d.id} unique`).toBe(false);
          ids.add(d.id);
          const room = map.rooms.find((r) => r.id === d.roomId);
          expect(room, `${d.id} room ${d.roomId}`).toBeDefined();
          const sides = doorSides(d, room!);
          expect(sides, `${d.id} is adjacent to ${d.roomId}'s wall`).not.toBeNull();
          const { tiles, inner, outer, ends } = sides!;
          expect(tiles.length, `${d.id} width`).toBeGreaterThanOrEqual(3);
          for (const t of tiles) {
            expect(walkableBase(nav, t.col, t.row), `${d.id} tile walkable when open`).toBe(true);
            expect(roomAt(nav, map, t.col, t.row), `${d.id} tile is corridor`).toBeNull();
          }
          for (const t of inner) {
            expect(walkableBase(nav, t.col, t.row), `${d.id} inner side clear`).toBe(true);
            expect(insideChamferedRoom(room!, t.col, t.row), `${d.id} not cut by chamfer`).toBe(true);
          }
          for (const t of outer) expect(walkableBase(nav, t.col, t.row), `${d.id} outer side clear`).toBe(true);
          for (const t of ends) expect(isFloor(nav, t.col, t.row), `${d.id} spans whole mouth (end ${t.col},${t.row})`).toBe(false);
          // Two tiles deep on both sides of the frame are free of solid props.
          for (const t of [...inner, ...outer]) {
            const dc = Math.sign(t.col - tiles[0]!.col) * (d.orientation === 'v' ? 1 : 0);
            const dr = Math.sign(t.row - tiles[0]!.row) * (d.orientation === 'h' ? 1 : 0);
            expect(walkableBase(nav, t.col + dc, t.row + dr), `${d.id} approach clear`).toBe(true);
          }
        }
        // A room that can be sealed has every exit covered by its doors.
        for (const roomId of new Set(map.doors.map((d) => d.roomId))) {
          const rm = map.rooms.find((r) => r.id === roomId)!;
          expect(map.doors.filter((d) => d.roomId === roomId).length, `${roomId} all exits doored`).toBe(roomExits(nav, map, rm));
        }
      });

      it('doors only ever seal whole rooms: never a corridor pocket between two doors', () => {
        /** Connected components (4-neighbour) of walkable tiles with the given doors closed. */
        const components = (closed: ReadonlySet<string>): { tiles: number; corridor: number; rooms: Set<string> }[] => {
          const seen = new Uint8Array(nav.cols * nav.rows);
          const out: { tiles: number; corridor: number; rooms: Set<string> }[] = [];
          for (let r = 0; r < nav.rows; r++) {
            for (let c = 0; c < nav.cols; c++) {
              const i0 = r * nav.cols + c;
              if (seen[i0] || !isTileWalkable(nav, map, c, r, closed)) continue;
              const comp = { tiles: 0, corridor: 0, rooms: new Set<string>() };
              const q = [i0];
              seen[i0] = 1;
              for (let h = 0; h < q.length; h++) {
                const cur = q[h]!;
                const cc = cur % nav.cols;
                const cr = (cur - cc) / nav.cols;
                comp.tiles++;
                const ri = nav.roomIdx[cur]!;
                if (ri >= 0) comp.rooms.add(map.rooms[ri]!.id);
                else comp.corridor++;
                for (const [dc, dr] of [
                  [1, 0],
                  [-1, 0],
                  [0, 1],
                  [0, -1],
                ] as const) {
                  const nc = cc + dc;
                  const nr = cr + dr;
                  if (!isTileWalkable(nav, map, nc, nr, closed)) continue;
                  const ni = nr * nav.cols + nc;
                  if (seen[ni]) continue;
                  seen[ni] = 1;
                  q.push(ni);
                }
              }
              out.push(comp);
            }
          }
          return out.sort((a, b) => b.tiles - a.tiles);
        };
        // Sealing one room isolates exactly that room (a deliberate trap) and nothing else.
        for (const roomId of new Set(map.doors.map((d) => d.roomId))) {
          const comps = components(new Set(map.doors.filter((d) => d.roomId === roomId).map((d) => d.id)));
          expect(comps.length, `${roomId} sealed -> 2 regions`).toBe(2);
          expect([...comps[1]!.rooms], `${roomId} sealed alone`).toEqual([roomId]);
          expect(comps[1]!.corridor, `${roomId} seal has no corridor tiles`).toBe(0);
        }
        // Even with every door shut, no bare corridor stretch is sealed off between two doors: every
        // isolated region is (or contains) a room, with its tasks / vents.
        const all = components(new Set(map.doors.map((d) => d.id)));
        for (const comp of all.slice(1)) {
          expect(comp.rooms.size, `sealed corridor pocket of ${comp.tiles} tiles`).toBeGreaterThanOrEqual(1);
          expect(comp.corridor, `sealed region ${[...comp.rooms].join('+')} is mostly room`).toBeLessThan(comp.tiles / 2);
        }
      });

      it('closing every door at once never leaves anyone stuck', () => {
        const closed = new Set(map.doors.map((d) => d.id));
        // Everybody standing anywhere (door frames included) resolves to a standable spot nearby.
        for (let r = 0; r < nav.rows; r++) {
          for (let c = 0; c < nav.cols; c++) {
            if (!walkableBase(nav, c, r)) continue;
            const p = tileCenter(c, r);
            for (const [ox, oy] of [
              [0, 0],
              [-8, -8],
              [8, 8],
            ] as const) {
              const out = resolveStuckPosition(nav, map, p.x + ox, p.y + oy, closed);
              expect(canStandAt(nav, map, out.x, out.y, closed), `${map.id} resolve ${c},${r}`).toBe(true);
              expect(Math.hypot(out.x - p.x - ox, out.y - p.y - oy), `${map.id} resolve ${c},${r} nearby`).toBeLessThan(TILE_SIZE * 3);
            }
          }
        }
        // Someone walking through a door frame when it slams is pushed back to the side they came from.
        for (const d of map.doors) {
          const room = map.rooms.find((r) => r.id === d.roomId)!;
          const { tiles, inner, outer } = doorSides(d, room)!;
          const mid = Math.floor(tiles.length / 2);
          const t = tileCenter(tiles[mid]!.col, tiles[mid]!.row);
          const i = tileCenter(inner[mid]!.col, inner[mid]!.row);
          const o = tileCenter(outer[mid]!.col, outer[mid]!.row);
          // walking from room to corridor -> velocity points outward -> pushed back inside
          const back = moveWithSlide(nav, map, t.x, t.y, (o.x - i.x) * 4, (o.y - i.y) * 4, 0.05, closed);
          expect(canStandAt(nav, map, back.x, back.y, closed)).toBe(true);
          expect(roomAt(nav, map, Math.floor(back.x / TILE_SIZE), Math.floor(back.y / TILE_SIZE))?.id, `${d.id} pushed back in`).toBe(room.id);
          const fwd = moveWithSlide(nav, map, t.x, t.y, (i.x - o.x) * 4, (i.y - o.y) * 4, 0.05, closed);
          expect(roomAt(nav, map, Math.floor(fwd.x / TILE_SIZE), Math.floor(fwd.y / TILE_SIZE)), `${d.id} pushed back out`).toBeNull();
        }
      });

      it('props stay inside their rooms, off the door frames and leave stations usable', () => {
        for (const p of map.props) {
          const rooms = new Set<number>();
          for (let r = p.row; r < p.row + p.h; r++) {
            for (let c = p.col; c < p.col + p.w; c++) {
              expect(isFloor(nav, c, r), `${p.kind}@${p.col},${p.row} tile ${c},${r} on floor`).toBe(true);
              rooms.add(nav.roomIdx[r * nav.cols + c]!);
            }
          }
          expect(rooms.size, `${p.kind}@${p.col},${p.row} within one room`).toBe(1);
          expect([...rooms][0], `${p.kind}@${p.col},${p.row} in a room, not a corridor`).toBeGreaterThanOrEqual(0);
          if (!p.solid) continue;
          for (const d of map.doors) {
            const gapC = Math.max(d.col - (p.col + p.w), p.col - (d.col + d.w), -1);
            const gapR = Math.max(d.row - (p.row + p.h), p.row - (d.row + d.h), -1);
            expect(Math.max(gapC, gapR), `${p.kind}@${p.col},${p.row} keeps clear of door ${d.id}`).toBeGreaterThanOrEqual(2);
          }
        }
      });
    });
  }
});
