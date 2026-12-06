import type { EmoteId, KillStyleId, MapId, MatchSettings, RoleId, SabotageKind, SuitLook, Team } from '../types';

export type LobbySlot = {
  id: string;
  name: string;
  look: SuitLook;
  isBot: boolean;
  isHost: boolean;
};

export type PlayerState = {
  id: string;
  name: string;
  look: SuitLook;
  isBot: boolean;
  role: RoleId;
  alive: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  inVentId: string | null;
  ventTimer: number;
  killCooldown: number;
  abilityCooldown: number;
  emergenciesLeft: number;
  assignedTaskIds: string[];
  completedTaskIds: string[];
  scanningTask: boolean;
  medScanTimer: number;
  cloakTimer: number;
  mimicTargetLook: SuitLook | null;
  mimicTargetName: string | null;
  /** Id of the player whose genome the Mutaforma copied (names are display-only). */
  mimicTargetId: string | null;
  mimicTimer: number;
  overdriveTimer: number;
  trackerTimer: number;
  shielded: boolean;
  watchingSurveillance: boolean;
  emote: EmoteId | null;
  emoteTimer: number;
};

export type BodyState = {
  id: string;
  victimId: string;
  victimName: string;
  look: SuitLook;
  x: number;
  y: number;
  diedAtSec: number;
};

export type ActiveSabotage = {
  kind: SabotageKind;
  timerSec: number;
};

export type SensorLogEntry = {
  id: string;
  sensorName: string;
  actorName: string;
  suitId: string;
  timeSec: number;
};

export type ChatEntry = {
  id: string;
  senderId: string;
  senderName: string;
  suitId: string;
  text: string;
  ghostOnly: boolean;
};

export type MeetingState = {
  callerId: string;
  callerName: string;
  reason: 'body' | 'emergency';
  reportedVictimName: string | null;
  phase: 'discuss' | 'vote' | 'result';
  timerSec: number;
  votes: Record<string, string | 'skip'>;
  ejectedId: string | null;
  ejectedName: string | null;
  ejectedRole: RoleId | null;
  tie: boolean;
};

export type MatchEvent =
  | {
      id: number;
      kind: 'kill_cutscene';
      killerId: string;
      victimId: string;
      killerName: string;
      victimName: string;
      killerLook: SuitLook;
      victimLook: SuitLook;
      style: KillStyleId;
    }
  | {
      id: number;
      kind: 'shield_broken';
      killerId: string;
      targetId: string;
    }
  | {
      id: number;
      kind: 'meeting_called';
      callerName: string;
      reason: 'body' | 'emergency';
      victimName: string | null;
    }
  | {
      id: number;
      kind: 'sabotage_started';
      sabotage: SabotageKind;
    }
  | {
      id: number;
      kind: 'sabotage_fixed';
      sabotage: SabotageKind;
    }
  | {
      id: number;
      kind: 'ability_vfx';
      actorId: string;
      vfx: 'cloak' | 'morph' | 'radar' | 'shield' | 'vent_burst';
      x: number;
      y: number;
    }
  | {
      id: number;
      kind: 'ejection';
      ejectedName: string | null;
      ejectedLook: SuitLook | null;
      ejectedRole: RoleId | null;
      tie: boolean;
      confirmEjects: boolean;
    };

export type WinSummary = {
  winner: Team;
  reason: 'tasks' | 'ejected_all' | 'parity' | 'meltdown' | 'anomaly_ejected';
};

export type MatchPhase = 'playing' | 'meeting' | 'ended';

export type MatchState = {
  mapId: MapId;
  phase: MatchPhase;
  settings: MatchSettings;
  elapsedSec: number;
  players: PlayerState[];
  bodies: BodyState[];
  activeSabotage: ActiveSabotage | null;
  sabotageCooldown: number;
  closedDoors: Record<string, number>; // doorId -> remaining seconds
  doorCooldowns: Record<string, number>; // roomId -> remaining cooldown
  sensorLogs: SensorLogEntry[];
  sensorLastCross: Record<string, number>;
  meeting: MeetingState | null;
  chat: ChatEntry[];
  taskProgress: number; // 0..1
  win: WinSummary | null;
  nextEventId: number;
  events: MatchEvent[];
};

/** Sanitized per-actor view sent over the wire (never leaks hidden roles!). */
export type PublicActorView = {
  id: string;
  name: string;
  displayName: string;
  trueLook: SuitLook;
  displayLook: SuitLook;
  alive: boolean;
  x: number;
  y: number;
  moving: boolean;
  facing: 1 | -1;
  inVent: boolean;
  scanning: boolean;
  medScanning: boolean;
  cloaked: boolean;
  mutatedForm: boolean;
  shieldedVisible: boolean;
  knownEclipseAlly: boolean;
  emote: EmoteId | null;
  revealedRole?: RoleId;
  badgeText?: string;
};

export type PublicSnapshot = {
  mapId: MapId;
  phase: MatchPhase;
  elapsedSec: number;
  meId: string;
  myRole: RoleId;
  myAssignedTasks: string[];
  myCompletedTasks: string[];
  myKillCooldown: number;
  myAbilityCooldown: number;
  myEmergenciesLeft: number;
  myInVentId: string | null;
  myTrackerActive: boolean;
  myMimicReadyName: string | null;
  taskProgress: number;
  activeSabotage: ActiveSabotage | null;
  sabotageCooldown: number;
  closedDoorIds: string[];
  anyCctvActive: boolean;
  sensorLogs: SensorLogEntry[];
  actors: PublicActorView[];
  bodies: BodyState[];
  meeting: {
    callerId: string;
    callerName: string;
    reason: 'body' | 'emergency';
    reportedVictimName: string | null;
    phase: 'discuss' | 'vote' | 'result';
    timerSec: number;
    votedIds: string[];
    voteMap?: Record<string, string | 'skip'>;
    ejectedId: string | null;
    ejectedName: string | null;
    ejectedRole: RoleId | null;
    tie: boolean;
  } | null;
  chat: ChatEntry[];
  win: WinSummary | null;
  recentEvents: MatchEvent[];
};

export type PlayerInputCmd = {
  dx: number;
  dy: number;
  scanningTask?: boolean;
  watchingSurveillance?: boolean;
};
