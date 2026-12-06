import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, KILL_RANGE, TILE_SIZE } from '../src/config';
import { MAP_LIST, MAPS } from '../src/content/maps';
import type { MapDef } from '../src/content/maps/types';
import { isEclipseTeam, ROLES } from '../src/content/roles';
import {
  BotDirector,
  findTilePath,
  hasWalkableClearance,
  smoothTilePath,
  suitFamilyOf,
} from '../src/game/botAi';
import { buildNavGrid, hasLineOfSight, isTileWalkable, tileCenter, worldToTile, type NavGrid } from '../src/game/collision';
import { createMatchState, ROLE_REVEAL_SEC } from '../src/game/setup';
import { appendChat, getMapNav, stepMatch, tryKill, tryRoleAbility, tryVentAction } from '../src/game/simulation';
import type { LobbySlot, MatchState, PlayerInputCmd, PlayerState } from '../src/game/state';
import { startMeeting } from '../src/game/voting';
import type { MatchSettings, RoleId } from '../src/types';

const SUITS = ['cobalt', 'crimson', 'emerald', 'amber', 'titanium', 'cyan', 'lime', 'gold', 'indigo', 'coral'];

function slots(spec: readonly boolean[]): LobbySlot[] {
  return spec.map((isBot, idx) => ({
    id: `p${idx}`,
    name: `Op${idx}`,
    look: { suit: SUITS[idx % SUITS.length]!, pattern: 'none', visor: 'cyan', helmet: 'none', neck: 'none', hand: 'none', back: 'eva' },
    isBot,
    isHost: idx === 0,
  }));
}

function makeState(spec: readonly boolean[], roles: readonly RoleId[], extra: Partial<MatchSettings> = {}): MatchState {
  const state = createMatchState(slots(spec), {
    ...DEFAULT_SETTINGS,
    mapId: 'helios',
    specialRoles: false,
    eclipseCount: 1,
    discussSec: 6,
    voteSec: 15,
    ...extra,
  });
  state.players.forEach((p, i) => {
    p.role = roles[i]!;
    p.killCooldown = 30;
    p.abilityCooldown = 30;
  });
  state.sabotageCooldown = 999;
  // Scenario tests play mid-match: past the role reveal and the opening no-hunt window.
  state.elapsedSec = 60;
  return state;
}

function place(p: PlayerState, x: number, y: number): void {
  p.x = x;
  p.y = y;
}

/** Tiny synthetic map: two rooms joined by a corridor with a door, and a crate block in room A. */
function synthMap(): MapDef {
  const room = (id: string, name: string, col: number): MapDef['rooms'][number] => ({
    id,
    name,
    col,
    row: 1,
    w: 12,
    h: 12,
    floor: 'deck_metal',
    surface: 'step_metal',
    tint: 0,
    tintAlt: 0,
    lightColor: 0,
  });
  return {
    id: 'helios',
    name: 'TEST',
    subtitle: '',
    mechanicSummary: '',
    cols: 30,
    rows: 15,
    backdrop: 'space_eclipse',
    wallPalette: { voidBg: 0, wallTop: 0, wallTopTrim: 0, wallFace: 0, wallFaceDark: 0, baseboard: 0 },
    spawn: [3, 3],
    emergencyPos: [3, 3],
    surveillance: { kind: 'cctv', label: '', col: 3, row: 3, roomName: 'Stanza A' },
    cameras: [],
    sensors: [],
    rooms: [room('a', 'Stanza A', 1), room('b', 'Stanza B', 17)],
    corridors: [{ col: 13, row: 6, w: 4, h: 1 }],
    doors: [{ id: 'd_b', roomId: 'b', col: 14, row: 6, w: 1, h: 1, orientation: 'v' }],
    vents: [],
    tasks: [],
    sabotages: [],
    props: [
      { kind: 'cargo_crate', col: 6, row: 4, w: 2, h: 5, solid: true },
      { kind: 'cargo_crate', col: 5, row: 10, w: 1, h: 1, solid: true },
    ],
  };
}

function assertValidPath(nav: NavGrid, map: MapDef, sc: number, sr: number, path: { col: number; row: number }[], label: string): void {
  let pc = sc;
  let pr = sr;
  for (const step of path) {
    const dc = step.col - pc;
    const dr = step.row - pr;
    expect(Math.abs(dc) <= 1 && Math.abs(dr) <= 1 && (dc !== 0 || dr !== 0), `${label}: adjacent step`).toBe(true);
    expect(isTileWalkable(nav, map, step.col, step.row), `${label}: walkable ${step.col},${step.row}`).toBe(true);
    if (dc !== 0 && dr !== 0) {
      expect(isTileWalkable(nav, map, pc + dc, pr), `${label}: no corner cut`).toBe(true);
      expect(isTileWalkable(nav, map, pc, pr + dr), `${label}: no corner cut`).toBe(true);
    }
    pc = step.col;
    pr = step.row;
  }
}

