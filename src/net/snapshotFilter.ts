import {
  CCTV_VIEW_HALF_H,
  CCTV_VIEW_HALF_W,
  crewVisionRadius,
  TRACKER_PULSE_RANGE,
  VOICE_HEAR_RANGE,
  VOICE_HEAR_RANGE_BLACKOUT,
} from '../config';
import { MAPS } from '../content/maps';
import { isEclipseTeam } from '../content/roles';
import { hasLineOfSight, tileCenter } from '../game/collision';
import { getMapNav } from '../game/simulation';
import type { MatchEvent, MatchState, PublicSnapshot } from '../game/state';

/**
 * Position sent for an actor the viewer can neither see nor hear: far outside every map, so the
 * client's own vision / voice / kill-range checks all treat it as absent, and ActorView snaps
 * (instead of gliding) when the real position comes back.
 */
export const HIDDEN_ACTOR_POS = -100000;

/** Extra slack around the client-side vision radius (latency between snapshot and render). */
const VISION_SLACK = 40;

/**
 * Host-side anti-cheat pass on a snapshot built by buildPublicSnapshot() for a REMOTE viewer,
 * before it goes on the wire. The client already hides all of this on screen; this makes sure the
 * data itself is not there for anyone reading the data channel:
 * - 'ejection' events never carry the ejected role when "Conferma espulsioni" is off;
 * - while a Mutaforma is transformed, its true name and look are replaced by the disguise
 *   (except for itself, Eclipse allies, the meeting and the end screen);
 * - for living non-Eclipse viewers during play: actors beyond vision, voice hearing and tracker
 *   range get a hidden position (and no vent / cloak / movement flags), and ability VFX events
 *   outside vision (behind walls) are dropped unless the viewer triggered them.
 * The snapshot must be the freshly built per-viewer object: its arrays / actors are mutated or
 * replaced in place, shared MatchState objects (events, looks) are never mutated.
 */
export function filterSnapshotForViewer(snap: PublicSnapshot, state: MatchState): PublicSnapshot {
  const viewer = state.players.find((p) => p.id === snap.meId);
  if (!viewer) return snap;
  const ended = state.phase === 'ended';
  const viewerEclipse = isEclipseTeam(viewer.role);

  // 1) Ejected role only when the room confirms ejections (or the match is over).
  if (!state.settings.confirmEjects && !ended) {
    let changed = false;
    const evs = snap.recentEvents.map((ev): MatchEvent => {
      if (ev.kind === 'ejection' && ev.ejectedRole !== null) {
        changed = true;
        return { ...ev, ejectedRole: null };
      }
      return ev;
    });
    if (changed) snap.recentEvents = evs;
  }

  // 2) Mutaforma disguise: the true name and look stay on the host while playing (the id does not, see above).
  if (state.phase === 'playing' && !viewerEclipse) {
    for (const act of snap.actors) {
      if (act.id === viewer.id) continue;
      const p = state.players.find((q) => q.id === act.id);
      if (!p) continue;
      const morphed = p.mimicTimer > 0 && p.mimicTargetLook !== null && p.mimicTargetName !== null;
      if (!morphed) continue;
      act.name = act.displayName;
      act.trueLook = { ...act.displayLook };
    }
  }

  // 3) Vision culling (living crew / neutral viewers only; ghosts and Eclipse see more anyway).
  if (state.phase !== 'playing' || !viewer.alive || viewerEclipse) return snap;

  const blackout = state.activeSabotage?.kind === 'blackout';
  // Same radius as MatchScene's fog of war, so the client never misses an actor it could see.
  const visionR = crewVisionRadius(state.settings.crewVisionMul, blackout);
  const vfxR = visionR + 16;
  const hearR = blackout ? VOICE_HEAR_RANGE_BLACKOUT : VOICE_HEAR_RANGE;
  const trackerR = viewer.trackerTimer > 0 ? TRACKER_PULSE_RANGE : 0;
  const keepR = Math.max(visionR + VISION_SLACK, hearR, trackerR);
  const keepR2 = keepR * keepR;

  // While the viewer really watches the console (validated by the host in stepSimulation), keep the
  // positions that console shows: the sonar map shows everyone, CCTV only the camera frames, the
  // motion-sensor log shows no positions at all.
  const map = MAPS[state.mapId];
  const watchKind = viewer.watchingSurveillance ? map.surveillance.kind : null;
  if (watchKind !== 'sonar') {
    const cams = watchKind === 'cctv' ? map.cameras.map((c) => tileCenter(c.col, c.row)) : [];
    const camW = CCTV_VIEW_HALF_W + VISION_SLACK;
    const camH = CCTV_VIEW_HALF_H + VISION_SLACK;
    for (const act of snap.actors) {
      if (act.id === viewer.id) continue;
      const dx = act.x - viewer.x;
      const dy = act.y - viewer.y;
      if (dx * dx + dy * dy <= keepR2) continue;
      if (cams.some((c) => Math.abs(act.x - c.x) < camW && Math.abs(act.y - c.y) < camH)) continue;
      act.x = HIDDEN_ACTOR_POS;
      act.y = HIDDEN_ACTOR_POS;
      act.moving = false;
      act.inVent = false;
      act.cloaked = false;
      act.scanning = false;
      act.medScanning = false;
      act.emote = null;
    }
  }

  let closed: Set<string> | null = null;
  const filtered = snap.recentEvents.filter((ev) => {
    if (ev.kind !== 'ability_vfx' || ev.actorId === viewer.id) return true;
    const dx = ev.x - viewer.x;
    const dy = ev.y - viewer.y;
    if (dx * dx + dy * dy > vfxR * vfxR) return false;
    closed ??= new Set(Object.keys(state.closedDoors));
    return hasLineOfSight(getMapNav(state.mapId), map, viewer.x, viewer.y, ev.x, ev.y, closed);
  });
  if (filtered.length !== snap.recentEvents.length) snap.recentEvents = filtered;
  return snap;
}

