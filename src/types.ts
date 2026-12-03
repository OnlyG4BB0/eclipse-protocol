export type MapId = 'helios' | 'erebus' | 'abyss';

export type Team = 'crew' | 'eclipse' | 'neutral';

export type RoleId =
  | 'operative'
  | 'medic'
  | 'engineer'
  | 'tracker'
  | 'guardian'
  | 'assimilator'
  | 'wraith'
  | 'mimic'
  | 'anomaly';

export type SuitLook = {
  suit: string;
  visor: string;
  helmet: string;
};

export type KillStyleId = 'tendrils' | 'visor_shatter' | 'void_rift';

export type EmoteId = 'wave' | 'alert' | 'dance' | 'scan';

export type TaskKind =
  | 'wires'
  | 'oscilloscope'
  | 'keypad'
  | 'biopurge'
  | 'hexshield'
  | 'medscan';

export type SabotageKind = 'blackout' | 'meltdown' | 'comms';

export type SurveillanceKind = 'cctv' | 'motion_log' | 'sonar';

export type MatchSettings = {
  mapId: MapId | 'random';
  maxPlayers: number;
  eclipseCount: number;
  botCount: number;
  moveSpeedMul: number;
  crewVisionMul: number;
  eclipseVisionMul: number;
  killCooldownSec: number;
  discussSec: number;
  voteSec: number;
  tasksPerPlayer: number;
  emergencyPerPlayer: number;
  specialRoles: boolean;
  confirmEjects: boolean;
};

export type PlayerPrefs = {
  name: string;
  look: SuitLook;
  musicVol: number;
  sfxVol: number;
  muted: boolean;
  touchScale: number;
};
