/**
 * The themes and how one is chosen. A built-in theme is a CSS file under `src/styles/themes/`
 * that sets the token variables again for `:root[data-theme="<id>"]`; the person's own theme
 * (`ofs ui --theme <file.css>`, id `custom`) is the stylesheet the server serves at `/theme.css`,
 * linked after the page's own. Choosing one is setting that attribute on the root element.
 *
 * Order of choice: the `theme` query parameter of the address, then a theme given on the command
 * line, then the choice stored in this browser, then the default. The list of themes comes from
 * the server (`/api/themes`), and is the built-in one until it has answered or when it cannot.
 */
import type {
  BuiltInThemeId,
  ThemesResponse,
} from "../../../src/ui/web/api-types.ts";

/** A theme the page can show: a built-in one, or `custom`. */
export type ThemeId = ThemesResponse["default"];

/** A theme as the switcher offers it. */
export type ThemeChoice = ThemesResponse["themes"][number];

/** The themes to offer, and the one to show when nothing else chooses. */
export interface ThemeList {
  readonly themes: readonly ThemeChoice[];
  readonly default: ThemeId;
}

export interface ThemeInfo {
  readonly id: BuiltInThemeId;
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

/** The built-in themes as a list, until (or unless) the server gives its own. */
export const BUILT_IN_LIST: ThemeList = {
  themes: THEMES.map(({ id, label }) => ({ id, label })),
  default: "default",
};

const STORAGE_KEY = "ofs-ui-theme";

/** The theme of this id in the list, or nothing for a word that names none. */
export function themeIn(
  list: ThemeList,
  id: string | null,
): ThemeChoice | null {
  return list.themes.find((theme) => theme.id === id) ?? null;
}

/** What a theme is, in a few words, for the switcher's tooltip. */
export function themeDescription(id: ThemeId): string {
  return (
    THEMES.find((theme) => theme.id === id)?.description ??
    "Your own theme: the file given to ofs ui --theme."
  );
}

/** The theme the address asks for (`?theme=soft`), if it names one of the list. */
export function themeFromAddress(
  search: string,
  list: ThemeList = BUILT_IN_LIST,
): ThemeChoice | null {
  return themeIn(list, new URLSearchParams(search).get("theme"));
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

/**
 * The theme to show: the address's, else a theme given on the command line (the server's
 * default, when it is not the built-in one), else the stored one, else the list's default.
 */
export function chooseTheme(
  search: string,
  store: ThemeStore,
  list: ThemeList,
): ThemeId {
  const given = list.default === "default" ? null : list.default;
  return (
    themeFromAddress(search, list)?.id ??
    given ??
    themeIn(list, store.read())?.id ??
    list.default
  );
}

/** The theme to show before the server has said which themes there are. */
export function initialTheme(search: string, store: ThemeStore): ThemeId {
  return chooseTheme(search, store, BUILT_IN_LIST);
}

/** Puts the theme on the root element: `data-theme="default"` included, so it can be targeted. */
export function applyTheme(root: HTMLElement, id: ThemeId): void {
  root.setAttribute("data-theme", id);
}
