import type { RoleId, Team } from '../types';

export type RoleDef = {
  id: RoleId;
  name: string;
  team: Team;
  tagline: string;
  description: string;
  abilityLabel?: string;
  color: string;
};

export const ROLES: Record<RoleId, RoleDef> = {
  operative: {
    id: 'operative',
    name: 'Tecnico Astra',
    team: 'crew',
    tagline: 'Mantieni operativi i sistemi e smaschera gli Ospiti.',
    description:
      'Completa i protocolli tecnici nelle stanze, usa i terminali di sorveglianza e collabora durante le riunioni d’emergenza.',
    color: '#00f5d4',
  },
  medic: {
    id: 'medic',
    name: 'Medico Biometrico',
    team: 'crew',
    tagline: 'Analizza l’istante esatto del decesso sui corpi.',
    description:
      'Avvicinandoti a una vittima vedi sul tuo HUD da quanti secondi è avvenuta l’assimilazione, fornendo alibi decisivi in riunione.',
    abilityLabel: 'AUTOPSIA HUD',
    color: '#38ef7d',
  },
  engineer: {
    id: 'engineer',
    name: 'Ingegnere di Condotto',
    team: 'crew',
    tagline: 'Autorizzato ad attraversare le griglie di manutenzione.',
    description:
      'Puoi entrare nelle griglie di ventilazione per spostarti rapidamente o sorprendere un Ospite, con tempo e ricarica limitati.',
    abilityLabel: 'CONDOTTO',
    color: '#64e9fa',
  },
  tracker: {
    id: 'tracker',
    name: 'Analista Radar',
    team: 'crew',
    tagline: 'Emette impulsi bio-radar attraverso le paratie.',
    description:
      'Attiva lo Scanner Portatile [X] per rilevare per alcuni secondi le tracce termiche degli operativi vicini anche oltre i muri.',
    abilityLabel: 'IMPULSO RADAR',
    color: '#ffb703',
  },
  guardian: {
    id: 'guardian',
    name: 'Sentinella Quantica',
    team: 'crew',
    tagline: 'Proietta uno scudo energetico su un alleato.',
    description:
      'Avvicinati a un compagno e attiva [X] per avvolgerlo in una barriera quantica invisibile che bloccherà il prossimo attacco letale.',
    abilityLabel: 'SCUDO QUANTICO',
    color: '#a855f7',
  },
  assimilator: {
    id: 'assimilator',
    name: 'Ospite dell’Eclissi',
    team: 'eclipse',
    tagline: 'Sabota la stazione e assimila l’equipaggio nell’ombra.',
    description:
      'Sembri un comune Tecnico, ma puoi sabotare i sistemi vitali, viaggiare nei condotti e assimilare le vittime isolate.',
    color: '#ff2a6d',
  },
  wraith: {
    id: 'wraith',
    name: 'Spettro Fotonico',
    team: 'eclipse',
    tagline: 'Piega la luce per diventare temporaneamente invisibile.',
    description:
      'Oltre ad assimilare e sabotare, premi [X] per attivare il Mimetismo Ottico e svanire alla vista dell’equipaggio per 9 secondi.',
    abilityLabel: 'MIMETISMO',
    color: '#e11d48',
  },
  mimic: {
    id: 'mimic',
    name: 'Mutaforma Mimico',
    team: 'eclipse',
    tagline: 'Clona l’identità e la tuta di un altro operativo.',
    description:
      'Premi [X] vicino a una preda per copiarne il genoma, poi riattiva [X] per assumere il suo aspetto e nome per 14 secondi!',
    abilityLabel: 'MUTAZIONE',
    color: '#f43f5e',
  },
  slaughter: {
    id: 'slaughter',
    name: 'L’Entità dietro il Massacro',
    team: 'eclipse',
    tagline: 'Scatena la FURIA: corazza dorata, Ascia Plasma e +32% velocità!',
    description:
      'Ruolo Collab speciale: premi [X] per scatenare per 18 secondi la forma Spring-Mech con Ascia al Plasma e scatto potenziato (ricarica 30s).',
    abilityLabel: 'FURIA',
    color: '#c084fc',
  },
  anomaly: {
    id: 'anomaly',
    name: 'Anomalia Paradosso',
    team: 'neutral',
    tagline: 'Fatti espellere ai voti e vinci da solo.',
    description:
      'Non appartieni né all’equipaggio né agli Ospiti. Non puoi uccidere, ma se ti fai votare ed espellere in riunione vinci la partita da solo!',
    color: '#f59e0b',
  },
};

export const CREW_SPECIAL_POOL: readonly RoleId[] = ['medic', 'engineer', 'tracker', 'guardian'];
export const ECLIPSE_SPECIAL_POOL: readonly RoleId[] = ['wraith', 'mimic', 'slaughter'];
export const TOGGLEABLE_ROLES: readonly RoleId[] = [
  'medic',
  'engineer',
  'tracker',
  'guardian',
  'wraith',
  'mimic',
  'slaughter',
  'anomaly',
];

export function isEclipseTeam(role: RoleId): boolean {
  return ROLES[role].team === 'eclipse';
}

/** Longest label that fits a secondary radial action button at its minimum font size. */
export const RADIAL_LABEL_MAX_CHARS = 10;

/** Short labels for the HUD's ability button (the full abilityLabel can be too long). */
export const ABILITY_SHORT_LABELS: Partial<Record<RoleId, string>> = {
  wraith: 'MIMETISMO',
  mimic: 'MUTAZIONE',
  slaughter: 'FURIA',
  tracker: 'RADAR',
  guardian: 'SCUDO',
};

/** Label shown on the radial ability button for a role. */
export function abilityShortLabel(role: RoleId): string {
  return ABILITY_SHORT_LABELS[role] ?? (ROLES[role].abilityLabel ?? 'ABILITÀ').split(' ')[0] ?? 'ABILITÀ';
}
