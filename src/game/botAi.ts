import {
  BASE_CREW_VISION,
  BASE_ECLIPSE_VISION,
  BLACKOUT_VISION_MUL,
  INTERACT_RANGE,
  KILL_RANGE,
  REPORT_RANGE,
  TILE_SIZE,
} from '../config';
import { MAPS } from '../content/maps';
import type { MapDef } from '../content/maps/types';
import { isEclipseTeam, ROLES } from '../content/roles';
import { getRoomAtWorld, hasLineOfSight, isTileWalkable, tileCenter, worldToTile, type NavGrid } from './collision';
import {
  appendChat,
  completeTask,
  getMapNav,
  triggerEmote,
  tryFixSabotage,
  tryKill,
  tryReportOrEmergency,
  tryRoleAbility,
  tryTriggerSabotage,
  tryVentAction,
} from './simulation';
import type { MatchState, PlayerInputCmd, PlayerState } from './state';
import { castVote } from './voting';

type BotMemory = {
  targetCol: number;
  targetRow: number;
  path: { col: number; row: number }[];
  repathTimer: number;
  workTimer: number;
  workingTaskId: string | null;
  lastRoomName: string;
  /** actorId -> { name, x, y, roomName, seenAtSec } */
  sightings: Map<string, { id: string; name: string; x: number; y: number; room: string; at: number }>;
  accusedId: string | null;
  hasSpokenInMeeting: boolean;
  speakDelay: number;
  voteDelay: number;
  ventStayTimer: number;
};

/** Fast BFS pathfinder on the 72x50 tile grid (~3,600 tiles, < 0.2ms!). */
export function findTilePath(
  nav: NavGrid,
  map: MapDef,
  startCol: number,
  startRow: number,
  goalCol: number,
  goalRow: number,
  closedDoors: ReadonlySet<string>,
): { col: number; row: number }[] {
  const cols = nav.cols;
  const rows = nav.rows;
  if (startCol === goalCol && startRow === goalRow) return [];

  const total = cols * rows;
  const visited = new Uint8Array(total);
  const parent = new Int32Array(total).fill(-1);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const sIdx = startRow * cols + startCol;
  const gIdx = goalRow * cols + goalCol;
  if (sIdx < 0 || sIdx >= total || gIdx < 0 || gIdx >= total) return [];

  visited[sIdx] = 1;
  queue[tail++] = sIdx;

  const dirs: readonly [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  let found = false;
  while (head < tail) {
    const cur = queue[head++]!;
    if (cur === gIdx) {
      found = true;
      break;
    }
    const cx = cur % cols;
    const cy = Math.floor(cur / cols);

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx <= 0 || ny <= 0 || nx >= cols - 1 || ny >= rows - 1) continue;
      const nIdx = ny * cols + nx;
      if (visited[nIdx]) continue;
      if (nIdx !== gIdx && !isTileWalkable(nav, map, nx, ny, closedDoors)) continue;
      visited[nIdx] = 1;
      parent[nIdx] = cur;
      queue[tail++] = nIdx;
    }
  }

  if (!found) return [];

  const out: { col: number; row: number }[] = [];
  let trace = gIdx;
  while (trace !== -1 && trace !== sIdx) {
    out.push({ col: trace % cols, row: Math.floor(trace / cols) });
    trace = parent[trace] ?? -1;
  }
  out.reverse();
  return out;
}

export class BotDirector {
  private readonly mem = new Map<string, BotMemory>();
  private lastPhase: MatchState['phase'] = 'playing';

  reset(): void {
    this.mem.clear();
    this.lastPhase = 'playing';
  }

  private getMem(bot: PlayerState): BotMemory {
    let m = this.mem.get(bot.id);
    if (!m) {
      const tile = worldToTile(bot.x, bot.y);
      m = {
        targetCol: tile.col,
        targetRow: tile.row,
        path: [],
        repathTimer: 0,
        workTimer: 0,
        workingTaskId: null,
        lastRoomName: 'Centrale',
        sightings: new Map(),
        accusedId: null,
        hasSpokenInMeeting: false,
        speakDelay: 1.5 + Math.random() * 6,
        voteDelay: 2.5 + Math.random() * 8,
        ventStayTimer: 0,
      };
      this.mem.set(bot.id, m);
    }
    return m;
  }

