import {
  BASE_MOVE_SPEED,
  DOOR_CLOSE_DURATION_SEC,
  DOOR_COOLDOWN_SEC,
  EMERGENCY_RANGE,
  ENGINEER_VENT_COOLDOWN_SEC,
  ENGINEER_VENT_MAX_SEC,
  GUARDIAN_COOLDOWN_SEC,
  INTERACT_RANGE,
  KILL_RANGE,
  MELTDOWN_TIMER_SEC,
  MIMIC_COOLDOWN_SEC,
  MIMIC_MORPH_SEC,
  REPORT_RANGE,
  SABOTAGE_COOLDOWN_SEC,
  SLAUGHTER_COOLDOWN_SEC,
  SLAUGHTER_OVERDRIVE_SEC,
  SLAUGHTER_SPEED_MUL,
  TILE_SIZE,
  TRACKER_COOLDOWN_SEC,
  TRACKER_PULSE_SEC,
  VENT_RANGE,
  WRAITH_CLOAK_SEC,
  WRAITH_COOLDOWN_SEC,
} from '../config';
import { COLLAB_PRESETS } from '../content/cosmetics';
import { MAPS } from '../content/maps';
import type { MapDef } from '../content/maps/types';
import { isEclipseTeam, ROLES } from '../content/roles';
import { TASK_TEMPLATES } from '../content/tasks';
import type { EmoteId, KillStyleId, SabotageKind } from '../types';
import { buildNavGrid, hasLineOfSight, moveWithSlide, tileCenter, type NavGrid } from './collision';
import type {
  MatchEvent,
  MatchState,
  PlayerInputCmd,
  PlayerState,
  PublicActorView,
  PublicSnapshot,
} from './state';
import { startMeeting, stepMeeting } from './voting';

const navCache = new Map<string, NavGrid>();

/** Max distance (px) from the surveillance console at which watching it is accepted by the host. */
export const SURVEILLANCE_WATCH_RANGE = INTERACT_RANGE + 14 + 24;

/** True when (x, y) is close enough to the map's surveillance console to be watching it. */
export function nearSurveillanceConsole(map: MapDef, x: number, y: number): boolean {
  const c = tileCenter(map.surveillance.col, map.surveillance.row);
  const dx = x - c.x;
  const dy = y - c.y;
  return dx * dx + dy * dy <= SURVEILLANCE_WATCH_RANGE * SURVEILLANCE_WATCH_RANGE;
}

export function getMapNav(mapId: MatchState['mapId']): NavGrid {
  let nav = navCache.get(mapId);
  if (!nav) {
    nav = buildNavGrid(MAPS[mapId]);
    navCache.set(mapId, nav);
  }
  return nav;
}

type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;

export function pushEvent(state: MatchState, ev: DistributiveOmit<MatchEvent, 'id'>): void {
  const full = { ...ev, id: state.nextEventId++ } as MatchEvent;
  state.events.push(full);
  if (state.events.length > 32) {
    state.events.splice(0, state.events.length - 32);
  }
}

export function recomputeTaskProgress(state: MatchState): void {
  let total = 0;
  let done = 0;
  for (const p of state.players) {
    if (ROLES[p.role].team !== 'crew') continue;
    total += p.assignedTaskIds.length;
    done += p.completedTaskIds.length;
  }
  state.taskProgress = total > 0 ? Math.min(1, done / total) : 0;
}

export function evaluateWinCondition(state: MatchState): void {
  if (state.phase === 'ended') return;

  recomputeTaskProgress(state);
  if (state.taskProgress >= 1) {
    state.win = { winner: 'crew', reason: 'tasks' };
    state.phase = 'ended';
    return;
  }

  let livingEclipse = 0;
  let livingOthers = 0;
  for (const p of state.players) {
    if (!p.alive) continue;
    if (isEclipseTeam(p.role)) livingEclipse++;
    else livingOthers++;
  }

  if (livingEclipse === 0) {
    state.win = { winner: 'crew', reason: 'ejected_all' };
    state.phase = 'ended';
    return;
  }

  if (livingEclipse >= livingOthers) {
    state.win = { winner: 'eclipse', reason: 'parity' };
    state.phase = 'ended';
  }
}

