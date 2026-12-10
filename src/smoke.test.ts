import { t } from './lib/i18n';
import en from './lib/i18n/en';
import ptBR from './lib/i18n/pt-BR';

function keyPaths(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value)
    .flatMap(([key, child]) => keyPaths(child, prefix ? `${prefix}.${key}` : key))
    .sort();
}

async function loadWithLanguage(language: string) {
  vi.resetModules();
  vi.stubGlobal('navigator', { language });
  try {
    const { t: active, locale } = await import('./lib/i18n');
    return {
      active,
      locale,
      en: (await import('./lib/i18n/en')).default,
      ptBR: (await import('./lib/i18n/pt-BR')).default,
    };
  } finally {
    vi.unstubAllGlobals();
  }
}

test('centralized texts exist', () => {
  expect(t.app.name).toBe('hero.md');
});

test('pt-BR has the same keys as en', () => {
  expect(keyPaths(ptBR)).toEqual(keyPaths(en));
});

test('the app name is hero.md in every locale', () => {
  expect(en.app.name).toBe('hero.md');
  expect(ptBR.app.name).toBe('hero.md');
});

test.each(['pt', 'pt-BR', 'pt-PT'])('language %s selects pt-BR', async (language) => {
  const loaded = await loadWithLanguage(language);
  expect(loaded.active).toBe(loaded.ptBR);
  expect(loaded.locale).toBe('pt-BR');
});

test.each(['en-US', 'fr', 'ar'])('language %s selects en', async (language) => {
  const loaded = await loadWithLanguage(language);
  expect(loaded.active).toBe(loaded.en);
  expect(loaded.locale).toBe('en');
});
