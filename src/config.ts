import type { MatchSettings, PlayerPrefs } from './types';

export const APP_TITLE = 'ECLIPSE PROTOCOL';
export const APP_SUBTITLE = 'OPERAZIONE HELIOS // ANOMALIA COSMICA';
export const APP_VERSION = '1.0.0';
export const APP_CREATOR = 'OnlyG4BB0';

/** PeerJS room ID prefix so room codes stay 5 uppercase alphanumeric chars. */
export const PEER_ROOM_PREFIX = 'ECLIPSE-PROTO-V1-';
export const PROTOCOL_VERSION = 1;

/** World grid & physics constants (HD 2.5D Pixel Art). */
export const TILE_SIZE = 24;
export const SPRITE_W = 48;
export const SPRITE_H = 64;
export const SPRITE_WORLD_SCALE = 1.15;

export const PLAYER_RADIUS = 11;
export const BASE_MOVE_SPEED = 152; // px/sec at 1.0x
export const SIM_TICK_HZ = 20;
export const SIM_DT = 1 / SIM_TICK_HZ;

/** Interaction radii (in world pixels). */
export const KILL_RANGE = 56;
export const REPORT_RANGE = 76;
export const INTERACT_RANGE = 58;
export const VENT_RANGE = 52;
export const EMERGENCY_RANGE = 74;
export const DOOR_CLOSE_DURATION_SEC = 10;
export const DOOR_COOLDOWN_SEC = 22;

/** Vision radii (in world pixels). */
export const BASE_CREW_VISION = 215;
export const BASE_ECLIPSE_VISION = 290;
export const BLACKOUT_VISION_MUL = 0.36;

/** Sabotage parameters. */
export const SABOTAGE_COOLDOWN_SEC = 28;
export const MELTDOWN_TIMER_SEC = 42;

/** Role ability parameters. */
export const WRAITH_CLOAK_SEC = 9;
export const WRAITH_COOLDOWN_SEC = 24;
export const MIMIC_MORPH_SEC = 14;
export const MIMIC_COOLDOWN_SEC = 26;
export const TRACKER_PULSE_SEC = 7;
export const TRACKER_COOLDOWN_SEC = 20;
export const GUARDIAN_COOLDOWN_SEC = 28;
export const ENGINEER_VENT_MAX_SEC = 8;
export const ENGINEER_VENT_COOLDOWN_SEC = 18;

export const DEFAULT_SETTINGS: MatchSettings = {
  mapId: 'helios',
  maxPlayers: 10,
  eclipseCount: 2,
  botCount: 7,
  moveSpeedMul: 1.05,
  crewVisionMul: 1.0,
  eclipseVisionMul: 1.35,
  killCooldownSec: 22,
  discussSec: 25,
  voteSec: 45,
  tasksPerPlayer: 5,
  emergencyPerPlayer: 1,
  specialRoles: true,
  confirmEjects: true,
};

export const DEFAULT_PREFS: PlayerPrefs = {
  name: 'Operativo',
  look: {
    suit: 'cobalt',
    visor: 'cyan',
    helmet: 'antenna',
  },
  musicVol: 0.55,
  sfxVol: 0.8,
  muted: false,
  touchScale: 1.0,
};

const PREFS_KEY = 'eclipse_protocol_prefs_v1';

export function loadPrefs(): PlayerPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS, look: { ...DEFAULT_PREFS.look } };
    const parsed = JSON.parse(raw) as Partial<PlayerPrefs>;
    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 14) : DEFAULT_PREFS.name,
      look: {
        suit: typeof parsed.look?.suit === 'string' ? parsed.look.suit : DEFAULT_PREFS.look.suit,
        visor: typeof parsed.look?.visor === 'string' ? parsed.look.visor : DEFAULT_PREFS.look.visor,
        helmet: typeof parsed.look?.helmet === 'string' ? parsed.look.helmet : DEFAULT_PREFS.look.helmet,
      },
      musicVol: typeof parsed.musicVol === 'number' ? Math.max(0, Math.min(1, parsed.musicVol)) : DEFAULT_PREFS.musicVol,
      sfxVol: typeof parsed.sfxVol === 'number' ? Math.max(0, Math.min(1, parsed.sfxVol)) : DEFAULT_PREFS.sfxVol,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_PREFS.muted,
      touchScale: typeof parsed.touchScale === 'number' ? Math.max(0.75, Math.min(1.35, parsed.touchScale)) : 1.0,
    };
  } catch {
    return { ...DEFAULT_PREFS, look: { ...DEFAULT_PREFS.look } };
  }
}

export function savePrefs(prefs: PlayerPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore private-mode storage quota errors
  }
}