export function stepMatch(
  state: MatchState,
  inputs: ReadonlyMap<string, PlayerInputCmd>,
  dt: number,
): void {
  if (state.phase === 'ended') return;
  state.elapsedSec += dt;

  if (state.phase === 'meeting') {
    stepMeeting(state, dt);
    return;
  }

  const map = MAPS[state.mapId];
  const nav = getMapNav(state.mapId);

  // Update door timers & cooldowns
  for (const [doorId, rem] of Object.entries(state.closedDoors)) {
    const next = rem - dt;
    if (next <= 0) delete state.closedDoors[doorId];
    else state.closedDoors[doorId] = next;
  }
  for (const [roomId, rem] of Object.entries(state.doorCooldowns)) {
    const next = rem - dt;
    if (next <= 0) delete state.doorCooldowns[roomId];
    else state.doorCooldowns[roomId] = next;
  }

  const closedSet = new Set(Object.keys(state.closedDoors));

  // Update Sabotage timer
  if (state.sabotageCooldown > 0) {
    state.sabotageCooldown = Math.max(0, state.sabotageCooldown - dt);
  }
  if (state.activeSabotage) {
    if (state.activeSabotage.kind === 'meltdown') {
      state.activeSabotage.timerSec -= dt;
      if (state.activeSabotage.timerSec <= 0) {
        state.win = { winner: 'eclipse', reason: 'meltdown' };
        state.phase = 'ended';
        return;
      }
    }
  }

  const speed = BASE_MOVE_SPEED * state.settings.moveSpeedMul;

  // Step each player
  for (const p of state.players) {
    if (p.killCooldown > 0) p.killCooldown = Math.max(0, p.killCooldown - dt);
    if (p.abilityCooldown > 0) p.abilityCooldown = Math.max(0, p.abilityCooldown - dt);
    if (p.medScanTimer > 0) p.medScanTimer = Math.max(0, p.medScanTimer - dt);
    if (p.cloakTimer > 0) p.cloakTimer = Math.max(0, p.cloakTimer - dt);
    if (p.mimicTimer > 0) p.mimicTimer = Math.max(0, p.mimicTimer - dt);
    if (p.overdriveTimer > 0) p.overdriveTimer = Math.max(0, p.overdriveTimer - dt);
    if (p.trackerTimer > 0) p.trackerTimer = Math.max(0, p.trackerTimer - dt);
    if (p.emoteTimer > 0) {
      p.emoteTimer = Math.max(0, p.emoteTimer - dt);
      if (p.emoteTimer <= 0) p.emote = null;
    }

    // Engineer max vent duration
    if (p.inVentId && p.role === 'engineer') {
      p.ventTimer -= dt;
      if (p.ventTimer <= 0) {
        p.inVentId = null;
        p.abilityCooldown = ENGINEER_VENT_COOLDOWN_SEC;
      }
    }

    const cmd = inputs.get(p.id);
    p.scanningTask = Boolean(cmd?.scanningTask && p.alive && !p.inVentId);
    // The client only asks to watch: the host checks it is really standing at the console (same range
    // as the HUD's MONITOR prompt, plus latency slack), so a modified client cannot lift vision culling.
    p.watchingSurveillance = Boolean(
      cmd?.watchingSurveillance &&
        p.alive &&
        !p.inVentId &&
        state.activeSabotage?.kind !== 'comms' &&
        nearSurveillanceConsole(map, p.x, p.y),
    );

    if (p.inVentId) {
      p.vx = 0;
      p.vy = 0;
      continue;
    }

    let dx = cmd?.dx ?? 0;
    let dy = cmd?.dy ?? 0;
    const len = Math.hypot(dx, dy);
    if (len > 1e-4) {
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      if (Math.abs(dx) > 0.08) {
        p.facing = dx < 0 ? -1 : 1;
      }
      const pSpeed = p.overdriveTimer > 0 ? speed * SLAUGHTER_SPEED_MUL : speed;
      p.vx = dx * pSpeed;
      p.vy = dy * pSpeed;

      if (!p.alive) {
        // Ghosts phase smoothly through walls inside world bounds
        const maxX = (map.cols - 2) * TILE_SIZE;
        const maxY = (map.rows - 2) * TILE_SIZE;
        p.x = Math.max(TILE_SIZE * 2, Math.min(maxX, p.x + p.vx * dt));
        p.y = Math.max(TILE_SIZE * 2, Math.min(maxY, p.y + p.vy * dt));
      } else {
        const moved = moveWithSlide(nav, map, p.x, p.y, p.vx, p.vy, dt, closedSet);
        p.x = moved.x;
        p.y = moved.y;
      }
    } else {
      p.vx = 0;
      p.vy = 0;
    }

    // Villa Erebus laser motion sensor logging (for living, non-cloaked operatives)
    if (p.alive && p.cloakTimer <= 0 && map.sensors.length > 0) {
      const tc = Math.floor(p.x / TILE_SIZE);
      const tr = Math.floor(p.y / TILE_SIZE);
      for (const sens of map.sensors) {
        if (tc >= sens.col && tc < sens.col + sens.w && tr >= sens.row && tr < sens.row + sens.h) {
          const key = `${sens.id}_${p.id}`;
          const last = state.sensorLastCross[key] ?? -999;
          if (state.elapsedSec - last >= 5.0) {
            state.sensorLastCross[key] = state.elapsedSec;
            const loggedName = p.mimicTimer > 0 && p.mimicTargetName ? p.mimicTargetName : p.name;
            const loggedSuit = p.mimicTimer > 0 && p.mimicTargetLook ? p.mimicTargetLook.suit : p.look.suit;
            state.sensorLogs.unshift({
              id: `${state.nextEventId++}`,
              sensorName: sens.name,
              actorName: loggedName,
              suitId: loggedSuit,
              timeSec: Math.floor(state.elapsedSec),
            });
            if (state.sensorLogs.length > 12) state.sensorLogs.length = 12;
          }
        }
      }
    }
  }

  evaluateWinCondition(state);
}