function runTicks(
  director: BotDirector,
  state: MatchState,
  inputs: Map<string, PlayerInputCmd>,
  maxTicks: number,
  until: () => boolean,
): number {
  for (let i = 0; i < maxTicks; i++) {
    director.update(state, inputs, 0.05);
    stepMatch(state, inputs, 0.05);
    if (until()) return i + 1;
  }
  return -1;
}

/**
 * Finds a kill spot P on a real map with one witness tile that has clear LOS and one tile that is within
 * vision distance but behind a wall.
 */
function findWitnessGeometry(map: MapDef): { P: { x: number; y: number }; seen: { x: number; y: number }; hidden: { x: number; y: number } } | null {
  const nav = buildNavGrid(map);
  const open = (c: number, r: number): boolean => {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (!isTileWalkable(nav, map, c + dc, r + dr)) return false;
    return true;
  };
  for (let row = 2; row < map.rows - 2; row += 2) {
    for (let col = 2; col < map.cols - 2; col += 2) {
      if (!open(col, row) || nav.roomIdx[row * nav.cols + col]! < 0) continue;
      const P = tileCenter(col, row);
      let seen: { x: number; y: number } | null = null;
      let hidden: { x: number; y: number } | null = null;
      for (let dr = -6; dr <= 6 && (!seen || !hidden); dr++) {
        for (let dc = -6; dc <= 6; dc++) {
          const c = col + dc;
          const r = row + dr;
          if (!open(c, r)) continue;
          const q = tileCenter(c, r);
          const d = Math.hypot(q.x - P.x, q.y - P.y);
          if (d < TILE_SIZE * 3 || d > 150) continue;
          const los = hasLineOfSight(nav, map, q.x, q.y, P.x, P.y);
          if (los && !seen) seen = q;
          if (!los && !hidden) hidden = q;
        }
      }
      if (seen && hidden) return { P, seen, hidden };
    }
  }
  return null;
}

// ════════════════════════════════════════════════════════════════════════════════════════════════

describe('Bot navigation — A* 8 direzioni + smoothing', () => {
  const map = synthMap();
  const nav = buildNavGrid(map);
  const none = new Set<string>();

  it('finds an 8-directional path that never cuts wall corners', () => {
    const path = findTilePath(nav, map, 3, 3, 10, 11, none);
    expect(path.length).toBeGreaterThan(0);
    expect(path[path.length - 1]).toEqual({ col: 10, row: 11 });
    assertValidPath(nav, map, 3, 3, path, 'synthetic');
    const diagonals = path.filter((s, i) => {
      const prev = i === 0 ? { col: 3, row: 3 } : path[i - 1]!;
      return s.col !== prev.col && s.row !== prev.row;
    });
    expect(diagonals.length).toBeGreaterThan(0);
    // Octile optimal length is shorter than a 4-dir Manhattan route.
    expect(path.length).toBeLessThan(7 + 8);
  });

  it('refuses a diagonal squeeze past a single blocking tile', () => {
    // Solid crate at (5,10): going (4,10) -> (5,11) diagonally would clip its corner.
    const path = findTilePath(nav, map, 4, 10, 5, 11, none);
    expect(path).toEqual([
      { col: 4, row: 11 },
      { col: 5, row: 11 },
    ]);
  });

  it('respects closed doors', () => {
    expect(findTilePath(nav, map, 3, 6, 22, 6, none).length).toBeGreaterThan(0);
    expect(findTilePath(nav, map, 3, 6, 22, 6, new Set(['d_b']))).toEqual([]);
  });

  it('smoothing collapses staircases into straight legs that stay clear of walls', () => {
    const open = findTilePath(nav, map, 2, 2, 11, 3, none);
    const startOpen = tileCenter(2, 2);
    const smoothOpen = smoothTilePath(nav, map, startOpen.x, startOpen.y, open, none);
    expect(open.length).toBeGreaterThanOrEqual(9);
    expect(smoothOpen.length).toBe(1);

    const around = findTilePath(nav, map, 3, 6, 11, 6, none);
    const start = tileCenter(3, 6);
    const smooth = smoothTilePath(nav, map, start.x, start.y, around, none);
    expect(smooth.length).toBeGreaterThan(1);
    expect(smooth.length).toBeLessThan(around.length);
    let ax = start.x;
    let ay = start.y;
    for (const wp of smooth) {
      expect(hasWalkableClearance(nav, map, ax, ay, wp.x, wp.y, none)).toBe(true);
      ax = wp.x;
      ay = wp.y;
    }
    const goal = tileCenter(11, 6);
    expect(smooth[smooth.length - 1]).toEqual(goal);
  });

  for (const m of MAP_LIST) {
    it(`${m.name}: every one of the 10 spawn points reaches every task (fast, valid, smoothable)`, () => {
      const mnav = buildNavGrid(m);
      const centre = tileCenter(m.spawn[0], m.spawn[1]);
      let queries = 0;
      let rawTotal = 0;
      let smoothTotal = 0;
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2;
        const sx = centre.x + Math.cos(ang) * 46;
        const sy = centre.y + Math.sin(ang) * 46 * 0.72;
        const s = worldToTile(sx, sy);
        expect(isTileWalkable(mnav, m, s.col, s.row), `${m.id} spawn ${i} walkable`).toBe(true);
        for (const t of m.tasks) {
          const path = findTilePath(mnav, m, s.col, s.row, t.col, t.row, new Set());
          queries++;
          if (s.col === t.col && s.row === t.row) continue;
          expect(path.length, `${m.id} spawn ${i} -> ${t.id}`).toBeGreaterThan(0);
          assertValidPath(mnav, m, s.col, s.row, path, `${m.id} ${t.id}`);
          const smooth = smoothTilePath(mnav, m, sx, sy, path, new Set());
          expect(smooth.length).toBeLessThanOrEqual(path.length);
          rawTotal += path.length;
          smoothTotal += smooth.length;
        }
      }
      const avgMs = (performance.now() - t0) / Math.max(1, queries);
      expect(avgMs, `${m.id} average A*+smoothing ms`).toBeLessThan(8);
      expect(smoothTotal).toBeLessThan(rawTotal * 0.5);
    });
  }

  for (const m of MAP_LIST) {
    it(`${m.name}: a crew bot walks from spawn to the farthest task and completes it`, () => {
      const state = makeState([true, false, false, false], ['operative', 'assimilator', 'operative', 'operative'], { mapId: m.id });
      const bot = state.players[0]!;
      const spawn = tileCenter(m.spawn[0], m.spawn[1]);
      let far = m.tasks[0]!;
      for (const t of m.tasks) {
        const p = tileCenter(t.col, t.row);
        const f = tileCenter(far.col, far.row);
        if (Math.hypot(p.x - spawn.x, p.y - spawn.y) > Math.hypot(f.x - spawn.x, f.y - spawn.y)) far = t;
      }
      bot.assignedTaskIds = [far.id];
      const director = new BotDirector(42);
      const inputs = new Map<string, PlayerInputCmd>();
      const ticks = runTicks(director, state, inputs, 20 * 90, () => bot.completedTaskIds.includes(far.id));
      expect(ticks, `${m.id}: reached ${far.id}`).toBeGreaterThan(0);
    });
  }
});

