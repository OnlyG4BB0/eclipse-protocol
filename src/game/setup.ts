import { TILE_SIZE } from '../config';
import { MAPS, resolveMapId } from '../content/maps';
import { CREW_SPECIAL_POOL, ECLIPSE_SPECIAL_POOL } from '../content/roles';
import type { MapDef } from '../content/maps/types';
import type { MatchSettings, RoleId } from '../types';
import { buildNavGrid, canStandAt, isTileWalkable, resolveStuckPosition, tileCenter, type NavGrid } from './collision';
import type { LobbySlot, MatchState, PlayerState } from './state';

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

  const players: PlayerState[] = slots.map((slot, idx) => {
    const angle = (idx / Math.max(1, count)) * Math.PI * 2;
    const { x, y } = spawnPoints[idx]!;
    const role = assignedRoles[idx]!;

    // Assign randomized tasks from the map's station pool
    const shuffledTasks = shuffle(map.tasks);
    const taskCount = Math.min(settings.tasksPerPlayer, shuffledTasks.length);
    const assignedTaskIds = shuffledTasks.slice(0, taskCount).map((t) => t.id);

    return {
      id: slot.id,
      name: slot.name,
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
      killCooldown: Math.min(12, settings.killCooldownSec * 0.6),
      abilityCooldown: 8,
      emergenciesLeft: settings.emergencyPerPlayer,
      assignedTaskIds,
      completedTaskIds: [],
      scanningTask: false,
      medScanTimer: 0,
      cloakTimer: 0,
      mimicTargetLook: null,
      mimicTargetName: null,
      mimicTimer: 0,
      overdriveTimer: 0,
      trackerTimer: 0,
      shielded: false,
      watchingSurveillance: false,
      emote: null,
      emoteTimer: 0,
    };
  });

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
