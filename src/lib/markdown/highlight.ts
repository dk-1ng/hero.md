import type { HighlighterCore } from 'shiki/core';

/** Blocks longer than this stay plain: tokenizing them would freeze the window. */
export const MAX_HIGHLIGHT_CHARS = 100_000;

const THEMES = { light: 'github-light-high-contrast', dark: 'github-dark-default' } as const;

/**
 * The languages that are offered, by name. A fixed list instead of every grammar
 * Shiki knows keeps hundreds of rarely used files out of the app; any other
 * language is shown as plain text. Each loader is a separate chunk.
 */
const LANGUAGES = {
  javascript: () => import('shiki/langs/javascript.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsonc: () => import('shiki/langs/jsonc.mjs'),
  "json5": () => import('shiki/langs/json5.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  less: () => import('shiki/langs/less.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  powershell: () => import('shiki/langs/powershell.mjs'),
  bat: () => import('shiki/langs/bat.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  docker: () => import('shiki/langs/docker.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  graphql: () => import('shiki/langs/graphql.mjs'),
  lua: () => import('shiki/langs/lua.mjs'),
  r: () => import('shiki/langs/r.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  make: () => import('shiki/langs/make.mjs'),
  latex: () => import('shiki/langs/latex.mjs'),
  haskell: () => import('shiki/langs/haskell.mjs'),
  scala: () => import('shiki/langs/scala.mjs'),
  dart: () => import('shiki/langs/dart.mjs'),
  perl: () => import('shiki/langs/perl.mjs'),
  nginx: () => import('shiki/langs/nginx.mjs'),
  cmake: () => import('shiki/langs/cmake.mjs'),
  zig: () => import('shiki/langs/zig.mjs'),
  elixir: () => import('shiki/langs/elixir.mjs'),
} satisfies Record<string, () => Promise<unknown>>;

/** Other names for the same grammar, as authors write them in a fence. */
const ALIASES: Record<string, keyof typeof LANGUAGES> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  yml: 'yaml',
  md: 'markdown',
  bash: 'shellscript',
  sh: 'shellscript',
  shell: 'shellscript',
  zsh: 'shellscript',
  ps: 'powershell',
  ps1: 'powershell',
  batch: 'bat',
  cmd: 'bat',
  py: 'python',
  rs: 'rust',
  "c++": 'cpp',
  cs: 'csharp',
  "c#": 'csharp',
  kt: 'kotlin',
  kts: 'kotlin',
  rb: 'ruby',
  dockerfile: 'docker',
  gql: 'graphql',
  makefile: 'make',
  tex: 'latex',
  hs: 'haskell',
  ex: 'elixir',
};

function loaderFor(name: string) {
  const id = Object.hasOwn(ALIASES, name) ? ALIASES[name] : name;
  return Object.hasOwn(LANGUAGES, id) ? { id, load: LANGUAGES[id as keyof typeof LANGUAGES] } : null;
}

let highlighter: Promise<HighlighterCore> | undefined;
/** Languages that failed to load or to run; they are not tried again. */
const failed = new Set<string>();

/**
 * One highlighter for the whole app. Shiki, its regex engine and the two themes
 * are fetched on first use; languages are fetched one by one, when a block asks.
 * The JavaScript regex engine is used on purpose: no WebAssembly.
 */
function getHighlighter(): Promise<HighlighterCore> {
  highlighter ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, light, dark] =
      await Promise.all([
        import('shiki/core'),
        import('shiki/engine/javascript'),
        import('shiki/themes/github-light-high-contrast.mjs'),
        import('shiki/themes/github-dark-default.mjs'),
      ]);
    return createHighlighterCore({
      themes: [light.default, dark.default],
      langs: [],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    });
  })();
  // A failed start must not stick: the next block tries again.
  highlighter.catch(() => (highlighter = undefined));
  return highlighter;
}

/**
 * Highlights `code` as `lang` and returns Shiki's `<pre>` markup, in which both
 * themes are CSS variables (`--shiki-light`, `--shiki-dark`) so that one HTML
 * serves either theme. Returns null when the block should stay plain text: an
 * unknown language, a block that is too large, or any Shiki failure.
 */
export async function highlightCode(code: string, lang: string): Promise<string | null> {
  const name = lang.toLowerCase();
  if (name === '' || failed.has(name) || code.length > MAX_HIGHLIGHT_CHARS) return null;
  try {
    const entry = loaderFor(name);
    if (!entry) {
      failed.add(name);
      return null;
    }
    const instance = await getHighlighter();
    await instance.loadLanguage(entry.load());
    return instance.codeToHtml(code, {
      lang: entry.id,
      themes: THEMES,
      defaultColor: false,
    });
  } catch {
    failed.add(name);
    return null;
  }
}
