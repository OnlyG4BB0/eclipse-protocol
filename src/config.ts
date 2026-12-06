import type { MatchSettings, PlayerPrefs, QualityPreset, SeasonPreference } from './types';

export const APP_TITLE = 'ECLIPSE PROTOCOL';
export const APP_SUBTITLE = 'OPERAZIONE HELIOS // ANOMALIA COSMICA';
export const APP_VERSION = '1.3.0';
export const APP_CREATOR = 'Only_G4bb0';
export const APP_COLLABORATORS: readonly { name: string; role: string }[] = [];

/** PeerJS room ID prefix — shared between Web (GitHub Pages) & Android APK for 100% cross-play! */
export const PEER_ROOM_PREFIX = 'ECLIPSE-PROTO-V1-';
/**
 * Bump on ANY change that makes host and client disagree (wire format, map geometry / room / door /
 * task ids, rules): both sides resolve the map from their own bundled MAPS. v3 = rebuilt 112x76 maps.
 */
export const PROTOCOL_VERSION = 4;

/** Public web build: invite links always point here (inside the APK the page origin is https://localhost). */
export const PUBLIC_SITE_URL = 'https://eclipse-protocol-game.github.io/';

/** Public STUN ICE servers so Android 4G/5G and Desktop Wi-Fi connect reliably in P2P. */
export const PEER_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

/** World grid & physics constants (HD 2.5D Pixel Art). */
export const TILE_SIZE = 24;
export const SPRITE_W = 48;
export const SPRITE_H = 64;
export const SPRITE_WORLD_SCALE = 1.15;

export const PLAYER_RADIUS = 11;
export const BASE_MOVE_SPEED = 152;
export const SIM_TICK_HZ = 20;
export const SIM_DT = 1 / SIM_TICK_HZ;

/** Interaction radii (in world pixels). */
export const KILL_RANGE = 56;
export const REPORT_RANGE = 76;
export const INTERACT_RANGE = 58;
/** Half-size (px) of the world area each CCTV camera feed shows around its camera. */
export const CCTV_VIEW_HALF_W = 235;
export const CCTV_VIEW_HALF_H = 170;
export const VENT_RANGE = 52;
export const EMERGENCY_RANGE = 74;
export const DOOR_CLOSE_DURATION_SEC = 10;
export const DOOR_COOLDOWN_SEC = 22;

/**
 * Vision radii (in world pixels). Tuned for the 112x76 maps (v1.3, ~1.5x larger than v1.2 per side)
 * and the ~1060x600 world px camera framing: crew sees about half a big room, Eclipse a bit more.
 */
export const BASE_CREW_VISION = 290;
export const BASE_ECLIPSE_VISION = 370;
/** Blackout leaves the crew ~145 px of vision (290 * 0.5): tense, but never blind. */
export const BLACKOUT_VISION_MUL = 0.5;
/** Floor for the crew vision radius during a blackout, whatever the lobby vision multiplier. */
export const BLACKOUT_MIN_VISION = 110;

/**
 * Crew (and neutral) vision radius in world px. Renderer, bots and the host snapshot filter must all
 * use this so the fog, the visible actors and the culled snapshot always agree.
 */
export function crewVisionRadius(crewVisionMul: number, blackout: boolean): number {
  const r = BASE_CREW_VISION * crewVisionMul;
  // Never below the floor, but a blackout never widens an already tiny lobby radius either.
  return blackout ? Math.min(r, Math.max(BLACKOUT_MIN_VISION, r * BLACKOUT_VISION_MUL)) : r;
}

/** Proximity voice hearing radius (world pixels), reduced during a blackout. */
export const VOICE_HEAR_RANGE = 340;
export const VOICE_HEAR_RANGE_BLACKOUT = 200;
/** Radius of the Tracker's pulse markers around the player (world pixels). */
export const TRACKER_PULSE_RANGE = 440;

/** Sabotage parameters. */
export const SABOTAGE_COOLDOWN_SEC = 28;
export const MELTDOWN_TIMER_SEC = 42;

/** Role ability parameters. */
export const WRAITH_CLOAK_SEC = 9;
export const WRAITH_COOLDOWN_SEC = 24;
export const MIMIC_MORPH_SEC = 14;
export const MIMIC_COOLDOWN_SEC = 26;
export const SLAUGHTER_OVERDRIVE_SEC = 18;
export const SLAUGHTER_COOLDOWN_SEC = 30;
export const SLAUGHTER_SPEED_MUL = 1.32;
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
  enabledRoles: {
    medic: true,
    engineer: true,
    tracker: true,
    guardian: true,
    wraith: true,
    mimic: true,
    slaughter: true,
    anomaly: true,
  },
};