const KILL_STYLES: readonly KillStyleId[] = ['tendrils', 'visor_shatter', 'void_rift'];

export function tryKill(state: MatchState, killerId: string, preferredTargetId?: string): boolean {
  if (state.phase !== 'playing') return false;
  const killer = state.players.find((p) => p.id === killerId);
  if (!killer || !killer.alive || !isEclipseTeam(killer.role) || killer.inVentId) return false;
  if (killer.killCooldown > 0) return false;

  const map = MAPS[state.mapId];
  const nav = getMapNav(state.mapId);
  const closedSet = new Set(Object.keys(state.closedDoors));

  let victim: PlayerState | null = null;
  let bestDist = KILL_RANGE;

  for (const cand of state.players) {
    if (!cand.alive || cand.id === killer.id || isEclipseTeam(cand.role) || cand.inVentId) continue;
    if (preferredTargetId && cand.id !== preferredTargetId) continue;
    const d = Math.hypot(cand.x - killer.x, cand.y - killer.y);
    if (d <= bestDist && hasLineOfSight(nav, map, killer.x, killer.y, cand.x, cand.y, closedSet)) {
      bestDist = d;
      victim = cand;
    }
  }

  if (!victim) return false;

  // Quantum Guardian Shield check!
  if (victim.shielded) {
    victim.shielded = false;
    killer.killCooldown = Math.max(8, state.settings.killCooldownSec * 0.5);
    killer.cloakTimer = 0;
    pushEvent(state, { kind: 'shield_broken', killerId: killer.id, targetId: victim.id });
    return true;
  }

  victim.alive = false;
  victim.scanningTask = false;
  victim.watchingSurveillance = false;
  killer.x = victim.x;
  killer.y = victim.y;
  killer.cloakTimer = 0;
  killer.killCooldown = state.settings.killCooldownSec;

  state.bodies.push({
    id: `body_${state.nextEventId++}`,
    victimId: victim.id,
    victimName: victim.name,
    look: { ...victim.look },
    x: victim.x,
    y: victim.y,
    diedAtSec: state.elapsedSec,
  });

  const style = KILL_STYLES[(state.bodies.length - 1) % KILL_STYLES.length]!;
  pushEvent(state, {
    kind: 'kill_cutscene',
    killerId: killer.id,
    victimId: victim.id,
    killerName: killer.name,
    victimName: victim.name,
    killerLook: { ...killer.look },
    victimLook: { ...victim.look },
    style,
  });

  evaluateWinCondition(state);
  return true;
}

/**
 * Enter / cycle / exit a vent. `preferredNextId` (optional) lets the host-side bot AI pick a
 * specific linked vent when cycling instead of the time-based rotation used by human input.
 */
