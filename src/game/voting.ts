import { MAPS } from '../content/maps';
import { ROLES } from '../content/roles';
import { tileCenter } from './collision';
import { evaluateWinCondition, pushEvent } from './simulation';
import type { MatchState } from './state';

export function startMeeting(
  state: MatchState,
  callerId: string,
  reason: 'body' | 'emergency',
  reportedVictimName: string | null,
): void {
  if (state.phase !== 'playing') return;
  const caller = state.players.find((p) => p.id === callerId);
  if (!caller || !caller.alive) return;

  state.phase = 'meeting';
  state.bodies = [];
  state.closedDoors = {};
  if (state.activeSabotage?.kind === 'meltdown') {
    // Pause/clear lethal meltdown on meeting, matching classic social-deduction fairness
    state.activeSabotage = null;
  }

  for (const p of state.players) {
    p.vx = 0;
    p.vy = 0;
    p.inVentId = null;
    p.scanningTask = false;
    p.watchingSurveillance = false;
    p.cloakTimer = 0;
    p.mimicTimer = 0;
    p.overdriveTimer = 0;
  }

  state.meeting = {
    callerId,
    callerName: caller.name,
    reason,
    reportedVictimName,
    phase: 'discuss',
    timerSec: state.settings.discussSec,
    votes: {},
    ejectedId: null,
    ejectedName: null,
    ejectedRole: null,
    tie: false,
  };

  pushEvent(state, {
    kind: 'meeting_called',
    callerName: caller.name,
    reason,
    victimName: reportedVictimName,
  });
}

export function castVote(state: MatchState, voterId: string, target: string | 'skip'): boolean {
  if (state.phase !== 'meeting' || !state.meeting || state.meeting.phase !== 'vote') return false;
  const voter = state.players.find((p) => p.id === voterId);
  if (!voter || !voter.alive) return false;
  if (state.meeting.votes[voterId] !== undefined) return false;

  if (target !== 'skip') {
    const targetPlayer = state.players.find((p) => p.id === target);
    if (!targetPlayer || !targetPlayer.alive) return false;
  }

  state.meeting.votes[voterId] = target;

  // Check if all living players have voted
  const living = state.players.filter((p) => p.alive);
  if (living.every((p) => state.meeting!.votes[p.id] !== undefined)) {
    resolveVotes(state);
  }
  return true;
}

export function resolveVotes(state: MatchState): void {
  const m = state.meeting;
  if (!m || m.phase === 'result') return;

  const counts = new Map<string, number>();
  for (const choice of Object.values(m.votes)) {
    counts.set(choice, (counts.get(choice) ?? 0) + 1);
  }

  let bestChoice: string | null = null;
  let bestCount = 0;
  let tie = false;

  for (const [choice, c] of counts.entries()) {
    if (c > bestCount) {
      bestCount = c;
      bestChoice = choice;
      tie = false;
    } else if (c === bestCount) {
      tie = true;
    }
  }

  m.phase = 'result';
  m.timerSec = 5.0;

  if (!bestChoice || bestChoice === 'skip' || tie) {
    m.tie = tie;
    m.ejectedId = null;
    m.ejectedName = null;
    m.ejectedRole = null;
    pushEvent(state, {
      kind: 'ejection',
      ejectedName: null,
      ejectedLook: null,
      ejectedRole: null,
      tie,
      confirmEjects: state.settings.confirmEjects,
    });
    return;
  }

  const target = state.players.find((p) => p.id === bestChoice);
  if (!target) return;

  target.alive = false;
  target.shielded = false;
  m.ejectedId = target.id;
  m.ejectedName = target.name;
  m.ejectedRole = target.role;
  m.tie = false;

  pushEvent(state, {
    kind: 'ejection',
    ejectedName: target.name,
    ejectedLook: { ...target.look },
    ejectedRole: target.role,
    tie: false,
    confirmEjects: state.settings.confirmEjects,
  });

  // Check Anomaly solo victory!
  if (ROLES[target.role].team === 'neutral' && target.role === 'anomaly') {
    state.win = { winner: 'neutral', reason: 'anomaly_ejected' };
  }
}

export function stepMeeting(state: MatchState, dt: number): void {
  const m = state.meeting;
  if (!m) return;

  m.timerSec -= dt;
  if (m.timerSec > 0) return;

  if (m.phase === 'discuss') {
    m.phase = 'vote';
    m.timerSec = state.settings.voteSec;
  } else if (m.phase === 'vote') {
    resolveVotes(state);
  } else if (m.phase === 'result') {
    // Conclude meeting: check win or resume match at spawn ring
    if (state.win) {
      state.phase = 'ended';
      state.meeting = null;
      return;
    }
    evaluateWinCondition(state);
    if ((state.phase as string) === 'ended') {
      state.meeting = null;
      return;
    }

    const map = MAPS[state.mapId];
    const center = tileCenter(map.spawn[0], map.spawn[1]);
    const count = state.players.length;
    state.players.forEach((p, idx) => {
      const ang = (idx / Math.max(1, count)) * Math.PI * 2;
      p.x = center.x + Math.cos(ang) * 46;
      p.y = center.y + Math.sin(ang) * 34;
      p.killCooldown = state.settings.killCooldownSec;
      p.abilityCooldown = Math.max(p.abilityCooldown, 8);
    });
    state.sabotageCooldown = Math.max(state.sabotageCooldown, 14);
    state.meeting = null;
    state.phase = 'playing';
  }
}