  update(state: MatchState, inputs: Map<string, PlayerInputCmd>, dt: number): void {
    const map = MAPS[state.mapId];
    const nav = getMapNav(state.mapId);
    const closedSet = new Set(Object.keys(state.closedDoors));

    // Detect transition into meeting to prime bot chat/voting timers
    if (state.phase === 'meeting' && this.lastPhase !== 'meeting') {
      for (const p of state.players) {
        if (!p.isBot) continue;
        const m = this.getMem(p);
        m.hasSpokenInMeeting = false;
        m.speakDelay = 1.4 + Math.random() * Math.max(3, state.settings.discussSec * 0.65);
        m.voteDelay = 1.2 + Math.random() * 6.5;
      }
    }
    this.lastPhase = state.phase;

    if (state.phase === 'ended') return;

    if (state.phase === 'meeting') {
      this.stepMeetingBots(state, dt);
      return;
    }

    for (const bot of state.players) {
      if (!bot.isBot) continue;
      const m = this.getMem(bot);

      const rm = getRoomAtWorld(nav, map, bot.x, bot.y);
      if (rm) m.lastRoomName = rm.name;

      // Record visual sightings for alibis & accusations
      if (bot.alive) {
        const vision = isEclipseTeam(bot.role)
          ? BASE_ECLIPSE_VISION * state.settings.eclipseVisionMul
          : BASE_CREW_VISION *
            state.settings.crewVisionMul *
            (state.activeSabotage?.kind === 'blackout' ? BLACKOUT_VISION_MUL : 1);

        for (const other of state.players) {
          if (other.id === bot.id || !other.alive || other.inVentId || other.cloakTimer > 0) continue;
          const d = Math.hypot(other.x - bot.x, other.y - bot.y);
          if (d <= vision && hasLineOfSight(nav, map, bot.x, bot.y, other.x, other.y, closedSet)) {
            const seenName = other.mimicTimer > 0 && other.mimicTargetName ? other.mimicTargetName : other.name;
            const seenId =
              other.mimicTimer > 0 && other.mimicTargetName
                ? (state.players.find((pl) => pl.name === other.mimicTargetName)?.id ?? other.id)
                : other.id;
            const orm = getRoomAtWorld(nav, map, other.x, other.y);
            m.sightings.set(seenId, {
              id: seenId,
              name: seenName,
              x: other.x,
              y: other.y,
              room: orm ? orm.name : 'corridoio',
              at: state.elapsedSec,
            });
          }
        }

        // Check for nearby corpses!
        for (const body of state.bodies) {
          const d = Math.hypot(body.x - bot.x, body.y - bot.y);
          if (d <= REPORT_RANGE * 1.65 && hasLineOfSight(nav, map, bot.x, bot.y, body.x, body.y, closedSet)) {
            if (!isEclipseTeam(bot.role) || Math.random() < 0.08) {
              if (d <= REPORT_RANGE) {
                // Find if anyone was spotted near this body in the last 14 seconds!
                m.accusedId = null;
                for (const s of m.sightings.values()) {
                  if (s.id === body.victimId) continue;
                  if (state.elapsedSec - s.at < 14 && Math.hypot(s.x - body.x, s.y - body.y) < 220) {
                    m.accusedId = s.id;
                    break;
                  }
                }
                if (tryReportOrEmergency(state, bot.id)) return;
              } else {
                const bt = worldToTile(body.x, body.y);
                m.targetCol = bt.col;
                m.targetRow = bt.row;
                m.repathTimer = 0;
              }
            }
          }
        }
      }

      if (isEclipseTeam(bot.role)) {
        this.stepEclipseBot(state, map, nav, closedSet, bot, m, inputs, dt);
      } else {
        this.stepCrewBot(state, map, nav, closedSet, bot, m, inputs, dt);
      }
    }
  }

