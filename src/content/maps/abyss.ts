import type { MapDef } from './types';

/**
 * STAZIONE ABYSS-04 — laboratorio bio-abissale (112 × 76 tile).
 *
 * Pianta radiale "a mozzo e anello": la grande Cupola Sonar al centro, un Anello di Pressione
 * (tubo largo 3 che gira tutto intorno alla cupola) e quattro raggi che lo collegano alla cupola.
 * All'esterno dell'anello dodici moduli abitativi formano una cornice continua collegata da tubi
 * pressurizzati; ogni lato dell'anello sbocca dritto in un modulo (asse N-S Ponte ↔ Camera Stagna,
 * asse O-E Pompe ↔ Bio-Lab) e i quattro angoli dell'anello scendono/salgono nei moduli d'angolo.
 * Le Paratie Stagne sigillano i moduli tecnici (Pompe, Bio-Lab, Turbina, Camera Stagna).
 */
export const ABYSS_MAP: MapDef = {
  id: 'abyss',
  name: 'STAZIONE ABYSS-04',
  subtitle: 'Laboratorio Bio-Abissale a 8.400m di Profondità',
  mechanicSummary: 'Impulso Bio-Sonar nella Cupola Centrale (rivela i segnali vitali in tutta la base) + Paratie Stagne',
  cols: 112,
  rows: 76,
  backdrop: 'deep_abyss',
  wallPalette: {
    voidBg: 0x030c14,
    wallTop: 0x0b1f2e,
    wallTopTrim: 0x1c4e68,
    wallFace: 0x133347,
    wallFaceDark: 0x0d2333,
    baseboard: 0x00f5d4,
  },
  spawn: [56, 41],
  emergencyPos: [56, 37],
  surveillance: {
    kind: 'sonar',
    label: 'Console Bio-Sonar',
    col: 55,
    row: 31,
    roomName: 'Cupola Sonar',
  },
  cameras: [],
  sensors: [],
  rooms: [
    // ── Cupola centrale ───────────────────────────────────────────────────────────
    {
      id: 'cupola', name: 'Cupola Sonar', col: 45, row: 28, w: 22, h: 20, chamfer: 7,
      floor: 'hydro_steel', surface: 'step_metal', tint: 0x132c3d, tintAlt: 0x0f2433,
      lightColor: 0x00f5d4, lightIntensity: 0.26,
    },
    // ── Cornice nord ──────────────────────────────────────────────────────────────
    {
      id: 'crio', name: 'Celle Criogeniche', col: 4, row: 5, w: 17, h: 13, chamfer: 2,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x143342, tintAlt: 0x102936,
      lightColor: 0x67e8f9,
    },
    {
      id: 'acquario', name: 'Vasca degli Esemplari', col: 25, row: 5, w: 15, h: 12, chamfer: 2,
      floor: 'hydro_steel', surface: 'step_water', tint: 0x0f2c3a, tintAlt: 0x0b2430,
      lightColor: 0x22d3ee, lightIntensity: 0.22,
    },
    {
      id: 'ponte_idro', name: 'Ponte Batimetrico', col: 44, row: 5, w: 24, h: 12, chamfer: 3,
      floor: 'hydro_steel', surface: 'step_metal', tint: 0x153147, tintAlt: 0x10283b,
      lightColor: 0x38bdf8, lightIntensity: 0.22,
    },
    {
      id: 'idroponica', name: 'Serra Idroponica', col: 72, row: 5, w: 15, h: 12, chamfer: 2,
      floor: 'bio_moss', surface: 'step_water', tint: 0x123029, tintAlt: 0x0e2721,
      lightColor: 0x4ade80, lightIntensity: 0.2,
    },
    {
      id: 'serbatoi', name: 'Serbatoi O2', col: 91, row: 5, w: 17, h: 13, chamfer: 2,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x163338, tintAlt: 0x11292e,
      lightColor: 0x38ef7d,
    },
    // ── Cornice laterale ──────────────────────────────────────────────────────────
    {
      id: 'pompe', name: 'Pompe Idrauliche', col: 4, row: 29, w: 18, h: 17, chamfer: 2,
      floor: 'grate_dark', surface: 'step_water', tint: 0x142736, tintAlt: 0x0f1f2b,
      lightColor: 0x0284c7,
    },
    {
      id: 'biolab', name: 'Bio-Lab Abissale', col: 90, row: 29, w: 18, h: 17, chamfer: 2,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x123338, tintAlt: 0x0e282c,
      lightColor: 0x00f5d4, lightIntensity: 0.25,
    },
    // ── Cornice sud ───────────────────────────────────────────────────────────────
    {
      id: 'turbina', name: 'Turbina Termica', col: 4, row: 59, w: 18, h: 13, chamfer: 3,
      floor: 'hazard_bay', surface: 'step_metal', tint: 0x262229, tintAlt: 0x1e1b21,
      lightColor: 0xffb703,
    },
    {
      id: 'infermeria', name: 'Infermeria Iperbarica', col: 26, row: 60, w: 14, h: 11, chamfer: 2,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x15303d, tintAlt: 0x112833,
      lightColor: 0x5eead4, lightIntensity: 0.2,
    },
    {
      id: 'decompressione', name: 'Camera Stagna', col: 45, row: 59, w: 22, h: 13, chamfer: 2,
      floor: 'hazard_bay', surface: 'step_water', tint: 0x1a2d3b, tintAlt: 0x152430,
      lightColor: 0x38bdf8,
    },
    {
      id: 'officina', name: 'Officina Batiscafi', col: 72, row: 60, w: 14, h: 11, chamfer: 2,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x1c2530, tintAlt: 0x161e28,
      lightColor: 0xfb923c, lightIntensity: 0.18,
    },
    {
      id: 'relitto', name: 'Baia Sottomarini', col: 89, row: 58, w: 19, h: 14, chamfer: 3,
      floor: 'hydro_steel', surface: 'step_water', tint: 0x162938, tintAlt: 0x11202c,
      lightColor: 0xf43f5e,
    },
  ],
  corridors: [
    // Anello di Pressione attorno alla cupola
    { col: 30, row: 21, w: 52, h: 3 },
    { col: 30, row: 53, w: 52, h: 3 },
    { col: 30, row: 24, w: 3, h: 29 },
    { col: 79, row: 24, w: 3, h: 29 },
    // Raggi anello ↔ cupola
    { col: 54, row: 24, w: 4, h: 4 },
    { col: 54, row: 48, w: 4, h: 5 },
    { col: 33, row: 36, w: 12, h: 4 },
    { col: 67, row: 36, w: 12, h: 4 },
    // Assi anello ↔ moduli centrali di ogni lato
    { col: 54, row: 17, w: 4, h: 4 },
    { col: 54, row: 56, w: 4, h: 3 },
    { col: 22, row: 36, w: 8, h: 4 },
    { col: 82, row: 36, w: 8, h: 4 },
    // Angoli dell'anello ↔ moduli d'angolo interni
    { col: 30, row: 17, w: 3, h: 4 },
    { col: 79, row: 17, w: 3, h: 4 },
    { col: 30, row: 56, w: 3, h: 4 },
    { col: 79, row: 56, w: 3, h: 4 },
    // Tubi della cornice nord
    { col: 21, row: 9, w: 4, h: 3 },
    { col: 40, row: 9, w: 4, h: 3 },
    { col: 68, row: 9, w: 4, h: 3 },
    { col: 87, row: 9, w: 4, h: 3 },
    // Tubi laterali
    { col: 10, row: 18, w: 3, h: 11 },
    { col: 12, row: 46, w: 3, h: 13 },
    { col: 98, row: 18, w: 3, h: 11 },
    { col: 96, row: 46, w: 3, h: 12 },
    // Raccordi tubi laterali ↔ anello (nessuna sacca tra due portelli stagni)
    { col: 15, row: 50, w: 15, h: 3 },
    { col: 82, row: 50, w: 14, h: 3 },
    // Tubi della cornice sud
    { col: 22, row: 64, w: 4, h: 3 },
    { col: 40, row: 64, w: 5, h: 3 },
    { col: 67, row: 64, w: 5, h: 3 },
    { col: 86, row: 64, w: 3, h: 3 },
  ],
  doors: [
    // Pompe Idrauliche
    { id: 'da_pompe', roomId: 'pompe', col: 22, row: 36, w: 1, h: 4, orientation: 'v' },
    { id: 'da_pompe_n', roomId: 'pompe', col: 10, row: 28, w: 3, h: 1, orientation: 'h' },
    { id: 'da_pompe_s', roomId: 'pompe', col: 12, row: 46, w: 3, h: 1, orientation: 'h' },
    // Bio-Lab Abissale
    { id: 'da_bio', roomId: 'biolab', col: 89, row: 36, w: 1, h: 4, orientation: 'v' },
    { id: 'da_bio_n', roomId: 'biolab', col: 98, row: 28, w: 3, h: 1, orientation: 'h' },
    { id: 'da_bio_s', roomId: 'biolab', col: 96, row: 46, w: 3, h: 1, orientation: 'h' },
    // Turbina Termica
    { id: 'da_turb', roomId: 'turbina', col: 12, row: 58, w: 3, h: 1, orientation: 'h' },
    { id: 'da_turb_e', roomId: 'turbina', col: 22, row: 64, w: 1, h: 3, orientation: 'v' },
    // Camera Stagna
    { id: 'da_dec', roomId: 'decompressione', col: 54, row: 58, w: 4, h: 1, orientation: 'h' },
    { id: 'da_dec_w', roomId: 'decompressione', col: 44, row: 64, w: 1, h: 3, orientation: 'v' },
    { id: 'da_dec_e', roomId: 'decompressione', col: 67, row: 64, w: 1, h: 3, orientation: 'v' },
  ],
  vents: [
    // Condotti ovest
    { id: 'va_crio', col: 6, row: 14, links: ['va_pom', 'va_tur'] },
    { id: 'va_pom', col: 17, row: 43, links: ['va_crio', 'va_tur'] },
    { id: 'va_tur', col: 18, row: 61, links: ['va_crio', 'va_pom'] },
    // Condotti est
    { id: 'va_ser', col: 105, row: 14, links: ['va_bio', 'va_rel'] },
    { id: 'va_bio', col: 92, row: 32, links: ['va_ser', 'va_rel'] },
    { id: 'va_rel', col: 92, row: 61, links: ['va_ser', 'va_bio'] },
    // Anello di drenaggio (moduli d'angolo interni)
    { id: 'va_aqu', col: 37, row: 15, links: ['va_idr', 'va_inf'] },
    { id: 'va_idr', col: 74, row: 15, links: ['va_aqu', 'va_off'] },
    { id: 'va_off', col: 83, row: 62, links: ['va_idr', 'va_inf'] },
    { id: 'va_inf', col: 28, row: 62, links: ['va_off', 'va_aqu'] },
  ],
  tasks: [
    { id: 'a_pon_osc', col: 50, row: 9, roomName: 'Ponte Batimetrico', kind: 'oscilloscope' },
    { id: 'a_crio_key', col: 11, row: 10, roomName: 'Celle Criogeniche', kind: 'keypad' },
    { id: 'a_ser_bio', col: 97, row: 8, roomName: 'Serbatoi O2', kind: 'biopurge' },
    { id: 'a_pom_wires', col: 8, row: 39, roomName: 'Pompe Idrauliche', kind: 'wires' },
    { id: 'a_bio_med', col: 102, row: 33, roomName: 'Bio-Lab Abissale', kind: 'medscan' },
    { id: 'a_bio_purge', col: 97, row: 42, roomName: 'Bio-Lab Abissale', kind: 'biopurge' },
    { id: 'a_cup_hex', col: 50, row: 35, roomName: 'Cupola Sonar', kind: 'hexshield' },
    { id: 'a_tur_wires', col: 11, row: 65, roomName: 'Turbina Termica', kind: 'wires' },
    { id: 'a_dec_key', col: 55, row: 69, roomName: 'Camera Stagna', kind: 'keypad' },
    { id: 'a_rel_hex', col: 99, row: 65, roomName: 'Baia Sottomarini', kind: 'hexshield' },
    { id: 'a_aqu_bio', col: 34, row: 13, roomName: 'Vasca degli Esemplari', kind: 'biopurge' },
    { id: 'a_idr_wires', col: 78, row: 7, roomName: 'Serra Idroponica', kind: 'wires' },
    { id: 'a_inf_key', col: 32, row: 67, roomName: 'Infermeria Iperbarica', kind: 'keypad' },
    { id: 'a_off_osc', col: 77, row: 68, roomName: 'Officina Batiscafi', kind: 'oscilloscope' },
    { id: 'a_cup_osc', col: 61, row: 35, roomName: 'Cupola Sonar', kind: 'oscilloscope' },
  ],
  sabotages: [
    { kind: 'blackout', label: 'Generatore Turbina', col: 14, row: 69, roomName: 'Turbina Termica' },
    { kind: 'meltdown', label: 'Valvola Pressione Abissale', col: 8, row: 34, roomName: 'Pompe Idrauliche' },
    { kind: 'comms', label: 'Trasponder Boe', col: 61, row: 9, roomName: 'Ponte Batimetrico' },
  ],
  props: [
    // Cupola Sonar — grande antenna sonar e consolle laterali
    { kind: 'sonar_dish', col: 53, row: 32, w: 6, h: 4, solid: true, glowColor: 0x00f5d4 },
    { kind: 'console_wide', col: 49, row: 33, w: 2, h: 2, solid: true, glowColor: 0x00f5d4 },
    { kind: 'console_wide', col: 61, row: 33, w: 2, h: 2, solid: true, glowColor: 0x00f5d4 },
    // Ponte Batimetrico — oblò panoramico e plance di navigazione
    { kind: 'window_pano', col: 48, row: 5, w: 16, h: 1, solid: false },
    { kind: 'console_wide', col: 48, row: 7, w: 5, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'console_wide', col: 59, row: 7, w: 5, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'server_rack', col: 49, row: 15, w: 3, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'server_rack', col: 60, row: 15, w: 3, h: 2, solid: true, glowColor: 0x38bdf8 },
    // Celle Criogeniche
    { kind: 'cryo_pod', col: 6, row: 7, w: 2, h: 3, solid: true, glowColor: 0x67e8f9 },
    { kind: 'cryo_pod', col: 10, row: 7, w: 2, h: 3, solid: true, glowColor: 0x67e8f9 },
    { kind: 'cryo_pod', col: 14, row: 7, w: 2, h: 3, solid: true, glowColor: 0x67e8f9 },
    // Vasca degli Esemplari
    { kind: 'window_pano', col: 29, row: 5, w: 7, h: 1, solid: false },
    { kind: 'bio_vat', col: 27, row: 12, w: 3, h: 3, solid: true, glowColor: 0x22d3ee },
    { kind: 'bio_vat', col: 35, row: 12, w: 3, h: 3, solid: true, glowColor: 0x22d3ee },
    // Serra Idroponica
    { kind: 'server_rack', col: 77, row: 5, w: 4, h: 2, solid: true, glowColor: 0x4ade80 },
    { kind: 'bio_vat', col: 74, row: 12, w: 3, h: 3, solid: true, glowColor: 0x4ade80 },
    { kind: 'bio_vat', col: 82, row: 12, w: 3, h: 3, solid: true, glowColor: 0x4ade80 },
    // Serbatoi O2
    { kind: 'bio_vat', col: 94, row: 7, w: 3, h: 3, solid: true, glowColor: 0x38ef7d },
    { kind: 'bio_vat', col: 102, row: 7, w: 3, h: 3, solid: true, glowColor: 0x38ef7d },
    { kind: 'cargo_crate', col: 93, row: 13, w: 2, h: 2, solid: true },
    // Pompe Idrauliche — pompe a parete
    { kind: 'reactor_core', col: 4, row: 33, w: 4, h: 3, solid: true, glowColor: 0x0284c7 },
    { kind: 'reactor_core', col: 4, row: 38, w: 4, h: 3, solid: true, glowColor: 0x0284c7 },
    { kind: 'cargo_crate', col: 15, row: 31, w: 3, h: 2, solid: true },
    // Bio-Lab Abissale
    { kind: 'med_scanner', col: 101, row: 32, w: 3, h: 3, solid: false, glowColor: 0x38ef7d },
    { kind: 'bio_vat', col: 94, row: 41, w: 3, h: 3, solid: true, glowColor: 0x00f5d4 },
    { kind: 'holo_table', col: 102, row: 40, w: 4, h: 3, solid: true, glowColor: 0x00f5d4 },
    // Turbina Termica
    { kind: 'reactor_core', col: 6, row: 63, w: 5, h: 5, solid: true, glowColor: 0xffb703 },
    { kind: 'power_breaker', col: 11, row: 70, w: 6, h: 2, solid: true, glowColor: 0xffb703 },
    // Infermeria Iperbarica
    { kind: 'cryo_pod', col: 30, row: 68, w: 2, h: 3, solid: true, glowColor: 0x5eead4 },
    { kind: 'cryo_pod', col: 34, row: 68, w: 2, h: 3, solid: true, glowColor: 0x5eead4 },
    { kind: 'holo_table', col: 35, row: 62, w: 3, h: 2, solid: true, glowColor: 0x5eead4 },
    // Camera Stagna — rastrelliere tute da palombaro e consolle di compensazione
    { kind: 'cargo_crate', col: 48, row: 61, w: 3, h: 2, solid: true },
    { kind: 'cargo_crate', col: 61, row: 61, w: 3, h: 2, solid: true },
    { kind: 'console_wide', col: 53, row: 70, w: 6, h: 2, solid: true, glowColor: 0x38bdf8 },
    // Officina Batiscafi
    { kind: 'cargo_crate', col: 74, row: 62, w: 2, h: 2, solid: true },
    { kind: 'power_breaker', col: 76, row: 69, w: 4, h: 2, solid: true, glowColor: 0xfb923c },
    // Baia Sottomarini — batiscafo in secca
    { kind: 'cargo_crate', col: 100, row: 64, w: 6, h: 3, solid: true },
    { kind: 'cargo_crate', col: 92, row: 68, w: 2, h: 2, solid: true },
  ],
};
