import type { MapId, SabotageKind, SurveillanceKind, TaskKind } from '../../types';

export type TileCoord = readonly [number, number];

export type FloorPattern =
  | 'deck_metal'
  | 'lab_hex'
  | 'grate_dark'
  | 'marble_obsidian'
  | 'wood_arcane'
  | 'bio_moss'
  | 'hydro_steel'
  | 'hazard_bay'
  | 'arcade_check'
  | 'corridor_tech';

export type StepSurface = 'step_metal' | 'step_tile' | 'step_stone' | 'step_water';

export type RoomDef = {
  id: string;
  name: string;
  col: number;
  row: number;
  w: number;
  h: number;
  chamfer?: number;
  floor: FloorPattern;
  surface: StepSurface;
  tint: number;
  tintAlt: number;
  lightColor: number;
  lightIntensity?: number;
};

export type CorridorDef = {
  col: number;
  row: number;
  w: number;
  h: number;
  floor?: FloorPattern;
};

export type PropKind =
  | 'holo_table'
  | 'reactor_core'
  | 'cryo_pod'
  | 'server_rack'
  | 'med_scanner'
  | 'console_wide'
  | 'cargo_crate'
  | 'power_breaker'
  | 'bookshelf_arcane'
  | 'bio_vat'
  | 'sonar_dish'
  | 'window_pano'
  | 'arcade_cab'
  | 'stage_lights'
  | 'pillar_25d';

export type PropDef = {
  kind: PropKind;
  col: number;
  row: number;
  w: number;
  h: number;
  solid?: boolean;
  glowColor?: number;
};

export type VentNodeDef = {
  id: string;
  col: number;
  row: number;
  links: readonly string[];
};

export type TaskStationDef = {
  id: string;
  col: number;
  row: number;
  roomName: string;
  kind: TaskKind;
};

export type DoorDef = {
  id: string;
  roomId: string;
  col: number;
  row: number;
  w: number;
  h: number;
  orientation: 'h' | 'v';
};

export type CameraSpotDef = {
  id: string;
  name: string;
  col: number;
  row: number;
};

export type SensorZoneDef = {
  id: string;
  name: string;
  col: number;
  row: number;
  w: number;
  h: number;
};

export type SabotageStationDef = {
  kind: SabotageKind;
  label: string;
  col: number;
  row: number;
  roomName: string;
};

export type MapDef = {
  id: MapId;
  name: string;
  subtitle: string;
  mechanicSummary: string;
  cols: number;
  rows: number;
  backdrop: 'space_eclipse' | 'gothic_storm' | 'deep_abyss' | 'neon_night';
  wallPalette: {
    voidBg: number;
    wallTop: number;
    wallTopTrim: number;
    wallFace: number;
    wallFaceDark: number;
    baseboard: number;
  };
  spawn: TileCoord;
  emergencyPos: TileCoord;
  surveillance: {
    kind: SurveillanceKind;
    label: string;
    col: number;
    row: number;
    roomName: string;
  };
  cameras: readonly CameraSpotDef[];
  sensors: readonly SensorZoneDef[];
  rooms: readonly RoomDef[];
  corridors: readonly CorridorDef[];
  doors: readonly DoorDef[];
  vents: readonly VentNodeDef[];
  tasks: readonly TaskStationDef[];
  sabotages: readonly SabotageStationDef[];
  props: readonly PropDef[];
};
