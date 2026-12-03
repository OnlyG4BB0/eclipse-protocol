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
  eyeStyle?: 'visor' | 'animatronic' | 'void_eyes';
};

export type CosmeticOption = {
  id: string;
  name: string;
  desc: string;
};

export type CollabPreset = {
  id: string;
  name: string;
  look: SuitLook;
};

export const SUIT_COLORS: readonly SuitColorDef[] = [
  { id: 'cobalt', name: 'Cobalto Astra', primary: '#2d6cdf', shadow: '#1b4394', deep: '#102557', highlight: '#6ca2ff', trim: '#90beff' },
  { id: 'crimson', name: 'Cremisi Marte', primary: '#d92b4b', shadow: '#941832', deep: '#540b1d', highlight: '#ff6b85', trim: '#ffa3b3' },
  { id: 'emerald', name: 'Smeraldo Bio', primary: '#1ea87a', shadow: '#116e50', deep: '#093d2d', highlight: '#54e0ae', trim: '#9bf5d1' },
  { id: 'amber', name: 'Ambra Solare', primary: '#e88b1c', shadow: '#a6580c', deep: '#5c2c04', highlight: '#ffbe55', trim: '#ffe09e' },
  { id: 'titanium', name: 'Titanio Bianco', primary: '#cdd8e8', shadow: '#8c9bb3', deep: '#515e75', highlight: '#f5f9ff', trim: '#ffffff' },
  { id: 'obsidian', name: 'Ossidiana Stealth', primary: '#333a4d', shadow: '#1e2330', deep: '#10131c', highlight: '#5c6885', trim: '#8b99b8' },
  { id: 'purple_guard', name: 'Purple Security', primary: '#6f2dbd', shadow: '#491982', deep: '#280a4d', highlight: '#a663cc', trim: '#d6a4ff' },
  { id: 'spring_gold', name: 'Oro Spring-Mech', primary: '#c7a03c', shadow: '#8c6b1c', deep: '#4f3a0a', highlight: '#efd16d', trim: '#fff1a8' },
  { id: 'freddy_choc', name: 'Bronzo Freddy', primary: '#7a4b2a', shadow: '#4f2e17', deep: '#2e1809', highlight: '#a86f46', trim: '#d49d74' },
  { id: 'ghost_pitch', name: 'Notte Spettrale', primary: '#1d202b', shadow: '#11131a', deep: '#07080c', highlight: '#373d52', trim: '#636d8c' },
  { id: 'amethyst', name: 'Ametista Nebula', primary: '#8338ec', shadow: '#541da8', deep: '#2d0d61', highlight: '#b57cff', trim: '#dec0ff' },
  { id: 'cyan', name: 'Ciano Criogenico', primary: '#12b5cb', shadow: '#0a788a', deep: '#05434f', highlight: '#64e9fa', trim: '#b3f6ff' },
  { id: 'coral', name: 'Corallo Plasma', primary: '#ff5d8f', shadow: '#ba2f5c', deep: '#6e1433', highlight: '#ff9ebb', trim: '#ffd1df' },
  { id: 'lime', name: 'Isotopo Lime', primary: '#70c11c', shadow: '#46820b', deep: '#244704', highlight: '#a6eb57', trim: '#d5f7ab' },
  { id: 'copper', name: 'Rame Industriale', primary: '#b86439', shadow: '#7d3e1e', deep: '#47200c', highlight: '#e6956a', trim: '#f5c2a6' },
  { id: 'indigo', name: 'Indaco Abissale', primary: '#4347b5', shadow: '#282b7d', deep: '#15174a', highlight: '#7a7ff0', trim: '#b4b8ff' },
  { id: 'gold', name: 'Oro Comando', primary: '#d4af37', shadow: '#947317', deep: '#523d07', highlight: '#ffe066', trim: '#fff2b2' },
  { id: 'maroon', name: 'Porpora Vuoto', primary: '#7a1f4c', shadow: '#4d0f2e', deep: '#290617', highlight: '#b5487e', trim: '#e08ab4' },
];

export const PATTERNS: readonly CosmeticOption[] = [
  { id: 'none', name: 'Liscia', desc: 'Corazza EVA pulita monocolore.' },
  { id: 'stripes', name: 'Strisce Tattiche', desc: 'Bande da squadra d’assalto sul torace.' },
  { id: 'circuits', name: 'Cyber-Circuiti', desc: 'Tracciati luminosi integrati nella tuta.' },
  { id: 'nebula', name: 'Galassia Nebula', desc: 'Stelline cosmiche scintillanti sull’armatura.' },
  { id: 'camo', name: 'Mimetico Urbano', desc: 'Chiazze tattiche ad alto contrasto.' },
  { id: 'mecha', name: 'Giunti Mecha', desc: 'Piastre metalliche stile endoscheletro animatronico.' },
  { id: 'frayed', name: 'Abito Frangiato', desc: 'Orlo nero logoro per cosplay oscuri.' },
];