describe('Bot perception — testimoni reali', () => {
  const map = MAPS.helios;
  const geo = findWitnessGeometry(map);

  function killScene(killerRole: RoleId = 'assimilator'): {
    state: MatchState;
    director: BotDirector;
    inputs: Map<string, PlayerInputCmd>;
    killer: PlayerState;
    victim: PlayerState;
    seen: PlayerState;
    hidden: PlayerState;
    other: PlayerState;
  } {
    // p0 human killer, p1 human victim, p2 bot witness (LOS), p3 bot behind a wall, p4 human crew far away.
    const state = makeState([false, false, true, true, false], [killerRole, 'operative', 'operative', 'operative', 'operative']);
    const [killer, victim, seen, hidden, other] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState, PlayerState];
    place(victim, geo!.P.x, geo!.P.y);
    place(killer, geo!.P.x + 4, geo!.P.y + 2);
    place(seen, geo!.seen.x, geo!.seen.y);
    place(hidden, geo!.hidden.x, geo!.hidden.y);
    const em = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
    place(other, em.x, em.y);
    killer.killCooldown = 0;
    const director = new BotDirector(7);
    const inputs = new Map<string, PlayerInputCmd>();
    director.update(state, inputs, 0.05); // bind + first perception
    return { state, director, inputs, killer, victim, seen, hidden, other };
  }

  it('geometry helper found a LOS witness and a hidden one', () => {
    expect(geo).not.toBeNull();
  });

  it('registers a kill only for bots with line of sight (not through walls)', () => {
    const { state, director, inputs, killer, victim, seen, hidden } = killScene();
    expect(tryKill(state, killer.id, victim.id)).toBe(true);
    director.update(state, inputs, 0.05);
    const k1 = director.getKnowledge(seen.id)!;
    const k2 = director.getKnowledge(hidden.id)!;
    const w = k1.witnessed.find((r) => r.kind === 'kill');
    expect(w?.actorId).toBe(killer.id);
    expect(w?.victimId).toBe(victim.id);
    expect(k2.witnessed.some((r) => r.kind === 'kill')).toBe(false);
  });

  it('a disguised Mutaforma frames the person it copied', () => {
    const { state, director, inputs, killer, victim, seen, other } = killScene('mimic');
    killer.mimicTargetName = other.name;
    killer.mimicTargetLook = { ...other.look };
    killer.mimicTimer = 10;
    expect(tryKill(state, killer.id, victim.id)).toBe(true);
    director.update(state, inputs, 0.05);
    const w = director.getKnowledge(seen.id)!.witnessed.find((r) => r.kind === 'kill');
    expect(w?.actorId).toBe(other.id);
  });

  it('a Mutaforma wearing the witness’s own face never makes that witness accuse itself', () => {
    const { state, director, inputs, killer, victim, seen } = killScene('mimic');
    killer.mimicTargetName = seen.name;
    killer.mimicTargetLook = { ...seen.look };
    killer.mimicTimer = 10;
    expect(tryKill(state, killer.id, victim.id)).toBe(true);
    director.update(state, inputs, 0.05);
    const k = director.getKnowledge(seen.id)!;
    expect(k.witnessed.some((r) => r.actorId === seen.id && r.kind !== 'impersonated')).toBe(false);
    expect(k.witnessed.some((r) => r.kind === 'impersonated' && r.act === 'kill')).toBe(true);
    runTicks(director, state, inputs, 20 * 20, () => state.phase === 'meeting');
    runTicks(director, state, inputs, 20 * 25, () => state.meeting?.votes[seen.id] !== undefined || state.meeting?.phase === 'result');
    const lines = state.chat.filter((c) => c.senderId === seen.id).map((c) => c.text);
    expect(lines.some((t) => t.includes(`È stato ${seen.name}`))).toBe(false);
    expect(lines.some((t) => /Mutaforma/.test(t)), 'warns about a shapeshifter').toBe(true);
    expect(state.meeting!.votes[seen.id]).not.toBe(seen.id);
  });

  it('a kill reported inside the same tick is still witnessed (disguise and position as they were)', () => {
    const { state, director, inputs, killer, victim, seen, other } = killScene('mimic');
    killer.mimicTargetName = other.name;
    killer.mimicTargetLook = { ...other.look };
    killer.mimicTimer = 10;
    director.update(state, inputs, 0.05); // remember the live disguise
    expect(tryKill(state, killer.id, victim.id)).toBe(true);
    startMeeting(state, other.id, 'body', victim.name); // resets disguises / bodies before the bots tick
    director.update(state, inputs, 0.05);
    const w = director.getKnowledge(seen.id)!.witnessed.find((r) => r.kind === 'kill');
    expect(w?.actorId).toBe(other.id);
    expect(w?.victimId).toBe(victim.id);
  });

  it('seeing a completed MedScan clears that crewmate', () => {
    const { state, director, inputs, seen, victim } = killScene();
    victim.medScanTimer = 5;
    for (let i = 0; i < 4; i++) director.update(state, inputs, 0.05);
    expect(director.getKnowledge(seen.id)!.clearedIds).toContain(victim.id);
  });

  it('the witness reports, accuses the killer in chat and votes for them', () => {
    const { state, director, inputs, killer, victim, seen } = killScene();
    expect(tryKill(state, killer.id, victim.id)).toBe(true);
    const reported = runTicks(director, state, inputs, 20 * 20, () => state.phase === 'meeting');
    expect(reported).toBeGreaterThan(0);
    expect(state.meeting!.callerId).toBe(seen.id);
    runTicks(director, state, inputs, 20 * 25, () => state.meeting?.votes[seen.id] !== undefined || state.meeting?.phase === 'result');
    const line = state.chat.find((c) => c.senderId === seen.id && c.text.includes(killer.name));
    expect(line, 'witness accuses the killer by name').toBeDefined();
    expect(state.meeting!.votes[seen.id]).toBe(killer.id);
  });

  it('the Medico Biometrico posts an autopsy with time of death and a truthful suit clue', () => {
    const { state, director, inputs, killer, victim, seen } = killScene();
    seen.role = 'medic';
    killer.look.suit = 'crimson';
    expect(tryKill(state, killer.id, victim.id)).toBe(true);
    runTicks(director, state, inputs, 20 * 20, () => state.phase === 'meeting');
    expect(state.phase).toBe('meeting');
    runTicks(director, state, inputs, 20 * 8, () => state.meeting?.phase !== 'discuss');
    const autopsy = state.chat.filter((c) => c.senderId === seen.id && c.text.startsWith('[AUTOPSIA]'));
    expect(autopsy.length).toBeGreaterThanOrEqual(1);
    expect(autopsy[0]!.text).toContain(victim.name);
    expect(autopsy[0]!.text).toMatch(/\d+s/);
    expect(suitFamilyOf('crimson')).toBe('calda');
    // Time of death and clue arrive together in ONE line (a short discussion can't crowd the clue out).
    expect(autopsy[0]!.text).toContain('tonalità calda');
    expect(autopsy[0]!.text.length).toBeLessThanOrEqual(140);
    expect(autopsy).toHaveLength(1);
  });

  it('a Medic who never reached the body still reports the biometric time of death', () => {
    const { state, director, inputs, killer, victim, seen, hidden } = killScene();
    hidden.role = 'medic';
    expect(tryKill(state, killer.id, victim.id)).toBe(true);
    runTicks(director, state, inputs, 20 * 20, () => state.phase === 'meeting');
    expect(state.meeting?.callerId).toBe(seen.id);
    runTicks(director, state, inputs, 20 * 8, () => state.meeting?.phase !== 'discuss');
    const line = state.chat.find((c) => c.senderId === hidden.id && c.text.startsWith('[AUTOPSIA]'));
    expect(line?.text).toContain(victim.name);
  });
});

