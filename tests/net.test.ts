import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CCTV_VIEW_HALF_W, DEFAULT_SETTINGS } from '../src/config';
import { MAPS } from '../src/content/maps';
import { tileCenter } from '../src/game/collision';
import { createMatchState } from '../src/game/setup';
import { buildPublicSnapshot, nearSurveillanceConsole, stepMatch } from '../src/game/simulation';
import type { LobbySlot, MatchEvent, MatchState, PlayerInputCmd, PlayerState, PublicSnapshot } from '../src/game/state';
import { InputThrottle, logSignature, mergePendingEvents, restoreOmittedLogs, sameInputCmd } from '../src/net/netUtils';
import { filterSnapshotForViewer, HIDDEN_ACTOR_POS } from '../src/net/snapshotFilter';
import type { MapId } from '../src/types';

function makeSlots(count: number): LobbySlot[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p_${idx + 1}`,
    name: `Op${idx + 1}`,
    look: { suit: 'cobalt', pattern: 'none', visor: 'cyan', helmet: 'none', neck: 'none', hand: 'none', back: 'eva' },
    isBot: idx > 0,
    isHost: idx === 0,
  }));
}

/** p_1 = crew viewer, p_2 = Eclipse (assimilator), the rest crew; everyone parked at spawn. */
function makeMatch(mapId: MapId = 'helios', confirmEjects = true): MatchState {
  const state = createMatchState(makeSlots(5), { ...DEFAULT_SETTINGS, mapId, confirmEjects, specialRoles: false });
  state.players.forEach((p, i) => {
    p.role = i === 1 ? 'assimilator' : 'operative';
  });
  state.phase = 'playing';
  return state;
}

function player(state: MatchState, id: string): PlayerState {
  return state.players.find((p) => p.id === id)!;
}

function place(p: PlayerState, col: number, row: number): void {
  const c = tileCenter(col, row);
  p.x = c.x;
  p.y = c.y;
}

function viewFor(state: MatchState, viewerId: string): PublicSnapshot {
  return filterSnapshotForViewer(buildPublicSnapshot(state, viewerId, 0), state);
}

function actor(snap: PublicSnapshot, id: string) {
  return snap.actors.find((a) => a.id === id)!;
}

describe('Net — filterSnapshotForViewer', () => {
  it('strips the ejected role when "Conferma espulsioni" is off, keeps it when on', () => {
    const ev: MatchEvent = {
      id: 1,
      kind: 'ejection',
      ejectedName: 'Op2',
      ejectedLook: null,
      ejectedRole: 'assimilator',
      tie: false,
      confirmEjects: false,
    };
    const hidden = makeMatch('helios', false);
    hidden.events.push(ev);
    const snapHidden = viewFor(hidden, 'p_1');
    const evHidden = snapHidden.recentEvents.find((e) => e.kind === 'ejection');
    expect(evHidden && evHidden.kind === 'ejection' && evHidden.ejectedRole).toBe(null);
    // The shared MatchState event is never mutated.
    expect(ev.ejectedRole).toBe('assimilator');

    const shown = makeMatch('helios', true);
    shown.events.push({ ...ev, confirmEjects: true });
    const evShown = viewFor(shown, 'p_1').recentEvents.find((e) => e.kind === 'ejection');
    expect(evShown && evShown.kind === 'ejection' && evShown.ejectedRole).toBe('assimilator');
  });

  it('replaces a transformed Mutaforma name / look for crew, not for Eclipse allies', () => {
    const state = makeMatch();
    const mimic = player(state, 'p_2');
    mimic.role = 'mimic';
    mimic.mimicTimer = 10;
    mimic.mimicTargetName = 'Op3';
    mimic.mimicTargetLook = { ...player(state, 'p_3').look, suit: 'amber' };
    for (const p of state.players) place(p, ...MAPS.helios.spawn);

    const crewView = actor(viewFor(state, 'p_1'), 'p_2');
    expect(crewView.name).toBe('Op3');
    expect(crewView.trueLook.suit).toBe('amber');

    const ally = player(state, 'p_4');
    ally.role = 'assimilator';
    const allyView = actor(viewFor(state, 'p_4'), 'p_2');
    expect(allyView.name).toBe('Op2');
    expect(allyView.trueLook.suit).toBe('cobalt');
  });

  it('hides actors beyond vision / hearing range from living crew, never from Eclipse or ghosts', () => {
    const state = makeMatch();
    const map = MAPS.helios;
    for (const p of state.players) place(p, ...map.spawn);
    // Far corner of the map, well beyond vision (and voice) range.
    const far = player(state, 'p_3');
    far.x = 4 * 24;
    far.y = 4 * 24;

    const crew = viewFor(state, 'p_1');
    expect(actor(crew, 'p_3').x).toBe(HIDDEN_ACTOR_POS);
    expect(actor(crew, 'p_3').moving).toBe(false);
    expect(actor(crew, 'p_4').x).toBe(player(state, 'p_4').x); // close by: kept
    expect(actor(crew, 'p_1').x).toBe(player(state, 'p_1').x); // the viewer itself

    expect(actor(viewFor(state, 'p_2'), 'p_3').x).toBe(far.x); // Eclipse sees everyone
    player(state, 'p_5').alive = false;
    expect(actor(viewFor(state, 'p_5'), 'p_3').x).toBe(far.x); // ghosts see everyone
  });

  it('drops ability VFX outside the viewer vision unless the viewer triggered them', () => {
    const state = makeMatch();
    for (const p of state.players) place(p, ...MAPS.helios.spawn);
    const me = player(state, 'p_1');
    state.events.push(
      { id: 1, kind: 'ability_vfx', actorId: 'p_2', vfx: 'cloak', x: 4 * 24, y: 4 * 24 },
      { id: 2, kind: 'ability_vfx', actorId: 'p_2', vfx: 'cloak', x: me.x + 10, y: me.y },
      { id: 3, kind: 'ability_vfx', actorId: 'p_1', vfx: 'radar', x: 4 * 24, y: 4 * 24 },
    );
    const ids = viewFor(state, 'p_1')
      .recentEvents.filter((e) => e.kind === 'ability_vfx')
      .map((e) => e.id);
    expect(ids).toEqual([2, 3]);
  });

  it('surveillance only exempts what the console shows: CCTV frames, not the whole map', () => {
    const state = makeMatch('helios');
    const map = MAPS.helios;
    const me = player(state, 'p_1');
    place(me, map.surveillance.col, map.surveillance.row);
    for (const p of state.players) if (p !== me) place(p, ...map.spawn);
    const cam = tileCenter(map.cameras[0]!.col, map.cameras[0]!.row);
    const onCam = player(state, 'p_3');
    onCam.x = cam.x + CCTV_VIEW_HALF_W * 0.5;
    onCam.y = cam.y;
    const offCam = player(state, 'p_4');
    offCam.x = 4 * 24;
    offCam.y = 4 * 24;

    me.watchingSurveillance = true;
    const snap = viewFor(state, 'p_1');
    expect(actor(snap, 'p_3').x).toBe(onCam.x);
    expect(actor(snap, 'p_4').x).toBe(HIDDEN_ACTOR_POS);

    me.watchingSurveillance = false;
    expect(actor(viewFor(state, 'p_1'), 'p_3').x).toBe(HIDDEN_ACTOR_POS);
  });

  it('the motion-sensor log (Villa Erebus) never un-hides positions; the sonar map shows everyone', () => {
    for (const [mapId, kept] of [
      ['erebus', false],
      ['abyss', true],
    ] as const) {
      const state = makeMatch(mapId);
      const map = MAPS[mapId];
      const me = player(state, 'p_1');
      place(me, map.surveillance.col, map.surveillance.row);
      for (const p of state.players) if (p !== me) place(p, ...map.spawn);
      const far = player(state, 'p_3');
      far.x = 4 * 24;
      far.y = 4 * 24;
      me.watchingSurveillance = true;
      expect(actor(viewFor(state, 'p_1'), 'p_3').x === far.x, mapId).toBe(kept);
    }
  });
});

describe('Net — host validates surveillance watching', () => {
  it('a client away from the console cannot switch vision culling off', () => {
    const state = makeMatch('helios');
    const map = MAPS.helios;
    const me = player(state, 'p_1');
    place(me, ...map.spawn);
    expect(nearSurveillanceConsole(map, me.x, me.y)).toBe(false);
    const inputs = new Map<string, PlayerInputCmd>([['p_1', { dx: 0, dy: 0, watchingSurveillance: true }]]);
    stepMatch(state, inputs, 1 / 20);
    expect(me.watchingSurveillance).toBe(false);

    place(me, map.surveillance.col, map.surveillance.row);
    stepMatch(state, inputs, 1 / 20);
    expect(me.watchingSurveillance).toBe(true);
  });
});

describe('Net — snapshot deltas and pending events', () => {
  it('logSignature changes when a capped log is trimmed at the front or unshifted', () => {
    const chat = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const sig = logSignature(chat);
    expect(logSignature([...chat])).toBe(sig);
    // push + trim from the front (same length)
    expect(logSignature([{ id: 'b' }, { id: 'c' }, { id: 'd' }])).not.toBe(sig);
    // unshift + pop at the end (sensor log, newest first)
    expect(logSignature([{ id: 'z' }, { id: 'a' }, { id: 'b' }])).not.toBe(sig);
    expect(logSignature([])).toBe('0');
  });

  it('restores the chat / sensor log the host omitted as unchanged', () => {
    const prev = { chat: [{ id: 'c1' }], sensorLogs: [{ id: 's1' }] } as unknown as PublicSnapshot;
    const next = { chat: [], sensorLogs: [] } as unknown as PublicSnapshot;
    restoreOmittedLogs(next, prev, true, false);
    expect(next.chat).toBe(prev.chat);
    expect(next.sensorLogs).toEqual([]);
    const fresh = { chat: [], sensorLogs: [] } as unknown as PublicSnapshot;
    restoreOmittedLogs(fresh, null, true, true);
    expect(fresh.chat).toEqual([]);
  });

  it('merges two snapshots of events without duplicates, sorted and capped', () => {
    const ev = (id: number): MatchEvent => ({ id, kind: 'ability_vfx', actorId: 'p', vfx: 'radar', x: 0, y: 0 });
    const pending: MatchEvent[] = [];
    mergePendingEvents(pending, [ev(1), ev(2), ev(3)], 64);
    mergePendingEvents(pending, [ev(2), ev(3), ev(4)], 64);
    expect(pending.map((e) => e.id)).toEqual([1, 2, 3, 4]);
    mergePendingEvents(pending, [ev(0)], 64); // late, older event
    expect(pending.map((e) => e.id)).toEqual([0, 1, 2, 3, 4]);
    mergePendingEvents(pending, [ev(5), ev(6)], 4);
    expect(pending.map((e) => e.id)).toEqual([3, 4, 5, 6]);
  });
});

describe('Net — client input throttle', () => {
  let now = 0;
  let sent: PlayerInputCmd[] = [];
  let throttle: InputThrottle;

  beforeEach(() => {
    vi.useFakeTimers();
    now = 1000;
    sent = [];
    throttle = new InputThrottle((c) => sent.push(c), 50, 250, () => now);
  });
  afterEach(() => {
    throttle.reset();
    vi.useRealTimers();
  });

  const advance = (ms: number): void => {
    now += ms;
    vi.advanceTimersByTime(ms);
  };
  const idle: PlayerInputCmd = { dx: 0, dy: 0 };
  const right: PlayerInputCmd = { dx: 1, dy: 0 };

  it('sends the first command, then only changes (rate limited) and keep-alives', () => {
    throttle.push(idle);
    expect(sent).toHaveLength(1);
    advance(16);
    throttle.push(idle);
    expect(sent).toHaveLength(1); // unchanged, before keep-alive
    advance(250);
    throttle.push(idle);
    expect(sent).toHaveLength(2); // keep-alive
  });

  it('a change inside the interval is delivered once the interval has passed, without more pushes', () => {
    throttle.push(idle);
    advance(10);
    throttle.push(right);
    expect(sent).toHaveLength(1);
    advance(45);
    expect(sent).toHaveLength(2);
    expect(sameInputCmd(sent[1]!, right)).toBe(true);
  });

  it('a short tap (press + release inside one interval) is sent as press, then release', () => {
    throttle.push(idle);
    advance(10);
    throttle.push(right);
    advance(16);
    throttle.push(idle);
    advance(30);
    expect(sent.map((c) => c.dx)).toEqual([0, 1]);
    advance(50);
    expect(sent.map((c) => c.dx)).toEqual([0, 1, 0]);
  });

  it('copies the command (the HUD reuses one object between frames)', () => {
    const cmd: PlayerInputCmd = { dx: 1, dy: 0 };
    throttle.push(cmd);
    cmd.dx = 0;
    expect(sent[0]!.dx).toBe(1);
  });
});