export function tryVentAction(
  state: MatchState,
  actorId: string,
  cycleNext = false,
  preferredNextId?: string,
): boolean {
  if (state.phase !== 'playing') return false;
  const p = state.players.find((pl) => pl.id === actorId);
  if (!p || !p.alive) return false;
  const canVent = isEclipseTeam(p.role) || p.role === 'engineer';
  if (!canVent) return false;

  const map = MAPS[state.mapId];

  if (p.inVentId) {
    const cur = map.vents.find((v) => v.id === p.inVentId);
    if (!cur) {
      p.inVentId = null;
      return true;
    }
    if (cycleNext && cur.links.length > 0) {
      const nextId =
        preferredNextId && cur.links.includes(preferredNextId)
          ? preferredNextId
          : (cur.links[Math.floor(state.elapsedSec * 3) % cur.links.length] ?? cur.links[0]!);
      const nextVent = map.vents.find((v) => v.id === nextId);
      if (nextVent) {
        const pos = tileCenter(nextVent.col, nextVent.row);
        p.x = pos.x;
        p.y = pos.y;
        p.inVentId = nextVent.id;
        return true;
      }
    }
    // Exit current vent
    p.inVentId = null;
    pushEvent(state, { kind: 'ability_vfx', actorId: p.id, vfx: 'vent_burst', x: p.x, y: p.y });
    if (p.role === 'engineer') {
      p.abilityCooldown = ENGINEER_VENT_COOLDOWN_SEC;
    }
    return true;
  }

  if (p.role === 'engineer' && p.abilityCooldown > 0) return false;

  let nearest = null;
  let bestD = VENT_RANGE;
  for (const v of map.vents) {
    const pos = tileCenter(v.col, v.row);
    const d = Math.hypot(pos.x - p.x, pos.y - p.y);
    if (d <= bestD) {
      bestD = d;
      nearest = v;
    }
  }
  if (!nearest) return false;

  const pos = tileCenter(nearest.col, nearest.row);
  p.x = pos.x;
  p.y = pos.y;
  p.inVentId = nearest.id;
  pushEvent(state, { kind: 'ability_vfx', actorId: p.id, vfx: 'vent_burst', x: pos.x, y: pos.y });
  if (p.role === 'engineer') {
    p.ventTimer = ENGINEER_VENT_MAX_SEC;
  }
  return true;
}

export function triggerEmote(state: MatchState, actorId: string, emote: EmoteId): boolean {
  if (state.phase !== 'playing') return false;
  const p = state.players.find((pl) => pl.id === actorId);
  if (!p || !p.alive || p.inVentId) return false;
  p.emote = emote;
  p.emoteTimer = emote === 'dance' ? 3.2 : 2.2;
  return true;
}

/** Optional details for {@link tryRoleAbility} (used by the host-side bot AI; human input passes none). */
export type RoleAbilityOptions = {
  /** Mutaforma: copy THIS player's genome (must be within reach) instead of the nearest one. */
  mimicSampleId?: string;
  /** Mutaforma: transform into the stored genome, never re-sample whoever is standing nearby. */
  mimicMorphOnly?: boolean;
};

/** Range within which a Mutaforma can copy a genome. */
const MIMIC_SAMPLE_RANGE = 95;
/** Re-sampling while a genome is stored needs a deliberate, closer touch. */
const MIMIC_RESAMPLE_RANGE = 65;
/** Short lockout after a (silent) sample so a double tap does not transform by accident. */
const MIMIC_SAMPLE_COOLDOWN_SEC = 1.5;

/**
 * The player whose genome a Mutaforma carries. The genome is tied to a player id (names are
 * display-only and may repeat); a state without an id (hand-built in tests) falls back to the name,
 * never to the Mutaforma itself.
 */
export function mimicCopiedPlayer(state: MatchState, p: PlayerState): PlayerState | undefined {
  if (p.mimicTargetId) return state.players.find((q) => q.id === p.mimicTargetId);
  if (!p.mimicTargetName) return undefined;
  return state.players.find((q) => q.id !== p.id && q.name === p.mimicTargetName);
}

/** Name shown on the HUD when the stored genome can be used (its owner is alive and not me). */
function mimicReadyName(state: MatchState, me: PlayerState): string | null {
  if (!me.mimicTargetName) return null;
  const copied = mimicCopiedPlayer(state, me);
  return copied && copied.alive && copied.id !== me.id ? me.mimicTargetName : null;
}