describe('Bot meetings & votes — coerenza', () => {
  it('bots skip when there is no evidence', () => {
    const state = makeState([false, true, true, true, true, true], ['operative', 'assimilator', 'operative', 'operative', 'medic', 'operative']);
    const director = new BotDirector(3);
    const inputs = new Map<string, PlayerInputCmd>();
    director.update(state, inputs, 0.05);
    startMeeting(state, state.players[0]!.id, 'emergency', null);
    runTicks(director, state, inputs, 20 * 30, () => state.players.slice(1).every((p) => state.meeting?.votes[p.id] !== undefined));
    for (const p of state.players.slice(1)) expect(state.meeting!.votes[p.id], `${p.role} vote`).toBe('skip');
  });

  it('Parasite bots protect an ally quietly, but bus them once publicly exposed', () => {
    const state = makeState(
      [false, false, false, true, true, true, true],
      ['operative', 'operative', 'assimilator', 'assimilator', 'operative', 'operative', 'operative'],
      { eclipseCount: 2 },
    );
    const [h0, h1, ally, eclBot] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    const director = new BotDirector(11);
    const inputs = new Map<string, PlayerInputCmd>();
    director.update(state, inputs, 0.05);

    // One human accusation: not enough, the Parasite bot does not vote its ally.
    startMeeting(state, h0.id, 'emergency', null);
    director.update(state, inputs, 0.05);
    appendChat(state, h0.id, `${ally.name} è sospetto, era sempre da solo`);
    runTicks(director, state, inputs, 20 * 30, () => state.meeting?.votes[eclBot.id] !== undefined);
    expect(state.meeting!.votes[eclBot.id]).not.toBe(ally.id);

    // Next meeting: two eyewitness kill claims → ally is exposed → bus.
    runTicks(director, state, inputs, 20 * 30, () => state.phase === 'playing');
    startMeeting(state, h0.id, 'emergency', null);
    director.update(state, inputs, 0.05);
    appendChat(state, h0.id, `Ho visto ${ally.name} uccidere qualcuno in elettrica!`);
    appendChat(state, h1.id, `Confermo, l'ho visto anche io: ${ally.name} ha ucciso`);
    runTicks(director, state, inputs, 20 * 30, () => state.meeting?.votes[eclBot.id] !== undefined);
    expect(state.meeting!.votes[eclBot.id]).toBe(ally.id);
  });

  it('a chat accusation of "Operativo 2" never also lands on "Operativo"', () => {
    const state = makeState([false, true, true, true], ['operative', 'operative', 'operative', 'assimilator']);
    const [human, listener, plain, two] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    plain.name = 'Operativo';
    two.name = 'Operativo 2';
    const director = new BotDirector(5);
    const inputs = new Map<string, PlayerInputCmd>();
    director.update(state, inputs, 0.05);
    startMeeting(state, human.id, 'emergency', null);
    director.update(state, inputs, 0.05);
    appendChat(state, human.id, 'Operativo 2 è sospetto, votatelo');
    director.update(state, inputs, 0.05);
    const sus = director.getSuspicion(state, listener.id);
    expect(sus[two.id]).toBeGreaterThan(0);
    expect(sus[plain.id] ?? 0).toBe(0);
  });

  it('a crewmate several bots saw next to the victim right before the death is voted out', () => {
    // p0 human Parasite, p1 human victim, p2..p5 crew bots, p6 human crewmate who reports from afar.
    const state = makeState(
      [false, false, true, true, true, true, false],
      ['assimilator', 'operative', 'operative', 'operative', 'medic', 'operative', 'operative'],
    );
    const [killer, victim, b2, b3, b4, b5, reporter] = state.players as [
      PlayerState, PlayerState, PlayerState, PlayerState, PlayerState, PlayerState, PlayerState,
    ];
    const bots = [b2, b3, b4, b5];
    const map = MAPS.helios;
    const sp = tileCenter(map.spawn[0], map.spawn[1]);
    // Everybody starts around the spawn: the Parasite walks right next to the victim in plain view.
    place(victim, sp.x + 6, sp.y);
    place(killer, sp.x + 6 + TILE_SIZE * 0.6, sp.y);
    bots.forEach((b, i) => place(b, sp.x - TILE_SIZE * (1 + i), sp.y + TILE_SIZE * (i % 2 === 0 ? 1 : -1)));
    const director = new BotDirector(21);
    const inputs = new Map<string, PlayerInputCmd>();
    runTicks(director, state, inputs, 20 * 3, () => false);

    // Then the pair slips away to the farthest station, out of everyone's sight, and the kill happens there.
    const far = [...map.tasks]
      .map((t) => tileCenter(t.col, t.row))
      .sort((a, c) => Math.hypot(c.x - sp.x, c.y - sp.y) - Math.hypot(a.x - sp.x, a.y - sp.y))[0]!;
    place(victim, far.x, far.y);
    place(killer, far.x + 8, far.y);
    for (let i = 0; i < 20 * 4; i++) {
      director.update(state, inputs, 0.05);
      stepMatch(state, inputs, 0.05);
    }
    killer.killCooldown = 0;
    expect(tryKill(state, killer.id, victim.id)).toBe(true);
    place(killer, sp.x + TILE_SIZE * 2, sp.y + TILE_SIZE * 2);
    director.update(state, inputs, 0.05);
    place(reporter, far.x + 20, far.y);
    startMeeting(state, reporter.id, 'body', victim.name);
    runTicks(director, state, inputs, 20 * 40, () => state.phase !== 'meeting');
    const ejection = state.events.find((e) => e.kind === 'ejection');
    expect(ejection && ejection.kind === 'ejection' ? ejection.ejectedName : null).toBe(killer.name);
    expect(killer.alive).toBe(false);
  });

  it('an Ingegnere’s claim is remembered: a vent sighting is not re-accused at the next meeting', () => {
    const map = MAPS.helios;
    const nav = getMapNav(map.id);
    // A vent with a free tile 2-3 tiles away in clear view.
    let spot: { vent: { x: number; y: number }; bot: { x: number; y: number } } | null = null;
    for (const v of map.vents) {
      const vp = tileCenter(v.col, v.row);
      for (const [dc, dr] of [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
        if (!isTileWalkable(nav, map, v.col + dc, v.row + dr)) continue;
        const bp = tileCenter(v.col + dc, v.row + dr);
        if (hasLineOfSight(nav, map, bp.x, bp.y, vp.x, vp.y)) {
          spot = { vent: vp, bot: bp };
          break;
        }
      }
      if (spot) break;
    }
    expect(spot).not.toBeNull();
    const state = makeState([false, true, false, false, false], ['engineer', 'operative', 'operative', 'operative', 'assimilator']);
    const [eng, bot, caller, other, parasite] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState, PlayerState];
    place(eng, spot!.vent.x, spot!.vent.y);
    place(bot, spot!.bot.x, spot!.bot.y);
    const em = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
    place(caller, em.x, em.y);
    place(other, em.x + TILE_SIZE, em.y);
    place(parasite, em.x - TILE_SIZE, em.y);
    eng.abilityCooldown = 0;
    const director = new BotDirector(13);
    const inputs = new Map<string, PlayerInputCmd>();
    director.update(state, inputs, 0.05);
    expect(tryVentAction(state, eng.id, false)).toBe(true);
    director.update(state, inputs, 0.05);
    expect(director.getKnowledge(bot.id)!.witnessed.some((r) => r.kind === 'vent' && r.actorId === eng.id)).toBe(true);

    // Meeting 1: the engineer claims the role.
    startMeeting(state, caller.id, 'emergency', null);
    director.update(state, inputs, 0.05);
    appendChat(state, eng.id, `Sono l'ingegnere, posso usare i condotti`);
    runTicks(director, state, inputs, 20 * 30, () => state.meeting?.votes[bot.id] !== undefined);
    expect(state.meeting!.votes[bot.id]).not.toBe(eng.id);
    runTicks(director, state, inputs, 20 * 30, () => state.phase === 'playing');

    // Meeting 2, a minute later, without repeating the claim.
    state.elapsedSec += 60;
    const chatBefore = state.chat.length;
    startMeeting(state, caller.id, 'emergency', null);
    director.update(state, inputs, 0.05);
    runTicks(director, state, inputs, 20 * 30, () => state.meeting?.votes[bot.id] !== undefined);
    expect(state.meeting!.votes[bot.id]).not.toBe(eng.id);
    const again = state.chat.slice(chatBefore).filter((c) => c.senderId === bot.id && c.text.includes('condotto'));
    expect(again).toHaveLength(0);
  });

  it('an innocent crew bot accused of a kill defends itself in Italian', () => {
    const state = makeState([false, true, true, true, true], ['operative', 'operative', 'assimilator', 'operative', 'operative']);
    const target = state.players[1]!;
    const director = new BotDirector(5);
    const inputs = new Map<string, PlayerInputCmd>();
    director.update(state, inputs, 0.05);
    startMeeting(state, state.players[0]!.id, 'emergency', null);
    director.update(state, inputs, 0.05);
    appendChat(state, state.players[0]!.id, `Ho visto ${target.name} uccidere!`);
    runTicks(director, state, inputs, 20 * 8, () => state.chat.some((c) => c.senderId === target.id));
    const reply = state.chat.find((c) => c.senderId === target.id);
    expect(reply?.text).toMatch(/Non (sono stato io|ero io)/);
  });
});

