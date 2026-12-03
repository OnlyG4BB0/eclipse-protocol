import type { TaskKind } from '../types';

export type TaskTemplate = {
  kind: TaskKind;
  title: string;
  subtitle: string;
  visual?: boolean;
};

export const TASK_TEMPLATES: Record<TaskKind, TaskTemplate> = {
  wires: {
    kind: 'wires',
    title: 'Ricablaggio Condotti Plasma',
    subtitle: 'Collega ogni terminale energetico alla porta corrispondente',
  },
  oscilloscope: {
    kind: 'oscilloscope',
    title: 'Sincronia Onda Armonica',
    subtitle: 'Allinea frequenza e ampiezza con il segnale portante',
  },
  keypad: {
    kind: 'keypad',
    title: 'Decrittazione Sequenza Quantica',
    subtitle: 'Ripeti la sequenza luminosa del nodo crittografico',
  },
  biopurge: {
    kind: 'biopurge',
    title: 'Spurgo Spore dell’Eclissi',
    subtitle: 'Neutralizza i bio-contaminanti prima che raggiungano il filtro',
  },
  hexshield: {
    kind: 'hexshield',
    title: 'Ricalibrazione Scudi Esagonali',
    subtitle: 'Riattiva tutte le celle energetiche del deflettore',
  },
  medscan: {
    kind: 'medscan',
    title: 'Scansione Biometrica Integrale',
    subtitle: 'Verifica assenza di parassiti (visibile agli altri operativi!)',
    visual: true,
  },
};
