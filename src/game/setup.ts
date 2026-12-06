import { TILE_SIZE } from '../config';
import { MAPS, resolveMapId } from '../content/maps';
import { CREW_SPECIAL_POOL, ECLIPSE_SPECIAL_POOL, isEclipseTeam } from '../content/roles';
import type { MapDef } from '../content/maps/types';
import type { MatchSettings, RoleId } from '../types';
import { buildNavGrid, canStandAt, isTileWalkable, resolveStuckPosition, tileCenter, type NavGrid } from './collision';
import type { LobbySlot, MatchState, PlayerState } from './state';

/**
 * Seconds at the start of a match covered by the role-reveal cutscene (MatchHUDScene / CutsceneOverlay:
 * ~3.8 s of animation plus scene and atlas start-up, which playtests measured near 7 s). Bots stand still
 * during it and the first kill cooldown only starts counting once it is over.
 */
export const ROLE_REVEAL_SEC = 7;
/** Floor for the first kill cooldown of a match, counted from the end of the role reveal. */
export const FIRST_KILL_COOLDOWN_MIN_SEC = 15;
/** Extra opening cooldown for every further Parasite bot, so two bots never strike in the same breath. */
const EXTRA_ECLIPSE_STAGGER_SEC: readonly [number, number] = [6, 10];
/** Max length of a player name (same limit as the lobby / Armory input). */
const NAME_MAX = 14;

/**
 * Display names must be unique inside a match: the Mutaforma genome, chat accusations and the bot
 * suspicion text all name players, and two "Operativo" are indistinguishable. Humans keep their name
 * first; later duplicates become "Operativo 2", "Operativo 3", ...
 */
export function uniquePlayerNames(slots: readonly Pick<LobbySlot, 'name' | 'isBot'>[]): string[] {
  const out: string[] = slots.map(() => '');
  const used = new Set<string>();
  const order = slots.map((s, i) => ({ s, i })).sort((a, b) => Number(a.s.isBot) - Number(b.s.isBot) || a.i - b.i);
  for (const { s, i } of order) {
    const base = s.name.trim().slice(0, NAME_MAX) || 'Operativo';
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) {
      const suffix = ` ${n}`;
      name = `${base.slice(0, NAME_MAX - suffix.length).trimEnd()}${suffix}`;
    }
    used.add(name.toLowerCase());
    out[i] = name;
  }
  return out;
}

/**
 * Opening kill cooldown: max(15 s, the lobby cooldown), counted from the end of the role reveal. When
 * more than one Parasite is a bot, every bot after the first gets a random 6-10 s stagger.
 */
function openingKillCooldown(settings: MatchSettings): number {
  return ROLE_REVEAL_SEC + Math.max(FIRST_KILL_COOLDOWN_MIN_SEC, settings.killCooldownSec);
}

/** Map area (tiles) the lobby task count was tuned for; bigger maps get proportionally more tasks. */
const TASK_REFERENCE_AREA = 4300;
const TASK_AREA_MAX_MUL = 1.4;

/**
 * Tasks each crewmate actually gets on `map`: the lobby value scaled with the map's walkable size
 * (sqrt of the area ratio, at most x1.4), so a crew does not finish a 112x76 station as fast as a small
 * deck. 5 in the lobby becomes 7 on the current 112x76 maps. Capped by the map's station count.
 */
export function tasksPerPlayerFor(settings: Pick<MatchSettings, 'tasksPerPlayer'>, map: Pick<MapDef, 'cols' | 'rows' | 'tasks'>): number {
  const mul = Math.max(1, Math.min(TASK_AREA_MAX_MUL, Math.sqrt((map.cols * map.rows) / TASK_REFERENCE_AREA)));
  return Math.max(1, Math.min(map.tasks.length, Math.round(settings.tasksPerPlayer * mul)));
}

function shuffle<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