export function tryRoleAbility(state: MatchState, actorId: string, opts: RoleAbilityOptions = {}): boolean {
  if (state.phase !== 'playing') return false;
  const p = state.players.find((pl) => pl.id === actorId);
  if (!p || !p.alive || p.inVentId || p.abilityCooldown > 0) return false;

  switch (p.role) {
    case 'wraith': {
      p.cloakTimer = WRAITH_CLOAK_SEC;
      p.abilityCooldown = WRAITH_COOLDOWN_SEC;
      pushEvent(state, { kind: 'ability_vfx', actorId: p.id, vfx: 'cloak', x: p.x, y: p.y });
      return true;
    }
    case 'mimic': {
      // Two steps, as the role card says: [X] next to someone silently copies their genome, [X] again
      // transforms into them. Only the transformation is visible to others.
      const copied = mimicCopiedPlayer(state, p);
      const sampleValid = Boolean(copied && copied.alive && copied.id !== p.id);
      let candidate: PlayerState | null = null;
      let candidateD = Infinity;
      if (opts.mimicSampleId) {
        const t = state.players.find((q) => q.id === opts.mimicSampleId);
        if (t && t.alive && t.id !== p.id && !t.inVentId) {
          const d = Math.hypot(t.x - p.x, t.y - p.y);
          if (d <= MIMIC_SAMPLE_RANGE) {
            candidate = t;
            candidateD = d;
          }
        }
        if (!candidate) return false;
      } else if (!opts.mimicMorphOnly) {
        for (const other of state.players) {
          if (!other.alive || other.id === p.id || other.inVentId) continue;
          const d = Math.hypot(other.x - p.x, other.y - p.y);
          if (d < candidateD && d <= MIMIC_SAMPLE_RANGE) {
            candidateD = d;
            candidate = other;
          }
        }
      }
      const sample =
        candidate !== null &&
        (opts.mimicSampleId !== undefined ||
          !sampleValid ||
          (candidateD < MIMIC_RESAMPLE_RANGE && candidate.id !== p.mimicTargetId));
      if (sample && candidate) {
        p.mimicTargetLook = { ...candidate.look };
        p.mimicTargetName = candidate.name;
        p.mimicTargetId = candidate.id;
        p.abilityCooldown = MIMIC_SAMPLE_COOLDOWN_SEC;
        return true;
      }
      if (!sampleValid || !p.mimicTargetLook || !p.mimicTargetName) return false;
      p.mimicTimer = MIMIC_MORPH_SEC;
      p.abilityCooldown = MIMIC_COOLDOWN_SEC;
      pushEvent(state, { kind: 'ability_vfx', actorId: p.id, vfx: 'morph', x: p.x, y: p.y });
      return true;
    }
    case 'slaughter': {
      p.overdriveTimer = SLAUGHTER_OVERDRIVE_SEC;
      p.abilityCooldown = SLAUGHTER_COOLDOWN_SEC;
      pushEvent(state, { kind: 'ability_vfx', actorId: p.id, vfx: 'morph', x: p.x, y: p.y });
      return true;
    }
    case 'tracker': {
      p.trackerTimer = TRACKER_PULSE_SEC;
      p.abilityCooldown = TRACKER_COOLDOWN_SEC;
      pushEvent(state, { kind: 'ability_vfx', actorId: p.id, vfx: 'radar', x: p.x, y: p.y });
      return true;
    }
    case 'guardian': {
      let ally: PlayerState | null = null;
      let best = 76;
      for (const other of state.players) {
        if (!other.alive || other.id === p.id || other.shielded) continue;
        const d = Math.hypot(other.x - p.x, other.y - p.y);
        if (d < best) {
          best = d;
          ally = other;
        }
      }
      if (!ally) return false;
      ally.shielded = true;
      p.abilityCooldown = GUARDIAN_COOLDOWN_SEC;
      pushEvent(state, { kind: 'ability_vfx', actorId: ally.id, vfx: 'shield', x: ally.x, y: ally.y });
      return true;
    }
    case 'engineer':
      return tryVentAction(state, actorId, false);
    default:
      return false;
  }
}

export function tryReportOrEmergency(state: MatchState, actorId: string): boolean {
  if (state.phase !== 'playing') return false;
  const p = state.players.find((pl) => pl.id === actorId);
  if (!p || !p.alive || p.inVentId) return false;

  // 1. Report nearest corpse
  let nearestBody = null;
  let bestD = REPORT_RANGE;
  for (const b of state.bodies) {
    const d = Math.hypot(b.x - p.x, b.y - p.y);
    if (d <= bestD) {
      bestD = d;
      nearestBody = b;
    }
  }
  if (nearestBody) {
    startMeeting(state, p.id, 'body', nearestBody.victimName);
    return true;
  }

  // 2. Call Emergency Meeting at central station
  if (p.emergenciesLeft <= 0 || state.activeSabotage !== null) return false;
  const map = MAPS[state.mapId];
  const emPos = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
  if (Math.hypot(emPos.x - p.x, emPos.y - p.y) <= EMERGENCY_RANGE) {
    p.emergenciesLeft -= 1;
    startMeeting(state, p.id, 'emergency', null);
    return true;
  }

  return false;
}

