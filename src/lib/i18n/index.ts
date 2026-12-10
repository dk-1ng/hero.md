import en, { type Messages } from './en';
import ptBR from './pt-BR';

export type { Messages };
export type Locale = 'en' | 'pt-BR';

function pickLocale(): Locale {
  const language = typeof navigator === 'undefined' ? '' : navigator.language;
  return language.toLowerCase().startsWith('pt') ? 'pt-BR' : 'en';
}

/** The interface language, as a BCP 47 tag for `<html lang>`. */
export const locale: Locale = pickLocale();

export const t: Messages = locale === 'pt-BR' ? ptBR : en;
