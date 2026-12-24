/**
 * The built-in themes: the stylesheet is what the palettes make, each theme sets exactly the
 * colour tokens, every pair that must be readable is in each, in light and in dark, and what is
 * told apart by colour stays apart.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { COLOUR_TOKENS } from "../../../../../src/app/server/colour-tokens.ts";
import { contrast } from "../../../theme/contrast.ts";
import {
  type ColourToken,
  LEAST_CONTRAST,
  PAIR_RULES,
} from "../../../theme/pairs.ts";
import { BUILT_IN_THEMES } from "../../../theme/theme.ts";
import { apart } from "./colour.ts";
import { PALETTES } from "./index.ts";
import { themesSheet } from "./sheet.ts";

const FILE = join("src", "styles", "tokens", "themes.css");

if (process.env["UPDATE_THEMES"] === "1") writeFileSync(FILE, themesSheet());

const sheet = readFileSync(FILE, "utf8").replaceAll("\r\n", "\n");

const MODES = ["light", "dark"] as const;

/** The colours of one theme in the stylesheet as it is checked in: token to its two values. */
function themeOf(id: string): Map<string, { light: string; dark: string }> {
  const [, body = ""] =
    new RegExp(`\\[data-theme="${id}"\\] \\{\\n([^}]*)\\}`).exec(sheet) ?? [];
  return new Map(
    [
      ...body.matchAll(
        /^ {2}--ofs-([\w-]+): light-dark\((#[\da-f]{6}), (#[\da-f]{6})\);$/gm,
      ),
    ].map(([, name = "", light = "", dark = ""]) => [name, { light, dark }]),
  );
}

const PAIRS = PAIR_RULES.flatMap(({ use, colours, on }) =>
  colours.flatMap((mark) => on.map((surface) => ({ use, mark, surface }))),
);

/** The least distance (Oklab) between two colours that only their colour tells apart. */
const LEAST_APART = 0.06;

/** How much further from the card one of two tints of equal weight may stand. */
const EVEN = 1.2;

const CHARTS: readonly ColourToken[] = [
  "chart-purple",
  "chart-green",
  "chart-blue",
  "chart-orange",
  "chart-pink",
];
const STATES: readonly ColourToken[] = [
  "status-ok",
  "status-warn",
  "status-fail",
  "status-run",
];

test("the stylesheet is what the palettes make", () => {
  expect(sheet).toBe(themesSheet());
});

test("the themes of the stylesheet are the ones the page can choose", () => {
  expect(PALETTES.map(({ id }) => id)).toEqual(
    BUILT_IN_THEMES.map(({ id }) => id).filter((id) => id !== "default"),
  );
  expect(
    [...sheet.matchAll(/^\[data-theme="([\w-]+)"\] \{$/gm)].map(([, id]) => id),
  ).toEqual(PALETTES.map(({ id }) => id));
});

describe.each(PALETTES.map(({ id }) => id))("the theme %s", (id) => {
  const theme = themeOf(id);
  const value = (name: ColourToken, mode: (typeof MODES)[number]) =>
    theme.get(name)?.[mode] ?? "";

  test("sets every colour token, opaque, and nothing else", () => {
    expect([...theme.keys()]).toEqual([...COLOUR_TOKENS]);
    const body = sheet.slice(sheet.indexOf(`[data-theme="${id}"] {`));
    expect(body.slice(0, body.indexOf("}")).split("\n")).toHaveLength(
      COLOUR_TOKENS.length + 2,
    );
  });

  test.each(MODES)("every pair that must be readable is (%s)", (mode) => {
    const failing = PAIRS.map(({ use, mark, surface }) => ({
      least: LEAST_CONTRAST[use],
      ratio: contrast(value(mark, mode), value(surface, mode)),
      pair: `${use}: ${mark} on ${surface}`,
    }))
      .filter(({ ratio, least }) => ratio < least)
      .map(({ pair, ratio }) => `${pair} is ${ratio.toFixed(2)}:1`);
    expect(failing).toEqual([]);
  });

  test.each(MODES)(
    "a diff's two sides stand equally far from the card (%s)",
    (mode) => {
      const far = (name: ColourToken) =>
        apart(value(name, mode), value("surface-card", mode));
      const [added, removed] = [far("diff-added"), far("diff-removed")];
      expect(added).toBeGreaterThan(far("status-ok-bg"));
      expect(removed).toBeGreaterThan(far("status-fail-bg"));
      expect(removed / added).toBeGreaterThan(1 / EVEN);
      expect(removed / added).toBeLessThan(EVEN);
    },
  );

  test.each(MODES)(
    "a chart's series and the states are told apart (%s)",
    (mode) => {
      const close = [CHARTS, STATES].flatMap((group) =>
        group.flatMap((one, at) =>
          group
            .slice(at + 1)
            .map((other) => ({
              pair: `${one} and ${other}`,
              far: apart(value(one, mode), value(other, mode)),
            }))
            .filter(({ far }) => far < LEAST_APART)
            .map(({ pair, far }) => `${pair} are ${far.toFixed(3)} apart`),
        ),
      );
      expect(close).toEqual([]);
    },
  );
});

test("in every theme the triangle of a task under way has the blue of what runs", () => {
  for (const { id } of BUILT_IN_THEMES) {
    const theme = themeOf(id);
    if (theme.size === 0) continue;
    expect(theme.get("mark-running"), id).toEqual(theme.get("status-run"));
  }
});
