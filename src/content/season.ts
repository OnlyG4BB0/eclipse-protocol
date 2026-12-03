import { loadPrefs } from '../config';
import type { SeasonTheme } from '../types';

export function getActiveSeason(): SeasonTheme {
  const pref = loadPrefs().seasonOverride;
  if (pref !== 'auto') return pref;
  const month = new Date().getMonth(); // 0 = Jan, 9 = Oct, 11 = Dec
  if (month === 9) return 'halloween';
  if (month === 11) return 'winter';
  return 'none';
}

export function seasonLabel(theme: SeasonTheme): string {
  if (theme === 'halloween') return 'HALLOWEEN ECLIPSE';
  if (theme === 'winter') return 'AURORA INVERNALE';
  return 'STANDARD';
}