export function tryTriggerSabotage(state: MatchState, actorId: string, kind: SabotageKind): boolean {
  if (state.phase !== 'playing') return false;
  const p = state.players.find((pl) => pl.id === actorId);
  if (!p || !isEclipseTeam(p.role)) return false;
  if (state.activeSabotage || state.sabotageCooldown > 0) return false;

  state.activeSabotage = {
    kind,
    timerSec: kind === 'meltdown' ? MELTDOWN_TIMER_SEC : 0,
  };
  state.sabotageCooldown = SABOTAGE_COOLDOWN_SEC;
  pushEvent(state, { kind: 'sabotage_started', sabotage: kind });
  return true;
}

export function tryCloseRoomDoors(state: MatchState, actorId: string, roomId: string): boolean {
  if (state.phase !== 'playing') return false;
  const p = state.players.find((pl) => pl.id === actorId);
  if (!p || !isEclipseTeam(p.role)) return false;
  if ((state.doorCooldowns[roomId] ?? 0) > 0) return false;

  const map = MAPS[state.mapId];
  const matching = map.doors.filter((d) => d.roomId === roomId);
  if (matching.length === 0) return false;

  for (const d of matching) {
    state.closedDoors[d.id] = DOOR_CLOSE_DURATION_SEC;
  }
  state.doorCooldowns[roomId] = DOOR_COOLDOWN_SEC;
  return true;
}

export function tryFixSabotage(state: MatchState, actorId: string): boolean {
  if (state.phase !== 'playing' || !state.activeSabotage) return false;
  const p = state.players.find((pl) => pl.id === actorId);
  if (!p || !p.alive || p.inVentId) return false;

  const map = MAPS[state.mapId];
  const station = map.sabotages.find((s) => s.kind === state.activeSabotage!.kind);
  if (!station) return false;
  const pos = tileCenter(station.col, station.row);
  if (Math.hypot(pos.x - p.x, pos.y - p.y) > INTERACT_RANGE + 20) return false;

  const fixedKind = state.activeSabotage.kind;
  state.activeSabotage = null;
  state.sabotageCooldown = SABOTAGE_COOLDOWN_SEC;
  pushEvent(state, { kind: 'sabotage_fixed', sabotage: fixedKind });
  return true;
}

export function completeTask(state: MatchState, actorId: string, taskId: string): boolean {
  if (state.phase !== 'playing') return false;
  const p = state.players.find((pl) => pl.id === actorId);
  if (!p || ROLES[p.role].team !== 'crew') return false;
  if (!p.assignedTaskIds.includes(taskId) || p.completedTaskIds.includes(taskId)) return false;

  const map = MAPS[state.mapId];
  const st = map.tasks.find((t) => t.id === taskId);
  if (!st) return false;

  // Living players must be near the station; ghosts can complete tasks near the station too
  const pos = tileCenter(st.col, st.row);
  if (Math.hypot(pos.x - p.x, pos.y - p.y) > INTERACT_RANGE + 24) return false;

  p.completedTaskIds.push(taskId);
  if (TASK_TEMPLATES[st.kind].visual && p.alive) {
    p.medScanTimer = 5.5;
  }
  evaluateWinCondition(state);
  return true;
}

export function appendChat(state: MatchState, senderId: string, rawText: string): boolean {
  const p = state.players.find((pl) => pl.id === senderId);
  if (!p) return false;
  const text = rawText.trim().slice(0, 140);
  if (!text) return false;

  state.chat.push({
    id: `msg_${state.nextEventId++}`,
    senderId: p.id,
    senderName: p.name,
    suitId: p.look.suit,
    text,
    ghostOnly: !p.alive,
  });
  if (state.chat.length > 50) {
    state.chat.splice(0, state.chat.length - 50);
  }
  return true;
}