describe('Parasite bots — caccia, testimoni e trappole', () => {
  it('never kills in front of a witness, kills once alone', () => {
    const map = MAPS.helios;
    const geo = findWitnessGeometry(map)!;
    // p0 bot killer, p1 human prey, p2 human witness, p3 human crew far away
    const state = makeState([true, false, false, false], ['assimilator', 'operative', 'operative', 'operative']);
    const [killer, prey, witness, far] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    for (const r of map.rooms) state.doorCooldowns[r.id] = 999;
    place(prey, geo.P.x, geo.P.y);
    place(killer, geo.P.x + KILL_RANGE * 0.5, geo.P.y);
    place(witness, geo.seen.x, geo.seen.y);
    const em = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
    place(far, em.x, em.y);
    killer.killCooldown = 0;
    const director = new BotDirector(9);
    const inputs = new Map<string, PlayerInputCmd>();

    runTicks(director, state, inputs, 20 * 4, () => !prey.alive);
    expect(prey.alive).toBe(true);

    place(witness, em.x + TILE_SIZE, em.y);
    const t = runTicks(director, state, inputs, 20 * 15, () => !prey.alive);
    expect(t).toBeGreaterThan(0);
    expect(prey.alive).toBe(false);
  });

  it('a Spettro never cloaks while the prey (or anyone) is looking', () => {
    const map = MAPS.helios;
    const geo = findWitnessGeometry(map)!;
    const state = makeState([true, false, false], ['wraith', 'operative', 'operative']);
    const [wraith, prey, far] = state.players as [PlayerState, PlayerState, PlayerState];
    for (const r of map.rooms) state.doorCooldowns[r.id] = 999;
    place(prey, geo.P.x, geo.P.y);
    place(wraith, geo.seen.x, geo.seen.y); // in the prey's line of sight, 3–6 tiles away
    const em = tileCenter(map.emergencyPos[0], map.emergencyPos[1]);
    place(far, em.x, em.y);
    wraith.killCooldown = 1;
    wraith.abilityCooldown = 0;
    const director = new BotDirector(4);
    const inputs = new Map<string, PlayerInputCmd>();
    for (let i = 0; i < 20 * 2; i++) {
      director.update(state, inputs, 0.05);
      prey.x = geo.P.x; // the prey stands still and keeps watching
      prey.y = geo.P.y;
      expect(wraith.cloakTimer, 'cloaked in plain sight').toBe(0);
      stepMatch(state, inputs, 0.05);
    }
  });

  it('a Mutaforma copies a genome silently and only transforms unobserved', () => {
    const state = makeState([false, false, false], ['mimic', 'operative', 'operative']);
    const [mimic, a, b] = state.players as [PlayerState, PlayerState, PlayerState];
    const sp = tileCenter(MAPS.helios.spawn[0], MAPS.helios.spawn[1]);
    place(mimic, sp.x, sp.y);
    place(a, sp.x + 30, sp.y);
    place(b, sp.x + 2000, sp.y + 2000);
    mimic.abilityCooldown = 0;
    const before = state.events.length;
    expect(tryRoleAbility(state, mimic.id)).toBe(true); // 1st press: sample only
    expect(mimic.mimicTargetName).toBe(a.name);
    expect(mimic.mimicTimer).toBe(0);
    expect(state.events.length).toBe(before);
    mimic.abilityCooldown = 0;
    expect(tryRoleAbility(state, mimic.id)).toBe(true); // 2nd press: transform
    expect(mimic.mimicTimer).toBeGreaterThan(0);
    expect(state.events.some((e) => e.kind === 'ability_vfx' && e.vfx === 'morph')).toBe(true);
  });

  it('closes a room’s doors to cut the witness’s line of sight, then kills', () => {
    // Search every map for a door with a corridor witness looking into the room through it.
    let found: { map: MapDef; prey: { x: number; y: number }; killer: { x: number; y: number }; witness: { x: number; y: number }; roomId: string } | null = null;
    for (const map of MAP_LIST) {
      if (found) break;
      const nav = getMapNav(map.id);
      for (const d of map.doors) {
        if (found) break;
        const ri = map.rooms.findIndex((r) => r.id === d.roomId);
        const doorIds = new Set(map.doors.filter((x) => x.roomId === d.roomId).map((x) => x.id));
        const vertical = d.orientation === 'v';
        const midC = vertical ? d.col : d.col + Math.floor(d.w / 2);
        const midR = vertical ? d.row + Math.floor(d.h / 2) : d.row;
        for (const sign of [1, -1]) {
          const at = (k: number): { c: number; r: number } => (vertical ? { c: midC + sign * k, r: midR } : { c: midC, r: midR + sign * k });
          const preyT = at(5);
          const killT = at(4);
          if (nav.roomIdx[preyT.r * nav.cols + preyT.c] !== ri || nav.roomIdx[killT.r * nav.cols + killT.c] !== ri) continue;
          for (let k = 2; k <= 4; k++) {
            const wT = vertical ? { c: midC - sign * k, r: midR } : { c: midC, r: midR - sign * k };
            if (!isTileWalkable(nav, map, wT.c, wT.r) || nav.roomIdx[wT.r * nav.cols + wT.c] === ri) continue;
            const p = tileCenter(preyT.c, preyT.r);
            const kk = tileCenter(killT.c, killT.r);
            const w = tileCenter(wT.c, wT.r);
            const mx = (p.x + kk.x) / 2;
            const my = (p.y + kk.y) / 2;
            if (!hasLineOfSight(nav, map, w.x, w.y, mx, my)) continue;
            if (hasLineOfSight(nav, map, w.x, w.y, mx, my, doorIds)) continue;
            found = { map, prey: p, killer: kk, witness: w, roomId: d.roomId };
            break;
          }
          if (found) break;
        }
      }
    }
    expect(found, 'a door geometry for the trap test').not.toBeNull();
    const f = found!;
    const state = makeState([true, false, false, false], ['assimilator', 'operative', 'operative', 'operative'], { mapId: f.map.id });
    const [killer, prey, witness, far] = state.players as [PlayerState, PlayerState, PlayerState, PlayerState];
    place(prey, f.prey.x, f.prey.y);
    place(killer, f.killer.x, f.killer.y);
    place(witness, f.witness.x, f.witness.y);
    const sp = tileCenter(f.map.emergencyPos[0], f.map.emergencyPos[1]);
    place(far, sp.x, sp.y);
    killer.killCooldown = 0;
    const director = new BotDirector(21);
    const inputs = new Map<string, PlayerInputCmd>();
    const t = runTicks(director, state, inputs, 20 * 3, () => !prey.alive);
    expect(Object.keys(state.closedDoors).length).toBeGreaterThan(0);
    expect(state.doorCooldowns[f.roomId]).toBeGreaterThan(0);
    expect(t).toBeGreaterThan(0);
  });
});