export function createMatchState(slots: readonly LobbySlot[], settings: MatchSettings): MatchState {
  const mapId = resolveMapId(settings.mapId);
  const map = MAPS[mapId];
  const count = slots.length;

  // Clamp Eclipse count safely so game never starts in instant parity
  const maxEclipse = Math.max(1, Math.min(3, Math.floor((count - 1) / 2)));
  const eclipseCount = Math.max(1, Math.min(settings.eclipseCount, maxEclipse));

  const enabled = settings.enabledRoles ?? {};
  const isRoleOn = (r: RoleId): boolean => enabled[r] !== false;

  // Build role pool respecting host per-role toggles!
  const roles: RoleId[] = [];
  const eclipseSpecials = settings.specialRoles ? shuffle(ECLIPSE_SPECIAL_POOL.filter(isRoleOn)) : [];
  for (let i = 0; i < eclipseCount; i++) {
    if (settings.specialRoles && i < eclipseSpecials.length && Math.random() < 0.9) {
      roles.push(eclipseSpecials[i]!);
    } else {
      roles.push('assimilator');
    }
  }

  // Optional Anomaly neutral role on larger lobbies (6+ players)
  if (settings.specialRoles && isRoleOn('anomaly') && count >= 6 && Math.random() < 0.55) {
    roles.push('anomaly');
  }

  const crewSpecials = settings.specialRoles ? shuffle(CREW_SPECIAL_POOL.filter(isRoleOn)) : [];
  let csIdx = 0;
  while (roles.length < count) {
    if (settings.specialRoles && csIdx < crewSpecials.length && csIdx < 3) {
      roles.push(crewSpecials[csIdx++]!);
    } else {
      roles.push('operative');
    }
  }

  const assignedRoles = shuffle(roles);
  const spawnPoints = computeSpawnPoints(map, count);
  const names = uniquePlayerNames(slots);
  const openingCooldown = openingKillCooldown(settings);

  const players: PlayerState[] = slots.map((slot, idx) => {
    const angle = (idx / Math.max(1, count)) * Math.PI * 2;
    const { x, y } = spawnPoints[idx]!;
    const role = assignedRoles[idx]!;

    // Assign randomized tasks from the map's station pool
    const shuffledTasks = shuffle(map.tasks);
    const taskCount = tasksPerPlayerFor(settings, map);
    const assignedTaskIds = shuffledTasks.slice(0, taskCount).map((t) => t.id);

    return {
      id: slot.id,
      name: names[idx]!,
      look: { ...slot.look },
      isBot: slot.isBot,
      role,
      alive: true,
      x,
      y,
      vx: 0,
      vy: 0,
      facing: Math.cos(angle) >= 0 ? 1 : -1,
      inVentId: null,
      ventTimer: 0,
      killCooldown: openingCooldown,
      abilityCooldown: 8,
      emergenciesLeft: settings.emergencyPerPlayer,
      assignedTaskIds,
      completedTaskIds: [],
      scanningTask: false,
      medScanTimer: 0,
      cloakTimer: 0,
      mimicTargetLook: null,
      mimicTargetName: null,
      mimicTargetId: null,
      mimicTimer: 0,
      overdriveTimer: 0,
      trackerTimer: 0,
      shielded: false,
      watchingSurveillance: false,
      emote: null,
      emoteTimer: 0,
    };
  });

  // Stagger the opening of every Parasite bot after the first one.
  let eclipseBotsSeen = 0;
  for (const p of players) {
    if (!isEclipseTeam(p.role) || !p.isBot) continue;
    if (eclipseBotsSeen++ > 0) {
      const [lo, hi] = EXTRA_ECLIPSE_STAGGER_SEC;
      p.killCooldown += lo + Math.random() * (hi - lo) + (eclipseBotsSeen - 2) * lo;
    }
  }

  return {
    mapId,
    phase: 'playing',
    settings: { ...settings },
    elapsedSec: 0,
    players,
    bodies: [],
    activeSabotage: null,
    sabotageCooldown: 12,
    closedDoors: {},
    doorCooldowns: {},
    sensorLogs: [],
    sensorLastCross: {},
    meeting: null,
    chat: [],
    taskProgress: 0,
    win: null,
    nextEventId: 1,
    events: [],
  };
}

/* ------------------------------------------------------------------------------------------------
 * Spawn placement
 * ---------------------------------------------------------------------------------------------- */

const SPAWN_RADIUS_X = 46;
const SPAWN_RADIUS_Y = 46 * 0.72;

const spawnNavCache = new Map<string, NavGrid>();

function navFor(map: MapDef): NavGrid {
  let nav = spawnNavCache.get(map.id);
  if (!nav) {
    nav = buildNavGrid(map);
    spawnNavCache.set(map.id, nav);
  }
  return nav;
}

/** Tiles reachable from the map spawn tile with every door open (flood fill on walkable tiles). */
function spawnComponent(map: MapDef, nav: NavGrid): Uint8Array {
  const seen = new Uint8Array(nav.cols * nav.rows);
  const queue: number[] = [];
  const [sc, sr] = map.spawn;
  if (!isTileWalkable(nav, map, sc, sr)) return seen;
  seen[sr * nav.cols + sc] = 1;
  queue.push(sr * nav.cols + sc);
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head]!;
    const c = cur % nav.cols;
    const r = (cur - c) / nav.cols;
    const next = [cur + 1, cur - 1, cur + nav.cols, cur - nav.cols];
    const nc = [c + 1, c - 1, c, c];
    const nr = [r, r, r + 1, r - 1];
    for (let k = 0; k < 4; k++) {
      const ni = next[k]!;
      if (seen[ni] || !isTileWalkable(nav, map, nc[k]!, nr[k]!)) continue;
      seen[ni] = 1;
      queue.push(ni);
    }
  }
  return seen;
}

/**
 * Spawn positions for `count` operatives: an ellipse around map.spawn (same look as before), but
 * every point is guaranteed to be standable and connected to the spawn tile. Points that would land
 * on a wall or prop fall back to the nearest standable tile of the spawn area.
 */
export function computeSpawnPoints(map: MapDef, count: number): { x: number; y: number }[] {
  const nav = navFor(map);
  const center = tileCenter(map.spawn[0], map.spawn[1]);
  let component: Uint8Array | null = null;
  const inComponent = (x: number, y: number): boolean => {
    component ??= spawnComponent(map, nav);
    const c = Math.floor(x / TILE_SIZE);
    const r = Math.floor(y / TILE_SIZE);
    return component[r * nav.cols + c] === 1;
  };

  const out: { x: number; y: number }[] = [];
  for (let idx = 0; idx < count; idx++) {
    const angle = (idx / Math.max(1, count)) * Math.PI * 2;
    let p = {
      x: center.x + Math.cos(angle) * SPAWN_RADIUS_X,
      y: center.y + Math.sin(angle) * SPAWN_RADIUS_Y,
    };
    if (!canStandAt(nav, map, p.x, p.y) || !inComponent(p.x, p.y)) {
      p = resolveStuckPosition(nav, map, p.x, p.y, undefined, center.x - p.x, center.y - p.y);
      if (!canStandAt(nav, map, p.x, p.y) || !inComponent(p.x, p.y)) p = { ...center };
    }
    out.push(p);
  }
  return out;
}
