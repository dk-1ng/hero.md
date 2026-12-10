/**
 * The active color theme. `choice` is what the user picked; `resolved` is the
 * theme on screen, applied as `data-theme` on `<html>` (light.css and dark.css
 * key on it). The theme is applied when this module loads, so importing it
 * before the interface mounts keeps the first frame in the right colors.
 *
 * The shell reads the stored choice before the page loads and leaves it in
 * `__HERO_MD_THEME__` (src-tauri/src/windows.rs), so the first frame already
 * uses it; `bind` then keeps the theme and the preferences in step.
 */
import { untrack } from 'svelte';

export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

/** The part of the preferences the theme reads and writes. */
export interface ThemePrefs {
  readonly value: { readonly theme: ThemeChoice };
  readonly loaded: boolean;
  update(patch: { theme: ThemeChoice }): Promise<void>;
}

export interface ThemeState {
  choice: ThemeChoice;
  readonly resolved: ResolvedTheme;
  set(c: ThemeChoice): void;
  /** Follows the stored choice and stores every choice made here, until the returned function is called. */
  bind(prefs: ThemePrefs): () => void;
}

declare global {
  // Set by the shell's initialization script, before any page script runs.
  var __HERO_MD_THEME__: unknown;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

const isChoice = (value: unknown): value is ThemeChoice =>
  value === 'system' || value === 'light' || value === 'dark';

class Theme implements ThemeState {
  #choice = $state<ThemeChoice>('system');
  #systemDark = $state(false);
  #resolved = $derived<ResolvedTheme>(
    this.#choice === 'system' ? (this.#systemDark ? 'dark' : 'light') : this.#choice,
  );
  #persist: ((c: ThemeChoice) => void) | null = null;

  constructor() {
    const initial = globalThis.__HERO_MD_THEME__;
    if (isChoice(initial)) this.#choice = initial;
    const query = typeof matchMedia === 'function' ? matchMedia(DARK_QUERY) : null;
    if (query) {
      this.#systemDark = query.matches;
      query.addEventListener('change', (event) => {
        this.#systemDark = event.matches;
        this.#apply();
      });
    }
    this.#apply();
  }

  get choice(): ThemeChoice {
    return this.#choice;
  }

  set choice(c: ThemeChoice) {
    this.set(c);
  }

  get resolved(): ResolvedTheme {
    return this.#resolved;
  }

  set(c: ThemeChoice): void {
    this.#choose(c);
    this.#persist?.(c);
  }

  bind(prefs: ThemePrefs): () => void {
    this.#persist = (c) => {
      prefs.update({ theme: c }).catch((error) => console.error('hero.md: could not store the theme', error));
    };
    const stop = $effect.root(() => {
      $effect(() => {
        // Before loading, the preferences hold only defaults: keep the choice the shell gave.
        if (!prefs.loaded) return;
        const stored = prefs.value.theme;
        untrack(() => this.#choose(stored));
      });
    });
    return () => {
      stop();
      this.#persist = null;
    };
  }

  #choose(c: ThemeChoice): void {
    this.#choice = c;
    this.#apply();
  }

  #apply(): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = this.#resolved;
  }
}

export const theme: ThemeState = new Theme();
