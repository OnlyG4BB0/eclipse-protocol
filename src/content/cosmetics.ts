import type { SuitLook } from '../types';

export type SuitColorDef = {
  id: string;
  name: string;
  primary: string;
  shadow: string;
  deep: string;
  highlight: string;
  trim: string;
};

export type VisorColorDef = {
  id: string;
  name: string;
  glow: string;
  core: string;
  dark: string;
};

export type HelmetDef = {
  id: string;
  name: string;
  desc: string;
};

export const SUIT_COLORS: readonly SuitColorDef[] = [
  { id: 'cobalt', name: 'Cobalto Astra', primary: '#2d6cdf', shadow: '#1b4394', deep: '#102557', highlight: '#6ca2ff', trim: '#90beff' },
  { id: 'crimson', name: 'Cremisi Marte', primary: '#d92b4b', shadow: '#941832', deep: '#540b1d', highlight: '#ff6b85', trim: '#ffa3b3' },
  { id: 'emerald', name: 'Smeraldo Bio', primary: '#1ea87a', shadow: '#116e50', deep: '#093d2d', highlight: '#54e0ae', trim: '#9bf5d1' },
  { id: 'amber', name: 'Ambra Solare', primary: '#e88b1c', shadow: '#a6580c', deep: '#5c2c04', highlight: '#ffbe55', trim: '#ffe09e' },
  { id: 'titanium', name: 'Titanio Bianco', primary: '#cdd8e8', shadow: '#8c9bb3', deep: '#515e75', highlight: '#f5f9ff', trim: '#ffffff' },
  { id: 'obsidian', name: 'Ossidiana Stealth', primary: '#333a4d', shadow: '#1e2330', deep: '#10131c', highlight: '#5c6885', trim: '#8b99b8' },
  { id: 'amethyst', name: 'Ametista Nebula', primary: '#8338ec', shadow: '#541da8', deep: '#2d0d61', highlight: '#b57cff', trim: '#dec0ff' },
  { id: 'cyan', name: 'Ciano Criogenico', primary: '#12b5cb', shadow: '#0a788a', deep: '#05434f', highlight: '#64e9fa', trim: '#b3f6ff' },
  { id: 'coral', name: 'Corallo Plasma', primary: '#ff5d8f', shadow: '#ba2f5c', deep: '#6e1433', highlight: '#ff9ebb', trim: '#ffd1df' },
  { id: 'lime', name: 'isotopo Lime', primary: '#70c11c', shadow: '#46820b', deep: '#244704', highlight: '#a6eb57', trim: '#d5f7ab' },
  { id: 'copper', name: 'Bronzo Industriale', primary: '#b86439', shadow: '#7d3e1e', deep: '#47200c', highlight: '#e6956a', trim: '#f5c2a6' },
  { id: 'indigo', name: 'Indaco Abissale', primary: '#4347b5', shadow: '#282b7d', deep: '#15174a', highlight: '#7a7ff0', trim: '#b4b8ff' },
  { id: 'gold', name: 'Oro Comando', primary: '#d4af37', shadow: '#947317', deep: '#523d07', highlight: '#ffe066', trim: '#fff2b2' },
  { id: 'maroon', name: 'Porpora Vuoto', primary: '#7a1f4c', shadow: '#4d0f2e', deep: '#290617', highlight: '#b5487e', trim: '#e08ab4' },
];

export const VISOR_COLORS: readonly VisorColorDef[] = [
  { id: 'cyan', name: 'Ciano Olografico', glow: '#00f5d4', core: '#befcfb', dark: '#008c7a' },
  { id: 'amber', name: 'Ambra Termico', glow: '#ffb703', core: '#fff1b8', dark: '#b57200' },
  { id: 'crimson', name: 'Rosso Tattico', glow: '#ff2a6d', core: '#ffc2d4', dark: '#9e0b3b' },
  { id: 'emerald', name: 'Verde Notturno', glow: '#38ef7d', core: '#c8ffdc', dark: '#138a43' },
  { id: 'violet', name: 'Viola Quantico', glow: '#c77dff', core: '#f0d9ff', dark: '#6c25ad' },
  { id: 'silver', name: 'Specchio Cromo', glow: '#cbd5e1', core: '#ffffff', dark: '#64748b' },
];

export const HELMETS: readonly HelmetDef[] = [
  { id: 'none', name: 'Casco Standard', desc: 'Casco pressurizzato EVA di serie.' },
  { id: 'antenna', name: 'Antenna Telemetria', desc: 'Trasmettitore a lungo raggio con LED pulsante.' },
  { id: 'commander', name: 'Cresta Comandante', desc: 'Fregio dorato da ufficiale di ponte.' },
  { id: 'halo', name: 'Anello Olografico', desc: 'Proiezione anulare quantica sospesa.' },
  { id: 'nvg', name: 'Visore Tri-Ottico', desc: 'Modulo tattico multi-spettro frontale.' },
  { id: 'biohazard', name: 'Filtro Bio-Hazard', desc: 'Respiratore rinforzato anti-spore.' },
  { id: 'drone', name: 'Micro-Drone Spalla', desc: 'Sonda autonoma che orbita accanto alla tuta.' },
  { id: 'horns', name: 'Corna Valkyrie', desc: 'Appendici corazzate da assalto orbitale.' },
  { id: 'crystal', name: 'Frammento Eclissi', desc: 'Cristallo anomalo che emette luce cremisi.' },
  { id: 'captain', name: 'Berretto Ammiraglio', desc: 'Copricapo della Flotta Stellare Helios.' },
];

export const BOT_CALLSIGNS: readonly string[] = [
  'Vega',
  'Orion',
  'Nyx',
  'Kael',
  'Lyra',
  'Dante',
  'Sora',
  'Vance',
  'Nova',
  'Drako',
  'Iris',
  'Cassian',
  'Rhea',
  'Zero',
];

export function getSuitColor(id: string): SuitColorDef {
  return SUIT_COLORS.find((c) => c.id === id) ?? SUIT_COLORS[0]!;
}

export function getVisorColor(id: string): VisorColorDef {
  return VISOR_COLORS.find((v) => v.id === id) ?? VISOR_COLORS[0]!;
}

export function getHelmet(id: string): HelmetDef {
  return HELMETS.find((h) => h.id === id) ?? HELMETS[0]!;
}

export function randomLook(usedSuits?: Set<string>): SuitLook {
  const available = SUIT_COLORS.filter((c) => !usedSuits?.has(c.id));
  const pool = available.length > 0 ? available : SUIT_COLORS;
  const suit = pool[Math.floor(Math.random() * pool.length)]!.id;
  const visor = VISOR_COLORS[Math.floor(Math.random() * VISOR_COLORS.length)]!.id;
  const helmet = HELMETS[Math.floor(Math.random() * HELMETS.length)]!.id;
  usedSuits?.add(suit);
  return { suit, visor, helmet };
}