describe('Bot pacing — ritmo della partita', () => {
  function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  afterEach(() => {
    vi.restoreAllMocks();
  });

  for (const m of MAP_LIST) {
    it(`${m.name}: bot-only match — still during the role reveal, no early kills, tasks well short of done at 60 s`, () => {
      vi.spyOn(Math, 'random').mockImplementation(seeded(9000 + m.id.length));
      const state = createMatchState(slots(new Array(8).fill(true)), { ...DEFAULT_SETTINGS, mapId: m.id });
      const start = new Map(state.players.map((p) => [p.id, { x: p.x, y: p.y }]));
      const director = new BotDirector(4242);
      const inputs = new Map<string, PlayerInputCmd>();
      let firstKillAt = Infinity;
      let movedDuringReveal = false;
      const seen = new Set<number>();
      while (state.elapsedSec < 60 && state.phase !== 'ended') {
        director.update(state, inputs, 0.05);
        stepMatch(state, inputs, 0.05);
        if (state.elapsedSec < ROLE_REVEAL_SEC - 0.1) {
          for (const p of state.players) {
            const s0 = start.get(p.id)!;
            if (Math.hypot(p.x - s0.x, p.y - s0.y) > 1) movedDuringReveal = true;
          }
          expect(state.taskProgress).toBe(0);
        }
        for (const e of state.events) {
          if (seen.has(e.id)) continue;
          seen.add(e.id);
          if (e.kind === 'kill_cutscene') firstKillAt = Math.min(firstKillAt, state.elapsedSec);
        }
      }
      expect(movedDuringReveal, 'bots wait at spawn during the role reveal').toBe(false);
      // At least ~20 s of real play (and the full opening cooldown) before the first kill.
      expect(firstKillAt).toBeGreaterThanOrEqual(ROLE_REVEAL_SEC + 20);
      expect(state.taskProgress, `${m.id} task progress at 60 s`).toBeLessThan(0.4);
      expect(state.taskProgress, `${m.id} crew still works`).toBeGreaterThan(0.03);
    });
  }
});