export const VISOR_COLORS: readonly VisorColorDef[] = [
  { id: 'cyan', name: 'Ciano Holo', glow: '#00f5d4', core: '#befcfb', dark: '#008c7a', eyeStyle: 'visor' },
  { id: 'amber', name: 'Ambra Termico', glow: '#ffb703', core: '#fff1b8', dark: '#b57200', eyeStyle: 'visor' },
  { id: 'crimson', name: 'Rosso Tattico', glow: '#ff2a6d', core: '#ffc2d4', dark: '#9e0b3b', eyeStyle: 'visor' },
  { id: 'emerald', name: 'Verde Notturno', glow: '#38ef7d', core: '#c8ffdc', dark: '#138a43', eyeStyle: 'visor' },
  { id: 'violet', name: 'Viola Quantico', glow: '#c77dff', core: '#f0d9ff', dark: '#6c25ad', eyeStyle: 'visor' },
  { id: 'silver', name: 'Specchio Cromo', glow: '#cbd5e1', core: '#ffffff', dark: '#64748b', eyeStyle: 'visor' },
  { id: 'animatronic_green', name: 'Occhi Smeraldo', glow: '#22c55e', core: '#dcfce7', dark: '#052e16', eyeStyle: 'animatronic' },
  { id: 'eclipse_void', name: 'Sguardo Vuoto', glow: '#ff2a6d', core: '#ffffff', dark: '#05050a', eyeStyle: 'void_eyes' },
];

export const HELMETS: readonly CosmeticOption[] = [
  { id: 'none', name: 'Standard', desc: 'Casco pressurizzato EVA di serie.' },
  { id: 'antenna', name: 'Antenna', desc: 'Trasmettitore telemetrico con LED pulsante.' },
  { id: 'commander', name: 'Comandante', desc: 'Cresta dorata da ufficiale di ponte.' },
  { id: 'halo', name: 'Aureola', desc: 'Anello olografico sospeso sul casco.' },
  { id: 'nvg', name: 'Tri-Ottico', desc: 'Visore notturno tattico a 3 lenti.' },
  { id: 'biohazard', name: 'Bio-Hazard', desc: 'Respiratore rinforzato anti-spore.' },
  { id: 'drone', name: 'Micro-Drone', desc: 'Sonda autonoma che orbita accanto alla tuta.' },
  { id: 'horns', name: 'Corna Valkyrie', desc: 'Appendici corazzate da assalto orbitale.' },
  { id: 'crystal', name: 'Cristallo', desc: 'Frammento d’Eclissi pulsante.' },
  { id: 'captain', name: 'Ammiraglio', desc: 'Berretto bianco della flotta Helios.' },
  { id: 'guard_cap', name: 'Guardia', desc: 'Collab: Berretto da guardia notturna con stemma oro.' },
  { id: 'spring_mech', name: 'Spring-Mech', desc: 'Collab: Maschera dorata con orecchie asimmetriche e occhi verdi.' },
  { id: 'ghost_mask', name: 'Ghost-Mask', desc: 'Collab: Maschera bianca spettrale iconica.' },
  { id: 'fredbear', name: 'Fredbear', desc: 'Collab: Elmo orso dorato con cilindro viola.' },
  { id: 'freddy', name: 'Freddy', desc: 'Collab: Elmo orso cioccolato con cilindro nero.' },
  { id: 'oni', name: 'Cyber-Oni', desc: 'Maschera da samurai cibernetico con corna cremisi.' },
];

export const NECKS: readonly CosmeticOption[] = [
  { id: 'none', name: 'Nessuno', desc: 'Colletto standard della tuta.' },
  { id: 'guard_tie', name: 'Cravatta+Badge', desc: 'Collab: Cravatta nera con distintivo dorato.' },
  { id: 'bowtie_black', name: 'Papillon Nero', desc: 'Collab: Elegante papillon nero da palco.' },
  { id: 'bowtie_purple', name: 'Papillon Viola', desc: 'Collab: Papillon viola lucido Fredbear.' },
  { id: 'scarf', name: 'Sciarpa Tattica', desc: 'Sciarpa cremisi antivento.' },
  { id: 'rope_belt', name: 'Cintura Corda', desc: 'Collab: Fascia in corda per costume Ghost-Mask.' },
  { id: 'energy_collar', name: 'Collare Holo', desc: 'Anello energetico ciano luminescente.' },
];

