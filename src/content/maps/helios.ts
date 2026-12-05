import type { MapDef } from './types';

/**
 * STAZIONE HELIOS-IX — incrociatore di ricerca (112 × 76 tile).
 *
 * Silhouette di nave vista dall'alto: propulsori e reattore a poppa (ovest), Ponte di Comando a
 * prua (est, sala "a punta" con smussi profondi). Tre fasce di stanze collegate da corridoi
 * laterali e verticali formano una griglia di anelli: da ogni stanza si esce da almeno due lati.
 * La dorsale centrale (righe 36-39, larga 4) attraversa tutta la nave da poppa a prua.
 *
 * Regole di costruzione (verificate da tests/maps.test.ts):
 *  - ≥3 righe di vuoto sopra ogni pavimento (muri verticali alti 48px senza sovrapposizioni);
 *  - imbocchi dei corridoi lontani dagli smussi; porte sulla prima tila di corridoio fuori dalla
 *    stanza, larghe quanto l'imbocco; arredi contro i muri o con ≥2 tile di passaggio.
 */
export const HELIOS_MAP: MapDef = {
  id: 'helios',
  name: 'STAZIONE HELIOS-IX',
  subtitle: 'Incrociatore di Ricerca in Orbita d’Eclissi',
  mechanicSummary: 'Telecamere CCTV Live in Sicurezza (con LED rosso attivo) + Scanner Biometrico visibile in Infermeria',
  cols: 112,
  rows: 76,
  backdrop: 'space_eclipse',
  wallPalette: {
    voidBg: 0x050711,
    wallTop: 0x11192e,
    wallTopTrim: 0x2a3d66,
    wallFace: 0x1e2c4a,
    wallFaceDark: 0x141e36,
    baseboard: 0x3b82f6,
  },
  spawn: [60, 15],
  emergencyPos: [60, 11],
  surveillance: {
    kind: 'cctv',
    label: 'Terminale CCTV',
    col: 35,
    row: 34,
    roomName: 'Sicurezza CCTV',
  },
  cameras: [
    { id: 'cam_mensa', name: 'CAM-01 Ingresso Mensa', col: 59, row: 27 },
    { id: 'cam_west', name: 'CAM-02 Incrocio Reattore', col: 24, row: 37 },
    { id: 'cam_med', name: 'CAM-03 Corridoio Bio', col: 45, row: 12 },
    { id: 'cam_east', name: 'CAM-04 Settore Comando', col: 93, row: 37 },
  ],
  sensors: [],
  rooms: [
    // ── Fascia nord ──────────────────────────────────────────────────────────────
    {
      id: 'mensa', name: 'Ponte Mensa', col: 48, row: 4, w: 24, h: 19, chamfer: 4,
      floor: 'deck_metal', surface: 'step_metal', tint: 0x1e293b, tintAlt: 0x192334,
      lightColor: 0x38bdf8, lightIntensity: 0.2,
    },
    {
      id: 'medbay', name: 'Infermeria Bio', col: 27, row: 6, w: 16, h: 15, chamfer: 2,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x16303b, tintAlt: 0x122832,
      lightColor: 0x00f5d4, lightIntensity: 0.24,
    },
    {
      id: 'armi', name: 'Torretta Scudi', col: 78, row: 5, w: 17, h: 14, chamfer: 3,
      floor: 'deck_metal', surface: 'step_metal', tint: 0x232942, tintAlt: 0x1d2238,
      lightColor: 0x60a5fa,
    },
    {
      id: 'motore_n', name: 'Propulsore Superiore', col: 4, row: 7, w: 17, h: 14, chamfer: 3,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x1f1d33, tintAlt: 0x19172a,
      lightColor: 0xfb923c, lightIntensity: 0.2,
    },
    // ── Fascia centrale (dorsale) ──────────────────────────────────────────────────
    {
      id: 'reattore', name: 'Sala Reattore', col: 3, row: 29, w: 19, h: 20, chamfer: 4,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x1e1b38, tintAlt: 0x17142e,
      lightColor: 0xa855f7, lightIntensity: 0.28,
    },
    {
      id: 'sicurezza', name: 'Sicurezza CCTV', col: 28, row: 32, w: 14, h: 13, chamfer: 1,
      floor: 'deck_metal', surface: 'step_metal', tint: 0x1f2438, tintAlt: 0x191d2e,
      lightColor: 0xf43f5e, lightIntensity: 0.18,
    },
    {
      id: 'laboratorio', name: 'Laboratorio Astrometrico', col: 48, row: 31, w: 22, h: 15, chamfer: 3,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x1b2a40, tintAlt: 0x162336,
      lightColor: 0x818cf8, lightIntensity: 0.22,
    },
    {
      id: 'ossigeno', name: 'Supporto Vitale', col: 76, row: 32, w: 15, h: 13, chamfer: 2,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x163336, tintAlt: 0x122a2d,
      lightColor: 0x38ef7d,
    },
    {
      id: 'comando', name: 'Ponte di Comando', col: 96, row: 24, w: 13, h: 29, chamfer: 5,
      floor: 'lab_hex', surface: 'step_tile', tint: 0x1a2644, tintAlt: 0x15203a,
      lightColor: 0x00f5d4, lightIntensity: 0.25,
    },
    // ── Fascia sud ───────────────────────────────────────────────────────────────
    {
      id: 'motore_s', name: 'Propulsore Inferiore', col: 4, row: 56, w: 17, h: 14, chamfer: 3,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x1f1d33, tintAlt: 0x19172a,
      lightColor: 0xfb923c, lightIntensity: 0.2,
    },
    {
      id: 'elettrica', name: 'Cabina Elettrica', col: 27, row: 55, w: 16, h: 14, chamfer: 2,
      floor: 'grate_dark', surface: 'step_metal', tint: 0x22202e, tintAlt: 0x1b1925,
      lightColor: 0xffb703,
    },
    {
      id: 'stiva', name: 'Baia di Carico', col: 48, row: 53, w: 24, h: 19, chamfer: 3,
      floor: 'hazard_bay', surface: 'step_metal', tint: 0x262936, tintAlt: 0x1f222d,
      lightColor: 0xf59e0b,
    },
    {
      id: 'comms', name: 'Comunicazioni', col: 78, row: 57, w: 17, h: 13, chamfer: 3,
      floor: 'deck_metal', surface: 'step_tile', tint: 0x1b2740, tintAlt: 0x162036,
      lightColor: 0x38bdf8,
    },
  ],
  corridors: [
    // fascia nord: Propulsore ↔ Infermeria ↔ Mensa ↔ Torretta ↔ (prua) Comando
    { col: 21, row: 12, w: 6, h: 3 },
    { col: 43, row: 11, w: 5, h: 4 },
    { col: 72, row: 10, w: 6, h: 4 },
    { col: 95, row: 10, w: 9, h: 3 },
    { col: 101, row: 13, w: 3, h: 11 },
    // collegamenti nord ↔ centro
    { col: 10, row: 21, w: 4, h: 8 },
    { col: 29, row: 21, w: 3, h: 11 },
    { col: 58, row: 23, w: 4, h: 8 },
    { col: 84, row: 19, w: 3, h: 13 },
    // dorsale centrale poppa → prua
    { col: 22, row: 36, w: 6, h: 4 },
    { col: 42, row: 36, w: 6, h: 4 },
    { col: 70, row: 36, w: 6, h: 4 },
    { col: 91, row: 36, w: 5, h: 4 },
    // collegamenti centro ↔ sud
    { col: 10, row: 49, w: 4, h: 7 },
    { col: 29, row: 45, w: 3, h: 10 },
    { col: 58, row: 46, w: 4, h: 7 },
    { col: 81, row: 45, w: 3, h: 12 },
    // condotto di servizio: dorsale ↔ snodo Elettrica/Stiva (nessuna sacca tra due porte)
    { col: 44, row: 40, w: 3, h: 20 },
    // fascia sud: Propulsore ↔ Elettrica ↔ Stiva ↔ Comms ↔ (prua) Comando
    { col: 21, row: 61, w: 6, h: 3 },
    { col: 43, row: 60, w: 5, h: 4 },
    { col: 72, row: 61, w: 6, h: 4 },
    { col: 95, row: 62, w: 9, h: 3 },
    { col: 101, row: 53, w: 3, h: 9 },
  ],
  doors: [
    // Infermeria Bio
    { id: 'd_med', roomId: 'medbay', col: 43, row: 11, w: 1, h: 4, orientation: 'v' },
    { id: 'd_med_w', roomId: 'medbay', col: 26, row: 12, w: 1, h: 3, orientation: 'v' },
    { id: 'd_med_s', roomId: 'medbay', col: 29, row: 21, w: 3, h: 1, orientation: 'h' },
    // Sala Reattore
    { id: 'd_react', roomId: 'reattore', col: 22, row: 36, w: 1, h: 4, orientation: 'v' },
    { id: 'd_react_n', roomId: 'reattore', col: 10, row: 28, w: 4, h: 1, orientation: 'h' },
    { id: 'd_react_s', roomId: 'reattore', col: 10, row: 49, w: 4, h: 1, orientation: 'h' },
    // Cabina Elettrica
    { id: 'd_elec', roomId: 'elettrica', col: 29, row: 54, w: 3, h: 1, orientation: 'h' },
    { id: 'd_elec_w', roomId: 'elettrica', col: 26, row: 61, w: 1, h: 3, orientation: 'v' },
    { id: 'd_elec_e', roomId: 'elettrica', col: 43, row: 60, w: 1, h: 4, orientation: 'v' },
    // Baia di Carico
    { id: 'd_stiva', roomId: 'stiva', col: 58, row: 52, w: 4, h: 1, orientation: 'h' },
    { id: 'd_stiva_w', roomId: 'stiva', col: 47, row: 60, w: 1, h: 4, orientation: 'v' },
    { id: 'd_stiva_e', roomId: 'stiva', col: 72, row: 61, w: 1, h: 4, orientation: 'v' },
  ],
  vents: [
    // Condotti di poppa (propulsori ↔ reattore)
    { id: 'v_mot_n', col: 17, row: 10, links: ['v_react', 'v_mot_s'] },
    { id: 'v_react', col: 6, row: 46, links: ['v_mot_n', 'v_mot_s'] },
    { id: 'v_mot_s', col: 17, row: 66, links: ['v_mot_n', 'v_react'] },
    // Rete medica (infermeria ↔ sicurezza ↔ elettrica)
    { id: 'v_med', col: 29, row: 9, links: ['v_sec', 'v_elec'] },
    { id: 'v_sec', col: 39, row: 42, links: ['v_med', 'v_elec'] },
    { id: 'v_elec', col: 40, row: 58, links: ['v_med', 'v_sec'] },
    // Rete di prua (torretta ↔ comando ↔ comms)
    { id: 'v_armi', col: 92, row: 16, links: ['v_cmd', 'v_comms'] },
    { id: 'v_cmd', col: 104, row: 48, links: ['v_armi', 'v_comms'] },
    { id: 'v_comms', col: 80, row: 67, links: ['v_armi', 'v_cmd'] },
    // Rete centrale (laboratorio ↔ supporto vitale ↔ stiva)
    { id: 'v_lab', col: 67, row: 34, links: ['v_oxy', 'v_stiva'] },
    { id: 'v_oxy', col: 78, row: 34, links: ['v_lab', 'v_stiva'] },
    { id: 'v_stiva', col: 69, row: 69, links: ['v_lab', 'v_oxy'] },
  ],
  tasks: [
    { id: 'h_medscan', col: 34, row: 13, roomName: 'Infermeria Bio', kind: 'medscan' },
    { id: 'h_med_bio', col: 37, row: 16, roomName: 'Infermeria Bio', kind: 'biopurge' },
    { id: 'h_mensa_wires', col: 64, row: 6, roomName: 'Ponte Mensa', kind: 'wires' },
    { id: 'h_mensa_key', col: 53, row: 9, roomName: 'Ponte Mensa', kind: 'keypad' },
    { id: 'h_armi_hex', col: 86, row: 11, roomName: 'Torretta Scudi', kind: 'hexshield' },
    { id: 'h_armi_osc', col: 82, row: 12, roomName: 'Torretta Scudi', kind: 'oscilloscope' },
    { id: 'h_cmd_osc', col: 106, row: 37, roomName: 'Ponte di Comando', kind: 'oscilloscope' },
    { id: 'h_cmd_key', col: 99, row: 46, roomName: 'Ponte di Comando', kind: 'keypad' },
    { id: 'h_react_osc', col: 12, row: 34, roomName: 'Sala Reattore', kind: 'oscilloscope' },
    { id: 'h_react_key', col: 12, row: 42, roomName: 'Sala Reattore', kind: 'keypad' },
    { id: 'h_oxy_bio', col: 83, row: 41, roomName: 'Supporto Vitale', kind: 'biopurge' },
    { id: 'h_elec_wires', col: 37, row: 57, roomName: 'Cabina Elettrica', kind: 'wires' },
    { id: 'h_stiva_hex', col: 54, row: 58, roomName: 'Baia di Carico', kind: 'hexshield' },
    { id: 'h_comms_osc', col: 88, row: 65, roomName: 'Comunicazioni', kind: 'oscilloscope' },
    { id: 'h_mot_n_wires', col: 12, row: 9, roomName: 'Propulsore Superiore', kind: 'wires' },
    { id: 'h_mot_s_hex', col: 12, row: 67, roomName: 'Propulsore Inferiore', kind: 'hexshield' },
    { id: 'h_lab_hex', col: 54, row: 33, roomName: 'Laboratorio Astrometrico', kind: 'hexshield' },
    { id: 'h_lab_bio', col: 54, row: 42, roomName: 'Laboratorio Astrometrico', kind: 'biopurge' },
    { id: 'h_sec_key', col: 33, row: 41, roomName: 'Sicurezza CCTV', kind: 'keypad' },
  ],
  sabotages: [
    { kind: 'blackout', label: 'Quadro Luci', col: 34, row: 58, roomName: 'Cabina Elettrica' },
    { kind: 'meltdown', label: 'Stabilizzatore Nucleo', col: 9, row: 38, roomName: 'Sala Reattore' },
    { kind: 'comms', label: 'Antenna Sub-Spazio', col: 87, row: 59, roomName: 'Comunicazioni' },
  ],
  props: [
    // Ponte Mensa — vetrata sull'eclissi, tavolo riunioni (pulsante d'emergenza), tavoli mensa
    { kind: 'window_pano', col: 54, row: 4, w: 8, h: 1, solid: false },
    { kind: 'server_rack', col: 63, row: 4, w: 3, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'holo_table', col: 58, row: 8, w: 4, h: 3, solid: true, glowColor: 0x00f5d4 },
    { kind: 'cargo_crate', col: 51, row: 8, w: 2, h: 2, solid: true },
    { kind: 'holo_table', col: 51, row: 16, w: 3, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'holo_table', col: 66, row: 16, w: 3, h: 2, solid: true, glowColor: 0x38bdf8 },
    // Infermeria Bio — capsule criogeniche ai lati della vetrata, scanner al centro
    { kind: 'cryo_pod', col: 31, row: 6, w: 2, h: 3, solid: true, glowColor: 0x00f5d4 },
    { kind: 'window_pano', col: 33, row: 6, w: 4, h: 1, solid: false },
    { kind: 'cryo_pod', col: 37, row: 6, w: 2, h: 3, solid: true, glowColor: 0x00f5d4 },
    { kind: 'med_scanner', col: 33, row: 12, w: 3, h: 3, solid: false, glowColor: 0x38ef7d },
    { kind: 'bio_vat', col: 38, row: 15, w: 3, h: 3, solid: true, glowColor: 0x38ef7d },
    // Torretta Scudi
    { kind: 'window_pano', col: 82, row: 5, w: 9, h: 1, solid: false },
    { kind: 'console_wide', col: 84, row: 9, w: 5, h: 2, solid: true, glowColor: 0x60a5fa },
    { kind: 'sonar_dish', col: 80, row: 13, w: 4, h: 3, solid: true, glowColor: 0x60a5fa },
    // Propulsore Superiore
    { kind: 'power_breaker', col: 11, row: 7, w: 4, h: 2, solid: true, glowColor: 0xfb923c },
    { kind: 'reactor_core', col: 6, row: 11, w: 4, h: 4, solid: true, glowColor: 0xfb923c },
    { kind: 'cargo_crate', col: 16, row: 16, w: 2, h: 2, solid: true },
    // Sala Reattore — nucleo centrale con quattro colonne di raffreddamento
    { kind: 'reactor_core', col: 10, row: 36, w: 5, h: 5, solid: true, glowColor: 0xa855f7 },
    { kind: 'pillar_25d', col: 7, row: 33, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 16, row: 33, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 7, row: 42, w: 2, h: 2, solid: true },
    { kind: 'pillar_25d', col: 16, row: 42, w: 2, h: 2, solid: true },
    // Sicurezza CCTV — parete di monitor
    { kind: 'console_wide', col: 33, row: 32, w: 6, h: 2, solid: true, glowColor: 0xf43f5e },
    { kind: 'server_rack', col: 30, row: 40, w: 3, h: 2, solid: true, glowColor: 0xf43f5e },
    // Laboratorio Astrometrico — quattro isole di lavoro attorno all'incrocio
    { kind: 'console_wide', col: 53, row: 31, w: 4, h: 2, solid: true, glowColor: 0x818cf8 },
    { kind: 'server_rack', col: 62, row: 31, w: 3, h: 2, solid: true, glowColor: 0x818cf8 },
    { kind: 'bio_vat', col: 51, row: 41, w: 3, h: 3, solid: true, glowColor: 0x38ef7d },
    { kind: 'holo_table', col: 63, row: 41, w: 4, h: 3, solid: true, glowColor: 0x818cf8 },
    // Supporto Vitale — depuratori O2
    { kind: 'window_pano', col: 78, row: 32, w: 5, h: 1, solid: false },
    { kind: 'bio_vat', col: 78, row: 40, w: 3, h: 3, solid: true, glowColor: 0x38ef7d },
    { kind: 'bio_vat', col: 86, row: 40, w: 3, h: 3, solid: true, glowColor: 0x38ef7d },
    // Ponte di Comando — consolle di pilotaggio sulla prua, mappa stellare
    { kind: 'holo_table', col: 100, row: 30, w: 4, h: 3, solid: true, glowColor: 0x00f5d4 },
    { kind: 'console_wide', col: 107, row: 35, w: 2, h: 5, solid: true, glowColor: 0x00f5d4 },
    { kind: 'server_rack', col: 98, row: 44, w: 3, h: 2, solid: true },
    // Propulsore Inferiore
    { kind: 'reactor_core', col: 6, row: 60, w: 4, h: 4, solid: true, glowColor: 0xfb923c },
    { kind: 'power_breaker', col: 11, row: 68, w: 4, h: 2, solid: true, glowColor: 0xfb923c },
    // Cabina Elettrica
    { kind: 'power_breaker', col: 34, row: 55, w: 5, h: 2, solid: true, glowColor: 0xffb703 },
    { kind: 'server_rack', col: 38, row: 65, w: 3, h: 2, solid: true, glowColor: 0xffb703 },
    { kind: 'cargo_crate', col: 30, row: 64, w: 2, h: 2, solid: true },
    // Baia di Carico — pile di container
    { kind: 'cargo_crate', col: 51, row: 57, w: 3, h: 3, solid: true },
    { kind: 'cargo_crate', col: 66, row: 57, w: 3, h: 3, solid: true },
    { kind: 'cargo_crate', col: 52, row: 66, w: 2, h: 2, solid: true },
    { kind: 'cargo_crate', col: 64, row: 65, w: 4, h: 3, solid: true },
    // Comunicazioni
    { kind: 'server_rack', col: 85, row: 57, w: 5, h: 2, solid: true, glowColor: 0x38bdf8 },
    { kind: 'sonar_dish', col: 84, row: 64, w: 4, h: 3, solid: true, glowColor: 0x38bdf8 },
  ],
};
