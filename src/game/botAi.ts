/**
 * ECLIPSE PROTOCOL — Bot AI (host-authoritative).
 *
 * Everything in here runs inside the authority simulation tick (no renderer imports):
 *  1. Navigation    — 8-directional A* (octile heuristic, binary heap, typed-array scratch reused across
 *                     calls, no diagonal corner cutting, closed doors respected) + string-pulling path
 *                     smoothing with a body-radius clearance test + steering with arrival, lookahead,
 *                     stuck detection, side-step and budgeted re-pathing (LRU path cache).
 *  2. Perception    — every bot only knows what it actually SAW (vision radius + line of sight, CCTV
 *                     cameras while watching): kills, shield attacks, vent usage, cloak / morph, MedScan
 *                     completions, bodies and movement trails. Memories are per-bot and decay over time.
 *  3. Crew brains   — report bodies, call emergencies on damning evidence, fix sabotages, do tasks,
 *                     buddy up / watch cameras. The Medico Biometrico posts autopsies in meetings.
 *  4. Eclipse brains— fake tasks plausibly (never the visual MedScan), stalk isolated prey, close doors
 *                     to trap a victim and cut witnesses' line of sight, use blackout, refuse to kill in
 *                     front of witnesses, escape through vents, occasionally self-report.
 *  5. Meetings      — structured claims (from bot lines and parsed human chat), coherent Italian chat,
 *                     reactions (defence, MedScan vouching, subtle ally defence, bussing exposed allies)
 *                     and evidence-weighted voting (witnessed kill > vent > proximity > skip).
 */
import {
  BASE_ECLIPSE_VISION,
  BLACKOUT_VISION_MUL,
  crewVisionRadius,
  EMERGENCY_RANGE,
  INTERACT_RANGE,
  KILL_RANGE,
  PLAYER_RADIUS,
  REPORT_RANGE,
  TILE_SIZE,
  VENT_RANGE,
} from '../config';
import { SUIT_COLORS } from '../content/cosmetics';
import { MAPS } from '../content/maps';
import type { MapDef, TaskStationDef } from '../content/maps/types';
import { isEclipseTeam, ROLES } from '../content/roles';
import { TASK_TEMPLATES } from '../content/tasks';
import type { TaskKind } from '../types';
import { getRoomAtWorld, hasLineOfSight, isTileWalkable, tileCenter, worldToTile, type NavGrid } from './collision';
import {
  appendChat,
  completeTask,
  getMapNav,
  mimicCopiedPlayer,
  triggerEmote,
  tryCloseRoomDoors,
  tryFixSabotage,
  tryKill,
  tryReportOrEmergency,
  tryRoleAbility,
  tryTriggerSabotage,
  tryVentAction,
} from './simulation';
import { ROLE_REVEAL_SEC } from './setup';
import type { BodyState, MatchState, MeetingState, PlayerInputCmd, PlayerState } from './state';
import { castVote } from './voting';

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 1. NAVIGATION — A* 8-dir + smoothing (module-level scratch buffers, zero allocation per expansion)
// ════════════════════════════════════════════════════════════════════════════════════════════════

export type TileStep = { col: number; row: number };
export type WorldPoint = { x: number; y: number };

/** Clearance radius used by path smoothing (just under PLAYER_RADIUS so 1-tile corridors stay valid). */
export const NAV_CLEARANCE = PLAYER_RADIUS - 1;

const DIAG_COST = Math.SQRT2;
const OCTILE_K = Math.SQRT2 - 2;
/** Tiny heuristic inflation: breaks f-ties toward the goal (fewer expansions, still near-optimal). */
const H_TIE_BREAK = 1.0005;
const DIR_DC = Int8Array.of(1, -1, 0, 0, 1, 1, -1, -1);
const DIR_DR = Int8Array.of(0, 0, 1, -1, 1, -1, 1, -1);

let scratchCap = 0;
let gScore = new Float64Array(0);
let parentOf = new Int32Array(0);
let openGen = new Uint32Array(0);
let closedGen = new Uint32Array(0);
let doorMark = new Uint32Array(0);
let heapNode = new Int32Array(0);
let heapF = new Float64Array(0);
let heapSize = 0;
let searchStamp = 0;
let doorStamp = 0;

function ensureScratch(total: number): void {
  if (total <= scratchCap) return;
  scratchCap = total;
  gScore = new Float64Array(total);
  parentOf = new Int32Array(total);
  openGen = new Uint32Array(total);
  closedGen = new Uint32Array(total);
  doorMark = new Uint32Array(total);
  heapNode = new Int32Array(total * 2);
  heapF = new Float64Array(total * 2);
  searchStamp = 0;
  doorStamp = 0;
}

function growHeap(): void {
  const n = Math.max(1024, heapNode.length * 2);
  const nodes = new Int32Array(n);
  nodes.set(heapNode);
  heapNode = nodes;
  const fs = new Float64Array(n);
  fs.set(heapF);
  heapF = fs;
}

function heapPush(node: number, f: number): void {
  if (heapSize >= heapNode.length) growHeap();
  let i = heapSize++;
  while (i > 0) {
    const p = (i - 1) >> 1;
    const pf = heapF[p]!;
    if (pf <= f) break;
    heapNode[i] = heapNode[p]!;
    heapF[i] = pf;
    i = p;
  }
  heapNode[i] = node;
  heapF[i] = f;
}

function heapPop(): number {
  const top = heapNode[0]!;
  heapSize--;
  if (heapSize > 0) {
    const node = heapNode[heapSize]!;
    const f = heapF[heapSize]!;
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= heapSize) break;
      if (c + 1 < heapSize && heapF[c + 1]! < heapF[c]!) c++;
      if (heapF[c]! >= f) break;
      heapNode[i] = heapNode[c]!;
      heapF[i] = heapF[c]!;
      i = c;
    }
    heapNode[i] = node;
    heapF[i] = f;
  }
  return top;
}

/** Stamps the tiles covered by closed doors for the current query (O(door tiles), no clearing). */
function prepareDoorMask(nav: NavGrid, map: MapDef, closed: ReadonlySet<string> | undefined): void {
  ensureScratch(nav.cols * nav.rows);
  doorStamp++;
  if (!closed || closed.size === 0) return;
  for (const d of map.doors) {
    if (!closed.has(d.id)) continue;
    for (let r = d.row; r < d.row + d.h; r++) {
      for (let c = d.col; c < d.col + d.w; c++) {
        if (c < 0 || r < 0 || c >= nav.cols || r >= nav.rows) continue;
        doorMark[r * nav.cols + c] = doorStamp;
      }
    }
  }
}

function walkableIdx(nav: NavGrid, i: number): boolean {
  return nav.walkableBase[i] === 1 && doorMark[i] !== doorStamp;
}

function octile(c0: number, r0: number, c1: number, r1: number): number {
  const dx = Math.abs(c1 - c0);
  const dy = Math.abs(r1 - r0);
  return dx + dy + OCTILE_K * Math.min(dx, dy);
}

/** Runs A*; on success `parentOf` holds the chain from goal back to start. */
function runAStar(
  nav: NavGrid,
  map: MapDef,
  sc: number,
  sr: number,
  gc: number,
  gr: number,
  closed: ReadonlySet<string> | undefined,
): boolean {
  const cols = nav.cols;
  const rows = nav.rows;
  if (sc < 0 || sr < 0 || gc < 0 || gr < 0 || sc >= cols || gc >= cols || sr >= rows || gr >= rows) return false;
  prepareDoorMask(nav, map, closed);
  searchStamp++;
  heapSize = 0;

  const sIdx = sr * cols + sc;
  const gIdx = gr * cols + gc;
  gScore[sIdx] = 0;
  openGen[sIdx] = searchStamp;
  parentOf[sIdx] = -1;
  heapPush(sIdx, octile(sc, sr, gc, gr));

  while (heapSize > 0) {
    const cur = heapPop();
    if (closedGen[cur] === searchStamp) continue;
    closedGen[cur] = searchStamp;
    if (cur === gIdx) return true;

    const cr = (cur / cols) | 0;
    const cc = cur - cr * cols;
    const gCur = gScore[cur]!;

    for (let k = 0; k < 8; k++) {
      const nc = cc + DIR_DC[k]!;
      const nr = cr + DIR_DR[k]!;
      if (nc <= 0 || nr <= 0 || nc >= cols - 1 || nr >= rows - 1) continue;
      const ni = nr * cols + nc;
      if (closedGen[ni] === searchStamp) continue;
      if (ni !== gIdx && !walkableIdx(nav, ni)) continue;
      let step = 1;
      if (k >= 4) {
        // No corner cutting: a diagonal step needs both orthogonal neighbours to be open floor.
        if (!walkableIdx(nav, cr * cols + nc) || !walkableIdx(nav, nr * cols + cc)) continue;
        step = DIAG_COST;
      }
      const ng = gCur + step;
      if (openGen[ni] === searchStamp && ng >= gScore[ni]!) continue;
      openGen[ni] = searchStamp;
      gScore[ni] = ng;
      parentOf[ni] = cur;
      heapPush(ni, ng + octile(nc, nr, gc, gr) * H_TIE_BREAK);
    }
  }
  return false;
}

/**
 * 8-directional A* on the nav grid. Returns the tile steps AFTER the start tile up to and including the
 * goal (empty when start === goal or when unreachable). The goal tile itself may be non-walkable
 * (e.g. a body lying against a prop), every intermediate step is walkable and never cuts a wall corner.
 */
export function findTilePath(
  nav: NavGrid,
  map: MapDef,
  startCol: number,
  startRow: number,
  goalCol: number,
  goalRow: number,
  closedDoors: ReadonlySet<string>,
): { col: number; row: number }[] {
  if (startCol === goalCol && startRow === goalRow) return [];
  if (!runAStar(nav, map, startCol, startRow, goalCol, goalRow, closedDoors)) return [];
  const cols = nav.cols;
  const sIdx = startRow * cols + startCol;
  const out: TileStep[] = [];
  let i = goalRow * cols + goalCol;
  while (i !== sIdx && i >= 0) {
    out.push({ col: i % cols, row: (i / cols) | 0 });
    i = parentOf[i]!;
  }
  out.reverse();
  return out;
}

/** True when a disc of radius r centred at (x,y) overlaps no blocked tile (door mask must be prepared). */
function circleClearPrepared(nav: NavGrid, x: number, y: number, r: number): boolean {
  const minC = Math.floor((x - r) / TILE_SIZE);
  const maxC = Math.floor((x + r) / TILE_SIZE);
  const minR = Math.floor((y - r) / TILE_SIZE);
  const maxR = Math.floor((y + r) / TILE_SIZE);
  const r2 = r * r;
  for (let row = minR; row <= maxR; row++) {
    for (let col = minC; col <= maxC; col++) {
      if (col < 0 || row < 0 || col >= nav.cols || row >= nav.rows) return false;
      if (walkableIdx(nav, row * nav.cols + col)) continue;
      const nx = Math.max(col * TILE_SIZE, Math.min(x, (col + 1) * TILE_SIZE));
      const ny = Math.max(row * TILE_SIZE, Math.min(y, (row + 1) * TILE_SIZE));
      const dx = x - nx;
      const dy = y - ny;
      if (dx * dx + dy * dy < r2) return false;
    }
  }
  return true;
}

function segmentClearPrepared(nav: NavGrid, x0: number, y0: number, x1: number, y1: number, r: number): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 5));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    if (!circleClearPrepared(nav, x0 + dx * t, y0 + dy * t, r)) return false;
  }
  return true;
}

/** Can a body of `radius` slide in a straight line from (x0,y0) to (x1,y1) without touching walls/props/closed doors? */
export function hasWalkableClearance(
  nav: NavGrid,
  map: MapDef,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  closedDoors?: ReadonlySet<string>,
  radius = NAV_CLEARANCE,
): boolean {
  prepareDoorMask(nav, map, closedDoors);
  return segmentClearPrepared(nav, x0, y0, x1, y1, radius);
}

/**
 * String-pulling: turns a raw tile path into the minimal list of world waypoints such that every leg is a
 * clear straight line for a body of `radius`. Uses galloping search so long corridors cost O(log n) checks.
 * The last waypoint is always the centre of the goal tile.
 */
export function smoothTilePath(
  nav: NavGrid,
  map: MapDef,
  startX: number,
  startY: number,
  path: readonly TileStep[],
  closedDoors?: ReadonlySet<string>,
  radius = NAV_CLEARANCE,
): WorldPoint[] {
  const n = path.length;
  const out: WorldPoint[] = [];
  if (n === 0) return out;
  prepareDoorMask(nav, map, closedDoors);
  const half = TILE_SIZE * 0.5;
  const px = (k: number): number => path[k]!.col * TILE_SIZE + half;
  const py = (k: number): number => path[k]!.row * TILE_SIZE + half;
  const clear = (ax: number, ay: number, k: number): boolean => segmentClearPrepared(nav, ax, ay, px(k), py(k), radius);

  let ax = startX;
  let ay = startY;
  let i = 0;
  while (i < n) {
    let j = i;
    let step = 1;
    while (j + step < n && clear(ax, ay, j + step)) {
      j += step;
      step *= 2;
    }
    while (step > 1) {
      step >>= 1;
      if (j + step < n && clear(ax, ay, j + step)) j += step;
    }
    const wx = px(j);
    const wy = py(j);
    out.push({ x: wx, y: wy });
    ax = wx;
    ay = wy;
    i = j + 1;
  }
  return out;
}

const PATH_CACHE_MAX = 192;
const pathCache = new WeakMap<NavGrid, Map<string, readonly TileStep[]>>();

