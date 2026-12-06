import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/config';
import { MAP_LIST } from '../src/content/maps';
import { abilityShortLabel, isEclipseTeam, RADIAL_LABEL_MAX_CHARS, ROLES } from '../src/content/roles';
import { findTilePath } from '../src/game/botAi';
import { buildNavGrid, isTileWalkable, tileCenter } from '../src/game/collision';
import {
  createMatchState,
  FIRST_KILL_COOLDOWN_MIN_SEC,
  ROLE_REVEAL_SEC,
  tasksPerPlayerFor,
  uniquePlayerNames,
} from '../src/game/setup';
import {
  appendChat,
  buildPublicSnapshot,
  completeTask,
  stepMatch,
  tryKill,
  tryRoleAbility,
  tryTriggerSabotage,
} from '../src/game/simulation';
import type { LobbySlot } from '../src/game/state';
import { castVote, startMeeting, stepMeeting } from '../src/game/voting';

function makeSlots(count: number): LobbySlot[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p_${idx + 1}`,
    name: `Op${idx + 1}`,
    look: {
      suit: 'cobalt',
      pattern: 'none',
      visor: 'cyan',
      helmet: 'none',
      neck: 'none',
      hand: 'none',
      back: 'eva',
    },
    isBot: idx > 0,
    isHost: idx === 0,
  }));
}

describe('ECLIPSE PROTOCOL — Map Architecture & Connectivity', () => {
  for (const map of MAP_LIST) {
    it(`${map.name}: spawn, tasks, vents, sabotages, and surveillance are walkable & reachable`, () => {
      const nav = buildNavGrid(map);
      const closed = new Set<string>();
      const [sc, sr] = map.spawn;

      expect(isTileWalkable(nav, map, sc, sr, closed), `${map.id} spawn walkable`).toBe(true);

      // Emergency station
      const [ec, er] = map.emergencyPos;
      expect(isTileWalkable(nav, map, ec, er, closed), `${map.id} emergency walkable`).toBe(true);
      expect(findTilePath(nav, map, sc, sr, ec, er, closed).length).toBeGreaterThan(0);

      // Surveillance terminal
      expect(
        isTileWalkable(nav, map, map.surveillance.col, map.surveillance.row, closed),
        `${map.id} surveillance walkable`,
      ).toBe(true);
      expect(
        findTilePath(nav, map, sc, sr, map.surveillance.col, map.surveillance.row, closed).length,
      ).toBeGreaterThan(0);

      // Every task station
      for (const t of map.tasks) {
        expect(isTileWalkable(nav, map, t.col, t.row, closed), `${map.id} task ${t.id} walkable`).toBe(true);
        const path = findTilePath(nav, map, sc, sr, t.col, t.row, closed);
        expect(path.length, `${map.id} task ${t.id} reachable`).toBeGreaterThan(0);
      }

      // Every vent
      for (const v of map.vents) {
        expect(isTileWalkable(nav, map, v.col, v.row, closed), `${map.id} vent ${v.id} walkable`).toBe(true);
        const path = findTilePath(nav, map, sc, sr, v.col, v.row, closed);
        expect(path.length, `${map.id} vent ${v.id} reachable`).toBeGreaterThan(0);
      }

      // Every sabotage repair station
      for (const sab of map.sabotages) {
        expect(isTileWalkable(nav, map, sab.col, sab.row, closed), `${map.id} sab ${sab.kind} walkable`).toBe(true);
        const path = findTilePath(nav, map, sc, sr, sab.col, sab.row, closed);
        expect(path.length, `${map.id} sab ${sab.kind} reachable`).toBeGreaterThan(0);
      }
    });
  }
});

describe('ECLIPSE PROTOCOL — Core Simulation, Roles & Security', () => {
  it('validates kills, Quantum Guardian shields, and prevents Crew kills', () => {
    const state = createMatchState(makeSlots(6), { ...DEFAULT_SETTINGS, eclipseCount: 1, specialRoles: false });
    const killer = state.players.find((p) => isEclipseTeam(p.role))!;
    const crewA = state.players.find((p) => !isEclipseTeam(p.role))!;
    const crewB = state.players.find((p) => !isEclipseTeam(p.role) && p.id !== crewA.id)!;

    // Place killer and crewA together at spawn
    killer.killCooldown = 0;
    crewA.x = killer.x + 16;
    crewA.y = killer.y;

    // Crew cannot kill
    expect(tryKill(state, crewA.id)).toBe(false);

    // Protected by Guardian shield -> blocks kill!
    crewB.role = 'guardian';
    crewB.abilityCooldown = 0;
    crewB.x = crewA.x + 12;
    crewB.y = crewA.y;
    expect(tryRoleAbility(state, crewB.id)).toBe(true);
    expect(crewA.shielded).toBe(true);

    expect(tryKill(state, killer.id, crewA.id)).toBe(true);
    expect(crewA.alive).toBe(true);
    expect(crewA.shielded).toBe(false);

    // Second strike after cooldown kills unshielded target and spawns corpse
    killer.killCooldown = 0;
    expect(tryKill(state, killer.id, crewA.id)).toBe(true);
    expect(crewA.alive).toBe(false);
    expect(state.bodies.length).toBe(1);
  });

  it('handles voting ties, ejections, and Anomaly solo victory', () => {
    const state = createMatchState(makeSlots(6), { ...DEFAULT_SETTINGS, eclipseCount: 1, specialRoles: false });
    const anomaly = state.players.find((p) => !isEclipseTeam(p.role))!;
    anomaly.role = 'anomaly';

    startMeeting(state, state.players[0]!.id, 'emergency', null);
    state.meeting!.phase = 'vote';

    // Tie vote -> nobody ejected
    castVote(state, state.players[0]!.id, anomaly.id);
    castVote(state, state.players[1]!.id, state.players[2]!.id);
    for (let i = 2; i < state.players.length; i++) {
      castVote(state, state.players[i]!.id, 'skip');
    }
    // 4 skips > 1 & 1 -> skip wins, nobody ejected
    expect(state.meeting!.ejectedId).toBeNull();

    // Advance meeting timer back to playing, then vote out Anomaly
    stepMeeting(state, 10);
    expect(state.phase).toBe('playing');

    startMeeting(state, state.players[0]!.id, 'emergency', null);
    state.meeting!.phase = 'vote';
    for (const p of state.players) {
      if (p.id === anomaly.id) castVote(state, p.id, 'skip');
      else castVote(state, p.id, anomaly.id);
    }

    expect(state.win?.winner).toBe('neutral');
    expect(state.win?.reason).toBe('anomaly_ejected');
  });

  it('triggers Crew task win and Eclipse meltdown win accurately', () => {
    const state = createMatchState(makeSlots(5), {
      ...DEFAULT_SETTINGS,
      mapId: 'helios',
      eclipseCount: 1,
      tasksPerPlayer: 1,
      specialRoles: false,
    });

    for (const p of state.players) {
      if (ROLES[p.role].team !== 'crew') continue;
      const tid = p.assignedTaskIds[0]!;
      const map = MAP_LIST.find((m) => m.id === 'helios')!;
      const st = map.tasks.find((t) => t.id === tid)!;
      const pos = tileCenter(st.col, st.row);
      p.x = pos.x;
      p.y = pos.y;
      expect(completeTask(state, p.id, tid)).toBe(true);
    }

    expect(state.phase).toBe('ended');
    expect(state.win).toEqual({ winner: 'crew', reason: 'tasks' });

    // Meltdown test
    const state2 = createMatchState(makeSlots(5), { ...DEFAULT_SETTINGS, eclipseCount: 1 });
    const par = state2.players.find((p) => isEclipseTeam(p.role))!;
    state2.sabotageCooldown = 0;
    expect(tryTriggerSabotage(state2, par.id, 'meltdown')).toBe(true);
    stepMatch(state2, new Map(), 45);
    expect(state2.phase).toBe('ended');
    expect(state2.win).toEqual({ winner: 'eclipse', reason: 'meltdown' });
  });

  it('never leaks hidden Parasite roles or ghost chat in Crew snapshots', () => {
    const state = createMatchState(makeSlots(6), { ...DEFAULT_SETTINGS, eclipseCount: 2 });
    const crewViewer = state.players.find((p) => ROLES[p.role].team === 'crew')!;
    const ghostCrew = state.players.find((p) => ROLES[p.role].team === 'crew' && p.id !== crewViewer.id)!;
    ghostCrew.alive = false;
    appendChat(state, ghostCrew.id, 'Messaggio segreto dallo spettro');

    const snap = buildPublicSnapshot(state, crewViewer.id, 0);
    for (const act of snap.actors) {
      expect(act.knownEclipseAlly).toBe(false);
      expect(act.revealedRole).toBeUndefined();
    }
    expect(snap.chat.length).toBe(0);
  });
});

describe('ECLIPSE PROTOCOL — Match setup pacing & identity', () => {
  it('makes duplicate names unique (humans keep theirs first) and respects the 14-char limit', () => {
    expect(uniquePlayerNames([
      { name: 'Operativo', isBot: true },
      { name: 'Operativo', isBot: false },
      { name: 'operativo', isBot: true },
      { name: '  ', isBot: true },
      { name: 'Comandante Lun', isBot: true },
      { name: 'Comandante Lun', isBot: true },
    ])).toEqual(['Operativo 2', 'Operativo', 'operativo 3', 'Operativo 4', 'Comandante Lun', 'Comandante L 2']);
    const state = createMatchState(
      makeSlots(8).map((s) => ({ ...s, name: 'Operativo' })),
      { ...DEFAULT_SETTINGS, mapId: 'helios' },
    );
    expect(new Set(state.players.map((p) => p.name)).size).toBe(8);
    expect(state.players[0]!.name).toBe('Operativo');
  });

  it('opening kill cooldown counts from the end of the role reveal and staggers the second Parasite bot', () => {
    for (let i = 0; i < 20; i++) {
      const state = createMatchState(makeSlots(8), { ...DEFAULT_SETTINGS, mapId: 'helios', eclipseCount: 2, killCooldownSec: 10 });
      const eclipse = state.players.filter((p) => isEclipseTeam(p.role));
      expect(eclipse).toHaveLength(2);
      const cds = eclipse.map((p) => p.killCooldown).sort((a, b) => a - b);
      expect(cds[0]).toBeGreaterThanOrEqual(ROLE_REVEAL_SEC + FIRST_KILL_COOLDOWN_MIN_SEC);
      if (eclipse.every((p) => p.isBot)) expect(cds[1]! - cds[0]!).toBeGreaterThanOrEqual(6);
    }
    const slow = createMatchState(makeSlots(8), { ...DEFAULT_SETTINGS, mapId: 'helios', killCooldownSec: 40 });
    for (const p of slow.players.filter((q) => isEclipseTeam(q.role))) {
      expect(p.killCooldown).toBeGreaterThanOrEqual(ROLE_REVEAL_SEC + 40);
    }
  });

  it('scales tasks per crewmate with the map size (5 in the lobby -> 7 on a 112x76 station)', () => {
    for (const map of MAP_LIST) {
      expect(tasksPerPlayerFor({ tasksPerPlayer: 5 }, map)).toBe(Math.min(7, map.tasks.length));
      const state = createMatchState(makeSlots(8), { ...DEFAULT_SETTINGS, mapId: map.id, tasksPerPlayer: 5 });
      for (const p of state.players) expect(p.assignedTaskIds).toHaveLength(tasksPerPlayerFor({ tasksPerPlayer: 5 }, map));
    }
    expect(tasksPerPlayerFor({ tasksPerPlayer: 5 }, { cols: 60, rows: 70, tasks: new Array(30).fill(null) })).toBe(5);
  });

  it('a Mutaforma among players with the same name still samples and transforms (genome tied to the id)', () => {
    const state = createMatchState(makeSlots(3), { ...DEFAULT_SETTINGS, mapId: 'helios', specialRoles: false, eclipseCount: 1 });
    const [mimic, a, b] = state.players;
    mimic!.role = 'mimic';
    a!.role = 'operative';
    b!.role = 'operative';
    // Names as an older host would have sent them: all identical.
    for (const p of state.players) p.name = 'Operativo';
    a!.x = mimic!.x + 30;
    a!.y = mimic!.y;
    b!.x = mimic!.x + 3000;
    b!.y = mimic!.y + 3000;
    mimic!.abilityCooldown = 0;
    expect(tryRoleAbility(state, mimic!.id)).toBe(true); // sample
    expect(mimic!.mimicTargetId).toBe(a!.id);
    expect(mimic!.mimicTimer).toBe(0);
    expect(buildPublicSnapshot(state, mimic!.id).myMimicReadyName).toBe('Operativo');
    mimic!.abilityCooldown = 0;
    expect(tryRoleAbility(state, mimic!.id)).toBe(true); // transform
    expect(mimic!.mimicTimer).toBeGreaterThan(0);
    // The copied player dies: the genome is spent, no "ready" name from another living namesake.
    mimic!.mimicTimer = 0;
    a!.alive = false;
    expect(buildPublicSnapshot(state, mimic!.id).myMimicReadyName).toBeNull();
  });
});

describe('ECLIPSE PROTOCOL — HUD labels', () => {
  it('every role ability label fits the radial button', () => {
    for (const role of Object.keys(ROLES) as (keyof typeof ROLES)[]) {
      const label = abilityShortLabel(role);
      expect(label.length, `${role}: ${label}`).toBeLessThanOrEqual(RADIAL_LABEL_MAX_CHARS);
    }
    expect(ROLES.slaughter.abilityLabel).toBe('FURIA');
  });
});