export const HANDS: readonly CosmeticOption[] = [
  { id: 'none', name: 'Mani Libere', desc: 'Nessun equipaggiamento impugnato.' },
  { id: 'plasma_axe', name: 'Ascia Plasma', desc: 'Collab: Ascia rossa/oro con lama affilata argento.' },
  { id: 'void_blade', name: 'Lama Fotonica', desc: 'Collab: Pugnale cromato riflettente.' },
  { id: 'mic', name: 'Microfono', desc: 'Collab: Microfono vintage da palco Security-87.' },
  { id: 'scanner', name: 'Bio-Scanner', desc: 'Rilevatore palmare con schermo verde.' },
  { id: 'torch', name: 'Torcia', desc: 'Torcia tattica con fascio luminoso.' },
  { id: 'eclipse_cube', name: 'Cubo Eclissi', desc: 'Artefatto fluttuante di energia cremisi.' },
];

export const BACKS: readonly CosmeticOption[] = [
  { id: 'eva', name: 'Zaino EVA', desc: 'Unità ossigeno standard con LED.' },
  { id: 'jetpack', name: 'Jetpack Doppio', desc: 'Propulsori a doppia turbina con fiamma blu.' },
  { id: 'cloak', name: 'Mantello Oscuro', desc: 'Collab: Mantello nero frangiato svolazzante.' },
  { id: 'wings', name: 'Ali Olografiche', desc: 'Ali energetiche traslucide ciano/viola.' },
  { id: 'cryo_tank', name: 'Serbatoio Cryo', desc: 'Capsula criogenica a liquido luminoso.' },
  { id: 'katana', name: 'Katana Fodero', desc: 'Lama cyber fissata in diagonale sulla schiena.' },
];

export const COLLAB_PRESETS: readonly CollabPreset[] = [
  {
    id: 'preset_spring',
    name: 'SPRING-MECH',
    look: {
      suit: 'spring_gold',
      pattern: 'mecha',
      visor: 'animatronic_green',
      helmet: 'spring_mech',
      neck: 'guard_tie',
      hand: 'plasma_axe',
      back: 'eva',
    },
  },
  {
    id: 'preset_purple',
    name: 'GUARDIA VIOLA',
    look: {
      suit: 'purple_guard',
      pattern: 'stripes',
      visor: 'violet',
      helmet: 'guard_cap',
      neck: 'guard_tie',
      hand: 'plasma_axe',
      back: 'eva',
    },
  },
  {
    id: 'preset_ghost',
    name: 'GHOST-MASK',
    look: {
      suit: 'ghost_pitch',
      pattern: 'frayed',
      visor: 'eclipse_void',
      helmet: 'ghost_mask',
      neck: 'rope_belt',
      hand: 'void_blade',
      back: 'cloak',
    },
  },
  {
    id: 'preset_fredbear',
    name: 'FREDBEAR-UNIT',
    look: {
      suit: 'spring_gold',
      pattern: 'mecha',
      visor: 'emerald',
      helmet: 'fredbear',
      neck: 'bowtie_purple',
      hand: 'mic',
      back: 'eva',
    },
  },
  {
    id: 'preset_freddy',
    name: 'FREDDY-UNIT',
    look: {
      suit: 'freddy_choc',
      pattern: 'mecha',
      visor: 'cyan',
      helmet: 'freddy',
      neck: 'bowtie_black',
      hand: 'mic',
      back: 'eva',
    },
  },
  {
    id: 'preset_oni',
    name: 'CYBER-ONI',
    look: {
      suit: 'crimson',
      pattern: 'circuits',
      visor: 'crimson',
      helmet: 'oni',
      neck: 'scarf',
      hand: 'eclipse_cube',
      back: 'katana',
    },
  },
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

export function getHelmet(id: string): CosmeticOption {
  return HELMETS.find((h) => h.id === id) ?? HELMETS[0]!;
}

export function randomLook(usedSuits?: Set<string>): SuitLook {
  const available = SUIT_COLORS.filter((c) => !usedSuits?.has(c.id));
  const pool = available.length > 0 ? available : SUIT_COLORS;
  const suit = pool[Math.floor(Math.random() * pool.length)]!.id;
  const pattern = PATTERNS[Math.floor(Math.random() * 5)]!.id;
  const visor = VISOR_COLORS[Math.floor(Math.random() * 6)]!.id;
  const helmet = HELMETS[Math.floor(Math.random() * 10)]!.id;
  const neck = Math.random() < 0.35 ? NECKS[Math.floor(Math.random() * NECKS.length)]!.id : 'none';
  const hand = Math.random() < 0.25 ? HANDS[Math.floor(Math.random() * HANDS.length)]!.id : 'none';
  const back = Math.random() < 0.4 ? BACKS[Math.floor(Math.random() * BACKS.length)]!.id : 'eva';
  usedSuits?.add(suit);
  return { suit, pattern, visor, helmet, neck, hand, back };
}