describe('Full bot match smoke test', () => {
  for (const m of MAP_LIST) {
    it(`${m.name}: 9 bots + 1 idle human play without errors and make progress`, () => {
      const spec = [false, true, true, true, true, true, true, true, true, true];
      const state = createMatchState(slots(spec), { ...DEFAULT_SETTINGS, mapId: m.id, eclipseCount: 2, discussSec: 8, voteSec: 12 });
      const director = new BotDirector(1234);
      const inputs = new Map<string, PlayerInputCmd>();
      let maxUpdateMs = 0;
      let totalMs = 0;
      let ticks = 0;
      for (let i = 0; i < 20 * 240 && state.phase !== 'ended'; i++) {
        const t0 = performance.now();
        director.update(state, inputs, 0.05);
        const dtMs = performance.now() - t0;
        totalMs += dtMs;
        if (i > 20) maxUpdateMs = Math.max(maxUpdateMs, dtMs);
        stepMatch(state, inputs, 0.05);
        ticks++;
      }
      const crewDone = state.players
        .filter((p) => ROLES[p.role].team === 'crew' && p.isBot)
        .reduce((n, p) => n + p.completedTaskIds.length, 0);
      const eclipseKills = state.players.filter((p) => !p.alive && !isEclipseTeam(p.role)).length;
      expect(crewDone + eclipseKills + (state.phase === 'ended' ? 1 : 0)).toBeGreaterThan(3);
      expect(totalMs / ticks, `${m.id} mean bot update ms`).toBeLessThan(4);
    });
  }
});