/** LRU-cached raw path (keyed by start tile, goal tile and closed-door signature). */
function cachedTilePath(
  nav: NavGrid,
  map: MapDef,
  sc: number,
  sr: number,
  gc: number,
  gr: number,
  closed: ReadonlySet<string>,
  doorKey: string,
): readonly TileStep[] {
  let cache = pathCache.get(nav);
  if (!cache) {
    cache = new Map();
    pathCache.set(nav, cache);
  }
  const key = `${sr * nav.cols + sc}>${gr * nav.cols + gc}|${doorKey}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const path = findTilePath(nav, map, sc, sr, gc, gr, closed);
  cache.set(key, path);
  if (cache.size > PATH_CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return path;
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 2. SHARED HELPERS — vision, identity, places, suit colour families
// ════════════════════════════════════════════════════════════════════════════════════════════════

const T = TILE_SIZE;
const CCTV_RANGE = T * 7;
const MAX_REPATHS_PER_TICK = 6;
const PERCEPTION_INTERVAL = 0.1;
const TRAIL_SAMPLE_SEC = 1.0;
const TRAIL_MAX_POINTS = 24;
const TRAIL_FORGET_SEC = 150;
/** A Parasite keeps hunting a mark it lost sight of for this long (walking to the last-known spot). */
const PREY_MEMORY_SEC = 8;
/** Someone a Parasite saw this recently still counts as a possible witness (from where it was seen). */
const WITNESS_MEMORY_SEC = 3;
const WAYPOINT_EPS = 7;
const MAX_BOT_LINES_PER_MEETING = 16;
/** Mirrors the cap applied by appendChat() in simulation.ts. */
const CHAT_MAX_LEN = 140;

type TickCtx = {
  state: MatchState;
  map: MapDef;
  nav: NavGrid;
  closed: Set<string>;
  doorKey: string;
  dt: number;
  now: number;
  inputs: Map<string, PlayerInputCmd>;
};

function doorKeyOf(closed: ReadonlySet<string>): string {
  if (closed.size === 0) return '';
  return [...closed].sort().join(',');
}

function visionRadiusOf(state: MatchState, p: PlayerState): number {
  if (isEclipseTeam(p.role)) return BASE_ECLIPSE_VISION * state.settings.eclipseVisionMul;
  return crewVisionRadius(state.settings.crewVisionMul, state.activeSabotage?.kind === 'blackout');
}

/**
 * Could `observer` see the world point (x,y) right now? Uses the observer's real vision radius, line of
 * sight through walls / closed doors and, while watching CCTV, the security cameras.
 */
function canObserve(
  ctx: TickCtx,
  observer: PlayerState,
  x: number,
  y: number,
  closed: ReadonlySet<string> = ctx.closed,
  margin = 0,
  visionMul = 1,
): boolean {
  if (!observer.alive || observer.inVentId) return false;
  const r = visionRadiusOf(ctx.state, observer) * visionMul + margin;
  const dx = x - observer.x;
  const dy = y - observer.y;
  if (dx * dx + dy * dy <= r * r && hasLineOfSight(ctx.nav, ctx.map, observer.x, observer.y, x, y, closed)) {
    return true;
  }
  if (
    observer.watchingSurveillance &&
    ctx.map.surveillance.kind === 'cctv' &&
    ctx.state.activeSabotage?.kind !== 'comms'
  ) {
    for (const cam of ctx.map.cameras) {
      const c = tileCenter(cam.col, cam.row);
      const cx = x - c.x;
      const cy = y - c.y;
      if (cx * cx + cy * cy <= CCTV_RANGE * CCTV_RANGE && hasLineOfSight(ctx.nav, ctx.map, c.x, c.y, x, y, closed)) {
        return true;
      }
    }
  }
  return false;
}

/** Plain vision test from an arbitrary point (used for last-known positions and from inside a vent). */
function sightFrom(
  ctx: TickCtx,
  ox: number,
  oy: number,
  radius: number,
  x: number,
  y: number,
  closed: ReadonlySet<string> = ctx.closed,
): boolean {
  const dx = x - ox;
  const dy = y - oy;
  return dx * dx + dy * dy <= radius * radius && hasLineOfSight(ctx.nav, ctx.map, ox, oy, x, y, closed);
}

/** Who does a witness THINK this player is (Mutaforma disguise fools eyes, not DNA). */
function apparentIdentity(state: MatchState, p: PlayerState): { id: string; name: string } {
  if (p.mimicTimer > 0 && p.mimicTargetName) {
    const copied = mimicCopiedPlayer(state, p);
    return { id: copied?.id ?? p.id, name: p.mimicTargetName };
  }
  return { id: p.id, name: p.name };
}

function roomIdxAt(nav: NavGrid, x: number, y: number): number {
  const c = Math.floor(x / T);
  const r = Math.floor(y / T);
  if (c < 0 || r < 0 || c >= nav.cols || r >= nav.rows) return -1;
  return nav.roomIdx[r * nav.cols + c] ?? -1;
}

function tileIndexOf(nav: NavGrid, x: number, y: number): number {
  const c = Math.max(0, Math.min(nav.cols - 1, Math.floor(x / T)));
  const r = Math.max(0, Math.min(nav.rows - 1, Math.floor(y / T)));
  return r * nav.cols + c;
}

const roomCentreCache = new WeakMap<MapDef, { x: number; y: number; name: string }[]>();
function roomCentres(map: MapDef): { x: number; y: number; name: string }[] {
  let list = roomCentreCache.get(map);
  if (!list) {
    list = map.rooms.map((r) => ({ x: (r.col + r.w / 2) * T, y: (r.row + r.h / 2) * T, name: r.name }));
    roomCentreCache.set(map, list);
  }
  return list;
}

/** Italian place description: "in Ponte Mensa" or "nel corridoio vicino a Ponte Mensa". */
function describePlace(nav: NavGrid, map: MapDef, x: number, y: number): string {
  const room = getRoomAtWorld(nav, map, x, y);
  if (room) return `in ${room.name}`;
  let best: { name: string } | null = null;
  let bestD = Infinity;
  for (const c of roomCentres(map)) {
    const d = (c.x - x) ** 2 + (c.y - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best ? `nel corridoio vicino a ${best.name}` : 'nei corridoi';
}

export type SuitFamily = 'calda' | 'fredda' | 'verde' | 'viola' | 'scura' | 'chiara';

/** Coarse colour family of a suit (used by the Medic's autopsy clue: true but never decisive alone). */
export function suitFamilyOf(suitId: string): SuitFamily | null {
  const def = SUIT_COLORS.find((s) => s.id === suitId);
  if (!def) return null;
  const hex = def.primary.replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const sat = max === min ? 0 : (max - min) / (l > 0.5 ? 2 - max - min : max + min);
  if (sat < 0.25 || l < 0.16) return l < 0.5 ? 'scura' : 'chiara';
  let h: number;
  if (max === r) h = 60 * (((g - b) / (max - min)) % 6);
  else if (max === g) h = 60 * ((b - r) / (max - min) + 2);
  else h = 60 * ((r - g) / (max - min) + 4);
  if (h < 0) h += 360;
  if (h < 75 || h >= 335) return 'calda';
  if (h < 165) return 'verde';
  if (h < 250) return 'fredda';
  return 'viola';
}

/**
 * Seconds a bot spends at a station, close to how long a human takes on the matching minigame (the
 * MedScan is the classic 10 s scan). Short values made the crew win on tasks in ~90 s.
 */
const TASK_WORK_SEC: Record<TaskKind, number> = {
  wires: 10.0,
  oscilloscope: 11.0,
  keypad: 9.5,
  biopurge: 12.0,
  hexshield: 10.5,
  medscan: 10.0,
};
/** After a task, chance that a crew bot takes a short break (stroll, buddy up, cameras) first. */
const TASK_BREAK_CHANCE = 0.5;
const TASK_BREAK_SEC: readonly [number, number] = [5, 12];
/** Parasite bots never hunt before this much match time (role reveal + ~20 s of real play). */
const FIRST_HUNT_AT_SEC = ROLE_REVEAL_SEC + 20;
/** After a kill a Parasite bot lies low a little longer than the cooldown (scaled down by boldness). */
const POST_KILL_LIE_LOW_SEC: readonly [number, number] = [20, 40];
/**
 * After a meeting every Parasite bot rolls its own delay (0-6 s) and each further living ally adds 6-10 s,
 * so two allies never strike in the same breath when their cooldowns reset together.
 */
const POST_MEETING_DELAY_SEC: readonly [number, number] = [4, 12];
const POST_MEETING_ALLY_STAGGER_SEC: readonly [number, number] = [6, 10];
/** After any Parasite kill, allied Parasite bots wait this long before their own (no back-to-back team kills). */
const TEAM_KILL_SPACING_SEC: readonly [number, number] = [18, 32];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 3. MEMORY & MEETING TYPES
// ════════════════════════════════════════════════════════════════════════════════════════════════

/**
 * `impersonated`: the witness saw someone wearing ITS OWN face commit `act` — proof that a Mutaforma is
 * around, but no usable identity (the record's actorId is the witness itself and must never be accused).
 */
export type WitnessKind = 'kill' | 'attack' | 'vent' | 'vanish' | 'morph' | 'medscan' | 'impersonated';

export type WitnessRecord = {
  kind: WitnessKind;
  /** For `impersonated`: what the look-alike was seen doing. */
  act?: 'kill' | 'attack' | 'vent';
  /** Apparent identity (a disguised Mutaforma is remembered as the person it copied). */
  actorId: string;
  actorName: string;
  victimId: string | null;
  victimName: string | null;
  x: number;
  y: number;
  place: string;
  at: number;
  ventDir: 'in' | 'out' | null;
  wantsEmergency: boolean;
  discussed: boolean;
  claimedSerial: number;
};

type TrailPoint = { x: number; y: number; at: number };
type Trail = { name: string; points: TrailPoint[]; lastAt: number; lastX: number; lastY: number };

type BodyMemory = {
  bodyId: string;
  victimId: string;
  victimName: string;
  x: number;
  y: number;
  place: string;
  seenAt: number;
  inspected: boolean;
  nearOnDiscovery: string[];
  eclipseReportIntent: boolean;
};

type ClaimKind =
  | 'witness_kill'
  | 'witness_attack'
  | 'witness_ability'
  | 'witness_vent'
  | 'near_body'
  | 'accuse'
  | 'clear'
  | 'alibi_with'
  | 'engineer';

const CLAIM_WEIGHT: Record<ClaimKind, number> = {
  witness_kill: 45,
  witness_attack: 40,
  witness_ability: 38,
  witness_vent: 26,
  near_body: 12,
  accuse: 6,
  clear: -30,
  alibi_with: -14,
  engineer: 0,
};

type Claim = { speakerId: string; kind: ClaimKind; targetId: string; weight: number; at: number; human: boolean };
type ClaimDraft = { kind: ClaimKind; targetId: string };

type AutopsyInfo = { victimId: string; victimName: string; deathAt: number; ago: number; family: SuitFamily | null; x: number; y: number };

type Statement = { text: string; claims: ClaimDraft[]; autopsy?: AutopsyInfo };

type MeetingCtx = {
  ref: MeetingState;
  serial: number;
  startedAt: number;
  reason: 'body' | 'emergency';
  callerId: string;
  body: BodyState | null;
  bodyPlace: string;
  claims: Claim[];
  botLines: number;
  nextLineAt: number;
  voteStartAt: number | null;
  resultDone: boolean;
  autopsy: AutopsyInfo | null;
};

type NavAgent = {
  wps: WorldPoint[];
  idx: number;
  goalTile: number;
  doorKey: string;
  repathCd: number;
  lookCd: number;
  forceRepath: boolean;
  failed: boolean;
  blockedT: number;
  stuckT: number;
  stuckX: number;
  stuckY: number;
  stuckCount: number;
  sideT: number;
  sideX: number;
  sideY: number;
  lastSteerAt: number;
};

type EscapePlan = {
  x: number;
  y: number;
  at: number;
  victimId: string;
  selfReport: boolean;
  ventId: string | null;
  ventChecked: boolean;
  ventWait: number;
  flee: WorldPoint | null;
};

type VentPlan = { route: string[]; hopTimer: number; waitExit: number };

type WanderGoal = {
  x: number;
  y: number;
  kind: 'room' | 'cctv' | 'buddy';
  buddyId: string | null;
  until: number;
  /** Seconds the buddy has been out of sight (the bot walks to the last place it saw them). */
  lost: number;
};

type BotBrain = {
  id: string;
  agent: NavAgent;
  boldness: number;
  chatty: number;
  /** 0 = gives everyone the benefit of the doubt, 1 = votes on thin evidence. */
  suspicious: number;
  // Work / movement
  taskId: string | null;
  workTimer: number;
  workNeed: number;
  taskBlockedUntil: Map<string, number>;
  /** Crew: no new task before this time (a short break after finishing one). */
  taskBreakUntil: number;
  pauseTimer: number;
  pauseScan: boolean;
  pauseWatch: boolean;
  wander: WanderGoal | null;
  sabWork: number;
  // Eclipse
  preyId: string | null;
  preyReevalAt: number;
  preyWaited: number;
  preyBlacklist: Map<string, number>;
  /** Parasite: no hunting before this match time (lying low after a kill, staggered after a meeting). */
  huntNotBefore: number;
  frameIntent: boolean;
  blackoutIntent: boolean;
  escape: EscapePlan | null;
  ventPlan: VentPlan | null;
  fakeTaskId: string | null;
  fakeVisited: Set<string>;
  lastFake: { place: string; title: string } | null;
  sabHelpIntent: boolean | null;
  // Perception & memory
  perceiveTimer: number;
  lastPlace: string;
  trails: Map<string, Trail>;
  witnessed: WitnessRecord[];
  cleared: Map<string, number>;
  bodies: Map<string, BodyMemory>;
  bias: Map<string, number>;
  medScanAt: number;
  medScanPlace: string;
  lastTaskTitle: string;
  // Meeting
  agenda: Statement[];
  spoken: number;
  maxLines: number;
  nextSpeakAt: number;
  voteAt: number;
  reactedKeys: Set<string>;
};

/** Read-only view of a bot's knowledge (used by tests and debug overlays). */
export type BotKnowledge = {
  witnessed: readonly WitnessRecord[];
  clearedIds: string[];
  bodiesSeen: string[];
  inspectedBodies: string[];
  lastSeen: Record<string, { x: number; y: number; at: number }>;
};

function newAgent(): NavAgent {
  return {
    wps: [],
    idx: 0,
    goalTile: -1,
    doorKey: '',
    repathCd: 0,
    lookCd: 0,
    forceRepath: false,
    failed: false,
    blockedT: 0,
    stuckT: 0,
    stuckX: 0,
    stuckY: 0,
    stuckCount: 0,
    sideT: 0,
    sideX: 0,
    sideY: 0,
    lastSteerAt: -1,
  };
}

function clearAgent(a: NavAgent): void {
  a.wps = [];
  a.idx = 0;
  a.goalTile = -1;
  a.forceRepath = false;
  a.failed = false;
  a.blockedT = 0;
  a.stuckCount = 0;
  a.sideT = 0;
}

function decay(age: number, tau: number): number {
  return Math.exp(-Math.max(0, age) / tau);
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 4. BOT DIRECTOR
// ════════════════════════════════════════════════════════════════════════════════════════════════

export class BotDirector {
  private rng: () => number;
  private brains = new Map<string, BotBrain>();
  private boundState: MatchState | null = null;
  private eventCursor = 0;
  private chatCursor = 0;
  private lastBodies: BodyState[] = [];
  private killLedger = new Map<string, { killerId: string; killerSuit: string; at: number }>();
  private meeting: MeetingCtx | null = null;
  private meetingSerial = 0;
  private repathBudget = MAX_REPATHS_PER_TICK;
  private sabResponders = new Set<string>();
  private sabRespondersAt = -999;
  private sabRespondersKind: string | null = null;
  /** Players who publicly claimed to be the Ingegnere di Condotto (remembered across meetings). */
  private engineerClaims = new Set<string>();
  /** Closed doors / Mutaforma disguises as of the last playing tick (see ingestEvents). */
  private lastClosed: ReadonlySet<string> = new Set();
  private lastDisguise = new Map<string, { id: string; name: string }>();

  constructor(seed?: number) {
    this.rng = mulberry32(seed ?? Math.floor(Math.random() * 0xffffffff));
  }

  reset(seed?: number): void {
    if (seed !== undefined) this.rng = mulberry32(seed);
    this.brains.clear();
    this.boundState = null;
    this.eventCursor = 0;
    this.chatCursor = 0;
    this.lastBodies = [];
    this.killLedger.clear();
    this.meeting = null;
    this.sabResponders.clear();
    this.sabRespondersAt = -999;
    this.sabRespondersKind = null;
    this.engineerClaims.clear();
    this.lastClosed = new Set();
    this.lastDisguise.clear();
  }

  /** Debug / test accessor: what a given bot currently knows. */
  getKnowledge(botId: string): BotKnowledge | null {
    const b = this.brains.get(botId);
    if (!b) return null;
    const lastSeen: BotKnowledge['lastSeen'] = {};
    for (const [id, tr] of b.trails) lastSeen[id] = { x: tr.lastX, y: tr.lastY, at: tr.lastAt };
    return {
      witnessed: b.witnessed,
      clearedIds: [...b.cleared.keys()],
      bodiesSeen: [...b.bodies.values()].map((m) => m.victimId),
      inspectedBodies: [...b.bodies.values()].filter((m) => m.inspected).map((m) => m.victimId),
      lastSeen,
    };
  }

  /** Debug / test accessor: a crew bot's current suspicion scores (higher = more suspicious). */
  getSuspicion(state: MatchState, botId: string): Record<string, number> {
    const bot = state.players.find((p) => p.id === botId);
    const b = this.brains.get(botId);
    const out: Record<string, number> = {};
    if (!bot || !b) return out;
    for (const [id, s] of this.crewScores(state, bot, b)) out[id] = Math.round(s * 10) / 10;
    return out;
  }

  private rand(min: number, max: number): number {
    return min + this.rng() * (max - min);
  }

  private pick<V>(arr: readonly V[]): V {
    return arr[Math.floor(this.rng() * arr.length) % arr.length]!;
  }

  private bind(state: MatchState): void {
    const keepRng = this.rng;
    this.reset();
    this.rng = keepRng;
    this.boundState = state;
    this.eventCursor = state.events.length > 0 ? state.events[state.events.length - 1]!.id : 0;
    this.chatCursor = state.chat.length > 0 ? this.chatSeq(state.chat[state.chat.length - 1]!.id) : 0;
    this.lastBodies = state.bodies;
  }

  private chatSeq(id: string): number {
    const n = Number(id.replace(/^\D+/, ''));
    return Number.isFinite(n) ? n : 0;
  }

  private getBrain(bot: PlayerState): BotBrain {
    let b = this.brains.get(bot.id);
    if (!b) {
      b = {
        id: bot.id,
        agent: newAgent(),
        boldness: this.rand(0.25, 1),
        chatty: this.rand(0.35, 1),
        suspicious: this.rng(),
        taskId: null,
        workTimer: 0,
        workNeed: 3,
        taskBlockedUntil: new Map(),
        taskBreakUntil: 0,
        pauseTimer: this.rand(0.1, 1.2),
        pauseScan: false,
        pauseWatch: false,
        wander: null,
        sabWork: 0,
        preyId: null,
        preyReevalAt: 0,
        preyWaited: 0,
        preyBlacklist: new Map(),
        huntNotBefore: 0,
        frameIntent: false,
        blackoutIntent: false,
        escape: null,
        ventPlan: null,
        fakeTaskId: null,
        fakeVisited: new Set(),
        lastFake: null,
        sabHelpIntent: null,
        perceiveTimer: this.rand(0, PERCEPTION_INTERVAL),
        lastPlace: 'nei corridoi',
        trails: new Map(),
        witnessed: [],
        cleared: new Map(),
        bodies: new Map(),
        bias: new Map(),
        medScanAt: -1,
        medScanPlace: '',
        lastTaskTitle: '',
        agenda: [],
        spoken: 0,
        maxLines: 2,
        nextSpeakAt: Infinity,
        voteAt: Infinity,
        reactedKeys: new Set(),
      };
      this.brains.set(bot.id, b);
    }
    return b;
  }

  // ──────────────────────────────────────────────────────────────────────────────────────────────
  // Main tick
  // ──────────────────────────────────────────────────────────────────────────────────────────────

  update(state: MatchState, inputs: Map<string, PlayerInputCmd>, dt: number): void {
    if (this.boundState !== state) this.bind(state);

    const map = MAPS[state.mapId];
    const nav = getMapNav(state.mapId);
    const closed = new Set(Object.keys(state.closedDoors));
    const ctx: TickCtx = { state, map, nav, closed, doorKey: doorKeyOf(closed), dt, now: state.elapsedSec, inputs };
    this.repathBudget = MAX_REPATHS_PER_TICK;

    this.ingestEvents(ctx);

    if (state.phase === 'meeting') {
      if (state.meeting && this.meeting?.ref !== state.meeting) this.beginMeeting(ctx);
      this.stepMeetingBots(ctx);
      return;
    }
    if (this.meeting) this.endMeeting(ctx);
    if (state.phase !== 'playing') return;

    this.lastBodies = state.bodies;
    this.refreshSabotageResponders(ctx);

    for (const bot of state.players) {
      if (!bot.isBot) continue;
      if (state.phase !== 'playing') break; // a bot just called a meeting
      const b = this.getBrain(bot);
      inputs.set(bot.id, { dx: 0, dy: 0 });
      // Everyone is still looking at the role reveal: bots wait at spawn like the humans do.
      if (state.elapsedSec < ROLE_REVEAL_SEC) continue;

      if (bot.alive) {
        b.perceiveTimer -= dt;
        if (b.perceiveTimer <= 0) {
          b.perceiveTimer += PERCEPTION_INTERVAL;
          this.perceive(ctx, bot, b);
        }
      }

      if (isEclipseTeam(bot.role)) this.thinkEclipse(ctx, bot, b);
      else if (ROLES[bot.role].team === 'neutral') this.thinkNeutral(ctx, bot, b);
      else this.thinkCrew(ctx, bot, b);

      // A kill / vent by this bot is witnessed NOW, with live disguises and doors — before a later bot
      // in this same loop can report a body and reset the world for the meeting.
      if (state.phase === 'playing' && this.hasNewEvents(state)) this.ingestEvents(ctx);
    }

    // Remember what eyes could rely on at the end of this tick, for events that only get ingested
    // after a meeting already reset disguises and doors (a human kill + report inside one tick).
    this.lastClosed = ctx.closed;
    this.lastDisguise.clear();
    for (const p of state.players) if (p.mimicTimer > 0 && p.mimicTargetName) this.lastDisguise.set(p.id, apparentIdentity(state, p));
  }

  private hasNewEvents(state: MatchState): boolean {
    const last = state.events[state.events.length - 1];
    return last !== undefined && last.id > this.eventCursor;
  }

  private setInput(ctx: TickCtx, bot: PlayerState, dx: number, dy: number, scanning = false, watching = false): void {
    const cmd: PlayerInputCmd = { dx, dy };
    if (scanning) cmd.scanningTask = true;
    if (watching) cmd.watchingSurveillance = true;
    ctx.inputs.set(bot.id, cmd);
  }

  // ──────────────────────────────────────────────────────────────────────────────────────────────
  // Steering (path following with arrival, lookahead, stuck detection & budgeted re-pathing)
  // ──────────────────────────────────────────────────────────────────────────────────────────────

  private steerTo(
    ctx: TickCtx,
    bot: PlayerState,
    b: BotBrain,
    gx: number,
    gy: number,
    arrive: number,
    moving = false,
  ): 'arrived' | 'moving' | 'blocked' {
    const a = b.agent;
    const dist = Math.hypot(gx - bot.x, gy - bot.y);
    if (ctx.now - a.lastSteerAt > 0.25) {
      a.stuckT = 0;
      a.stuckX = bot.x;
      a.stuckY = bot.y;
    }
    a.lastSteerAt = ctx.now;

    if (dist <= arrive) {
      this.setInput(ctx, bot, 0, 0);
      a.stuckT = 0;
      a.stuckCount = 0;
      return 'arrived';
    }
    a.repathCd -= ctx.dt;
    a.lookCd -= ctx.dt;
    if (a.blockedT > 0) {
      a.blockedT -= ctx.dt;
      this.setInput(ctx, bot, 0, 0);
      return 'blocked';
    }

    const gTile = tileIndexOf(ctx.nav, gx, gy);
    let need = a.idx >= a.wps.length || a.doorKey !== ctx.doorKey || a.forceRepath;
    if (!need && gTile !== a.goalTile) need = !moving || a.repathCd <= 0;
    if (need) {
      this.planPath(ctx, bot, a, gx, gy, gTile, moving);
      if (a.idx >= a.wps.length) {
        this.setInput(ctx, bot, 0, 0);
        return a.failed ? 'blocked' : 'moving';
      }
    } else if (moving && gTile === a.goalTile && a.wps.length > 0) {
      a.wps[a.wps.length - 1] = { x: gx, y: gy };
    }

    let wp = a.wps[a.idx]!;
    while (a.idx < a.wps.length - 1 && Math.hypot(wp.x - bot.x, wp.y - bot.y) < WAYPOINT_EPS) {
      a.idx++;
      wp = a.wps[a.idx]!;
    }
    if (a.lookCd <= 0 && a.idx < a.wps.length - 1) {
      a.lookCd = 0.3;
      const nxt = a.wps[a.idx + 1]!;
      if (hasWalkableClearance(ctx.nav, ctx.map, bot.x, bot.y, nxt.x, nxt.y, ctx.closed)) {
        a.idx++;
        wp = nxt;
      }
    }

    let mx = wp.x - bot.x;
    let my = wp.y - bot.y;
    let ml = Math.hypot(mx, my) || 1;
    mx /= ml;
    my /= ml;
    if (a.sideT > 0) {
      a.sideT -= ctx.dt;
      mx = mx * 0.35 + a.sideX;
      my = my * 0.35 + a.sideY;
      ml = Math.hypot(mx, my) || 1;
      mx /= ml;
      my /= ml;
    }

    a.stuckT += ctx.dt;
    if (a.stuckT >= 0.6) {
      const moved = Math.hypot(bot.x - a.stuckX, bot.y - a.stuckY);
      a.stuckX = bot.x;
      a.stuckY = bot.y;
      a.stuckT = 0;
      if (moved < 6) {
        a.stuckCount++;
        a.forceRepath = true;
        if (a.stuckCount >= 2) {
          const s = this.rng() < 0.5 ? 1 : -1;
          a.sideX = -my * s;
          a.sideY = mx * s;
          a.sideT = 0.45;
        }
        if (a.stuckCount >= 4) {
          clearAgent(a);
          a.failed = true;
          a.blockedT = 0.3;
          this.setInput(ctx, bot, 0, 0);
          return 'blocked';
        }
      } else {
        a.stuckCount = 0;
      }
    }

    this.setInput(ctx, bot, mx, my);
    return 'moving';
  }

  private planPath(ctx: TickCtx, bot: PlayerState, a: NavAgent, gx: number, gy: number, gTile: number, moving: boolean): void {
    a.forceRepath = false;
    a.failed = false;
    a.goalTile = gTile;
    a.doorKey = ctx.doorKey;
    a.repathCd = moving ? 0.5 : 3.5;

    const d = Math.hypot(gx - bot.x, gy - bot.y);
    if (d < T * 14 && hasWalkableClearance(ctx.nav, ctx.map, bot.x, bot.y, gx, gy, ctx.closed)) {
      a.wps = [{ x: gx, y: gy }];
      a.idx = 0;
      return;
    }
    if (this.repathBudget <= 0) {
      // Out of budget this tick: keep the old path if any, retry next tick.
      a.forceRepath = true;
      return;
    }
    this.repathBudget--;

    const s = worldToTile(bot.x, bot.y);
    const gc = gTile % ctx.nav.cols;
    const gr = (gTile / ctx.nav.cols) | 0;
    if (s.col === gc && s.row === gr) {
      a.wps = [{ x: gx, y: gy }];
      a.idx = 0;
      return;
    }
    const raw = cachedTilePath(ctx.nav, ctx.map, s.col, s.row, gc, gr, ctx.closed, ctx.doorKey);
    if (raw.length === 0) {
      a.wps = [];
      a.idx = 0;
      a.failed = true;
      a.blockedT = this.rand(0.6, 1.4);
      return;
    }
    const wps = smoothTilePath(ctx.nav, ctx.map, bot.x, bot.y, raw, ctx.closed);
    wps[wps.length - 1] = { x: gx, y: gy };
    a.wps = wps;
    a.idx = 0;
  }

  /** Ghosts float through walls: straight-line steering. */
  private steerDirect(ctx: TickCtx, bot: PlayerState, gx: number, gy: number, arrive: number): boolean {
    const dx = gx - bot.x;
    const dy = gy - bot.y;
    const d = Math.hypot(dx, dy);
    if (d <= arrive) {
      this.setInput(ctx, bot, 0, 0);
      return true;
    }
    this.setInput(ctx, bot, dx / d, dy / d);
    return false;
  }

  // ──────────────────────────────────────────────────────────────────────────────────────────────
  // Perception: events (kills, vents, abilities) and periodic sight sweeps
  // ──────────────────────────────────────────────────────────────────────────────────────────────

  private ingestEvents(ctx: TickCtx): void {
    const { state } = ctx;
    // Kills / shield attacks are still processed when a meeting started inside the same tick (a bot or
    // human reported right after the event): startMeeting() does not move anyone, so the positions are
    // the ones at the time of the crime. Only the vent-direction inference needs the live phase.
    const live = state.phase === 'playing';
    if (!live && state.phase !== 'meeting') {
      for (const ev of state.events) if (ev.id > this.eventCursor) this.eventCursor = ev.id;
      return;
    }
    // After startMeeting() positions are unchanged, but bodies, closed doors and disguises were reset:
    // fall back to what the world looked like at the end of the last playing tick.
    const ictx: TickCtx = live ? ctx : { ...ctx, closed: new Set(this.lastClosed) };
    const appOf = (p: PlayerState): { id: string; name: string } =>
      live ? apparentIdentity(state, p) : (this.lastDisguise.get(p.id) ?? { id: p.id, name: p.name });
    for (const ev of state.events) {
      if (ev.id <= this.eventCursor) continue;
      this.eventCursor = ev.id;

      if (ev.kind === 'kill_cutscene') {
        const killer = state.players.find((p) => p.id === ev.killerId);
        const findBody = (list: readonly BodyState[]): BodyState | undefined => {
          for (let i = list.length - 1; i >= 0; i--) if (list[i]!.victimId === ev.victimId) return list[i];
          return undefined;
        };
        const body = findBody(state.bodies) ?? findBody(this.lastBodies);
        if (!killer) continue;
        const x = body?.x ?? killer.x;
        const y = body?.y ?? killer.y;
        this.killLedger.set(ev.victimId, { killerId: killer.id, killerSuit: killer.look.suit, at: body?.diedAtSec ?? ctx.now });
        if (live && isEclipseTeam(killer.role)) {
          for (const ally of state.players) {
            if (!ally.isBot || !ally.alive || ally.id === killer.id || !isEclipseTeam(ally.role)) continue;
            const ab = this.getBrain(ally);
            ab.huntNotBefore = Math.max(ab.huntNotBefore, ctx.now + this.rand(TEAM_KILL_SPACING_SEC[0], TEAM_KILL_SPACING_SEC[1]));
          }
        }
        this.registerWitnesses(ictx, 'kill', killer.id, appOf(killer), x, y, ev.victimId, ev.victimName, null);
      } else if (ev.kind === 'shield_broken') {
        const killer = state.players.find((p) => p.id === ev.killerId);
        const target = state.players.find((p) => p.id === ev.targetId);
        if (!killer || !target) continue;
        this.registerWitnesses(ictx, 'attack', killer.id, appOf(killer), target.x, target.y, target.id, target.name, null);
      } else if (ev.kind === 'ability_vfx') {
        const actor = state.players.find((p) => p.id === ev.actorId);
        if (!actor) continue;
        if (ev.vfx === 'vent_burst') {
          if (!live) continue;
          const dir = actor.inVentId ? 'in' : 'out';
          this.registerWitnesses(ctx, 'vent', actor.id, apparentIdentity(state, actor), ev.x, ev.y, null, null, dir);
        } else if (ev.vfx === 'cloak' || ev.vfx === 'morph') {
          // The witness sees the REAL person bend light / change shape.
          this.registerWitnesses(ictx, ev.vfx === 'cloak' ? 'vanish' : 'morph', actor.id, { id: actor.id, name: actor.name }, ev.x, ev.y, null, null, null);
        }
      }
    }
  }

  private registerWitnesses(
    ctx: TickCtx,
    kind: WitnessKind,
    trueActorId: string,
    app: { id: string; name: string },
    x: number,
    y: number,
    victimId: string | null,
    victimName: string | null,
    ventDir: 'in' | 'out' | null,
  ): void {
    const { state } = ctx;
    for (const w of state.players) {
      if (!w.isBot || !w.alive || w.id === trueActorId || w.id === victimId) continue;
      if (!canObserve(ctx, w, x, y)) continue;
      const b = this.getBrain(w);
      if (app.id === w.id) {
        // A Mutaforma wearing MY face: I know it wasn't me, so this is proof of a shapeshifter, not an accusation.
        if (kind !== 'kill' && kind !== 'attack' && kind !== 'vent') continue;
        if (b.witnessed.some((r) => r.kind === 'impersonated' && r.act === kind && ctx.now - r.at < 6)) continue;
        b.witnessed.push({
          kind: 'impersonated',
          act: kind,
          actorId: w.id,
          actorName: w.name,
          victimId,
          victimName,
          x,
          y,
          place: describePlace(ctx.nav, ctx.map, x, y),
          at: ctx.now,
          ventDir,
          wantsEmergency: false,
          discussed: false,
          claimedSerial: -1,
        });
        if (b.witnessed.length > 40) b.witnessed.splice(0, b.witnessed.length - 40);
        continue;
      }
      const dup = b.witnessed.find((r) => r.kind === kind && r.actorId === app.id && ctx.now - r.at < 6);
      if (dup) {
        dup.at = ctx.now;
        dup.x = x;
        dup.y = y;
        continue;
      }
      const strong = kind === 'vanish' || kind === 'morph' || kind === 'attack';
      b.witnessed.push({
        kind,
        actorId: app.id,
        actorName: app.name,
        victimId,
        victimName,
        x,
        y,
        place: describePlace(ctx.nav, ctx.map, x, y),
        at: ctx.now,
        ventDir,
        wantsEmergency: kind !== 'kill' && (strong ? this.rng() < 0.9 : kind === 'vent' ? this.rng() < 0.7 : false),
        discussed: false,
        claimedSerial: -1,
      });
      if (b.witnessed.length > 40) b.witnessed.splice(0, b.witnessed.length - 40);
    }
  }

  private perceive(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    const { state, now } = ctx;
    b.lastPlace = describePlace(ctx.nav, ctx.map, bot.x, bot.y);

    for (const q of state.players) {
      if (q.id === bot.id || !q.alive || q.inVentId || q.cloakTimer > 0) continue;
      if (!canObserve(ctx, bot, q.x, q.y)) continue;
      const app = apparentIdentity(state, q);
      if (app.id === bot.id) continue; // someone wearing my face: not a sighting of anybody I can name
      let tr = b.trails.get(app.id);
      if (!tr) {
        tr = { name: app.name, points: [], lastAt: -999, lastX: q.x, lastY: q.y };
        b.trails.set(app.id, tr);
      }
      const lastPt = tr.points[tr.points.length - 1];
      if (!lastPt || now - lastPt.at >= TRAIL_SAMPLE_SEC || Math.hypot(lastPt.x - q.x, lastPt.y - q.y) > T * 2) {
        tr.points.push({ x: q.x, y: q.y, at: now });
        if (tr.points.length > TRAIL_MAX_POINTS) tr.points.shift();
      }
      tr.lastAt = now;
      tr.lastX = q.x;
      tr.lastY = q.y;

      // A completed MedScan is visible proof of innocence (Eclipse cannot complete tasks).
      if (q.medScanTimer > 0 && q.mimicTimer <= 0) {
        const prev = b.cleared.get(q.id);
        if (prev === undefined || now - prev > 20) {
          b.cleared.set(q.id, now);
          b.witnessed.push({
            kind: 'medscan',
            actorId: q.id,
            actorName: q.name,
            victimId: null,
            victimName: null,
            x: q.x,
            y: q.y,
            place: describePlace(ctx.nav, ctx.map, q.x, q.y),
            at: now,
            ventDir: null,
            wantsEmergency: false,
            discussed: false,
            claimedSerial: -1,
          });
        }
      }
    }

    for (const body of state.bodies) {
      const known = b.bodies.get(body.id);
      if (known) {
        if (bot.role === 'medic' && !known.inspected && Math.hypot(body.x - bot.x, body.y - bot.y) <= REPORT_RANGE * 1.3) {
          known.inspected = true;
        }
        continue;
      }
      if (!canObserve(ctx, bot, body.x, body.y)) continue;
      const near: string[] = [];
      for (const q of state.players) {
        if (q.id === bot.id || !q.alive || q.inVentId || q.cloakTimer > 0) continue;
        if (Math.hypot(q.x - body.x, q.y - body.y) > T * 5) continue;
        if (!canObserve(ctx, bot, q.x, q.y)) continue;
        near.push(apparentIdentity(state, q).id);
      }
      b.bodies.set(body.id, {
        bodyId: body.id,
        victimId: body.victimId,
        victimName: body.victimName,
        x: body.x,
        y: body.y,
        place: describePlace(ctx.nav, ctx.map, body.x, body.y),
        seenAt: now,
        inspected: bot.role === 'medic' && Math.hypot(body.x - bot.x, body.y - bot.y) <= REPORT_RANGE * 1.3,
        nearOnDiscovery: near,
        eclipseReportIntent: this.rng() < 0.22,
      });
    }

    // Forget very old trail points (memory decay)
    if (Math.floor(now) % 5 === 0) {
      for (const [id, tr] of b.trails) {
        while (tr.points.length > 0 && now - tr.points[0]!.at > TRAIL_FORGET_SEC) tr.points.shift();
        if (tr.points.length === 0 && now - tr.lastAt > TRAIL_FORGET_SEC) b.trails.delete(id);
      }
    }
  }

  // ──────────────────────────────────────────────────────────────────────────────────────────────
  // CREW
  // ──────────────────────────────────────────────────────────────────────────────────────────────

  private thinkCrew(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    const { state, map } = ctx;
    if (!bot.alive) {
      this.thinkGhostCrew(ctx, bot, b);
      return;
    }

    // 1) A body I have seen and nobody reported yet → go report it (the Medic inspects on the way).
    const body = this.nearestKnownBody(ctx, bot, b);
    if (body) {
      const d = Math.hypot(body.x - bot.x, body.y - bot.y);
      if (d <= REPORT_RANGE * 0.85) {
        const mem = b.bodies.get(body.id);
        if (mem && bot.role === 'medic') mem.inspected = true;
        if (tryReportOrEmergency(state, bot.id)) return;
      }
      this.steerTo(ctx, bot, b, body.x, body.y, REPORT_RANGE * 0.55);
      return;
    }

    // 2) Damning evidence (vent / cloak / morph / failed attack) → emergency meeting.
    const urgent = this.pendingEmergency(ctx, bot, b);
    if (urgent) {
      const pos = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
      if (Math.hypot(pos.x - bot.x, pos.y - bot.y) <= EMERGENCY_RANGE * 0.8) {
        if (tryReportOrEmergency(state, bot.id)) return;
        urgent.wantsEmergency = false;
      }
      const res = this.steerTo(ctx, bot, b, pos.x, pos.y, EMERGENCY_RANGE * 0.6);
      if (res === 'blocked' && b.agent.failed) urgent.wantsEmergency = false;
      return;
    }

    // 3) Sabotage repair.
    if (state.activeSabotage && this.sabResponders.has(bot.id)) {
      const sab = map.sabotages.find((s) => s.kind === state.activeSabotage!.kind);
      if (sab) {
        const pos = tileCenter(sab.col, sab.row);
        if (Math.hypot(pos.x - bot.x, pos.y - bot.y) <= INTERACT_RANGE * 0.7) {
          b.sabWork += ctx.dt;
          this.setInput(ctx, bot, 0, 0, true);
          if (b.sabWork >= 2.2) {
            b.sabWork = 0;
            tryFixSabotage(state, bot.id);
          }
          return;
        }
        b.sabWork = 0;
        this.steerTo(ctx, bot, b, pos.x, pos.y, INTERACT_RANGE * 0.5);
        return;
      }
    }

    // 4) Role abilities.
    this.useCrewAbility(ctx, bot, b);

    // 5) Tasks.
    if (ROLES[bot.role].team === 'crew' && this.doTasks(ctx, bot, b)) return;

    // 6) Wander, buddy up, or watch the cameras.
    this.wander(ctx, bot, b);
  }

  private nearestKnownBody(ctx: TickCtx, bot: PlayerState, b: BotBrain): BodyState | null {
    let best: BodyState | null = null;
    let bestD = Infinity;
    for (const body of ctx.state.bodies) {
      if (!b.bodies.has(body.id)) continue;
      const d = Math.hypot(body.x - bot.x, body.y - bot.y);
      if (d < bestD) {
        bestD = d;
        best = body;
      }
    }
    return best;
  }

  private pendingEmergency(ctx: TickCtx, bot: PlayerState, b: BotBrain): WitnessRecord | null {
    if (bot.emergenciesLeft <= 0 || ctx.state.activeSabotage) return null;
    for (const w of b.witnessed) {
      if (!w.wantsEmergency || w.discussed || w.kind === 'impersonated' || w.actorId === bot.id) continue;
      if (ctx.now - w.at > 60) continue;
      const actor = ctx.state.players.find((p) => p.id === w.actorId);
      if (!actor || !actor.alive) continue;
      if (w.kind === 'vent' && (b.cleared.has(w.actorId) || this.engineerClaims.has(w.actorId))) continue;
      return w;
    }
    return null;
  }

  private refreshSabotageResponders(ctx: TickCtx): void {
    const sab = ctx.state.activeSabotage;
    if (!sab) {
      this.sabResponders.clear();
      this.sabRespondersKind = null;
      return;
    }
    if (this.sabRespondersKind === sab.kind && ctx.now - this.sabRespondersAt < 2) return;
    const sameSabotage = this.sabRespondersKind === sab.kind;
    this.sabRespondersKind = sab.kind;
    this.sabRespondersAt = ctx.now;
    const station = ctx.map.sabotages.find((s) => s.kind === sab.kind);
    if (!station) {
      this.sabResponders.clear();
      return;
    }
    const pos = tileCenter(station.col, station.row);
    const crewBots = ctx.state.players
      .filter((p) => p.isBot && p.alive && ROLES[p.role].team === 'crew')
      .map((p) => ({ p, d: Math.hypot(p.x - pos.x, p.y - pos.y) }))
      .sort((a, c) => a.d - c.d);
    const alive = new Set(crewBots.map((e) => e.p.id));
    if (sameSabotage) {
      // Keep the chosen responders until the sabotage is repaired: re-picking by distance every
      // couple of seconds made bots turn around mid-route and dragged blackouts on. Only replace
      // responders that died (or are no longer crew bots).
      for (const id of [...this.sabResponders]) if (!alive.has(id)) this.sabResponders.delete(id);
    } else {
      this.sabResponders.clear();
    }
    const want = sab.kind === 'meltdown' ? 3 : 2;
    for (const e of crewBots) {
      if (this.sabResponders.size >= want) break;
      this.sabResponders.add(e.p.id);
    }
    if (sab.kind === 'meltdown') {
      for (const e of crewBots) if (e.d < T * 22) this.sabResponders.add(e.p.id);
    }
  }

  private useCrewAbility(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    if (bot.abilityCooldown > 0) return;
    const { state } = ctx;
    if (bot.role === 'guardian') {
      // Shield someone I trust (MedScan-cleared first) that stands right next to me.
      for (const q of state.players) {
        if (q.id === bot.id || !q.alive || q.shielded) continue;
        if (Math.hypot(q.x - bot.x, q.y - bot.y) > 70) continue;
        const trusted = b.cleared.has(q.id) || (b.bias.get(q.id) ?? 0) < 0;
        if (trusted || this.rng() < 0.01) {
          tryRoleAbility(state, bot.id);
          return;
        }
      }
    } else if (bot.role === 'tracker' && this.rng() < ctx.dt / 12) {
      tryRoleAbility(state, bot.id);
    }
  }

  private doTasks(ctx: TickCtx, bot: PlayerState, b: BotBrain): boolean {
    const { state, map, now } = ctx;
    const pending = bot.assignedTaskIds.filter((id) => !bot.completedTaskIds.includes(id));
    if (pending.length === 0) return false;
    if (now < b.taskBreakUntil && (!b.taskId || b.workTimer === 0)) return false;

    if (!b.taskId || !pending.includes(b.taskId)) {
      const avail = pending.filter((id) => (b.taskBlockedUntil.get(id) ?? -1) <= now);
      const pool = avail.length > 0 ? avail : pending;
      let best: string | null = null;
      let bestD = Infinity;
      for (const id of pool) {
        const st = map.tasks.find((t) => t.id === id);
        if (!st) continue;
        const p = tileCenter(st.col, st.row);
        // Mostly the nearest station, but people do not plan perfect routes.
        const d = Math.hypot(p.x - bot.x, p.y - bot.y) * this.rand(0.75, 1.6);
        if (d < bestD) {
          bestD = d;
          best = id;
        }
      }
      if (!best) return false;
      b.taskId = best;
      b.workTimer = 0;
      const st = map.tasks.find((t) => t.id === best)!;
      b.workNeed = TASK_WORK_SEC[st.kind] * this.rand(0.85, 1.25);
    }

    const st = map.tasks.find((t) => t.id === b.taskId);
    if (!st) {
      b.taskId = null;
      return false;
    }
    const pos = tileCenter(st.col, st.row);
    if (Math.hypot(pos.x - bot.x, pos.y - bot.y) <= INTERACT_RANGE * 0.55) {
      this.setInput(ctx, bot, 0, 0, true);
      b.workTimer += ctx.dt;
      if (b.workTimer >= b.workNeed) {
        const visual = Boolean(TASK_TEMPLATES[st.kind].visual);
        if (completeTask(state, bot.id, st.id)) {
          b.lastTaskTitle = TASK_TEMPLATES[st.kind].title;
          if (visual) {
            b.medScanAt = now;
            b.medScanPlace = describePlace(ctx.nav, map, bot.x, bot.y);
          } else if (this.rng() < 0.18) {
            triggerEmote(state, bot.id, this.rng() < 0.5 ? 'wave' : 'scan');
          }
        }
        b.taskId = null;
        b.workTimer = 0;
        if (this.rng() < TASK_BREAK_CHANCE) {
          // A short break before the next station: wander to another room, buddy up or check cameras.
          b.taskBreakUntil = now + this.rand(TASK_BREAK_SEC[0], TASK_BREAK_SEC[1]);
          b.wander = null;
          b.pauseTimer = this.rand(0.4, 1.4);
        }
      }
      return true;
    }
    const res = this.steerTo(ctx, bot, b, pos.x, pos.y, INTERACT_RANGE * 0.4);
    if (res === 'blocked' && b.agent.failed) {
      b.taskBlockedUntil.set(st.id, now + 6);
      b.taskId = null;
      b.agent.failed = false;
    }
    return true;
  }

  private thinkGhostCrew(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    const next = bot.assignedTaskIds.find((id) => !bot.completedTaskIds.includes(id));
    if (!next || ROLES[bot.role].team !== 'crew') return;
    const st = ctx.map.tasks.find((t) => t.id === next);
    if (!st) return;
    if (ctx.now < b.taskBreakUntil) return;
    const pos = tileCenter(st.col, st.row);
    if (this.steerDirect(ctx, bot, pos.x, pos.y, 20)) {
      b.workTimer += ctx.dt;
      if (b.workTimer >= TASK_WORK_SEC[st.kind]) {
        b.workTimer = 0;
        completeTask(ctx.state, bot.id, next);
        // Ghosts float through walls, so a short breather keeps them from racing the living crew.
        b.taskBreakUntil = ctx.now + this.rand(2, 5);
      }
    } else {
      b.workTimer = 0;
    }
  }

  private wander(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    const { state, map, now } = ctx;
    if (b.pauseTimer > 0) {
      b.pauseTimer -= ctx.dt;
      this.setInput(ctx, bot, 0, 0, b.pauseScan, b.pauseWatch);
      if (b.pauseTimer <= 0) {
        b.pauseScan = false;
        b.pauseWatch = false;
      }
      return;
    }

    if (!b.wander || now > b.wander.until) b.wander = this.chooseWander(ctx, bot, b);
    const w = b.wander;
    if (w.kind === 'buddy' && w.buddyId) {
      const buddy = state.players.find((p) => p.id === w.buddyId);
      if (!buddy || !buddy.alive || buddy.inVentId || buddy.cloakTimer > 0) {
        b.wander = null;
        return;
      }
      // Only follow what I can actually see: out of sight, head to where I last saw them and give up
      // after a couple of seconds (never track someone through walls).
      if (canObserve(ctx, bot, buddy.x, buddy.y)) {
        w.x = buddy.x;
        w.y = buddy.y;
        w.lost = 0;
      } else {
        w.lost += ctx.dt;
        if (w.lost > 2.5) {
          b.wander = null;
          return;
        }
      }
      const res = this.steerTo(ctx, bot, b, w.x, w.y, T * 2.5, true);
      if (res === 'arrived') {
        if (w.lost > 0) b.wander = null;
        else b.pauseTimer = this.rand(0.8, 2.2);
      } else if (res === 'blocked' && b.agent.failed) {
        b.wander = null;
      }
      return;
    }

    const res = this.steerTo(ctx, bot, b, w.x, w.y, w.kind === 'cctv' ? INTERACT_RANGE * 0.45 : T * 0.8);
    if (res === 'arrived') {
      if (w.kind === 'cctv') {
        b.pauseTimer = this.rand(4, 8);
        b.pauseWatch = true;
      } else {
        b.pauseTimer = this.rand(1.2, 3.5);
        if (this.rng() < 0.15) triggerEmote(state, bot.id, this.pick(['wave', 'dance', 'scan'] as const));
      }
      b.wander = null;
    } else if (res === 'blocked' && b.agent.failed) {
      b.wander = null;
    }
    void map;
  }

  private chooseWander(ctx: TickCtx, bot: PlayerState, b: BotBrain): WanderGoal {
    const { state, map, now } = ctx;
    const r = this.rng();
    if (r < 0.2) {
      const s = map.surveillance;
      const pos = tileCenter(s.col, s.row);
      return { x: pos.x, y: pos.y, kind: 'cctv', buddyId: null, until: now + 40, lost: 0 };
    }
    if (r < 0.5) {
      let best: PlayerState | null = null;
      let bestScore = Infinity;
      for (const q of state.players) {
        if (q.id === bot.id || !q.alive || q.inVentId || q.cloakTimer > 0) continue;
        if (!canObserve(ctx, bot, q.x, q.y)) continue; // only buddy up with someone I can see
        const trust = b.cleared.has(q.id) ? -400 : (b.bias.get(q.id) ?? 0) * 10;
        const score = Math.hypot(q.x - bot.x, q.y - bot.y) + trust + this.rng() * 200;
        if (score < bestScore) {
          bestScore = score;
          best = q;
        }
      }
      if (best && (b.bias.get(best.id) ?? 0) < 20) {
        return { x: best.x, y: best.y, kind: 'buddy', buddyId: best.id, until: now + this.rand(10, 18), lost: 0 };
      }
    }
    const p = this.randomRoomPoint(ctx);
    return { x: p.x, y: p.y, kind: 'room', buddyId: null, until: now + 40, lost: 0 };
  }

  private randomRoomPoint(ctx: TickCtx): WorldPoint {
    const { map, nav } = ctx;
    for (let attempt = 0; attempt < 16; attempt++) {
      const room = this.pick(map.rooms);
      const c = room.col + 1 + Math.floor(this.rng() * Math.max(1, room.w - 2));
      const r = room.row + 1 + Math.floor(this.rng() * Math.max(1, room.h - 2));
      if (isTileWalkable(nav, map, c, r, ctx.closed) && isTileWalkable(nav, map, c + 1, r) && isTileWalkable(nav, map, c, r + 1)) {
        return tileCenter(c, r);
      }
    }
    return tileCenter(map.spawn[0], map.spawn[1]);
  }

  // ──────────────────────────────────────────────────────────────────────────────────────────────
  // NEUTRAL (Anomalia): blends in, never kills
  // ──────────────────────────────────────────────────────────────────────────────────────────────

  private thinkNeutral(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    if (!bot.alive) return;
    this.doFakeWork(ctx, bot, b);
  }

  // ──────────────────────────────────────────────────────────────────────────────────────────────
  // ECLIPSE (Parassiti)
  // ──────────────────────────────────────────────────────────────────────────────────────────────

  private thinkEclipse(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    const { state } = ctx;
    if (!bot.alive) {
      // Parasite ghosts can still sabotage, sparingly.
      if (!state.activeSabotage && state.sabotageCooldown <= 0 && this.rng() < ctx.dt / 60) {
        tryTriggerSabotage(state, bot.id, this.pick(['blackout', 'comms', 'meltdown'] as const));
      }
      return;
    }
    if (bot.inVentId) {
      this.ventTravel(ctx, bot, b);
      return;
    }
    if (b.escape && this.doEscape(ctx, bot, b)) return;

    // A body killed by an ally: sometimes report it to look helpful when crew is around.
    const body = this.nearestKnownBody(ctx, bot, b);
    if (body) {
      const mem = b.bodies.get(body.id);
      if (mem?.eclipseReportIntent && this.crewSees(ctx, bot)) {
        if (Math.hypot(body.x - bot.x, body.y - bot.y) <= REPORT_RANGE * 0.85 && tryReportOrEmergency(state, bot.id)) return;
        this.steerTo(ctx, bot, b, body.x, body.y, REPORT_RANGE * 0.55);
        return;
      }
    }

    this.maybeSabotage(ctx, bot, b);
    const huntReady = bot.killCooldown <= 3 && ctx.now >= FIRST_HUNT_AT_SEC && ctx.now >= b.huntNotBefore;
    if (huntReady && this.doHunt(ctx, bot, b)) return;
    if (state.activeSabotage && this.doSabotageTheatre(ctx, bot, b)) return;
    this.doFakeWork(ctx, bot, b);
  }

  /**
   * How many living non-Eclipse players (other than the bot and `exclude`) this Parasite BELIEVES could
   * see the point (x,y). Honest knowledge only: an observer counts when the bot can see them right now
   * (their real vision, line of sight and CCTV watching then apply) or saw them during the last few
   * seconds (judged from where they were last seen). A crewmate hiding unseen around a corner, or a
   * camera watcher in another wing, is a real risk the killer runs — exactly like a human player.
   */
  private witnessCount(
    ctx: TickCtx,
    bot: PlayerState,
    exclude: readonly string[],
    x: number,
    y: number,
    closed: ReadonlySet<string> = ctx.closed,
    visionMul = 1,
  ): number {
    const b = this.getBrain(bot);
    const myR = visionRadiusOf(ctx.state, bot) + T;
    let n = 0;
    for (const w of ctx.state.players) {
      if (!w.alive || w.inVentId || w.id === bot.id || isEclipseTeam(w.role) || exclude.includes(w.id)) continue;
      if (sightFrom(ctx, bot.x, bot.y, myR, w.x, w.y)) {
        if (canObserve(ctx, w, x, y, closed, T * 1.5, visionMul)) n++;
        continue;
      }
      const tr = b.trails.get(w.id);
      if (!tr || ctx.now - tr.lastAt > WITNESS_MEMORY_SEC) continue;
      const r = visionRadiusOf(ctx.state, w) * visionMul + T * 1.5;
      if (sightFrom(ctx, tr.lastX, tr.lastY, r, x, y, closed)) n++;
    }
    return n;
  }

  /** Does this Parasite think a crewmate is looking at it right now? */
  private crewSees(ctx: TickCtx, bot: PlayerState): boolean {
    return this.witnessCount(ctx, bot, [], bot.x, bot.y) > 0;
  }

  private maybeSabotage(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    const { state } = ctx;
    if (state.activeSabotage || state.sabotageCooldown > 0 || b.preyId) return;
    if (bot.killCooldown < 6) return;
    if (this.rng() >= ctx.dt / 38) return;
    const r = this.rng();
    const meltdownBias = state.taskProgress > 0.55 ? 0.5 : 0.3;
    const kind = r < meltdownBias ? 'meltdown' : r < meltdownBias + 0.38 ? 'blackout' : 'comms';
    tryTriggerSabotage(state, bot.id, kind);
  }

  /**
   * Crewmates this Parasite has actually seen in the last few seconds, at the position it saw them
   * (memory, not omniscience).
   */
  private knownCrew(ctx: TickCtx, bot: PlayerState, b: BotBrain, maxAge: number): { p: PlayerState; x: number; y: number }[] {
    const out: { p: PlayerState; x: number; y: number }[] = [];
    for (const [id, tr] of b.trails) {
      if (ctx.now - tr.lastAt > maxAge) continue;
      const p = ctx.state.players.find((q) => q.id === id);
      if (!p || !p.alive || p.id === bot.id || isEclipseTeam(p.role)) continue;
      out.push({ p, x: tr.lastX, y: tr.lastY });
    }
    return out;
  }

  private choosePrey(ctx: TickCtx, bot: PlayerState, b: BotBrain): PlayerState | null {
    const { state, now } = ctx;
    const blackout = state.activeSabotage?.kind === 'blackout';
    const known = this.knownCrew(ctx, bot, b, PREY_MEMORY_SEC);
    let best: PlayerState | null = null;
    let bestScore = Infinity;
    for (const k of known) {
      const cand = k.p;
      if (cand.inVentId || (b.preyBlacklist.get(cand.id) ?? -1) > now) continue;
      const d = Math.hypot(k.x - bot.x, k.y - bot.y);
      if (d > T * 18) continue;
      // Crowd = other crewmates I know are near the mark (by where I saw them).
      let crowd = 0;
      for (const o of known) if (o !== k && Math.hypot(o.x - k.x, o.y - k.y) < T * 7) crowd++;
      if (crowd >= 2 && !blackout) continue;
      let score = d + crowd * 260;
      if (cand.id === b.preyId) score -= 120; // stick with the current mark
      if (score < bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    return best;
  }

  private doHunt(ctx: TickCtx, bot: PlayerState, b: BotBrain): boolean {
    const { state, now } = ctx;
    let prey = b.preyId ? (state.players.find((p) => p.id === b.preyId) ?? null) : null;
    if (!prey || !prey.alive || prey.inVentId || now >= b.preyReevalAt) {
      const prevId = b.preyId;
      prey = this.choosePrey(ctx, bot, b);
      b.preyId = prey?.id ?? null;
      b.preyReevalAt = now + 1.2;
      if (b.preyId !== prevId) {
        b.preyWaited = 0;
        b.frameIntent = this.rng() < 0.5 * b.boldness + 0.15;
        b.blackoutIntent = this.rng() < 0.55;
      }
    }
    if (!prey) return false;

    // Where is the mark? Its real position only while I can see it, otherwise where I last saw it.
    const visible = prey.cloakTimer <= 0 && sightFrom(ctx, bot.x, bot.y, visionRadiusOf(state, bot), prey.x, prey.y);
    const tr = b.trails.get(prey.id);
    let tx: number;
    let ty: number;
    if (visible) {
      tx = prey.x;
      ty = prey.y;
    } else if (tr && now - tr.lastAt <= PREY_MEMORY_SEC) {
      tx = tr.lastX;
      ty = tr.lastY;
    } else {
      b.preyId = null;
      return false;
    }
    const d = Math.hypot(tx - bot.x, ty - bot.y);
    if (!visible && d < T * 1.5) {
      // Reached the last-known spot and the mark is gone: lose the trail for a while.
      b.preyBlacklist.set(prey.id, now + 5);
      b.preyId = null;
      return false;
    }

    this.useEclipseAbility(ctx, bot, prey, d);

    if (bot.killCooldown > 0) {
      // Shadow the mark at a casual distance until the kill is ready.
      if (d > T * 4) this.steerTo(ctx, bot, b, tx, ty, T * 3, true);
      return true;
    }

    if (visible && d <= KILL_RANGE * 0.85 && hasLineOfSight(ctx.nav, ctx.map, bot.x, bot.y, prey.x, prey.y, ctx.closed)) {
      const mx = (bot.x + prey.x) / 2;
      const my = (bot.y + prey.y) / 2;
      const witnesses = this.witnessCount(ctx, bot, [prey.id], mx, my);
      const disguised = bot.role === 'mimic' && bot.mimicTimer > 1.2 && apparentIdentity(state, bot).id !== prey.id;
      if (witnesses === 0 || (disguised && b.frameIntent && witnesses <= 1)) {
        if (tryKill(state, bot.id, prey.id)) {
          if (!prey.alive) this.onBotKill(ctx, b, prey);
          b.preyId = null;
          return true;
        }
      } else if (this.tryDoorTrap(ctx, bot, b, prey, false)) {
        return true;
      } else if (this.tryBlackoutForKill(ctx, bot, b, prey)) {
        return true;
      }
      // Too many eyes: loiter like a normal crewmate and give up after a while.
      b.preyWaited += ctx.dt;
      if (b.preyWaited > 7) {
        b.preyBlacklist.set(prey.id, now + 12);
        b.preyId = null;
        b.preyWaited = 0;
      }
      this.setInput(ctx, bot, 0, 0, true);
      return true;
    }

    if (visible && d < T * 7) this.tryDoorTrap(ctx, bot, b, prey, true);
    this.steerTo(ctx, bot, b, tx, ty, visible ? KILL_RANGE * 0.55 : T * 0.9, visible);
    return true;
  }

  /**
   * Role abilities are visible tells (cloak, transformation), so a Parasite only fires them when it
   * believes NOBODY — the prey included — is looking. The Mutaforma's genome sampling is silent; only
   * its transformation is hidden from eyes.
   */
  private useEclipseAbility(ctx: TickCtx, bot: PlayerState, prey: PlayerState, d: number): void {
    if (bot.abilityCooldown > 0) return;
    const { state } = ctx;
    const unseen = (): boolean => this.witnessCount(ctx, bot, [], bot.x, bot.y) === 0;
    if (bot.role === 'wraith') {
      if (bot.killCooldown <= 1 && d < T * 9 && d > T * 2.5 && unseen()) tryRoleAbility(state, bot.id);
    } else if (bot.role === 'slaughter') {
      if (bot.killCooldown <= 1 && d > T * 4 && d < T * 13 && unseen()) tryRoleAbility(state, bot.id);
    } else if (bot.role === 'mimic') {
      const copied = mimicCopiedPlayer(state, bot);
      const sampleUsable = Boolean(copied && copied.alive && copied.id !== prey.id && !isEclipseTeam(copied.role));
      if (!sampleUsable) {
        // (Re-)sample the nearest bystander I can see: never the prey (useless frame), never an ally.
        let target: PlayerState | null = null;
        let best = 60;
        for (const q of state.players) {
          if (!q.alive || q.id === bot.id || q.id === prey.id || q.inVentId || isEclipseTeam(q.role)) continue;
          const dd = Math.hypot(q.x - bot.x, q.y - bot.y);
          if (dd < best && canObserve(ctx, bot, q.x, q.y)) {
            best = dd;
            target = q;
          }
        }
        if (target) tryRoleAbility(state, bot.id, { mimicSampleId: target.id });
      } else if (bot.mimicTimer <= 0 && bot.killCooldown <= 2 && d < T * 10 && unseen()) {
        tryRoleAbility(state, bot.id, { mimicMorphOnly: true });
      }
    }
  }

  /**
   * Door trap: when the victim and I are in the same room, close that room's blast doors so the victim can't
   * run and corridor eyes lose line of sight. `proactive` traps only when someone outside is approaching.
   */
  private tryDoorTrap(ctx: TickCtx, bot: PlayerState, b: BotBrain, prey: PlayerState, proactive: boolean): boolean {
    const { state, map, nav } = ctx;
    if (bot.killCooldown > 0.5) return false;
    const ri = roomIdxAt(nav, prey.x, prey.y);
    if (ri < 0 || ri !== roomIdxAt(nav, bot.x, bot.y)) return false;
    const room = map.rooms[ri]!;
    const doors = map.doors.filter((d) => d.roomId === room.id);
    if (doors.length === 0 || (state.doorCooldowns[room.id] ?? 0) > 0) return false;
    if (doors.some((d) => state.closedDoors[d.id] !== undefined)) return false;
    const nearDoor = (p: PlayerState, pad: number): boolean =>
      doors.some(
        (d) =>
          p.x > (d.col - pad) * T && p.x < (d.col + d.w + pad) * T && p.y > (d.row - pad) * T && p.y < (d.row + d.h + pad) * T,
      );
    if (nearDoor(prey, 1.5) || nearDoor(bot, 1.2)) return false;

    const hypo = new Set(ctx.closed);
    for (const d of doors) hypo.add(d.id);
    const mx = (bot.x + prey.x) / 2;
    const my = (bot.y + prey.y) / 2;
    if (this.witnessCount(ctx, bot, [prey.id], mx, my, hypo) > 0) return false;
    if (proactive) {
      // Only react to people I have actually seen heading this way (last-known positions).
      const someoneComing = this.knownCrew(ctx, bot, b, WITNESS_MEMORY_SEC).some(
        (k) => k.p.id !== prey.id && roomIdxAt(nav, k.x, k.y) !== ri && Math.hypot(k.x - bot.x, k.y - bot.y) < T * 13,
      );
      if (!someoneComing) return false;
    }
    if (!tryCloseRoomDoors(state, bot.id, room.id)) return false;
    for (const d of doors) ctx.closed.add(d.id);
    ctx.doorKey = doorKeyOf(ctx.closed);
    b.preyWaited = 0;
    return true;
  }

  private tryBlackoutForKill(ctx: TickCtx, bot: PlayerState, b: BotBrain, prey: PlayerState): boolean {
    const { state } = ctx;
    if (!b.blackoutIntent || state.activeSabotage || state.sabotageCooldown > 0) return false;
    const mx = (bot.x + prey.x) / 2;
    const my = (bot.y + prey.y) / 2;
    if (this.witnessCount(ctx, bot, [prey.id], mx, my, ctx.closed, BLACKOUT_VISION_MUL) > 0) return false;
    b.blackoutIntent = false;
    return tryTriggerSabotage(state, bot.id, 'blackout');
  }

  private onBotKill(ctx: TickCtx, b: BotBrain, prey: PlayerState): void {
    b.escape = {
      x: prey.x,
      y: prey.y,
      at: ctx.now,
      victimId: prey.id,
      selfReport: this.rng() < 0.12 + 0.25 * b.boldness,
      ventId: null,
      ventChecked: false,
      ventWait: 0,
      flee: null,
    };
    b.fakeTaskId = null;
    b.huntNotBefore = ctx.now + this.rand(POST_KILL_LIE_LOW_SEC[0], POST_KILL_LIE_LOW_SEC[1]) * (1.4 - b.boldness);
    clearAgent(b.agent);
  }

  private doEscape(ctx: TickCtx, bot: PlayerState, b: BotBrain): boolean {
    const { state, map, now } = ctx;
    const e = b.escape!;
    if (now - e.at > 16) {
      b.escape = null;
      return false;
    }

    // Caught near the body by a crewmate? Bold Parasites report it themselves.
    const body = state.bodies.find((bd) => bd.victimId === e.victimId);
    if (body && e.selfReport && now - e.at > 1.2 && Math.hypot(body.x - bot.x, body.y - bot.y) < T * 6 && this.crewSees(ctx, bot)) {
      if (Math.hypot(body.x - bot.x, body.y - bot.y) <= REPORT_RANGE * 0.8 && tryReportOrEmergency(state, bot.id)) {
        b.escape = null;
        return true;
      }
      this.steerTo(ctx, bot, b, body.x, body.y, REPORT_RANGE * 0.5);
      return true;
    }

    if (!e.ventChecked) {
      e.ventChecked = true;
      let best: string | null = null;
      let bestD = T * 11;
      for (const v of map.vents) {
        const p = tileCenter(v.col, v.row);
        const d = Math.hypot(p.x - bot.x, p.y - bot.y);
        if (d < bestD) {
          bestD = d;
          best = v.id;
        }
      }
      e.ventId = best;
    }

    if (e.ventId) {
      const v = map.vents.find((vv) => vv.id === e.ventId)!;
      const p = tileCenter(v.col, v.row);
      if (Math.hypot(p.x - bot.x, p.y - bot.y) <= VENT_RANGE * 0.8) {
        if (!this.crewSees(ctx, bot)) {
          if (tryVentAction(state, bot.id, false)) {
            b.ventPlan = { route: this.planVentRoute(map, v.id, e.x, e.y), hopTimer: this.rand(0.4, 0.7), waitExit: 0 };
            return true;
          }
        }
        e.ventWait += ctx.dt;
        if (e.ventWait > 2.5) e.ventId = null;
        this.setInput(ctx, bot, 0, 0);
        return true;
      }
      const res = this.steerTo(ctx, bot, b, p.x, p.y, VENT_RANGE * 0.5);
      if (res === 'blocked' && b.agent.failed) e.ventId = null;
      return true;
    }

    // No vent: walk calmly to a far-away fake task.
    if (!e.flee) {
      let best: WorldPoint | null = null;
      let bestD = -1;
      for (const st of this.fakeStations(ctx, bot)) {
        const p = tileCenter(st.col, st.row);
        const fromBody = Math.hypot(p.x - e.x, p.y - e.y);
        const fromMe = Math.hypot(p.x - bot.x, p.y - bot.y);
        if (fromMe > T * 40) continue;
        if (fromBody > bestD) {
          bestD = fromBody;
          best = p;
        }
      }
      e.flee = best ?? this.randomRoomPoint(ctx);
    }
    const res = this.steerTo(ctx, bot, b, e.flee.x, e.flee.y, INTERACT_RANGE * 0.45);
    if (res === 'arrived' || (res === 'blocked' && b.agent.failed)) {
      b.escape = null;
      b.pauseTimer = this.rand(2.5, 4.5);
      b.pauseScan = true;
    }
    return true;
  }

  /** BFS on the vent graph: route to the vent farthest from the crime scene. */
  private planVentRoute(map: MapDef, fromId: string, bodyX: number, bodyY: number): string[] {
    const prev = new Map<string, string | null>([[fromId, null]]);
    const queue = [fromId];
    let bestId = fromId;
    let bestD = -1;
    while (queue.length > 0) {
      const id = queue.shift()!;
      const v = map.vents.find((vv) => vv.id === id);
      if (!v) continue;
      if (id !== fromId) {
        const p = tileCenter(v.col, v.row);
        const d = Math.hypot(p.x - bodyX, p.y - bodyY);
        if (d > bestD) {
          bestD = d;
          bestId = id;
        }
      }
      for (const nxt of v.links) {
        if (prev.has(nxt)) continue;
        prev.set(nxt, id);
        queue.push(nxt);
      }
    }
    const route: string[] = [];
    let cur: string | null = bestId;
    while (cur && cur !== fromId) {
      route.push(cur);
      cur = prev.get(cur) ?? null;
    }
    return route.reverse();
  }

  private ventTravel(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    const { state } = ctx;
    if (!b.ventPlan) b.ventPlan = { route: [], hopTimer: 0.5, waitExit: 0 };
    const plan = b.ventPlan;
    plan.hopTimer -= ctx.dt;
    this.setInput(ctx, bot, 0, 0);
    if (plan.hopTimer > 0) return;
    if (plan.route.length > 0) {
      tryVentAction(state, bot.id, true, plan.route.shift()!);
      plan.hopTimer = this.rand(0.5, 0.85);
      return;
    }
    // At destination: only emerge when nobody is looking (give up waiting after a few seconds).
    if (!this.crewSees(ctx, bot) || plan.waitExit > 6) {
      tryVentAction(state, bot.id, false);
      b.ventPlan = null;
      b.escape = null;
      b.pauseTimer = this.rand(0.3, 1);
      clearAgent(b.agent);
    } else {
      plan.waitExit += ctx.dt;
    }
  }

  private fakeStations(ctx: TickCtx, bot: PlayerState): TaskStationDef[] {
    const { map } = ctx;
    const nonVisual = (t: TaskStationDef): boolean => !TASK_TEMPLATES[t.kind].visual;
    const own = bot.assignedTaskIds
      .map((id) => map.tasks.find((t) => t.id === id))
      .filter((t): t is TaskStationDef => Boolean(t) && nonVisual(t!));
    return own.length > 0 ? own : map.tasks.filter(nonVisual);
  }

  /** Plausible task faking: walk to own (non-visual) stations, "work" for a realistic time, move on. */
  private doFakeWork(ctx: TickCtx, bot: PlayerState, b: BotBrain): void {
    const { map } = ctx;
    if (b.pauseTimer > 0) {
      b.pauseTimer -= ctx.dt;
      this.setInput(ctx, bot, 0, 0, b.pauseScan, b.pauseWatch);
      if (b.pauseTimer <= 0) {
        b.pauseScan = false;
        b.pauseWatch = false;
      }
      return;
    }
    if (b.wander) {
      this.wander(ctx, bot, b);
      return;
    }

    if (!b.fakeTaskId) {
      if (this.rng() < 0.22) {
        b.wander = this.chooseWander(ctx, bot, b);
        return;
      }
      const list = this.fakeStations(ctx, bot);
      let pool = list.filter((t) => !b.fakeVisited.has(t.id));
      if (pool.length === 0) {
        b.fakeVisited.clear();
        pool = list;
      }
      let best: TaskStationDef | null = null;
      let bestScore = Infinity;
      for (const st of pool) {
        const p = tileCenter(st.col, st.row);
        const score = Math.hypot(p.x - bot.x, p.y - bot.y) * this.rand(0.7, 1.3);
        if (score < bestScore) {
          bestScore = score;
          best = st;
        }
      }
      if (!best) return;
      b.fakeTaskId = best.id;
    }
    const st = map.tasks.find((t) => t.id === b.fakeTaskId);
    if (!st) {
      b.fakeTaskId = null;
      return;
    }
    const pos = tileCenter(st.col, st.row);
    const res = this.steerTo(ctx, bot, b, pos.x, pos.y, INTERACT_RANGE * 0.4);
    if (res === 'arrived') {
      b.pauseTimer = TASK_WORK_SEC[st.kind] * this.rand(0.95, 1.45);
      b.pauseScan = true;
      b.fakeVisited.add(st.id);
      b.lastFake = { place: describePlace(ctx.nav, map, pos.x, pos.y), title: TASK_TEMPLATES[st.kind].title };
      b.fakeTaskId = null;
    } else if (res === 'blocked' && b.agent.failed) {
      b.fakeVisited.add(st.id);
      b.fakeTaskId = null;
    }
  }

  /** During a sabotage some Parasites walk toward the repair station to look helpful (without fixing it). */
  private doSabotageTheatre(ctx: TickCtx, bot: PlayerState, b: BotBrain): boolean {
    const sab = ctx.state.activeSabotage!;
    if (b.sabHelpIntent === null) b.sabHelpIntent = this.rng() < 0.45;
    if (!b.sabHelpIntent) return false;
    const st = ctx.map.sabotages.find((s) => s.kind === sab.kind);
    if (!st) return false;
    const pos = tileCenter(st.col, st.row);
    const res = this.steerTo(ctx, bot, b, pos.x, pos.y, T * 3.2);
    if (res === 'arrived') this.setInput(ctx, bot, 0, 0);
    return true;
  }

  // ════════════════════════════════════════════════════════════════════════════════════════════
  // 5. MEETINGS — agenda, reactions, chat parsing, voting, learning
  // ════════════════════════════════════════════════════════════════════════════════════════════

  private beginMeeting(ctx: TickCtx): void {
    const { state, now } = ctx;
    const mt = state.meeting!;
    const body =
      mt.reason === 'body' && mt.reportedVictimName
        ? ([...this.lastBodies].reverse().find((bd) => bd.victimName === mt.reportedVictimName) ?? null)
        : null;
    this.meeting = {
      ref: mt,
      serial: ++this.meetingSerial,
      startedAt: now,
      reason: mt.reason,
      callerId: mt.callerId,
      body,
      bodyPlace: body ? describePlace(ctx.nav, ctx.map, body.x, body.y) : '',
      claims: [],
      botLines: 0,
      nextLineAt: now + 0.8,
      voteStartAt: null,
      resultDone: false,
      autopsy: null,
    };
    this.chatCursor = state.chat.length > 0 ? this.chatSeq(state.chat[state.chat.length - 1]!.id) : this.chatCursor;

    const discuss = Math.max(6, state.settings.discussSec);
    for (const bot of state.players) {
      if (!bot.isBot) continue;
      const b = this.getBrain(bot);
      clearAgent(b.agent);
      b.agenda = [];
      b.spoken = 0;
      b.maxLines = bot.role === 'medic' ? 4 : 2;
      b.nextSpeakAt = Infinity;
      b.voteAt = Infinity;
      b.reactedKeys.clear();
      if (!bot.alive) continue;

      b.agenda = this.buildAgenda(ctx, bot, b);
      if (b.agenda.length === 0) continue;
      const first = b.agenda[0]!;
      const isCaller = bot.id === mt.callerId;
      const strong = first.claims.some((c) => CLAIM_WEIGHT[c.kind] >= 26) || first.autopsy !== undefined;
      const delay = isCaller
        ? this.rand(1.0, 2.2)
        : first.autopsy
          ? this.rand(2.4, 4.2)
          : strong
            ? this.rand(2.2, 6)
            : this.rand(4.5, Math.max(6, discuss * 0.85));
      b.nextSpeakAt = now + delay;
    }
  }

  private endMeeting(ctx: TickCtx): void {
    this.meeting = null;
    let eclipseIdx = 0;
    for (const bot of ctx.state.players) {
      if (!bot.isBot) continue;
      const b = this.getBrain(bot);
      clearAgent(b.agent);
      b.agenda = [];
      b.wander = null;
      b.taskId = null;
      b.fakeTaskId = null;
      b.preyId = null;
      b.escape = null;
      b.ventPlan = null;
      b.sabHelpIntent = null;
      b.workTimer = 0;
      b.pauseTimer = this.rand(0.3, 1.6);
      b.pauseScan = false;
      b.pauseWatch = false;
      for (const w of b.witnessed) w.discussed = true;
      // Bodies are cleared by the meeting: forget them.
      b.bodies.clear();
      if (isEclipseTeam(bot.role) && bot.alive) {
        b.huntNotBefore = ctx.now + this.rand(POST_MEETING_DELAY_SEC[0], POST_MEETING_DELAY_SEC[1]) * (1.4 - b.boldness);
        for (let i = 0; i < eclipseIdx; i++) b.huntNotBefore += this.rand(POST_MEETING_ALLY_STAGGER_SEC[0], POST_MEETING_ALLY_STAGGER_SEC[1]);
        eclipseIdx++;
      }
    }
  }

  private stepMeetingBots(ctx: TickCtx): void {
    const { state, now } = ctx;
    const mt = state.meeting;
    const m = this.meeting;
    if (!mt || !m) return;

    this.ingestHumanChat(ctx);

    const talkWindow = mt.phase === 'discuss' || (mt.phase === 'vote' && m.voteStartAt !== null && now - m.voteStartAt < 12);
    if (talkWindow && now >= m.nextLineAt && m.botLines < MAX_BOT_LINES_PER_MEETING) {
      // One line at a time keeps the chat readable; earliest scheduled speaker goes first.
      let speaker: PlayerState | null = null;
      let speakerB: BotBrain | null = null;
      for (const bot of state.players) {
        if (!bot.isBot || !bot.alive) continue;
        const b = this.getBrain(bot);
        if (b.agenda.length === 0 || b.spoken >= b.maxLines || now < b.nextSpeakAt) continue;
        if (!speakerB || b.nextSpeakAt < speakerB.nextSpeakAt) {
          speaker = bot;
          speakerB = b;
        }
      }
      if (speaker && speakerB) {
        const stmt = speakerB.agenda.shift()!;
        if (appendChat(state, speaker.id, stmt.text)) {
          m.botLines++;
          speakerB.spoken++;
          m.nextLineAt = now + this.rand(0.7, 1.5);
          if (stmt.autopsy) m.autopsy = stmt.autopsy;
          for (const c of stmt.claims) this.registerClaim(ctx, speaker.id, c.kind, c.targetId, false, 1);
        }
        speakerB.nextSpeakAt =
          speakerB.agenda.length > 0 && speakerB.spoken < speakerB.maxLines
            ? now + (speakerB.agenda[0]!.autopsy ? this.rand(1.2, 2) : this.rand(3, 6.5))
            : Infinity;
      }
    }

    if (mt.phase === 'vote') {
      if (m.voteStartAt === null) {
        m.voteStartAt = now;
        const latest = now + Math.max(2, state.settings.voteSec * 0.7);
        for (const bot of state.players) {
          if (!bot.isBot || !bot.alive) continue;
          const b = this.getBrain(bot);
          const confident = b.witnessed.some((w) => (w.kind === 'kill' || w.kind === 'attack') && !w.discussed);
          b.voteAt = Math.min(latest, now + (confident ? this.rand(1.2, 3.5) : this.rand(3, 11)));
        }
      }
      for (const bot of state.players) {
        if (!bot.isBot || !bot.alive || mt.votes[bot.id] !== undefined) continue;
        const b = this.getBrain(bot);
        if (now < b.voteAt) continue;
        castVote(state, bot.id, this.chooseVote(ctx, bot, b));
        if (state.meeting?.phase !== 'vote') break;
      }
    }

    if (state.meeting?.phase === 'result' && !m.resultDone) {
      m.resultDone = true;
      this.learnFromEjection(ctx);
    }
  }

  // ── Agenda building ───────────────────────────────────────────────────────────────────────────

  private aliveName(state: MatchState, id: string): string | null {
    const p = state.players.find((q) => q.id === id);
    return p && p.alive ? p.name : null;
  }

  private buildAgenda(ctx: TickCtx, bot: PlayerState, b: BotBrain): Statement[] {
    if (isEclipseTeam(bot.role)) return this.buildEclipseAgenda(ctx, bot, b);
    if (ROLES[bot.role].team === 'neutral') return this.buildNeutralAgenda(ctx, bot, b);
    return this.buildCrewAgenda(ctx, bot, b);
  }

  private evidenceStatement(state: MatchState, w: WitnessRecord): Statement | null {
    const name = this.aliveName(state, w.actorId);
    if (!name) return null;
    const v = w.victimName ?? '';
    switch (w.kind) {
      case 'impersonated': {
        // The look-alike wore the witness's own face: no name to give, only the warning.
        const act =
          w.act === 'kill'
            ? `uccidere ${v}`
            : w.act === 'attack'
              ? `attaccare ${v}`
              : w.ventDir === 'out'
                ? 'uscire da un condotto'
                : 'infilarsi in un condotto';
        return {
          text: this.pick([
            `Ho visto qualcuno identico a me ${act} ${w.place}. Non ero io: c'è un Mutaforma!`,
            `Attenti: ${w.place} qualcuno col MIO aspetto è andato a ${act}. È un Mutaforma.`,
          ]),
          claims: [],
        };
      }
      case 'kill':
        return {
          text: this.pick([
            `Ho visto ${name} uccidere ${v} ${w.place}!`,
            `L'ho visto con i miei occhi: ${name} ha assimilato ${v} ${w.place}.`,
            `È stato ${name}. Era sopra ${v} ${w.place}, l'ho visto io.`,
          ]),
          claims: [{ kind: 'witness_kill', targetId: w.actorId }],
        };
      case 'attack':
        return {
          text: `${name} ha attaccato ${v} ${w.place}: lo scudo quantico l'ha salvato!`,
          claims: [{ kind: 'witness_attack', targetId: w.actorId }],
        };
      case 'vanish':
        return {
          text: `Ho visto ${name} svanire nel nulla ${w.place}. Gli umani non diventano invisibili.`,
          claims: [{ kind: 'witness_ability', targetId: w.actorId }],
        };
      case 'morph':
        return {
          text: `Ho visto ${name} mutare forma ${w.place}! È un Ospite dell’Eclissi.`,
          claims: [{ kind: 'witness_ability', targetId: w.actorId }],
        };
      case 'vent':
        return {
          text:
            w.ventDir === 'in'
              ? `Ho visto ${name} infilarsi in un condotto ${w.place}.`
              : `Ho visto ${name} uscire da un condotto ${w.place}.`,
          claims: [{ kind: 'witness_vent', targetId: w.actorId }],
        };
      case 'medscan':
        return {
          text: this.pick([
            `${name} ha fatto la MedScan davanti a me ${w.place}: è pulito.`,
            `Garantisco per ${name}: l'ho visto completare la MedScan.`,
          ]),
          claims: [{ kind: 'clear', targetId: w.actorId }],
        };
    }
  }

  /** Window in which this bot believes the reported victim died (own eyes > autopsy > discovery). */
  private deathWindow(b: BotBrain, m: MeetingCtx): [number, number] | null {
    if (!m.body) return null;
    const seen = b.witnessed.find(
      (w) => (w.kind === 'kill' || (w.kind === 'impersonated' && w.act === 'kill')) && w.victimId === m.body!.victimId,
    );
    if (seen) return [seen.at - 4, seen.at + 3];
    if (m.autopsy && m.autopsy.victimId === m.body.victimId) return [m.autopsy.deathAt - 6, m.autopsy.deathAt + 3];
    const disc = [...b.bodies.values()].find((bm) => bm.victimId === m.body!.victimId);
    const end = disc ? disc.seenAt : m.startedAt;
    return [end - 30, end];
  }

  /**
   * Players this bot actually saw near the reported body inside the death window: close to the spot,
   * in the same room as the body, or right next to the victim shortly before the death. Closest first.
   */
  private sightingsNearBody(state: MatchState, bot: PlayerState, b: BotBrain, m: MeetingCtx, exclude: readonly string[]): string[] {
    return this.bodySightings(state, bot, b, m, exclude).map((f) => f.id);
  }

  /** Same as sightingsNearBody, with `close` = next to the body / the victim (not just the same room). */
  private bodySightings(
    state: MatchState,
    bot: PlayerState,
    b: BotBrain,
    m: MeetingCtx,
    exclude: readonly string[],
  ): { id: string; d: number; close: boolean }[] {
    const win = this.deathWindow(b, m);
    if (!m.body || !win) return [];
    const body = m.body;
    const nav = getMapNav(state.mapId);
    const bodyRoom = roomIdxAt(nav, body.x, body.y);
    const victimPts = (b.trails.get(body.victimId)?.points ?? []).filter((pt) => pt.at >= win[0] - 4 && pt.at <= win[1]);
    const found: { id: string; d: number; close: boolean }[] = [];
    for (const [id, tr] of b.trails) {
      if (id === bot.id || id === body.victimId || exclude.includes(id)) continue;
      if (!this.aliveName(state, id)) continue;
      let best = Infinity;
      for (const pt of tr.points) {
        if (pt.at < win[0] || pt.at > win[1]) continue;
        const d = Math.hypot(pt.x - body.x, pt.y - body.y);
        if (d <= T * 7) best = Math.min(best, d);
        else if (bodyRoom >= 0 && roomIdxAt(nav, pt.x, pt.y) === bodyRoom) best = Math.min(best, T * 8);
        else if (victimPts.some((v) => Math.abs(v.at - pt.at) <= 3 && Math.hypot(v.x - pt.x, v.y - pt.y) <= T * 5)) {
          best = Math.min(best, T * 9);
        }
      }
      if (best < Infinity) found.push({ id, d: best, close: best !== T * 8 });
    }
    return found.sort((a, c) => a.d - c.d);
  }

  private buildCrewAgenda(ctx: TickCtx, bot: PlayerState, b: BotBrain): Statement[] {
    const { state } = ctx;
    const m = this.meeting!;
    const out: Statement[] = [];
    const used = new Set<WitnessRecord>();
    const victim = m.body;

    // Caller opens the meeting.
    if (m.callerId === bot.id) {
      if (m.reason === 'body' && victim) {
        const kw = b.witnessed.find((w) => w.kind === 'kill' && w.victimId === victim.victimId && this.aliveName(state, w.actorId));
        const imp = kw
          ? undefined
          : b.witnessed.find((w) => w.kind === 'impersonated' && w.act === 'kill' && w.victimId === victim.victimId);
        if (kw) {
          used.add(kw);
          out.push({
            text: `Corpo di ${victim.victimName} ${m.bodyPlace}! È stato ${kw.actorName}: l'ho visto io.`,
            claims: [{ kind: 'witness_kill', targetId: kw.actorId }],
          });
        } else if (imp) {
          used.add(imp);
          out.push({
            text: `Corpo di ${victim.victimName} ${m.bodyPlace}! L'assassino aveva il MIO aspetto: c'è un Mutaforma tra noi.`,
            claims: [],
          });
        } else {
          out.push({
            text: this.pick([
              `Ho trovato ${victim.victimName} ${m.bodyPlace}.`,
              `${victim.victimName} è a terra ${m.bodyPlace}. Chi era da quelle parti?`,
              `Corpo di ${victim.victimName} ${m.bodyPlace}. L'ho appena trovato.`,
            ]),
            claims: [],
          });
        }
      } else if (m.reason === 'emergency') {
        const ev = b.witnessed.find(
          (w) =>
            !w.discussed &&
            w.kind !== 'medscan' &&
            w.kind !== 'kill' &&
            !(w.kind === 'vent' && this.engineerClaims.has(w.actorId)) &&
            this.aliveName(state, w.actorId),
        );
        const st = ev ? this.evidenceStatement(state, ev) : null;
        if (ev && st) {
          used.add(ev);
          out.push({ text: `Riunione d'emergenza! ${st.text}`, claims: st.claims });
        } else {
          out.push({ text: `Riunione d'emergenza: facciamo il punto. Chi ha visto cosa?`, claims: [] });
        }
      }
    }

    // Medico Biometrico: autopsy of the reported body.
    if (bot.role === 'medic' && victim) out.push(...this.autopsyStatements(ctx, bot, b, victim));

    // Witnessed evidence, strongest first.
    const order: Record<WitnessKind, number> = { kill: 0, attack: 1, morph: 2, vanish: 2, impersonated: 2, vent: 3, medscan: 9 };
    const evidence = b.witnessed
      .filter(
        (w) =>
          w.kind !== 'medscan' &&
          !used.has(w) &&
          ctx.now - w.at < 400 &&
          this.aliveName(state, w.actorId) &&
          // A vent sighting is old news once discussed, and moot once the actor claimed Ingegnere.
          !(w.kind === 'vent' && (w.discussed || this.engineerClaims.has(w.actorId))) &&
          // "Someone with my face" is worth saying once.
          !(w.kind === 'impersonated' && w.discussed),
      )
      .sort((a, c) => order[a.kind] - order[c.kind] || c.at - a.at);
    const seenActors = new Set<string>();
    for (const w of evidence) {
      if (seenActors.has(w.actorId) || out.length >= 3) continue;
      const st = this.evidenceStatement(state, w);
      if (!st) continue;
      seenActors.add(w.actorId);
      out.push(st);
    }

    // Proximity to the body.
    if (victim && out.length < 3) {
      const near = this.sightingsNearBody(state, bot, b, m, [m.callerId, ...seenActors]);
      const x = near[0];
      if (x) {
        const name = this.aliveName(state, x)!;
        const tr = b.trails.get(x)!;
        const last = tr.points[tr.points.length - 1]!;
        out.push({
          text: this.pick([
            `Poco prima ho visto ${name} ${describePlace(ctx.nav, ctx.map, last.x, last.y)}, vicino al corpo.`,
            `${name} era dalle parti di ${victim.victimName} proprio in quel momento. Sospetto.`,
          ]),
          claims: [{ kind: 'near_body', targetId: x }],
        });
      }
    }

    // MedScan proofs I witnessed (most recent first).
    if (out.length < 3) {
      const ms = b.witnessed
        .filter((w) => w.kind === 'medscan' && this.aliveName(state, w.actorId) && w.claimedSerial < 0)
        .sort((a, c) => c.at - a.at)[0];
      if (ms && (out.length === 0 || this.rng() < 0.7)) {
        ms.claimedSerial = m.serial;
        const st = this.evidenceStatement(state, ms);
        if (st) out.push(st);
      }
    }

    // Alibi / small talk.
    if (out.length === 0 || (out.length < 2 && this.rng() < 0.45 * b.chatty)) {
      out.push(this.crewAlibi(ctx, bot, b));
    }
    for (const w of evidence) w.claimedSerial = m.serial;
    return out.slice(0, 3);
  }

  private crewAlibi(ctx: TickCtx, bot: PlayerState, b: BotBrain): Statement {
    const { state } = ctx;
    const recent = [...b.trails.entries()]
      .filter(([id, tr]) => ctx.now - tr.lastAt < 25 && this.aliveName(state, id) && id !== bot.id)
      .sort((a, c) => c[1].lastAt - a[1].lastAt)[0];
    if (recent && this.rng() < 0.6) {
      const [id, tr] = recent;
      const name = this.aliveName(state, id)!;
      return {
        text: this.pick([
          `Ero ${b.lastPlace}. Poco fa ho incrociato ${name} ${describePlace(ctx.nav, ctx.map, tr.lastX, tr.lastY)}.`,
          `Io ero ${b.lastPlace} con ${name} nei paraggi. Niente di strano.`,
        ]),
        claims: [],
      };
    }
    if (b.lastTaskTitle && this.rng() < 0.5) {
      return { text: `Stavo facendo "${b.lastTaskTitle}" ${b.lastPlace}. Non ho visto nulla.`, claims: [] };
    }
    return {
      text: this.pick([
        `Non ho visto niente, ero ${b.lastPlace}. Senza prove salto.`,
        `Niente di strano dalla mia parte, ero ${b.lastPlace}.`,
        `Io ero ${b.lastPlace} a lavorare. Qualcuno ha visto qualcosa di concreto?`,
      ]),
      claims: [],
    };
  }

  private autopsyStatements(ctx: TickCtx, bot: PlayerState, b: BotBrain, victim: BodyState): Statement[] {
    const m = this.meeting!;
    const ago = Math.max(1, Math.round(m.startedAt - victim.diedAtSec));
    const mem = [...b.bodies.values()].find((bm) => bm.victimId === victim.victimId);
    const inspected = Boolean(mem?.inspected) || (bot.id === m.callerId && Math.hypot(victim.x - bot.x, victim.y - bot.y) < REPORT_RANGE * 1.4);
    const ledger = this.killLedger.get(victim.victimId);
    const family = inspected && ledger ? suitFamilyOf(ledger.killerSuit) : null;
    const info: AutopsyInfo = {
      victimId: victim.victimId,
      victimName: victim.victimName,
      deathAt: victim.diedAtSec,
      ago,
      family,
      x: victim.x,
      y: victim.y,
    };
    void ctx;
    if (!inspected) {
      return [
        {
          text: `[AUTOPSIA] Telemetria di ${victim.victimName}: decesso ${ago}s prima della segnalazione. Non ho esaminato il corpo da vicino.`,
          claims: [],
          autopsy: info,
        },
      ];
    }
    // Time of death and clue travel in ONE chat line (chat lines are capped at 140 chars and the
    // discussion can be as short as 6s, so a second line could be crowded out). Try the richest
    // phrasing first and fall back to shorter ones that still carry both facts.
    const candidates = family
      ? [
          `[AUTOPSIA] ${victim.victimName}: morto da ${ago}s, ${m.bodyPlace}. Residui di tuta di tonalità ${family} sul corpo.`,
          `[AUTOPSIA] ${victim.victimName}: morto da ${ago}s. Residui di tuta di tonalità ${family} sul corpo.`,
          `[AUTOPSIA] Morto da ${ago}s. Tuta del killer: tonalità ${family}.`,
        ]
      : [
          `[AUTOPSIA] ${victim.victimName}: morto da ${ago}s al momento della segnalazione, ${m.bodyPlace}.`,
          `[AUTOPSIA] ${victim.victimName}: morto da ${ago}s al momento della segnalazione.`,
          `[AUTOPSIA] Morto da ${ago}s al momento della segnalazione.`,
        ];
    const text = candidates.find((c) => c.length <= CHAT_MAX_LEN) ?? candidates[candidates.length - 1]!;
    return [{ text, claims: [], autopsy: info }];
  }

  private buildEclipseAgenda(ctx: TickCtx, bot: PlayerState, b: BotBrain): Statement[] {
    const { state } = ctx;
    const m = this.meeting!;
    const out: Statement[] = [];
    const victim = m.body;
    const allies = new Set(state.players.filter((p) => isEclipseTeam(p.role)).map((p) => p.id));

    if (m.callerId === bot.id) {
      if (m.reason === 'body' && victim) {
        out.push({
          text: this.pick([
            `Ho trovato ${victim.victimName} ${m.bodyPlace}! Ero appena arrivato.`,
            `Corpo di ${victim.victimName} ${m.bodyPlace}. Passavo di lì per un task.`,
          ]),
          claims: [],
        });
      } else {
        out.push({ text: `Riunione: facciamo il punto, non mi torna qualcosa.`, claims: [] });
      }
    }

    // Deflection built on TRUE sightings (harder to disprove).
    if (victim && this.rng() < 0.65) {
      const near = this.sightingsNearBody(state, bot, b, m, [...allies, m.callerId]);
      const x = near[0];
      if (x) {
        out.push({
          text: `Ho visto ${this.aliveName(state, x)} vicino ${m.bodyPlace} poco prima. Strano, no?`,
          claims: [{ kind: 'near_body', targetId: x }],
        });
      }
    }
    // A crewmate (e.g. an Engineer) seen using vents is a gift: report it truthfully.
    const vent = b.witnessed.find((w) => w.kind === 'vent' && !allies.has(w.actorId) && this.aliveName(state, w.actorId) && !w.discussed);
    if (vent && out.length < 2) {
      const st = this.evidenceStatement(state, vent);
      if (st) out.push(st);
    }

    const fake = b.lastFake;
    out.push({
      text: fake
        ? this.pick([
            `Io ero ${fake.place} a fare "${fake.title}".`,
            `Stavo lavorando ${fake.place}. Non ho visto nessuno di sospetto.`,
          ])
        : `Io ero ${b.lastPlace}, stavo finendo i miei protocolli.`,
      claims: [],
    });

    // Build trust with honest MedScan reports now and then.
    const ms = b.witnessed.find((w) => w.kind === 'medscan' && this.aliveName(state, w.actorId) && !allies.has(w.actorId));
    if (ms && this.rng() < 0.3) {
      const st = this.evidenceStatement(state, ms);
      if (st) out.push(st);
    }
    return out.slice(0, 2);
  }

  private buildNeutralAgenda(ctx: TickCtx, bot: PlayerState, b: BotBrain): Statement[] {
    void ctx;
    void bot;
    return [
      {
        text: this.pick([
          `Ero ${b.lastPlace}... o forse no. Chi può dirlo?`,
          `Io non dico niente. Votate chi volete.`,
          `Strano che nessuno mi abbia visto ${b.lastPlace}, vero?`,
        ]),
        claims: [],
      },
    ];
  }

  // ── Claims & reactions ────────────────────────────────────────────────────────────────────────

  private registerClaim(ctx: TickCtx, speakerId: string, kind: ClaimKind, targetId: string, human: boolean, confidence: number): void {
    const m = this.meeting;
    if (!m) return;
    const { state, now } = ctx;
    const claim: Claim = { speakerId, kind, targetId, weight: CLAIM_WEIGHT[kind] * confidence, at: now, human };
    m.claims.push(claim);
    if (kind === 'engineer') {
      this.engineerClaims.add(speakerId);
      return;
    }
    const accusatory = claim.weight > 0;
    const mimicPossible = state.settings.specialRoles && state.settings.enabledRoles.mimic !== false;
    const target = state.players.find((p) => p.id === targetId);
    if (!target) return;

    for (const bot of state.players) {
      if (!bot.isBot || !bot.alive || bot.id === speakerId) continue;
      const b = this.getBrain(bot);
      const eclipse = isEclipseTeam(bot.role);

      if (accusatory && targetId === bot.id) {
        if (!eclipse && ROLES[bot.role].team === 'crew') {
          // I KNOW I'm innocent: the speaker is lying (or fooled by a Mutaforma).
          const add = kind === 'witness_kill' || kind === 'witness_ability' ? (mimicPossible ? 18 : 45) : 10;
          b.bias.set(speakerId, (b.bias.get(speakerId) ?? 0) + add);
        }
        this.react(ctx, bot, b, `def:${speakerId}`, this.defenceStatement(ctx, bot, b, speakerId, kind, mimicPossible));
        continue;
      }

      if (!eclipse && ROLES[bot.role].team === 'crew') {
        const clearedAt = b.cleared.get(targetId);
        if (accusatory && clearedAt !== undefined && now - clearedAt < 400) {
          b.bias.set(speakerId, (b.bias.get(speakerId) ?? 0) + 15);
          this.react(ctx, bot, b, `vouch:${targetId}`, {
            text: `Impossibile: ho visto ${target.name} completare la MedScan. ${this.nameOf(state, speakerId)} si sbaglia.`,
            claims: [{ kind: 'clear', targetId }],
          });
        } else if (!accusatory) {
          // Defending someone I saw kill → the defender becomes suspicious.
          const sawKill = b.witnessed.some((w) => (w.kind === 'kill' || w.kind === 'attack') && w.actorId === targetId);
          if (sawKill) {
            b.bias.set(speakerId, (b.bias.get(speakerId) ?? 0) + 20);
            this.react(ctx, bot, b, `contra:${targetId}`, {
              text: `No, ${target.name} l'ho visto io all'opera. Chi lo difende mi preoccupa.`,
              claims: [{ kind: 'accuse', targetId }],
            });
          }
        }
        continue;
      }

      if (eclipse && accusatory && isEclipseTeam(target.role) && target.id !== bot.id) {
        const pressure = this.publicPressure(state, targetId);
        if (pressure >= 45) {
          this.react(ctx, bot, b, `bus:${targetId}`, {
            text: this.pick([
              `Se ${target.name} è stato visto, non ho motivo di difenderlo.`,
              `Le prove su ${target.name} sono pesanti. Io lo voto.`,
            ]),
            claims: [{ kind: 'accuse', targetId }],
          });
        } else if (this.rng() < 0.6) {
          const tr = b.trails.get(targetId);
          const withAlly = tr && now - tr.lastAt < 40;
          this.react(ctx, bot, b, `ally:${targetId}`, {
            text: withAlly
              ? `${target.name} era ${describePlace(ctx.nav, ctx.map, tr!.lastX, tr!.lastY)} poco fa, non credo sia stato lui.`
              : `Calma: una sola voce non basta per espellere ${target.name}.`,
            claims: withAlly ? [{ kind: 'alibi_with', targetId }] : [],
          });
        }
      }
    }
  }

  private nameOf(state: MatchState, id: string): string {
    return state.players.find((p) => p.id === id)?.name ?? '???';
  }

  private defenceStatement(
    ctx: TickCtx,
    bot: PlayerState,
    b: BotBrain,
    accuserId: string,
    kind: ClaimKind,
    mimicPossible: boolean,
  ): Statement {
    const { state } = ctx;
    const accuser = this.nameOf(state, accuserId);
    if (isEclipseTeam(bot.role)) {
      const place = b.lastFake?.place ?? b.lastPlace;
      const counter = this.rng() < 0.45 * b.boldness + 0.15;
      return counter
        ? {
            text: `Non sono stato io, ero ${place}. ${accuser} sta cercando di scaricare la colpa: io voto ${accuser}.`,
            claims: [{ kind: 'accuse', targetId: accuserId }],
          }
        : { text: `Accusa senza senso. Ero ${place}, chiedete a chi era con me.`, claims: [] };
    }
    if (ROLES[bot.role].team === 'neutral') {
      return { text: this.pick([`Se volete votarmi, fate pure.`, `Io? Interessante...`]), claims: [] };
    }
    if (kind === 'witness_vent' && bot.role === 'engineer') {
      return { text: `Sono l'Ingegnere di Condotto: posso usare le griglie di ventilazione.`, claims: [{ kind: 'engineer', targetId: bot.id }] };
    }
    const lookAlike = b.witnessed.find((w) => w.kind === 'impersonated');
    if (lookAlike && (kind !== 'witness_vent' || lookAlike.act === 'vent')) {
      return {
        text: `Non ero io! Ho visto con i miei occhi qualcuno identico a me ${lookAlike.place}: è un Mutaforma.`,
        claims: [],
      };
    }
    if (b.medScanAt >= 0) {
      return {
        text: `Non sono stato io! Ho fatto la MedScan ${b.medScanPlace}: chi era lì può confermarlo.`,
        claims: [],
      };
    }
    if ((kind === 'witness_kill' || kind === 'witness_ability') && mimicPossible) {
      return { text: `Non ero io! Un Mutaforma può aver copiato il mio aspetto. Ero ${b.lastPlace}.`, claims: [] };
    }
    return { text: `Non sono stato io! Ero ${b.lastPlace}. ${accuser}, da dove l'hai visto?`, claims: [] };
  }

  private react(ctx: TickCtx, bot: PlayerState, b: BotBrain, key: string, stmt: Statement): void {
    if (b.reactedKeys.has(key)) return;
    b.reactedKeys.add(key);
    b.agenda.unshift(stmt);
    b.maxLines = Math.max(b.maxLines, b.spoken + 1);
    b.nextSpeakAt = Math.min(b.nextSpeakAt, ctx.now + this.rand(1.3, 3));
    void bot;
  }

  /** Turns human chat into structured claims (names + Italian/English keywords). */
  private ingestHumanChat(ctx: TickCtx): void {
    const { state } = ctx;
    for (const msg of state.chat) {
      const seq = this.chatSeq(msg.id);
      if (seq <= this.chatCursor) continue;
      this.chatCursor = seq;
      if (msg.ghostOnly) continue;
      const sender = state.players.find((p) => p.id === msg.senderId);
      if (!sender || sender.isBot || !sender.alive) continue;
      const text = msg.text.toLowerCase();

      if (/\b(sono|io sono)\s+(l'|un |l )?ingegner/.test(text)) {
        this.registerClaim(ctx, sender.id, 'engineer', sender.id, true, 1);
      }
      // Longest names first, each match blanked out, so "Operativo 2" never also names "Operativo".
      let rest = text;
      const byLength = [...state.players].sort((a, c) => c.name.length - a.name.length);
      for (const p of byLength) {
        const nm = p.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(^|[^\\p{L}\\p{N}])${nm}(?=$|[^\\p{L}\\p{N}])`, 'gu');
        if (!re.test(rest)) continue;
        rest = rest.replace(re, '$1#');
        if (!p.alive || p.id === sender.id) continue;
        let kind: ClaimKind | null = null;
        if (/(pulit|safe|innocent|fidat|medscan|med scan|scan|con me|alibi|non è stato|non e stato)/.test(text)) kind = 'clear';
        if (/(uccis|uccide|ammazz|kill|assimil|l'ho visto|ha ucciso|omicid)/.test(text)) kind = 'witness_kill';
        else if (/(condott|vent|griglia)/.test(text)) kind = 'witness_vent';
        else if (/(sparit|invisibil|svanit|mutat|cambiato forma|trasform)/.test(text)) kind = 'witness_ability';
        else if (kind === null && /(sus|sospett|vot|è lui|e lui|impostor|parassit|ospite|vicino al corpo)/.test(text)) kind = 'accuse';
        if (kind) this.registerClaim(ctx, sender.id, kind, p.id, true, 0.75);
      }
    }
  }

  // ── Voting ────────────────────────────────────────────────────────────────────────────────────

  /** Suspicion from this bot's OWN knowledge only (no claims) — also used as speaker credibility. */
  private ownEvidence(state: MatchState, bot: PlayerState, b: BotBrain, id: string, now: number): number {
    let s = b.bias.get(id) ?? 0;
    const engineerClaimed = this.engineerClaims.has(id);
    for (const w of b.witnessed) {
      if (w.actorId !== id || w.kind === 'impersonated' || id === bot.id) continue;
      const age = now - w.at;
      if (w.kind === 'kill') s += 100 * decay(age, 600);
      else if (w.kind === 'attack') s += 90 * decay(age, 600);
      else if (w.kind === 'vanish' || w.kind === 'morph') s += 80 * decay(age, 500);
      else if (w.kind === 'vent') s += 45 * decay(age, 300) * (engineerClaimed ? 0.35 : 1);
    }
    const clearedAt = b.cleared.get(id);
    if (clearedAt !== undefined) s -= 80 * decay(now - clearedAt, 900);
    void state;
    void bot;
    return s;
  }

  private crewScores(state: MatchState, bot: PlayerState, b: BotBrain): Map<string, number> {
    const now = state.elapsedSec;
    const m = this.meeting;
    const scores = new Map<string, number>();
    const living = state.players.filter((p) => p.alive && p.id !== bot.id);
    for (const p of living) scores.set(p.id, this.ownEvidence(state, bot, b, p.id, now));

    if (m) {
      // Bodies: proximity in the death window, people standing near the body when I found it.
      if (m.body) {
        for (const f of this.bodySightings(state, bot, b, m, [])) {
          if (f.id === m.callerId && !m.autopsy) continue;
          // Seen right by the body / with the victim weighs more than "somewhere in that room".
          const w = m.autopsy ? 22 : f.close ? 17 : 9;
          scores.set(f.id, (scores.get(f.id) ?? 0) + w);
        }
        const disc = [...b.bodies.values()].find((bm) => bm.victimId === m.body!.victimId);
        if (disc) for (const id of disc.nearOnDiscovery) if (scores.has(id)) scores.set(id, scores.get(id)! + 10);

        // Alibi from my own eyes: seen far from the body exactly when the Medic says it happened.
        if (m.autopsy) {
          for (const [id, tr] of b.trails) {
            if (!scores.has(id)) continue;
            const far = tr.points.some(
              (pt) => Math.abs(pt.at - m.autopsy!.deathAt) <= 3 && Math.hypot(pt.x - m.autopsy!.x, pt.y - m.autopsy!.y) > T * 14,
            );
            if (far) scores.set(id, scores.get(id)! - 18);
          }
          if (m.autopsy.family) {
            const matches = living.filter((p) => suitFamilyOf(p.look.suit) === m.autopsy!.family);
            if (matches.length > 0) {
              const add = Math.max(4, 18 / matches.length);
              for (const p of matches) scores.set(p.id, (scores.get(p.id) ?? 0) + add);
            }
          }
        }
      }

      // Claims of others, weighted by how much I trust the speaker.
      for (const c of m.claims) {
        if (c.speakerId === bot.id || c.kind === 'engineer' || !scores.has(c.targetId)) continue;
        if (c.targetId === bot.id) continue;
        const own = this.ownEvidence(state, bot, b, c.speakerId, now);
        let cred = Math.max(0, Math.min(1, 1 - own / 70));
        // Hearsay: anyone may be lying, only a speaker I cleared myself is taken at full value.
        if (!b.cleared.has(c.speakerId)) cred *= 0.75;
        if (c.human) cred *= 0.85;
        if (c.weight > 0 && b.cleared.has(c.targetId)) cred = 0;
        let w = c.weight * cred;
        if (c.kind === 'witness_vent' && this.engineerClaims.has(c.targetId)) w *= 0.35;
        scores.set(c.targetId, scores.get(c.targetId)! + w);
      }
    }
    return scores;
  }

  /** Sum of accusations visible to everyone (+ votes already cast) against a player. */
  private publicPressure(state: MatchState, id: string): number {
    const m = this.meeting;
    let p = 0;
    if (m) for (const c of m.claims) if (c.targetId === id) p += c.weight;
    if (state.meeting) for (const v of Object.values(state.meeting.votes)) if (v === id) p += 8;
    return p;
  }

  private chooseVote(ctx: TickCtx, bot: PlayerState, b: BotBrain): string | 'skip' {
    const { state } = ctx;
    const living = state.players.filter((p) => p.alive && p.id !== bot.id);
    if (living.length === 0) return 'skip';

    if (isEclipseTeam(bot.role)) return this.chooseEclipseVote(state, bot, living);
    if (ROLES[bot.role].team === 'neutral') {
      // The Anomaly wants to look guilty: pile onto the leader or throw a lone odd vote.
      return this.rng() < 0.5 ? this.pick(living).id : 'skip';
    }

    const scores = this.crewScores(state, bot, b);
    const ranked = [...scores.entries()].sort((a, c) => c[1] - a[1]);
    const top = ranked[0];
    const second = ranked[1]?.[1] ?? 0;
    // Temperament: a suspicious bot votes on thinner evidence (top 16..22, lead 4..7) than a cautious one.
    const t = b.suspicious;
    if (top && top[1] >= 22 - 6 * t && top[1] - Math.max(0, second) >= 7 - 3 * t) return top[0];

    // Bandwagon only with some personal suspicion (never on a cleared player).
    const tally = new Map<string, number>();
    for (const v of Object.values(state.meeting?.votes ?? {})) if (v !== 'skip') tally.set(v, (tally.get(v) ?? 0) + 1);
    const leader = [...tally.entries()].sort((a, c) => c[1] - a[1])[0];
    const livingCount = state.players.filter((p) => p.alive).length;
    if (
      leader &&
      leader[0] !== bot.id &&
      !b.cleared.has(leader[0]) &&
      leader[1] >= Math.max(3, Math.ceil(livingCount * 0.25)) &&
      (scores.get(leader[0]) ?? 0) >= 5
    ) {
      return leader[0];
    }
    return 'skip';
  }

  private chooseEclipseVote(state: MatchState, bot: PlayerState, living: PlayerState[]): string | 'skip' {
    const allies = living.filter((p) => isEclipseTeam(p.role));
    const crew = living.filter((p) => !isEclipseTeam(p.role));

    // Bus an exposed ally (keeps my own cover).
    for (const a of allies) if (this.publicPressure(state, a.id) >= 45) return a.id;

    // Under heavy fire myself: vote my loudest accuser.
    const m = this.meeting;
    if (m && this.publicPressure(state, bot.id) >= 30) {
      const accuser = m.claims.filter((c) => c.targetId === bot.id && c.weight > 0).sort((a, c) => c.weight - a.weight)[0];
      if (accuser && living.some((p) => p.id === accuser.speakerId)) return accuser.speakerId;
    }

    // Pile onto the most accused crewmate.
    let best: PlayerState | null = null;
    let bestP = 9;
    for (const c of crew) {
      const p = this.publicPressure(state, c.id);
      if (p > bestP) {
        bestP = p;
        best = c;
      }
    }
    if (best) return best.id;

    // Someone pointed at an ally: occasionally strike back at them.
    if (m) {
      const accuserOfAlly = m.claims.find(
        (c) => c.weight > 0 && allies.some((a) => a.id === c.targetId) && crew.some((p) => p.id === c.speakerId),
      );
      if (accuserOfAlly && this.rng() < 0.35) return accuserOfAlly.speakerId;
    }
    return 'skip';
  }

  /** With confirmed ejections, crew bots update trust in whoever accused / defended the ejected player. */
  private learnFromEjection(ctx: TickCtx): void {
    const { state } = ctx;
    const mt = state.meeting;
    const m = this.meeting;
    if (!mt || !m || !mt.ejectedId || !state.settings.confirmEjects) return;
    const ejected = state.players.find((p) => p.id === mt.ejectedId);
    if (!ejected) return;
    const wasEclipse = isEclipseTeam(ejected.role);
    for (const bot of state.players) {
      if (!bot.isBot || ROLES[bot.role].team !== 'crew') continue;
      const b = this.getBrain(bot);
      for (const c of m.claims) {
        if (c.targetId !== ejected.id || c.speakerId === bot.id || c.kind === 'engineer') continue;
        const delta = wasEclipse
          ? c.weight > 0
            ? -12
            : 25
          : c.weight > 0
            ? c.kind === 'witness_kill' || c.kind === 'witness_ability'
              ? 40
              : 10
            : -6;
        b.bias.set(c.speakerId, (b.bias.get(c.speakerId) ?? 0) + delta);
      }
    }
  }
}
