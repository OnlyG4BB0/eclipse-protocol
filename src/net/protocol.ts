import { PROTOCOL_VERSION } from '../config';
import type { LobbySlot, PlayerInputCmd, PublicSnapshot } from '../game/state';
import type { EmoteId, MatchSettings, SabotageKind, SuitLook } from '../types';

export type ClientToHostMsg =
  | { t: 'hello'; ver: number; name: string; look: SuitLook }
  | { t: 'update_look'; name: string; look: SuitLook }
  | { t: 'input'; cmd: PlayerInputCmd }
  | { t: 'action'; kind: 'kill' | 'vent' | 'vent_cycle' | 'ability' | 'report' | 'fix_sabotage'; targetId?: string }
  | { t: 'emote'; emote: EmoteId }
  | { t: 'sabotage'; sabotage: SabotageKind }
  | { t: 'close_doors'; roomId: string }
  | { t: 'task_done'; taskId: string }
  | { t: 'vote'; target: string | 'skip' }
  | { t: 'chat'; text: string };

export type HostToClientMsg =
  | { t: 'lobby_state'; ver: number; yourId: string; roomCode: string; slots: LobbySlot[]; settings: MatchSettings }
  | { t: 'match_start'; snapshot: PublicSnapshot }
  /**
   * 20 Hz match state. `sameChat` / `sameSensors`: the chat / sensor log did not change since the
   * previous snapshot, so they were left out (sent empty) and the client keeps its last copy.
   */
  | { t: 'snapshot'; snapshot: PublicSnapshot; sameChat?: boolean; sameSensors?: boolean }
  | { t: 'return_lobby'; slots: LobbySlot[]; settings: MatchSettings }
  | { t: 'kicked'; reason: string }
  /** PeerJS ids of every room member (playerId -> peerId) so clients can build the proximity-voice mesh. */
  | { t: 'voice_roster'; peers: Record<string, string> };

/** Italian reason sent to a client whose game build speaks another protocol version. */
export const VERSION_MISMATCH_REASON =
  'Versione del gioco diversa da quella dell’host: aggiorna ECLIPSE PROTOCOL all’ultima versione e riprova.';

/** A well-formed `hello` from a different protocol version (outdated APK / cached web build)? */
export function isMismatchedHello(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const msg = raw as Record<string, unknown>;
  return msg.t === 'hello' && msg.ver !== PROTOCOL_VERSION;
}

export function isValidClientMsg(raw: unknown): raw is ClientToHostMsg {
  if (!raw || typeof raw !== 'object') return false;
  const msg = raw as Record<string, unknown>;
  if (typeof msg.t !== 'string') return false;

  switch (msg.t) {
    case 'hello':
      return msg.ver === PROTOCOL_VERSION && typeof msg.name === 'string' && typeof msg.look === 'object' && msg.look !== null;
    case 'update_look':
      return typeof msg.name === 'string' && typeof msg.look === 'object' && msg.look !== null;
    case 'input':
      return typeof msg.cmd === 'object' && msg.cmd !== null;
    case 'action':
      return typeof msg.kind === 'string';
    case 'emote':
      return msg.emote === 'wave' || msg.emote === 'alert' || msg.emote === 'dance' || msg.emote === 'scan';
    case 'sabotage':
      return msg.sabotage === 'blackout' || msg.sabotage === 'meltdown' || msg.sabotage === 'comms';
    case 'close_doors':
      return typeof msg.roomId === 'string';
    case 'task_done':
      return typeof msg.taskId === 'string';
    case 'vote':
      return typeof msg.target === 'string';
    case 'chat':
      return typeof msg.text === 'string';
    default:
      return false;
  }
}