function defaultQualityForDevice(): QualityPreset {
  if (typeof window === 'undefined') return 'high';
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  return coarse ? 'balanced' : 'high';
}

export const DEFAULT_PREFS: PlayerPrefs = {
  name: 'Operativo',
  look: {
    suit: 'cobalt',
    pattern: 'stripes',
    visor: 'cyan',
    helmet: 'antenna',
    neck: 'none',
    hand: 'none',
    back: 'eva',
  },
  musicVol: 0.55,
  sfxVol: 0.8,
  voiceVol: 0.9,
  muted: false,
  voiceEnabled: false,
  touchScale: 1.0,
  quality: defaultQualityForDevice(),
  showFps: false,
  seasonOverride: 'auto',
  seenVersion: '',
};

const PREFS_KEY = 'eclipse_protocol_prefs_v2';

let prefsRevision = 0;

/** Increments on every savePrefs(): lets hot paths cache prefs and re-read them only after a change. */
export function getPrefsRevision(): number {
  return prefsRevision;
}

export function loadPrefs(): PlayerPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS, look: { ...DEFAULT_PREFS.look } };
    const parsed = JSON.parse(raw) as Partial<PlayerPrefs>;
    const q: QualityPreset =
      parsed.quality === 'high' || parsed.quality === 'balanced' || parsed.quality === 'performance'
        ? parsed.quality
        : defaultQualityForDevice();
    const season: SeasonPreference =
      parsed.seasonOverride === 'auto' ||
      parsed.seasonOverride === 'none' ||
      parsed.seasonOverride === 'halloween' ||
      parsed.seasonOverride === 'winter'
        ? parsed.seasonOverride
        : 'auto';

    return {
      name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim().slice(0, 14) : DEFAULT_PREFS.name,
      look: {
        suit: typeof parsed.look?.suit === 'string' ? parsed.look.suit : DEFAULT_PREFS.look.suit,
        pattern: typeof parsed.look?.pattern === 'string' ? parsed.look.pattern : DEFAULT_PREFS.look.pattern,
        visor: typeof parsed.look?.visor === 'string' ? parsed.look.visor : DEFAULT_PREFS.look.visor,
        helmet: typeof parsed.look?.helmet === 'string' ? parsed.look.helmet : DEFAULT_PREFS.look.helmet,
        neck: typeof parsed.look?.neck === 'string' ? parsed.look.neck : DEFAULT_PREFS.look.neck,
        hand: typeof parsed.look?.hand === 'string' ? parsed.look.hand : DEFAULT_PREFS.look.hand,
        back: typeof parsed.look?.back === 'string' ? parsed.look.back : DEFAULT_PREFS.look.back,
      },
      musicVol: typeof parsed.musicVol === 'number' ? Math.max(0, Math.min(1, parsed.musicVol)) : DEFAULT_PREFS.musicVol,
      sfxVol: typeof parsed.sfxVol === 'number' ? Math.max(0, Math.min(1, parsed.sfxVol)) : DEFAULT_PREFS.sfxVol,
      voiceVol: typeof parsed.voiceVol === 'number' ? Math.max(0, Math.min(1, parsed.voiceVol)) : DEFAULT_PREFS.voiceVol,
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_PREFS.muted,
      voiceEnabled: typeof parsed.voiceEnabled === 'boolean' ? parsed.voiceEnabled : DEFAULT_PREFS.voiceEnabled,
      touchScale: typeof parsed.touchScale === 'number' ? Math.max(0.75, Math.min(1.4, parsed.touchScale)) : 1.0,
      quality: q,
      showFps: typeof parsed.showFps === 'boolean' ? parsed.showFps : false,
      seasonOverride: season,
      seenVersion: typeof parsed.seenVersion === 'string' ? parsed.seenVersion : '',
    };
  } catch {
    return { ...DEFAULT_PREFS, look: { ...DEFAULT_PREFS.look } };
  }
}

export function savePrefs(prefs: PlayerPrefs): void {
  prefsRevision++;
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors in restricted WebViews
  }
}