/** Builds a strictly sanitized snapshot for one specific player (ZERO secret leaks!). */
export function buildPublicSnapshot(state: MatchState, viewerId: string, sinceEventId = 0): PublicSnapshot {
  const me = state.players.find((p) => p.id === viewerId) ?? state.players[0]!;
  const viewerIsEclipse = isEclipseTeam(me.role);
  const viewerIsGhost = !me.alive;
  const matchEnded = state.phase === 'ended';

  const springPresetLook = COLLAB_PRESETS[0]!.look;
  const actors: PublicActorView[] = state.players.map((p) => {
    const morphed = p.mimicTimer > 0 && p.mimicTargetLook !== null && p.mimicTargetName !== null;
    const overdriven = p.overdriveTimer > 0;
    const knownAlly = viewerIsEclipse && isEclipseTeam(p.role);
    const showMutated = matchEnded && isEclipseTeam(p.role);

    const view: PublicActorView = {
      id: p.id,
      name: p.name,
      displayName: morphed ? p.mimicTargetName! : p.name,
      trueLook: { ...p.look },
      displayLook: overdriven ? { ...springPresetLook } : morphed ? { ...p.mimicTargetLook! } : { ...p.look },
      alive: p.alive,
      x: p.x,
      y: p.y,
      moving: Math.hypot(p.vx, p.vy) > 4,
      facing: p.facing,
      inVent: p.inVentId !== null,
      scanning: p.scanningTask,
      medScanning: p.medScanTimer > 0,
      cloaked: p.cloakTimer > 0,
      mutatedForm: showMutated,
      shieldedVisible: p.shielded && (p.id === me.id || me.role === 'guardian' || matchEnded),
      knownEclipseAlly: knownAlly,
      emote: p.emote,
    };

    if (matchEnded) {
      view.revealedRole = p.role;
    }
    if (knownAlly && p.id !== me.id) {
      view.badgeText = 'ECLISSI';
    }
    return view;
  });

  // Filter events so private kill cutscenes only go to the killer, the victim, or ghosts
  const recentEvents = state.events.filter((ev) => {
    if (ev.id <= sinceEventId) return false;
    if (ev.kind === 'kill_cutscene') {
      return ev.killerId === me.id || ev.victimId === me.id;
    }
    if (ev.kind === 'shield_broken') {
      return ev.killerId === me.id || ev.targetId === me.id;
    }
    return true;
  });

  // Filter chat so living players NEVER see ghost messages
  const visibleChat = state.chat.filter((c) => !c.ghostOnly || viewerIsGhost || matchEnded);

  return {
    mapId: state.mapId,
    phase: state.phase,
    elapsedSec: state.elapsedSec,
    meId: me.id,
    myRole: me.role,
    myAssignedTasks: state.activeSabotage?.kind === 'comms' && !matchEnded ? [] : [...me.assignedTaskIds],
    myCompletedTasks: [...me.completedTaskIds],
    myKillCooldown: me.killCooldown,
    myAbilityCooldown: me.abilityCooldown,
    myEmergenciesLeft: me.emergenciesLeft,
    myInVentId: me.inVentId,
    myTrackerActive: me.trackerTimer > 0,
    myMimicReadyName: mimicReadyName(state, me),
    taskProgress: state.activeSabotage?.kind === 'comms' && !matchEnded ? -1 : state.taskProgress,
    activeSabotage: state.activeSabotage ? { ...state.activeSabotage } : null,
    sabotageCooldown: state.sabotageCooldown,
    closedDoorIds: Object.keys(state.closedDoors),
    anyCctvActive: state.players.some((p) => p.alive && p.watchingSurveillance),
    sensorLogs: state.sensorLogs,
    actors,
    bodies: state.bodies,
    meeting: state.meeting
      ? {
          callerId: state.meeting.callerId,
          callerName: state.meeting.callerName,
          reason: state.meeting.reason,
          reportedVictimName: state.meeting.reportedVictimName,
          phase: state.meeting.phase,
          timerSec: state.meeting.timerSec,
          votedIds: Object.keys(state.meeting.votes),
          ...(state.meeting.phase === 'result' ? { voteMap: { ...state.meeting.votes } } : {}),
          ejectedId: state.meeting.ejectedId,
          ejectedName: state.meeting.ejectedName,
          ejectedRole: state.settings.confirmEjects || matchEnded ? state.meeting.ejectedRole : null,
          tie: state.meeting.tie,
        }
      : null,
    chat: visibleChat,
    win: state.win ? { ...state.win } : null,
    recentEvents,
  };
}
