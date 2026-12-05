import type { MapDef } from './types';

/**
 * COMPLESSO SECURITY-87 — centro intrattenimento anni '80 di notte (112 × 76 tile).
 *
 * Pianta da pizzeria-arcade: il Palco in alto, la grande Sala Feste al centro con le tavolate e,
 * sotto, l'Ufficio Guardia chiuso tra il Corridoio Ovest e il Corridoio Est (le due lunghe sale
 * di sorveglianza con le Doppie Porte di Sicurezza). Ali laterali con Arcade, Cucina, Retroscena,
 * Premi, Officina e Servizi; in basso Generatore, Archivio Nastri e Baia di Scarico chiudono l'anello
 * che passa dietro l'ufficio.
 */
export const SECURITY87_MAP: MapDef = {
  id: 'security87',
  name: 'COMPLESSO SECURITY-87',
  subtitle: 'Centro Intrattenimento & Ufficio Sorveglianza Notturna',
  mechanicSummary: 'Ufficio Centrale con 4 Telecamere CCTV + Doppie Porte di Sicurezza Sigillabili nei corridoi',
  cols: 112,
  rows: 76,
  backdrop: 'neon_night',
  wallPalette: {
    voidBg: 0x090512,
    wallTop: 0x1b1026,
    wallTopTrim: 0x6b21a8,
    wallFace: 0x2c163d,
    wallFaceDark: 0x1e0e2b,
    baseboard: 0xff2a6d,
  },
  spawn: [56, 30],
  emergencyPos: [56, 26],
  surveillance: {
    kind: 'cctv',
    label: 'Monitor CCTV Ufficio',
    col: 56,
    row: 50,
    roomName: 'Ufficio Guardia',
  },
  cameras: [
    { id: 'c87_stage', name: 'CAM-1A Palco Principale', col: 56, row: 11 },
    { id: 'c87_west', name: 'CAM-2A Corridoio Ovest', col: 43, row: 47 },
    { id: 'c87_east', name: 'CAM-4A Corridoio Est', col: 68, row: 47 },
    { id: 'c87_arcade', name: 'CAM-5 Sala Arcade', col: 14, row: 28 },
  ],
  sensors: [],
  rooms: [
    // ── Fascia nord: dietro le quinte, palco, premi ─────────────────────────────────
    {
      id: 'retroscena', name: 'Retroscena Animatronici', col: 14, row: 5, w: 18, h: 12, chamfer: 2,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x21182b, tintAlt: 0x1a1222,
      lightColor: 0xf43f5e, lightIntensity: 0.2,
    },
    {
      id: 'palco', name: 'Palco Principale', col: 40, row: 4, w: 32, h: 11, chamfer: 2,
      floor: 'arcade_check', surface: 'step_tile', tint: 0x241736, tintAlt: 0x170f24,
      lightColor: 0xc084fc, lightIntensity: 0.25,
    },
    {
      id: 'premi', name: 'Sala Premi & Costumi', col: 80, row: 5, w: 18, h: 12, chamfer: 2,
      floor: 'arcade_check', surface: 'step_stone', tint: 0x261a38, tintAlt: 0x1c1229,
      lightColor: 0xe879f9,
    },
    // ── Fascia centrale ─────────────────────────────────────────────────────────────
    {
      id: 'arcade', name: 'Sala Arcade Neon', col: 4, row: 22, w: 20, h: 16, chamfer: 2,
      floor: 'arcade_check', surface: 'step_tile', tint: 0x1c1738, tintAlt: 0x131029,
      lightColor: 0x00f5d4, lightIntensity: 0.24,
    },
    {
      id: 'sala_feste', name: 'Sala Feste', col: 34, row: 19, w: 44, h: 20, chamfer: 3,
      floor: 'arcade_check', surface: 'step_tile', tint: 0x221a33, tintAlt: 0x1a1428,
      lightColor: 0xfbbf24, lightIntensity: 0.2,
    },
    {
      id: 'cucina_87', name: 'Cucina & Forni', col: 88, row: 22, w: 20, h: 16, chamfer: 2,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x26202e, tintAlt: 0x1e1924,
      lightColor: 0xffb703,
    },
    // ── Fascia sorveglianza ───────────────────────────────────────────────────────
    {
      id: 'officina', name: 'Parti & Riparazioni', col: 6, row: 44, w: 18, h: 13, chamfer: 2,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x1f1926, tintAlt: 0x17121c,
      lightColor: 0xff2a6d, lightIntensity: 0.22,
    },
    {
      id: 'sicurezza_87', name: 'Ufficio Guardia', col: 49, row: 48, w: 14, h: 12, chamfer: 1,
      floor: 'deck_metal', surface: 'step_metal', tint: 0x1b2033, tintAlt: 0x151929,
      lightColor: 0x38bdf8, lightIntensity: 0.24,
    },
    {
      id: 'bagni_87', name: 'Servizi Igienici', col: 88, row: 44, w: 18, h: 12, chamfer: 2,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x1d2430, tintAlt: 0x171d28,
      lightColor: 0x7dd3fc, lightIntensity: 0.16,
    },
    // ── Fascia sud ───────────────────────────────────────────────────────────────
    {
      id: 'generatore_87', name: 'Generatore Ausiliario', col: 6, row: 61, w: 20, h: 11, chamfer: 1,
      floor: 'hazard_bay', surface: 'step_metal', tint: 0x241d24, tintAlt: 0x1c161c,
      lightColor: 0xffb703,
    },
    {
      id: 'archivio_87', name: 'Archivio Nastri', col: 40, row: 63, w: 32, h: 11, chamfer: 1,
      floor: 'wood_arcane', surface: 'step_stone', tint: 0x291e26, tintAlt: 0x21171f,
      lightColor: 0xf59e0b,
    },
    {
      id: 'uscita_87', name: 'Baia di Scarico', col: 84, row: 61, w: 22, h: 11, chamfer: 2,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x1d202b, tintAlt: 0x151821,
      lightColor: 0x64748b,
    },
  ],
  corridors: [
    // Palco ↔ Sala Feste (ingresso largo) e quinte laterali
    { col: 53, row: 15, w: 6, h: 4 },
    { col: 32, row: 9, w: 8, h: 3 },
    { col: 72, row: 9, w: 8, h: 3 },
    // Ali nord ↔ ali centrali
    { col: 18, row: 17, w: 3, h: 5 },
    { col: 91, row: 17, w: 3, h: 5 },
    // Sala Feste ↔ Arcade / Cucina
    { col: 24, row: 29, w: 10, h: 4 },
    { col: 78, row: 29, w: 10, h: 4 },
    // Ali centrali ↔ Officina / Servizi
    { col: 12, row: 38, w: 3, h: 6 },
    { col: 91, row: 38, w: 3, h: 6 },
    // Corridoio Ovest e Corridoio Est (Sala Feste → Archivio)
    { col: 42, row: 39, w: 4, h: 24 },
    { col: 66, row: 39, w: 4, h: 24 },
    // Accessi blindati all'Ufficio Guardia
    { col: 46, row: 52, w: 3, h: 4 },
    { col: 63, row: 52, w: 3, h: 4 },
    // Officina ↔ Corridoio Ovest, Servizi ↔ Corridoio Est
    { col: 24, row: 49, w: 18, h: 3 },
    { col: 70, row: 49, w: 18, h: 3 },
    // Officina ↔ Generatore, Servizi ↔ Baia di Scarico
    { col: 12, row: 57, w: 3, h: 4 },
    { col: 96, row: 56, w: 3, h: 5 },
    // Anello sud: Generatore ↔ Archivio ↔ Baia di Scarico
    { col: 26, row: 66, w: 14, h: 3 },
    { col: 72, row: 66, w: 12, h: 3 },
  ],
  doors: [
    // Doppie Porte di Sicurezza dell'Ufficio
    { id: 'd87_west', roomId: 'sicurezza_87', col: 48, row: 52, w: 1, h: 4, orientation: 'v' },
    { id: 'd87_east', roomId: 'sicurezza_87', col: 63, row: 52, w: 1, h: 4, orientation: 'v' },
    // Retroscena Animatronici
    { id: 'd87_back', roomId: 'retroscena', col: 32, row: 9, w: 1, h: 3, orientation: 'v' },
    { id: 'd87_back_s', roomId: 'retroscena', col: 18, row: 17, w: 3, h: 1, orientation: 'h' },
    // Generatore Ausiliario
    { id: 'd87_gen', roomId: 'generatore_87', col: 12, row: 60, w: 3, h: 1, orientation: 'h' },
    { id: 'd87_gen_e', roomId: 'generatore_87', col: 26, row: 66, w: 1, h: 3, orientation: 'v' },
    // Cucina & Forni
    { id: 'd87_cuc', roomId: 'cucina_87', col: 87, row: 29, w: 1, h: 4, orientation: 'v' },
    { id: 'd87_cuc_n', roomId: 'cucina_87', col: 91, row: 21, w: 3, h: 1, orientation: 'h' },
    { id: 'd87_cuc_s', roomId: 'cucina_87', col: 91, row: 38, w: 3, h: 1, orientation: 'h' },
  ],
  vents: [
    // Condotti ovest
    { id: 'v87_arc', col: 20, row: 35, links: ['v87_off', 'v87_gen'] },
    { id: 'v87_off', col: 20, row: 54, links: ['v87_arc', 'v87_gen'] },
    { id: 'v87_gen', col: 22, row: 69, links: ['v87_arc', 'v87_off'] },
    // Condotti est
    { id: 'v87_cuc', col: 104, row: 35, links: ['v87_pre', 'v87_usc'] },
    { id: 'v87_pre', col: 95, row: 14, links: ['v87_cuc', 'v87_usc'] },
    { id: 'v87_usc', col: 103, row: 66, links: ['v87_cuc', 'v87_pre'] },
    // Condotto di servizio palco ↔ archivio (passa dietro l'ufficio)
    { id: 'v87_palco', col: 44, row: 12, links: ['v87_arch'] },
    { id: 'v87_arch', col: 68, row: 71, links: ['v87_palco'] },
  ],
  tasks: [
    { id: 's87_stage_osc', col: 53, row: 9, roomName: 'Palco Principale', kind: 'oscilloscope' },
    { id: 's87_arc_key', col: 9, row: 24, roomName: 'Sala Arcade Neon', kind: 'keypad' },
    { id: 's87_arc_hex', col: 12, row: 32, roomName: 'Sala Arcade Neon', kind: 'hexshield' },
    { id: 's87_cuc_bio', col: 98, row: 24, roomName: 'Cucina & Forni', kind: 'biopurge' },
    { id: 's87_cuc_key', col: 105, row: 27, roomName: 'Cucina & Forni', kind: 'keypad' },
    { id: 's87_off_wires', col: 17, row: 46, roomName: 'Parti & Riparazioni', kind: 'wires' },
    { id: 's87_off_med', col: 16, row: 52, roomName: 'Parti & Riparazioni', kind: 'medscan' },
    { id: 's87_pre_key', col: 86, row: 7, roomName: 'Sala Premi & Costumi', kind: 'keypad' },
    { id: 's87_gen_wires', col: 12, row: 67, roomName: 'Generatore Ausiliario', kind: 'wires' },
    { id: 's87_arcv_osc', col: 56, row: 69, roomName: 'Archivio Nastri', kind: 'oscilloscope' },
    { id: 's87_usc_hex', col: 92, row: 70, roomName: 'Baia di Scarico', kind: 'hexshield' },
    { id: 's87_back_wires', col: 25, row: 7, roomName: 'Retroscena Animatronici', kind: 'wires' },
    { id: 's87_bag_bio', col: 103, row: 49, roomName: 'Servizi Igienici', kind: 'biopurge' },
    { id: 's87_sec_hex', col: 56, row: 57, roomName: 'Ufficio Guardia', kind: 'hexshield' },
    { id: 's87_feste_osc', col: 47, row: 21, roomName: 'Sala Feste', kind: 'oscilloscope' },
  ],
  sabotages: [
    { kind: 'blackout', label: 'Batteria Ufficio', col: 18, row: 63, roomName: 'Generatore Ausiliario' },
    { kind: 'meltdown', label: 'Sovraccarico Endoscheletri', col: 8, row: 49, roomName: 'Parti & Riparazioni' },
    { kind: 'comms', label: 'Archivio Audio', col: 55, row: 65, roomName: 'Archivio Nastri' },
  ],
  props: [
    // Palco Principale — americane di luci e animatronici in posa
    { kind: 'stage_lights', col: 49, row: 4, w: 14, h: 2, solid: true, glowColor: 0xc084fc },
    { kind: 'cryo_pod', col: 50, row: 6, w: 2, h: 3, solid: true, glowColor: 0xff2a6d },
    { kind: 'cryo_pod', col: 55, row: 6, w: 2, h: 3, solid: true, glowColor: 0xc084fc },
    { kind: 'cryo_pod', col: 60, row: 6, w: 2, h: 3, solid: true, glowColor: 0x00f5d4 },
    // Retroscena Animatronici — scaffali ricambi e banco di lavoro
    { kind: 'server_rack', col: 18, row: 5, w: 4, h: 2, solid: true, glowColor: 0xf43f5e },
    { kind: 'server_rack', col: 24, row: 5, w: 4, h: 2, solid: true, glowColor: 0xf43f5e },
    { kind: 'holo_table', col: 23, row: 11, w: 4, h: 2, solid: true, glowColor: 0xf43f5e },
    // Sala Premi & Costumi — bancone premi e pesca-peluche
    { kind: 'bookshelf_arcane', col: 84, row: 5, w: 6, h: 2, solid: true, glowColor: 0xe879f9 },
    { kind: 'arcade_cab', col: 93, row: 9, w: 3, h: 2, solid: true, glowColor: 0xff2a6d },
    { kind: 'cargo_crate', col: 82, row: 12, w: 2, h: 2, solid: true },
    // Sala Arcade Neon — cabinati a parete e isola centrale
    { kind: 'arcade_cab', col: 8, row: 22, w: 3, h: 2, solid: true, glowColor: 0x00f5d4 },
    { kind: 'arcade_cab', col: 13, row: 22, w: 3, h: 2, solid: true, glowColor: 0xff2a6d },
    { kind: 'arcade_cab', col: 4, row: 26, w: 2, h: 3, solid: true, glowColor: 0xfbbf24 },
    { kind: 'arcade_cab', col: 4, row: 31, w: 2, h: 3, solid: true, glowColor: 0x00f5d4 },
    { kind: 'arcade_cab', col: 10, row: 30, w: 4, h: 2, solid: true, glowColor: 0xe879f9 },
    // Sala Feste — jukebox, tavolate e tavolo della torta (pulsante d'emergenza)
    { kind: 'arcade_cab', col: 46, row: 19, w: 3, h: 2, solid: true, glowColor: 0xfbbf24 },
    { kind: 'holo_table', col: 54, row: 24, w: 4, h: 2, solid: true, glowColor: 0xff2a6d },
    { kind: 'holo_table', col: 38, row: 23, w: 8, h: 2, solid: true, glowColor: 0xfbbf24 },
    { kind: 'holo_table', col: 38, row: 27, w: 8, h: 2, solid: true, glowColor: 0xfbbf24 },
    { kind: 'holo_table', col: 38, row: 33, w: 8, h: 2, solid: true, glowColor: 0xfbbf24 },
    { kind: 'holo_table', col: 66, row: 23, w: 8, h: 2, solid: true, glowColor: 0xfbbf24 },
    { kind: 'holo_table', col: 66, row: 27, w: 8, h: 2, solid: true, glowColor: 0xfbbf24 },
    { kind: 'holo_table', col: 66, row: 33, w: 8, h: 2, solid: true, glowColor: 0xfbbf24 },
    // Cucina & Forni
    { kind: 'console_wide', col: 96, row: 22, w: 6, h: 2, solid: true, glowColor: 0xffb703 },
    { kind: 'holo_table', col: 96, row: 28, w: 6, h: 2, solid: true, glowColor: 0xffb703 },
    { kind: 'cargo_crate', col: 106, row: 26, w: 2, h: 3, solid: true },
    // Parti & Riparazioni — endoscheletri di scorta
    { kind: 'cryo_pod', col: 6, row: 48, w: 2, h: 3, solid: true, glowColor: 0xff2a6d },
    { kind: 'server_rack', col: 16, row: 44, w: 4, h: 2, solid: true, glowColor: 0xff2a6d },
    { kind: 'med_scanner', col: 15, row: 51, w: 3, h: 3, solid: false, glowColor: 0x38ef7d },
    // Ufficio Guardia — scrivania monitor
    { kind: 'console_wide', col: 53, row: 48, w: 6, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'server_rack', col: 51, row: 56, w: 3, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'server_rack', col: 58, row: 56, w: 3, h: 2, solid: true, glowColor: 0x38bdf8 },
    // Servizi Igienici — box e lavabi
    { kind: 'cargo_crate', col: 96, row: 44, w: 2, h: 3, solid: true },
    { kind: 'cargo_crate', col: 100, row: 44, w: 2, h: 3, solid: true },
    { kind: 'console_wide', col: 104, row: 48, w: 2, h: 4, solid: true, glowColor: 0x7dd3fc },
    // Generatore Ausiliario
    { kind: 'power_breaker', col: 17, row: 61, w: 6, h: 2, solid: true, glowColor: 0xffb703 },
    { kind: 'reactor_core', col: 8, row: 66, w: 4, h: 4, solid: true, glowColor: 0xffb703 },
    // Archivio Nastri — scaffalature e registratore a bobine
    { kind: 'server_rack', col: 54, row: 63, w: 4, h: 2, solid: true, glowColor: 0xf59e0b },
    { kind: 'bookshelf_arcane', col: 48, row: 66, w: 6, h: 2, solid: true, glowColor: 0xf59e0b },
    { kind: 'bookshelf_arcane', col: 58, row: 66, w: 6, h: 2, solid: true, glowColor: 0xf59e0b },
    { kind: 'bookshelf_arcane', col: 48, row: 70, w: 6, h: 2, solid: true, glowColor: 0xf59e0b },
    { kind: 'bookshelf_arcane', col: 58, row: 70, w: 6, h: 2, solid: true, glowColor: 0xf59e0b },
    // Baia di Scarico — container e furgone
    { kind: 'cargo_crate', col: 88, row: 69, w: 3, h: 3, solid: true },
    { kind: 'cargo_crate', col: 99, row: 68, w: 4, h: 2, solid: true },
    { kind: 'cargo_crate', col: 101, row: 63, w: 2, h: 2, solid: true },
  ],
};
