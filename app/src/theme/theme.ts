/**
 * The theme is `data-theme` on the root: `default`, the values of the token files; another of the
 * built-in themes, each a rule of `styles/tokens/themes.css`; or `custom`, the person's own file
 * (`ofs ui --next --theme`), which the server checks and serves at `/theme.css`. A theme sets
 * colours only (docs/design/language.md).
 *
 * Which one is shown: the one the reader chose on the Settings page, which this browser
 * remembers, when the server still has it; else the one the server names. The browser also keeps
 * what was shown last, so that the next time the page is opened it is painted in it from the
 * first frame (`public/first-paint.js`). Nothing of it is sent to the server.
 */
// First: a page that asks for this module shares it with the entry, and what is shared runs
// before the entry's own lines, so the entry's import of this alone is too late for the schema
// below.
import "../no-eval.ts";
import { z } from "zod";
import type { OpenStorage } from "./mode.ts";

/**
 * The themes the page has by itself, in the order they are offered: the default, the design's
 * second one, and palettes many editors have (`styles/tokens/themes/` names the source of each).
 */
export const BUILT_IN_THEMES = [
  { id: "default", name: "Default", note: "Quiet greys, black accent" },
  { id: "harbor", name: "Harbor", note: "Blue-grey surfaces, blue accent" },
  { id: "solarized", name: "Solarized", note: "Solarized Light and Dark" },
  { id: "dracula", name: "Dracula", note: "Alucard in light" },
  { id: "nord", name: "Nord", note: "Snow Storm and Polar Night" },
  {
    id: "catppuccin",
    name: "Catppuccin",
    note: "Latte in light, Mocha in dark",
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    note: "Tokyo Night Light in light",
  },
  { id: "gruvbox", name: "Gruvbox", note: "Gruvbox Light and Dark" },
  { id: "one", name: "One", note: "One Light and One Dark" },
  { id: "github", name: "GitHub", note: "GitHub Light and Dark" },
  { id: "rose-pine", name: "Rosé Pine", note: "Dawn in light" },
] as const;

export const THEME_IDS = [
  ...BUILT_IN_THEMES.map(({ id }) => id),
  "custom",
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

/** What this page reads of `GET /api/themes` (`src/app/server/theme.ts`). */
const Themes = z.object({
  themes: z
    .array(z.object({ id: z.string(), label: z.string() }))
    .optional()
    .default([]),
  default: z.enum(THEME_IDS),
});

/** The themes the server has, and the one it starts with. */
export interface ServedThemes {
  /** The name of the person's own theme, when the server was given one. */
  readonly custom: string | undefined;
  readonly default: ThemeId;
}

const OWN_ONLY: ServedThemes = { custom: undefined, default: "default" };

const CHOSEN = "ofs-app-theme";
const SHOWN = "ofs-app-theme-shown";

/** The themes of the server, or the page's own alone when it does not say. */
export async function servedThemes(
  ask: (path: string) => Promise<Response>,
): Promise<ServedThemes> {
  try {
    const reply = await ask("/api/themes");
    const answer = Themes.parse(await reply.json());
    const custom = answer.themes.find(({ id }) => id === "custom");
    // A default of `custom` says there is one, also where the list does not.
    const label =
      custom?.label ?? (answer.default === "custom" ? "Custom" : undefined);
    return { custom: label, default: answer.default };
  } catch {
    // The page is whole without the person's colours.
    return OWN_ONLY;
  }
}

/** The theme the reader chose in this browser; none when they chose none or it cannot say. */
export function rememberedTheme(open: OpenStorage): ThemeId | undefined {
  try {
    const kept = open().getItem(CHOSEN);
    return THEME_IDS.find((theme) => theme === kept);
  } catch {
    return undefined;
  }
}

/** The reader's choice while the server has it, else the server's. */
export function themeToShow(
  served: ServedThemes,
  chosen: ThemeId | undefined,
): ThemeId {
  if (chosen === undefined) return served.default;
  // A built-in theme is always there; the person's file only while the server has it.
  return chosen === "custom" && served.custom === undefined
    ? served.default
    : chosen;
}

/** Puts `theme` on the root, and keeps it for the first frame of the next time. */
function show(root: Element, theme: ThemeId, open: OpenStorage): void {
  root.setAttribute("data-theme", theme);
  try {
    open().setItem(SHOWN, theme);
  } catch {
    // The theme holds until the page is closed.
  }
}

/** Shows `theme` and remembers that the reader chose it. */
export function chooseTheme(
  root: Element,
  theme: ThemeId,
  open: OpenStorage,
): void {
  show(root, theme, open);
  try {
    open().setItem(CHOSEN, theme);
  } catch {
    // As above.
  }
}

/** Shows the reader's theme, or the one the server names; the page's own when it names none. */
export async function showTheme(
  root: Element,
  ask: (path: string) => Promise<Response>,
  open: OpenStorage,
): Promise<void> {
  const served = await servedThemes(ask);
  show(root, themeToShow(served, rememberedTheme(open)), open);
}
