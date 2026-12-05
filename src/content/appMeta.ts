import { APP_COLLABORATORS, APP_CREATOR, APP_VERSION } from '../config';

export type PatchNote = {
  version: string;
  title: string;
  bullets: readonly string[];
};

export const PATCH_NOTES: readonly PatchNote[] = [
  {
    version: APP_VERSION,
    title: `Novità v${APP_VERSION} — Edizione Definitiva + App Android APK`,
    bullets: [
      'App Android (.APK) ottimizzata scaricabile direttamente dal sito mobile con cross-play P2P!',
      'Nuova 4ª mappa: Complesso Security-87 (palco, arcade, doppie porte sicurezza e CCTV)',
      'Collab & Cosplay Pack in Armeria: Spring-Mech, Ghost-Mask, Fredbear-Unit, Freddy-Unit, Guardia Viola',
      'Nuovo Ruolo Eclissi: Entità dietro il Massacro (Overdrive 18s con velocità +32% e Ascia Plasma)',
      'Armeria a 7 livelli: 18 tute, 7 pattern corazza, 8 visori, 16 caschi, 7 collo, 7 mano, 6 zaini + Preset 1-Click',
      'Motore musicale rifatto con melodie a 16 battute, batteria synth e temi stagionali (Halloween / Inverno)',
      'Chat vocale di prossimità WebRTC (opt-in microfono), Menu Pausa, Opzioni prestazioni/touch e crediti Only_G4bb0',
    ],
  },
  {
    version: '1.1.0',
    title: 'Novità v1.1.0 — Full HD 1080p, Auto-Rotazione & Emote',
    bullets: [
      'Risoluzione Full HD 1080p adattiva con rotazione automatica in orizzontale su mobile',
      '4 emote sincronizzate ([1]–[4]), animazione morte a 6 frame e mappe con macchinari vivi',
      'Cutscene multi-fase per kill, riunione ed espulsione dall’airlock',
    ],
  },
  {
    version: '1.0.0',
    title: 'Novità v1.0.0 — Lancio ECLIPSE PROTOCOL',
    bullets: [
      'Riscrittura completa in Pixel Art HD 2.5D con illuminazione dinamica raycast',
      '3 mappe sci-fi/horror iniziali: Helios-IX, Villa Erebus e Abyss-04',
      'Multiplayer P2P PeerJS con link d’invito diretto (?room=CODICE) + Bot tattici',
    ],
  },
];

export function latestPatchNotes(): PatchNote {
  return PATCH_NOTES[0]!;
}

export function creditsBlurb(): string {
  const collab = APP_COLLABORATORS.map((c) => `${c.name} (${c.role})`).join('  •  ');
  return collab ? `Creatore: ${APP_CREATOR}   |   Collaborazione: ${collab}` : `Creatore: ${APP_CREATOR}`;
}
