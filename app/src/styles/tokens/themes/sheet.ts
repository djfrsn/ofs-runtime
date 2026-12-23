/** The stylesheet of the built-in themes, as text: `../themes.css` is this, and a test holds it so. */
import { COLOUR_TOKENS } from "../../../../../src/app/server/colour-tokens.ts";
import { derive, type Moved } from "./derive.ts";
import { PALETTES } from "./index.ts";
import type { Palette } from "./roles.ts";

const HEAD = `/*
 * The built-in themes: each sets every colour token, in light and in dark, and nothing else.
 * Made by themes/sheet.ts from the palettes beside it; do not change a value here. After a change
 * to a palette or to how a token is made, write this file again:
 *   UPDATE_THEMES=1 npx vitest run src/styles/tokens/themes
 */`;

const moves = (moved: readonly Moved[]) =>
  moved.map(({ token, from, to }) => `${token} ${from} to ${to}`).join(", ");

/** What the pairs moved in one mode, as a line of the theme's comment. */
function movedLine(mode: string, moved: readonly Moved[]): string {
  return moved.length === 0
    ? ` * ${mode}: every pair holds as made.`
    : ` * ${mode}, moved to hold its pairs: ${moves(moved)}.`;
}

function rule(palette: Palette): string {
  const light = derive(palette.light, "light");
  const dark = derive(palette.dark, "dark");
  const lines = COLOUR_TOKENS.map(
    (name) =>
      `  --ofs-${name}: light-dark(${light.tokens[name]}, ${dark.tokens[name]});`,
  );
  return [
    "/*",
    ` * ${palette.source}`,
    movedLine("Light", light.moved),
    movedLine("Dark", dark.moved),
    " */",
    `[data-theme="${palette.id}"] {`,
    ...lines,
    "}",
  ].join("\n");
}

export function themesSheet(): string {
  return `${[HEAD, ...PALETTES.map(rule)].join("\n\n")}\n`;
}