  private stepCrewBot(
    state: MatchState,
    map: MapDef,
    nav: NavGrid,
    closedSet: ReadonlySet<string>,
    bot: PlayerState,
    m: BotMemory,
    inputs: Map<string, PlayerInputCmd>,
    dt: number,
  ): void {
    // Ghosts finish remaining tasks smoothly
    if (!bot.alive) {
      const nextTask = bot.assignedTaskIds.find((id) => !bot.completedTaskIds.includes(id));
      if (!nextTask) {
        inputs.set(bot.id, { dx: 0, dy: 0 });
        return;
      }
      const st = map.tasks.find((t) => t.id === nextTask);
      if (!st) return;
      const pos = tileCenter(st.col, st.row);
      const dx = pos.x - bot.x;
      const dy = pos.y - bot.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 28) {
        m.workTimer += dt;
        if (m.workTimer >= 2.8) {
          m.workTimer = 0;
          completeTask(state, bot.id, nextTask);
        }
        inputs.set(bot.id, { dx: 0, dy: 0 });
      } else {
        inputs.set(bot.id, { dx: dx / dist, dy: dy / dist });
      }
      return;
    }

    // Use Crew special abilities opportunistically
    if (bot.abilityCooldown <= 0 && Math.random() < 0.015) {
      if (bot.role === 'tracker' || bot.role === 'guardian') {
        tryRoleAbility(state, bot.id);
      }
    }

    // Priority 1: Rush to repair active sabotage (Meltdown or Blackout)
    if (state.activeSabotage && (state.activeSabotage.kind === 'meltdown' || Math.random() < 0.65)) {
      const sab = map.sabotages.find((s) => s.kind === state.activeSabotage!.kind);
      if (sab) {
        const pos = tileCenter(sab.col, sab.row);
        if (Math.hypot(pos.x - bot.x, pos.y - bot.y) <= INTERACT_RANGE) {
          m.workTimer += dt;
          inputs.set(bot.id, { dx: 0, dy: 0, scanningTask: true });
          if (m.workTimer >= 2.2) {
            m.workTimer = 0;
            tryFixSabotage(state, bot.id);
          }
          return;
        }
        this.navigateToward(map, nav, closedSet, bot, m, sab.col, sab.row, inputs, dt);
        return;
      }
    }

    // Priority 2: Work on assigned tasks
    const pendingTasks = bot.assignedTaskIds.filter((id) => !bot.completedTaskIds.includes(id));
    if (pendingTasks.length > 0 && ROLES[bot.role].team === 'crew') {
      const chosenId = m.workingTaskId && pendingTasks.includes(m.workingTaskId) ? m.workingTaskId : pendingTasks[0]!;
      m.workingTaskId = chosenId;
      const st = map.tasks.find((t) => t.id === chosenId);
      if (st) {
        const pos = tileCenter(st.col, st.row);
        if (Math.hypot(pos.x - bot.x, pos.y - bot.y) <= INTERACT_RANGE * 0.8) {
          m.workTimer += dt;
          inputs.set(bot.id, { dx: 0, dy: 0, scanningTask: true });
          if (m.workTimer >= 3.2) {
            m.workTimer = 0;
            m.workingTaskId = null;
            completeTask(state, bot.id, chosenId);
            if (Math.random() < 0.45) {
              triggerEmote(state, bot.id, Math.random() < 0.5 ? 'wave' : 'dance');
            }
          }
          return;
        }
        this.navigateToward(map, nav, closedSet, bot, m, st.col, st.row, inputs, dt);
        return;
      }
    }

