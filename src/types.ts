export type MapId = 'helios' | 'erebus' | 'abyss' | 'security87';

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
  | 'slaughter'
  | 'anomaly';

export type SuitLook = {
  suit: string;
  pattern: string;
  visor: string;
  helmet: string;
  neck: string;
  hand: string;
  back: string;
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

export type QualityPreset = 'high' | 'balanced' | 'performance';

export type SeasonTheme = 'none' | 'halloween' | 'winter';
export type SeasonPreference = 'auto' | SeasonTheme;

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
  enabledRoles: Partial<Record<RoleId, boolean>>;
};

export type PlayerPrefs = {
  name: string;
  look: SuitLook;
  musicVol: number;
  sfxVol: number;
  voiceVol: number;
  muted: boolean;
  voiceEnabled: boolean;
  touchScale: number;
  quality: QualityPreset;
  showFps: boolean;
  seasonOverride: SeasonPreference;
  seenVersion: string;
};
