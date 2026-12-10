import en, { type Messages } from './en';
import ptBR from './pt-BR';

export type { Messages };

function pickMessages(): Messages {
  const language = typeof navigator === 'undefined' ? '' : navigator.language;
  return language.toLowerCase().startsWith('pt') ? ptBR : en;
}

export const t: Messages = pickMessages();
