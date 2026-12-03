import type { MapId } from '../../types';
import { ABYSS_MAP } from './abyss';
import { EREBUS_MAP } from './erebus';
import { HELIOS_MAP } from './helios';
import { SECURITY87_MAP } from './security87';
import type { MapDef } from './types';

export const MAPS: Record<MapId, MapDef> = {
  helios: HELIOS_MAP,
  erebus: EREBUS_MAP,
  abyss: ABYSS_MAP,
  security87: SECURITY87_MAP,
};

export const MAP_LIST: readonly MapDef[] = [HELIOS_MAP, EREBUS_MAP, ABYSS_MAP, SECURITY87_MAP];

export function resolveMapId(choice: MapId | 'random'): MapId {
  if (choice !== 'random') return choice;
  const pick = MAP_LIST[Math.floor(Math.random() * MAP_LIST.length)]!;
  return pick.id;
}
