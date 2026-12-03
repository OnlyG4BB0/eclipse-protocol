import { MAPS, resolveMapId } from '../content/maps';
import { CREW_SPECIAL_POOL, ECLIPSE_SPECIAL_POOL } from '../content/roles';
import type { MatchSettings, RoleId } from '../types';
import { tileCenter } from './collision';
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
  const spawnCenter = tileCenter(map.spawn[0], map.spawn[1]);
  const spawnRadius = 46;

  const players: PlayerState[] = slots.map((slot, idx) => {
    const angle = (idx / Math.max(1, count)) * Math.PI * 2;
    const x = spawnCenter.x + Math.cos(angle) * spawnRadius;
    const y = spawnCenter.y + Math.sin(angle) * (spawnRadius * 0.72);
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
