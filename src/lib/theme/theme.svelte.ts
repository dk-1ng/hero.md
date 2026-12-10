/**
 * The active color theme. `choice` is what the user picked; `resolved` is the
 * theme on screen, applied as `data-theme` on `<html>` (light.css and dark.css
 * key on it). The theme is applied when this module loads, so importing it
 * before the interface mounts keeps the first frame in the right colors.
 */

export type ThemeChoice = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export interface ThemeState {
  choice: ThemeChoice;
  readonly resolved: ResolvedTheme;
  set(c: ThemeChoice): void;
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

class Theme implements ThemeState {
  #choice = $state<ThemeChoice>('system');
  #systemDark = $state(false);
  #resolved = $derived<ResolvedTheme>(
    this.#choice === 'system' ? (this.#systemDark ? 'dark' : 'light') : this.#choice,
  );

  constructor() {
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
    this.#choice = c;
    this.#apply();
  }

  #apply(): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = this.#resolved;
  }
}

export const theme: ThemeState = new Theme();
