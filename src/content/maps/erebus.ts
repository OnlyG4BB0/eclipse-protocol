import type { MapDef } from './types';

/**
 * VILLA EREBUS — maniero-osservatorio gotico (112 × 76 tile).
 *
 * Pianta simmetrica da dimora nobiliare: l'Atrio Planetario ottagonale al centro, la cupola
 * dell'Osservatorio a nord raggiunta dallo Scalone, due lunghe gallerie nord che portano a
 * Biblioteca e Serra, ali ovest/est con Sala da Ballo e Cappella come stanze di passaggio, e i
 * sotterranei a sud (Cripta, Cantina, Generatore, Camera dell'Eclissi) uniti dalla galleria sud.
 * I sensori laser sono tesi attraverso i corridoi chiave (Scalone, gallerie, passaggio della Cripta).
 */
export const EREBUS_MAP: MapDef = {
  id: 'erebus',
  name: 'VILLA EREBUS',
  subtitle: 'Maniero-Osservatorio del Primo Contatto',
  mechanicSummary: 'Registro Sensori Laser in Osservatorio (traccia i passaggi nei corridoi) + Porte di Contenimento',
  cols: 112,
  rows: 76,
  backdrop: 'gothic_storm',
  wallPalette: {
    voidBg: 0x080510,
    wallTop: 0x1a1228,
    wallTopTrim: 0x4c356e,
    wallFace: 0x2c1f42,
    wallFaceDark: 0x1e1530,
    baseboard: 0xa855f7,
  },
  spawn: [56, 41],
  emergencyPos: [55, 37],
  surveillance: {
    kind: 'motion_log',
    label: 'Registro Sensori',
    col: 50,
    row: 12,
    roomName: 'Osservatorio Astrale',
  },
  cameras: [],
  sensors: [
    { id: 'sens_north', name: 'SENSORE NORD (Scalone)', col: 54, row: 21, w: 4, h: 2 },
    { id: 'sens_east', name: 'SENSORE EST (Galleria)', col: 86, row: 35, w: 2, h: 3 },
    { id: 'sens_west', name: 'SENSORE SUD-OVEST (Cripta)', col: 25, row: 62, w: 2, h: 3 },
    { id: 'sens_bib', name: 'SENSORE NORD-OVEST (Biblioteca)', col: 34, row: 10, w: 2, h: 3 },
  ],
  rooms: [
    // ── Piano nobile nord ──────────────────────────────────────────────────────────
    {
      id: 'biblioteca', name: 'Biblioteca Arcana', col: 4, row: 5, w: 21, h: 15, chamfer: 1,
      floor: 'wood_arcane', surface: 'step_stone', tint: 0x2e2128, tintAlt: 0x261b21,
      lightColor: 0xf59e0b,
    },
    {
      id: 'osservatorio', name: 'Osservatorio Astrale', col: 45, row: 4, w: 22, h: 14, chamfer: 5,
      floor: 'marble_obsidian', surface: 'step_stone', tint: 0x1e2040, tintAlt: 0x181a34,
      lightColor: 0x38bdf8, lightIntensity: 0.24,
    },
    {
      id: 'serra', name: 'Serra Bioluminescente', col: 87, row: 5, w: 21, h: 15, chamfer: 3,
      floor: 'bio_moss', surface: 'step_water', tint: 0x142e2c, tintAlt: 0x102523,
      lightColor: 0x38ef7d, lightIntensity: 0.25,
    },
    // ── Ali e atrio ──────────────────────────────────────────────────────────────
    {
      id: 'alchimia', name: 'Lab Quantistico', col: 4, row: 29, w: 18, h: 16, chamfer: 2,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x1c283d, tintAlt: 0x162032,
      lightColor: 0x00f5d4,
    },
    {
      id: 'sala_ballo', name: 'Sala da Ballo', col: 27, row: 30, w: 14, h: 14, chamfer: 2,
      floor: 'marble_obsidian', surface: 'step_stone', tint: 0x2a1d33, tintAlt: 0x22172b,
      lightColor: 0xfbbf24, lightIntensity: 0.2,
    },
    {
      id: 'planetario', name: 'Atrio Planetario', col: 45, row: 26, w: 22, h: 22, chamfer: 6,
      floor: 'marble_obsidian', surface: 'step_stone', tint: 0x231b36, tintAlt: 0x1d162d,
      lightColor: 0xc084fc, lightIntensity: 0.24,
    },
    {
      id: 'cappella', name: 'Cappella Sconsacrata', col: 71, row: 30, w: 14, h: 14, chamfer: 2,
      floor: 'wood_arcane', surface: 'step_stone', tint: 0x261a2c, tintAlt: 0x1f1524,
      lightColor: 0xf472b6, lightIntensity: 0.2,
    },
    {
      id: 'galleria', name: 'Sala degli Specchi', col: 90, row: 27, w: 17, h: 20, chamfer: 2,
      floor: 'marble_obsidian', surface: 'step_tile', tint: 0x271f42, tintAlt: 0x201937,
      lightColor: 0xe879f9,
    },
    // ── Sotterranei ──────────────────────────────────────────────────────────────
    {
      id: 'cripta', name: 'Cripta Contenimento', col: 4, row: 55, w: 20, h: 16, chamfer: 3,
      floor: 'grate_dark', surface: 'step_stone', tint: 0x221626, tintAlt: 0x1b111e,
      lightColor: 0xff2a6d, lightIntensity: 0.22,
    },
    {
      id: 'cantina', name: 'Cantina dei Vini', col: 28, row: 58, w: 13, h: 12, chamfer: 1,
      floor: 'wood_arcane', surface: 'step_stone', tint: 0x2a1c1c, tintAlt: 0x221616,
      lightColor: 0xb45309, lightIntensity: 0.18,
    },
    {
      id: 'fornace', name: 'Generatore Geotermico', col: 44, row: 56, w: 24, h: 15, chamfer: 3,
      floor: 'hazard_bay', surface: 'step_metal', tint: 0x2b1e22, tintAlt: 0x22171b,
      lightColor: 0xffb703,
    },
    {
      id: 'portale', name: 'Camera dell’Eclissi', col: 88, row: 54, w: 19, h: 18, chamfer: 5,
      floor: 'marble_obsidian', surface: 'step_stone', tint: 0x261433, tintAlt: 0x1e0f29,
      lightColor: 0xff2a6d, lightIntensity: 0.28,
    },
  ],
  corridors: [
    // gallerie nord: Biblioteca ↔ Osservatorio ↔ Serra
    { col: 25, row: 10, w: 20, h: 3 },
    { col: 67, row: 10, w: 20, h: 3 },
    // Scalone centrale: Osservatorio ↔ Atrio ↔ Generatore
    { col: 54, row: 18, w: 4, h: 8 },
    { col: 54, row: 48, w: 4, h: 8 },
    // ala ovest: Biblioteca ↔ Lab ↔ Cripta, Lab ↔ Sala da Ballo ↔ Atrio, Sala da Ballo ↔ Cantina
    { col: 11, row: 20, w: 3, h: 9 },
    { col: 11, row: 45, w: 3, h: 10 },
    { col: 22, row: 35, w: 5, h: 3 },
    { col: 41, row: 35, w: 4, h: 4 },
    { col: 32, row: 44, w: 3, h: 14 },
    // Corridoio della Servitù: aggira la Biblioteca (nessuna sacca tra le porte di Biblioteca e Lab)
    { col: 14, row: 23, w: 18, h: 3 },
    { col: 29, row: 13, w: 3, h: 10 },
    // ala est: Serra ↔ Specchi ↔ Eclissi, Atrio ↔ Cappella ↔ Specchi, Cappella ↔ galleria sud
    { col: 96, row: 20, w: 3, h: 7 },
    { col: 96, row: 47, w: 3, h: 7 },
    { col: 67, row: 35, w: 4, h: 4 },
    { col: 85, row: 35, w: 5, h: 3 },
    { col: 76, row: 44, w: 3, h: 18 },
    // galleria sud: Cripta ↔ Cantina ↔ Generatore ↔ Eclissi
    { col: 24, row: 62, w: 4, h: 3 },
    { col: 41, row: 62, w: 3, h: 3 },
    { col: 68, row: 62, w: 20, h: 3 },
  ],
  doors: [
    // Biblioteca Arcana
    { id: 'de_biblio', roomId: 'biblioteca', col: 11, row: 20, w: 3, h: 1, orientation: 'h' },
    { id: 'de_biblio_e', roomId: 'biblioteca', col: 25, row: 10, w: 1, h: 3, orientation: 'v' },
    // Lab Quantistico
    { id: 'de_alch', roomId: 'alchimia', col: 22, row: 35, w: 1, h: 3, orientation: 'v' },
    { id: 'de_alch_n', roomId: 'alchimia', col: 11, row: 28, w: 3, h: 1, orientation: 'h' },
    { id: 'de_alch_s', roomId: 'alchimia', col: 11, row: 45, w: 3, h: 1, orientation: 'h' },
    // Generatore Geotermico
    { id: 'de_forn', roomId: 'fornace', col: 54, row: 55, w: 4, h: 1, orientation: 'h' },
    { id: 'de_forn_w', roomId: 'fornace', col: 43, row: 62, w: 1, h: 3, orientation: 'v' },
    { id: 'de_forn_e', roomId: 'fornace', col: 68, row: 62, w: 1, h: 3, orientation: 'v' },
    // Camera dell'Eclissi
    { id: 'de_port', roomId: 'portale', col: 96, row: 53, w: 3, h: 1, orientation: 'h' },
    { id: 'de_port_w', roomId: 'portale', col: 87, row: 62, w: 1, h: 3, orientation: 'v' },
  ],
  vents: [
    // Passaggi segreti ovest (Biblioteca ↔ Cripta ↔ Generatore)
    { id: 've_bib', col: 21, row: 16, links: ['ve_cry', 've_forn'] },
    { id: 've_cry', col: 7, row: 58, links: ['ve_bib', 've_forn'] },
    { id: 've_forn', col: 46, row: 59, links: ['ve_bib', 've_cry'] },
    // Passaggi segreti est (Serra ↔ Specchi ↔ Eclissi)
    { id: 've_ser', col: 90, row: 16, links: ['ve_gal', 've_por'] },
    { id: 've_gal', col: 92, row: 44, links: ['ve_ser', 've_por'] },
    { id: 've_por', col: 92, row: 68, links: ['ve_ser', 've_gal'] },
    // Botola sotto l'atrio (Sala da Ballo ↔ Cappella)
    { id: 've_bal', col: 29, row: 41, links: ['ve_cap'] },
    { id: 've_cap', col: 82, row: 32, links: ['ve_bal'] },
  ],
  tasks: [
    { id: 'e_obs_osc', col: 60, row: 12, roomName: 'Osservatorio Astrale', kind: 'oscilloscope' },
    { id: 'e_bib_key', col: 13, row: 13, roomName: 'Biblioteca Arcana', kind: 'keypad' },
    { id: 'e_ser_bio', col: 94, row: 8, roomName: 'Serra Bioluminescente', kind: 'biopurge' },
    { id: 'e_ser_med', col: 101, row: 14, roomName: 'Serra Bioluminescente', kind: 'medscan' },
    { id: 'e_alc_wires', col: 6, row: 38, roomName: 'Lab Quantistico', kind: 'wires' },
    { id: 'e_alc_bio', col: 14, row: 32, roomName: 'Lab Quantistico', kind: 'biopurge' },
    { id: 'e_pla_hex', col: 52, row: 33, roomName: 'Atrio Planetario', kind: 'hexshield' },
    { id: 'e_gal_key', col: 104, row: 36, roomName: 'Sala degli Specchi', kind: 'keypad' },
    { id: 'e_cry_hex', col: 14, row: 67, roomName: 'Cripta Contenimento', kind: 'hexshield' },
    { id: 'e_for_wires', col: 51, row: 68, roomName: 'Generatore Geotermico', kind: 'wires' },
    { id: 'e_por_osc', col: 104, row: 62, roomName: 'Camera dell’Eclissi', kind: 'oscilloscope' },
    { id: 'e_bal_key', col: 34, row: 32, roomName: 'Sala da Ballo', kind: 'keypad' },
    { id: 'e_cap_hex', col: 77, row: 32, roomName: 'Cappella Sconsacrata', kind: 'hexshield' },
    { id: 'e_can_bio', col: 32, row: 61, roomName: 'Cantina dei Vini', kind: 'biopurge' },
    { id: 'e_bib_osc', col: 9, row: 7, roomName: 'Biblioteca Arcana', kind: 'oscilloscope' },
  ],
  sabotages: [
    { kind: 'blackout', label: 'Relè Geotermico', col: 58, row: 61, roomName: 'Generatore Geotermico' },
    { kind: 'meltdown', label: 'Sigillo dell’Eclissi', col: 97, row: 62, roomName: 'Camera dell’Eclissi' },
    { kind: 'comms', label: 'Telescopio Array', col: 55, row: 10, roomName: 'Osservatorio Astrale' },
  ],
  props: [
    // Biblioteca Arcana — scaffali a parete, leggio centrale
    { kind: 'bookshelf_arcane', col: 7, row: 5, w: 6, h: 2, solid: true, glowColor: 0xf59e0b },
    { kind: 'bookshelf_arcane', col: 16, row: 5, w: 6, h: 2, solid: true, glowColor: 0xf59e0b },
    { kind: 'bookshelf_arcane', col: 4, row: 9, w: 2, h: 6, solid: true, glowColor: 0xf59e0b },
    { kind: 'holo_table', col: 9, row: 12, w: 4, h: 3, solid: true, glowColor: 0xf59e0b },
    // Osservatorio Astrale — telescopio sotto la cupola, banchi strumenti
    { kind: 'window_pano', col: 51, row: 4, w: 10, h: 1, solid: false },
    { kind: 'sonar_dish', col: 54, row: 7, w: 4, h: 3, solid: true, glowColor: 0x38bdf8 },
    { kind: 'console_wide', col: 49, row: 13, w: 4, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'console_wide', col: 59, row: 13, w: 4, h: 2, solid: true, glowColor: 0x38bdf8 },
    // Serra Bioluminescente — vasche di coltura e scanner organico
    { kind: 'window_pano', col: 95, row: 5, w: 5, h: 1, solid: false },
    { kind: 'bio_vat', col: 91, row: 7, w: 3, h: 3, solid: true, glowColor: 0x38ef7d },
    { kind: 'bio_vat', col: 101, row: 7, w: 3, h: 3, solid: true, glowColor: 0x38ef7d },
    { kind: 'med_scanner', col: 100, row: 13, w: 3, h: 3, solid: false, glowColor: 0x38ef7d },
    // Lab Quantistico
    { kind: 'cryo_pod', col: 6, row: 31, w: 2, h: 3, solid: true, glowColor: 0x00f5d4 },
    { kind: 'bio_vat', col: 15, row: 31, w: 3, h: 3, solid: true, glowColor: 0x00f5d4 },
    { kind: 'power_breaker', col: 4, row: 37, w: 2, h: 4, solid: true, glowColor: 0x00f5d4 },
    // Sala da Ballo — organo e colonnato
    { kind: 'console_wide', col: 32, row: 30, w: 4, h: 2, solid: true, glowColor: 0xfbbf24 },
    { kind: 'pillar_25d', col: 30, row: 33, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 36, row: 33, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 30, row: 39, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 36, row: 39, w: 2, h: 2, solid: true },
    // Atrio Planetario — planetario meccanico centrale e colonne
    { kind: 'holo_table', col: 53, row: 32, w: 6, h: 4, solid: true, glowColor: 0xc084fc },
    { kind: 'pillar_25d', col: 49, row: 30, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 61, row: 30, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 49, row: 42, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 61, row: 42, w: 2, h: 2, solid: true },
    // Cappella Sconsacrata — altare e panche
    { kind: 'bookshelf_arcane', col: 75, row: 30, w: 6, h: 2, solid: true, glowColor: 0xf472b6 },
    { kind: 'cargo_crate', col: 73, row: 40, w: 3, h: 1, solid: true },
    { kind: 'cargo_crate', col: 79, row: 40, w: 3, h: 1, solid: true },
    // Sala degli Specchi — specchiere e doppio colonnato
    { kind: 'window_pano', col: 94, row: 27, w: 9, h: 1, solid: false },
    { kind: 'pillar_25d', col: 93, row: 31, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 102, row: 31, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 93, row: 40, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 102, row: 40, w: 2, h: 2, solid: true },
    { kind: 'bookshelf_arcane', col: 105, row: 34, w: 2, h: 5, solid: true, glowColor: 0xe879f9 },
    // Cripta Contenimento — capsule di contenimento
    { kind: 'cryo_pod', col: 9, row: 68, w: 2, h: 3, solid: true, glowColor: 0xff2a6d },
    { kind: 'cryo_pod', col: 13, row: 68, w: 2, h: 3, solid: true, glowColor: 0xff2a6d },
    { kind: 'cryo_pod', col: 17, row: 68, w: 2, h: 3, solid: true, glowColor: 0xff2a6d },
    { kind: 'bio_vat', col: 16, row: 58, w: 3, h: 3, solid: true, glowColor: 0xff2a6d },
    // Cantina dei Vini — botti e rastrelliere
    { kind: 'cargo_crate', col: 30, row: 60, w: 2, h: 2, solid: true },
    { kind: 'cargo_crate', col: 37, row: 60, w: 2, h: 2, solid: true },
    { kind: 'bookshelf_arcane', col: 31, row: 68, w: 7, h: 2, solid: true, glowColor: 0xb45309 },
    // Generatore Geotermico
    { kind: 'reactor_core', col: 59, row: 59, w: 5, h: 5, solid: true, glowColor: 0xffb703 },
    { kind: 'power_breaker', col: 49, row: 69, w: 6, h: 2, solid: true, glowColor: 0xffb703 },
    // Camera dell'Eclissi — sigillo rituale e obelischi
    { kind: 'reactor_core', col: 95, row: 63, w: 5, h: 5, solid: true, glowColor: 0xff2a6d },
    { kind: 'pillar_25d', col: 91, row: 58, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 102, row: 58, w: 2, h: 2, solid: true },
    { kind: 'bookshelf_arcane', col: 105, row: 61, w: 2, h: 4, solid: true, glowColor: 0xff2a6d },
  ],
};
