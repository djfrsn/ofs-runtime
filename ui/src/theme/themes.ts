/**
 * The built-in themes and how one is chosen. A theme is a CSS file under `src/styles/themes/`
 * that sets the token variables again for `:root[data-theme="<id>"]`; choosing one is setting
 * that attribute on the root element. Order of choice: the `theme` query parameter of the
 * address, then the choice stored in this browser, then the default.
 */

export type ThemeId = "default" | "terminal" | "soft";

export interface ThemeInfo {
  readonly id: ThemeId;
  readonly label: string;
  readonly description: string;
  /** Tokens the theme's file sets again. A test holds the file to this list. */
  readonly claims: readonly string[];
}

export const THEMES: readonly ThemeInfo[] = [
  {
    id: "default",
    label: "Default",
    description: "The control room's own look: quiet greys, one amber accent.",
    claims: [],
  },
  {
    id: "terminal",
    label: "Terminal",
    description: "Square corners, heavy borders, one monospace face.",
    claims: [
      "--ofs-radius-sm",
      "--ofs-radius-md",
      "--ofs-radius-lg",
      "--ofs-radius-round",
      "--ofs-border-width",
      "--ofs-border-width-rule",
      "--ofs-font-body",
      "--ofs-heading-transform",
      "--ofs-badge-transform",
      "--ofs-status-border-width",
      "--ofs-command-prompt",
      "--ofs-surface",
      "--ofs-accent",
    ],
  },
  {
    id: "soft",
    label: "Soft",
    description: "Large radii, tinted surfaces, cards on shadows.",
    claims: [
      "--ofs-radius-sm",
      "--ofs-radius-md",
      "--ofs-radius-lg",
      "--ofs-page",
      "--ofs-surface",
      "--ofs-surface-alt",
      "--ofs-card-border-color",
      "--ofs-shadow-raised",
      "--ofs-density",
      "--ofs-button-radius",
      "--ofs-status-bg",
      "--ofs-accent",
    ],
  },
];

const DEFAULT_THEME: ThemeId = "default";

const STORAGE_KEY = "ofs-ui-theme";

/** The theme of this id, or nothing for a word that names none. */
export function themeById(id: string | null): ThemeInfo | null {
  return THEMES.find((theme) => theme.id === id) ?? null;
}

/** The theme the address asks for (`?theme=soft`), if it names one. */
export function themeFromAddress(search: string): ThemeInfo | null {
  return themeById(new URLSearchParams(search).get("theme"));
}

/** Storage that may be missing or refuse (a private window): reading and writing never throw. */
export interface ThemeStore {
  read(): string | null;
  write(id: ThemeId): void;
}

/** The part of `localStorage` the store uses. */
export type ThemeStorage = Pick<Storage, "getItem" | "setItem">;

export function browserThemeStore(storage: ThemeStorage): ThemeStore {
  return {
    read() {
      try {
        return storage.getItem(STORAGE_KEY);
      } catch {
        return null;
      }
    },
    write(id) {
      try {
        storage.setItem(STORAGE_KEY, id);
      } catch {
        // The choice holds for this page; it is not remembered.
      }
    },
  };
}

/** The theme to show: the address's, else the stored one, else the default. */
export function initialTheme(search: string, store: ThemeStore): ThemeId {
  const asked = themeFromAddress(search) ?? themeById(store.read());
  return asked?.id ?? DEFAULT_THEME;
}

/** Puts the theme on the root element: `data-theme="default"` included, so it can be targeted. */
export function applyTheme(root: HTMLElement, id: ThemeId): void {
  root.setAttribute("data-theme", id);
}
