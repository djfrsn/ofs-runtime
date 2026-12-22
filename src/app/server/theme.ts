/**
 * A person's own theme for the new control room (`ofs ui --next --theme <file.css>`). It sets
 * colours and nothing else, so it cannot move, resize or load anything: every rule is
 * `:root[data-theme="custom"]`, every declaration a colour token (`colour-tokens.ts`) with a
 * colour, and any other text is refused with its line. The check runs when the command starts and
 * again on each request, because the file is read again then.
 */
import type { ThemesResponse } from "../../ui/server/api-types.js";
import { readThemeFile, themeLabel } from "../../ui/server/theme.js";
import { COLOUR_TOKENS } from "./colour-tokens.js";

const TOKENS: ReadonlySet<string> = new Set(
  COLOUR_TOKENS.map((name) => `--ofs-${name}`),
);

const RULE = /:root\[data-theme="custom"\]\s*\{([^}]*)\}/y;
const DECLARATION = /^([\w-]+)\s*:([^:]*)$/;
/** Opaque only: the contrast of a colour with an alpha cannot be told from the token alone. */
const HEX = "#(?:[0-9a-f]{3}|[0-9a-f]{6})";
const COLOUR = new RegExp(
  `^(?:${HEX}|light-dark\\(\\s*${HEX}\\s*,\\s*${HEX}\\s*\\))$`,
  "i",
);

/** The text with each comment blanked, so every line stays. A comment left open is kept as text. */
function blankComments(css: string): string {
  let text = "";
  let at = 0;
  for (;;) {
    const open = css.indexOf("/*", at);
    const close = open < 0 ? -1 : css.indexOf("*/", open + 2);
    if (close < 0) return text + css.slice(at);
    text += css.slice(at, open);
    text += css.slice(open, close + 2).replaceAll(/[^\n]/g, " ");
    at = close + 2;
  }
}

/** Where the next text that is no white space starts, from `at` on. */
function nextText(text: string, at: number): number {
  const found = text.slice(at).search(/\S/);
  return found < 0 ? text.length : at + found;
}

const quoted = (text: string) =>
  JSON.stringify(text.length > 60 ? `${text.slice(0, 60)}…` : text);

function declarationProblem(declaration: string): string | undefined {
  const [, name, value = ""] = DECLARATION.exec(declaration) ?? [];
  if (name === undefined)
    return `${quoted(declaration)} is not a colour token with a colour`;
  if (!TOKENS.has(name))
    return `${name} is not a colour token; a theme sets colours only`;
  if (!COLOUR.test(value.trim()))
    return `${name} needs a colour (#rgb, #rrggbb or light-dark() of two of them), not ${quoted(value.trim())}`;
  return undefined;
}

/** Why a theme file is refused, beginning with the line; `undefined` for a file that is fine. */
export function themeProblem(css: string): string | undefined {
  const text = blankComments(css);
  const line = (at: number) => `line ${text.slice(0, at).split("\n").length}`;
  let at = nextText(text, 0);
  while (at < text.length) {
    RULE.lastIndex = at;
    const [rule, body] = RULE.exec(text) ?? [];
    if (rule === undefined || body === undefined)
      return `${line(at)}: only rules of the form :root[data-theme="custom"] { … } may stand here`;
    let start = at + rule.length - 1 - body.length;
    for (const part of body.split(";")) {
      const declaration = part.trim();
      const problem =
        declaration === "" ? undefined : declarationProblem(declaration);
      if (problem !== undefined)
        return `${line(nextText(text, start))}: ${problem}`;
      start += part.length + 1;
    }
    at = nextText(text, at + rule.length);
  }
  return undefined;
}

/** The theme file's bytes, or an error that calls the file `name` and says why it is refused. */
export function readColourTheme(path: string, name: string): Buffer {
  const css = readThemeFile(path, name);
  const problem = themeProblem(css.toString("utf8"));
  if (problem !== undefined) throw new Error(`${name} ${problem}`);
  return css;
}

/** The themes of this page: its own, and the person's as the default when one was given. */
export function colourThemes(themeFile: string | undefined): ThemesResponse {
  const response: ThemesResponse = {
    themes: [{ id: "default", label: "Default" }],
    default: "default",
  };
  if (themeFile === undefined) return response;
  let css = "";
  try {
    css = readThemeFile(themeFile, "the theme file").toString("utf8");
  } catch {
    // The stylesheet route says why; the theme has the label of a file that names none.
  }
  response.themes.push({ id: "custom", label: themeLabel(css) });
  response.default = "custom";
  return response;
}