    // Priority 3: Patrol rooms or check surveillance
    this.patrolRooms(map, nav, closedSet, bot, m, inputs, dt);
  }

  private stepEclipseBot(
    state: MatchState,
    map: MapDef,
    nav: NavGrid,
    closedSet: ReadonlySet<string>,
    bot: PlayerState,
    m: BotMemory,
    inputs: Map<string, PlayerInputCmd>,
    dt: number,
  ): void {
    if (!bot.alive) {
      inputs.set(bot.id, { dx: 0, dy: 0 });
      return;
    }

    // Handle vent escape state
    if (bot.inVentId) {
      m.ventStayTimer -= dt;
      if (m.ventStayTimer <= 0) {
        tryVentAction(state, bot.id, Math.random() < 0.75);
        if (bot.inVentId) tryVentAction(state, bot.id, false);
      }
      inputs.set(bot.id, { dx: 0, dy: 0 });
      return;
    }

    // Trigger strategic sabotage occasionally
    if (!state.activeSabotage && state.sabotageCooldown <= 0 && Math.random() < 0.018) {
      const kinds = ['blackout', 'meltdown', 'comms'] as const;
      const pick = kinds[Math.floor(Math.random() * kinds.length)]!;
      tryTriggerSabotage(state, bot.id, pick);
    }

    // Use Wraith or Mimic ability before hunting
    if (bot.abilityCooldown <= 0 && bot.killCooldown < 4 && Math.random() < 0.025) {
      tryRoleAbility(state, bot.id);
    }

    // Hunt isolated targets when kill is ready!
    if (bot.killCooldown <= 0) {
      let bestPrey: PlayerState | null = null;
      let bestDist = 220;

      for (const cand of state.players) {
        if (!cand.alive || isEclipseTeam(cand.role) || cand.inVentId) continue;
        const d = Math.hypot(cand.x - bot.x, cand.y - bot.y);
        if (d < bestDist) {
          // Check if another living Crewmate is watching nearby!
          const witnesses = state.players.some(
            (w) =>
              w.alive &&
              w.id !== bot.id &&
              w.id !== cand.id &&
              !isEclipseTeam(w.role) &&
              Math.hypot(w.x - cand.x, w.y - cand.y) < 230 &&
              hasLineOfSight(nav, map, w.x, w.y, cand.x, cand.y, closedSet),
          );
          if (!witnesses || bot.cloakTimer > 0 || state.activeSabotage?.kind === 'blackout') {
            bestDist = d;
            bestPrey = cand;
          }
        }
      }

      if (bestPrey) {
        if (bestDist <= KILL_RANGE * 0.92 && tryKill(state, bot.id, bestPrey.id)) {
          // Try hopping into a nearby vent right after a kill if unseen!
          if (tryVentAction(state, bot.id, false)) {
            m.ventStayTimer = 2.2;
          }
          return;
        }
        const pt = worldToTile(bestPrey.x, bestPrey.y);
        this.navigateToward(map, nav, closedSet, bot, m, pt.col, pt.row, inputs, dt);
        return;
      }
    }

    // Blend in by patrolling and faking task scans
    if (m.workTimer > 0) {
      m.workTimer -= dt;
      inputs.set(bot.id, { dx: 0, dy: 0, scanningTask: true });
      return;
    }

    const arrived = this.patrolRooms(map, nav, closedSet, bot, m, inputs, dt);
    if (arrived && Math.random() < 0.5) {
      m.workTimer = 2.0 + Math.random() * 2.0;
    }
  }

  private patrolRooms(
    map: MapDef,
    nav: NavGrid,
    closedSet: ReadonlySet<string>,
    bot: PlayerState,
    m: BotMemory,
    inputs: Map<string, PlayerInputCmd>,
    dt: number,
  ): boolean {
    const targetCenter = tileCenter(m.targetCol, m.targetRow);
    if (Math.hypot(targetCenter.x - bot.x, targetCenter.y - bot.y) < 30 || m.path.length === 0) {
      const station = map.tasks[Math.floor(Math.random() * map.tasks.length)]!;
      m.targetCol = station.col;
      m.targetRow = station.row;
      m.repathTimer = 0;
      return true;
    }
    this.navigateToward(map, nav, closedSet, bot, m, m.targetCol, m.targetRow, inputs, dt);
    return false;
  }

  private navigateToward(
    map: MapDef,
    nav: NavGrid,
    closedSet: ReadonlySet<string>,
    bot: PlayerState,
    m: BotMemory,
    goalCol: number,
    goalRow: number,
    inputs: Map<string, PlayerInputCmd>,
    dt: number,
  ): void {
    m.repathTimer -= dt;
    if (m.repathTimer <= 0 || m.targetCol !== goalCol || m.targetRow !== goalRow || m.path.length === 0) {
      m.targetCol = goalCol;
      m.targetRow = goalRow;
      const cur = worldToTile(bot.x, bot.y);
      m.path = findTilePath(nav, map, cur.col, cur.row, goalCol, goalRow, closedSet);
      m.repathTimer = 0.85 + Math.random() * 0.35;
    }

    const nextNode = m.path[0];
    if (!nextNode) {
      inputs.set(bot.id, { dx: 0, dy: 0 });
      return;
    }

    const wp = tileCenter(nextNode.col, nextNode.row);
    const dx = wp.x - bot.x;
    const dy = wp.y - bot.y;
    const dist = Math.hypot(dx, dy);
    if (dist < TILE_SIZE * 0.45) {
      m.path.shift();
    }
    if (dist > 1) {
      inputs.set(bot.id, { dx: dx / dist, dy: dy / dist });
    } else {
      inputs.set(bot.id, { dx: 0, dy: 0 });
    }
  }

  private stepMeetingBots(state: MatchState, dt: number): void {
    const meeting = state.meeting;
    if (!meeting) return;

    for (const bot of state.players) {
      if (!bot.isBot || !bot.alive) continue;
      const m = this.getMem(bot);

      if (meeting.phase === 'discuss' && !m.hasSpokenInMeeting) {
        m.speakDelay -= dt;
        if (m.speakDelay <= 0) {
          m.hasSpokenInMeeting = true;
          const line = this.composeBotChat(state, bot, m);
          if (line) appendChat(state, bot.id, line);
        }
      }

      if (meeting.phase === 'vote' && meeting.votes[bot.id] === undefined) {
        m.voteDelay -= dt;
        if (m.voteDelay <= 0) {
          const choice = this.chooseBotVote(state, bot, m);
          castVote(state, bot.id, choice);
        }
      }
    }
  }

  private composeBotChat(state: MatchState, bot: PlayerState, m: BotMemory): string | null {
    if (isEclipseTeam(bot.role)) {
      const alibis = [
        `Ero in ${m.lastRoomName} a calibrare i terminali.`,
        `Nessun movimento anomalo vicino a ${m.lastRoomName}. Dove era il corpo?`,
        `Controlliamo chi non si è visto ai sensori, io ero in ${m.lastRoomName}.`,
      ];
      return alibis[Math.floor(Math.random() * alibis.length)]!;
    }

    if (m.accusedId) {
      const suspect = state.players.find((p) => p.id === m.accusedId);
      if (suspect && suspect.alive) {
        return `Attenzione: ho visto ${suspect.name} allontanarsi proprio dalla zona della vittima!`;
      }
    }

    const recent = [...m.sightings.values()].find((s) => state.elapsedSec - s.at < 18);
    if (recent && Math.random() < 0.65) {
      return `Ero in ${m.lastRoomName}, poco fa ho incrociato ${recent.name} verso ${recent.room}.`;
    }

    if (Math.random() < 0.55) {
      return `Io stavo completando i protocolli in ${m.lastRoomName}. Qualcuno ha indizi dai sensori o CCTV?`;
    }
    return null;
  }

  private chooseBotVote(state: MatchState, bot: PlayerState, m: BotMemory): string | 'skip' {
    const livingOthers = state.players.filter((p) => p.alive && p.id !== bot.id);
    if (livingOthers.length === 0) return 'skip';

    if (bot.role === 'anomaly') {
      // Anomaly wants chaos or self-suspicion
      return 'skip';
    }

    if (isEclipseTeam(bot.role)) {
      const nonAllies = livingOthers.filter((p) => !isEclipseTeam(p.role));
      if (nonAllies.length > 0 && Math.random() < 0.65) {
        return nonAllies[Math.floor(Math.random() * nonAllies.length)]!.id;
      }
      return 'skip';
    }

    // Crew bot: if it has a direct witness accusation, vote them!
    if (m.accusedId) {
      const suspect = livingOthers.find((p) => p.id === m.accusedId);
      if (suspect) return suspect.id;
    }

    // Check if another Crewmate accused someone in chat!
    for (const msg of state.chat) {
      if (msg.ghostOnly) continue;
      for (const cand of livingOthers) {
        if (msg.text.includes(`visto ${cand.name} allontanarsi`)) {
          if (Math.random() < 0.75) return cand.id;
        }
      }
    }

    return Math.random() < 0.78 ? 'skip' : livingOthers[Math.floor(Math.random() * livingOthers.length)]!.id;
  }
}
