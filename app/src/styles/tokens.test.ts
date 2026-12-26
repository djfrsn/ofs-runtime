/**
 * The token files, read as text: their values, the rules of each layer, and the contrast of every
 * pair of `src/theme/pairs.ts` in light and in dark. No browser; that the page draws them is
 * `test/browser/next/workbench.test.ts`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { COLOUR_TOKENS } from "../../../src/app/server/colour-tokens.ts";
import { contrast } from "../theme/contrast.ts";
import {
  type ColourToken,
  LEAST_CONTRAST,
  NEVER_ALONE,
  OVERLAYS,
  PAIR_RULES,
} from "../theme/pairs.ts";
import { apart } from "./tokens/themes/colour.ts";

/** What a token file declares in its first rule, `:root`, without the `--ofs-` of each name. */
function declarations(file: string): Map<string, string> {
  const css = readFileSync(join("src", "styles", "tokens", file), "utf8");
  const root = css
    .replaceAll(/\/\*[\s\S]*?\*\//g, "")
    .match(/^:root \{([\s\S]*?)^\}/m)?.[1];
  return new Map(
    [...(root ?? "").matchAll(/--ofs-([\w-]+):([^;]*);/g)].map((match) => [
      match[1] ?? "",
      (match[2] ?? "").trim().replaceAll(/\s+/g, " "),
    ]),
  );
}

const primitives = declarations("primitives.css");
const semantic = declarations("semantic.css");
const component = declarations("component.css");

const PAIR = /^light-dark\( ?var\(--ofs-([\w-]+)\), var\(--ofs-([\w-]+)\) ?\)$/;

/** The light and the dark value of a colour token of the built-in theme. */
function colour(name: string) {
  const [, light = "", dark = ""] = PAIR.exec(semantic.get(name) ?? "") ?? [];
  return {
    light: primitives.get(light) ?? `${name}: no light value`,
    dark: primitives.get(dark) ?? `${name}: no dark value`,
  };
}

/** Milliseconds of a duration token. */
const ms = (name: string) =>
  Number(/^(\d+)ms$/.exec(semantic.get(name) ?? "")?.[1]);

/** x1, y1, x2, y2 of an easing token. */
const controlPoints = (name: string) =>
  (/^cubic-bezier\(([^)]*)\)$/.exec(semantic.get(name) ?? "")?.[1] ?? "")
    .split(",")
    .map(Number);

/** One coordinate of a curve from 0 to 1, at `t`, with the control points `a` and `b`. */
const at = (t: number, a: number, b: number) =>
  3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;

/** How far a move has come, 0 to 1, when `time` (0 to 1) of its duration has passed. */
function eased(points: readonly number[], time: number): number {
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = points;
  let [low, high] = [0, 1];
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (at(middle, x1, x2) < time) low = middle;
    else high = middle;
  }
  return at(high, y1, y2);
}

const PAIRS = PAIR_RULES.flatMap(({ use, colours, on }) =>
  colours.flatMap((mark) => on.map((surface) => ({ use, mark, surface }))),
);

describe("the values are the design's", () => {
  test.each([
    ["surface-window", "#fdfdfd", "#161517"],
    ["surface-active", "#e2e1e1", "#302e32"],
    ["ink-900", "#000000", "#f7f6f8"],
    ["ink-400", "#646265", "#a4a2a7"],
    ["ink-300", "#6a686b", "#9c9a9f"],
    ["line-strong", "#0c0a0d", "#f0eff2"],
    ["accent", "#1c68f7", "#6ea1ff"],
    ["tour-button", "#7fa5fe", "#4b70d4"],
    ["status-warn-ink", "#8a5a00", "#f5cf63"],
    ["stage-spec-wash", "#fbe9f3", "#3a1a2b"],
    ["chart-green", "#22a06b", "#3fbf6e"],
    ["heat-5", "#341f5e", "#d2c4f6"],
    ["code-string", "#0f766e", "#5fd0bf"],
    ["tooltip", "#0a0a0a", "#f4f3f5"],
  ])("colour %s", (name, light, dark) => {
    expect(colour(name)).toEqual({ light, dark });
  });

  test.each([
    ["display", "32px 1.15 700 -0.5px", "sans"],
    ["section-title", "20px 1.3 650 normal", "sans"],
    ["body", "14px 1.5 400 normal", "sans"],
    ["overline", "11px 1.4 600 0.44px", "sans"],
    ["mono-code", "13px 1.75 400 normal", "mono"],
  ])("type %s is %s", (name, value, family) => {
    const part = (key: string) => semantic.get(`text-${name}-${key}`) ?? "";
    // In rem, at the browser's default of 16px.
    expect(part("size")).toMatch(/^[\d.]+rem$/);
    const size = `${Number.parseFloat(part("size")) * 16}px`;
    expect(
      [size, part("line"), part("weight"), part("tracking")].join(" "),
    ).toBe(value);
    expect(semantic.get(`text-${name}`)).toContain(`var(--ofs-font-${family})`);
  });

  test("space, radius, shadow and size", () => {
    expect(semantic.get("space-1")).toBe("4px");
    expect(semantic.get("space-8")).toBe("32px");
    expect(component.get("radius-lg")).toBe("10px");
    expect(component.get("radius-pill")).toBe("999px");
    expect(component.get("shadow-toast")).toBe(
      "0 4px 16px rgba(0, 0, 0, 0.12)",
    );
    expect(component.get("size-sidebar")).toBe("272px");
    expect(component.get("size-inspector")).toBe("340px");
  });

  test("the two faces are the ones the page ships", () => {
    expect(primitives.get("face-inter")).toMatch(/^"Inter Variable", Inter,/);
    expect(primitives.get("face-jetbrains-mono")).toMatch(
      /^"JetBrains Mono Variable", "JetBrains Mono",/,
    );
  });
});

describe("the rules of the layers", () => {
  test("every colour token is a pair of opaque primitives, and the server knows each by name", () => {
    const pairs = [...semantic].filter(([, value]) =>
      value.includes("light-dark("),
    );
    expect(pairs.map(([name]) => name).toSorted()).toEqual(
      [...COLOUR_TOKENS].toSorted(),
    );
    for (const name of COLOUR_TOKENS)
      expect(Object.values(colour(name)), name).toEqual([
        expect.stringMatching(/^#[\da-f]{6}$/),
        expect.stringMatching(/^#[\da-f]{6}$/),
      ]);
  });

  test("a colour with an alpha has no contrast, so the test over the pairs refuses it", () => {
    expect(() => contrast("#00000080", "#ffffff")).toThrow(/not an opaque/);
  });
});

describe("contrast", () => {
  test("is WCAG's", () => {
    expect(contrast("#000000", "#ffffff")).toBe(21);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  for (const mode of ["light", "dark"] as const)
    test(`every pair that must be readable is (${mode})`, () => {
      expect(PAIRS.length).toBeGreaterThan(100);
      const failing = PAIRS.map(({ use, mark, surface }) => ({
        least: LEAST_CONTRAST[use],
        ratio: contrast(colour(mark)[mode], colour(surface)[mode]),
        pair: `${use}: ${mark} on ${surface}`,
      }))
        .filter(({ ratio, least }) => ratio < least)
        .map(({ pair, ratio }) => `${pair} is ${ratio.toFixed(2)}:1`);
      expect(failing).toEqual([]);
    });

  test("a diff's two sides stand about equally far from the card", () => {
    for (const mode of ["light", "dark"] as const) {
      const [added = 0, removed = 0] = (
        ["diff-added", "diff-removed"] as const
      ).map((side) => apart(colour(side)[mode], colour("surface-card")[mode]));
      expect(Math.max(added / removed, removed / added), mode).toBeLessThan(
        1.2,
      );
    }
  });

  test("the 300 and the disabled ink are never text", () => {
    const text = PAIRS.filter(({ use }) => use === "text").map((p) => p.mark);
    expect(text).toContain("ink-400");
    expect(text).not.toContain("ink-300");
    expect(text).not.toContain("ink-disabled");
  });

  test("no colour is left out: each is in a pair, never alone or an overlay", () => {
    const placed = new Set<ColourToken>([
      ...PAIRS.flatMap(({ mark, surface }) => [mark, surface]),
      ...NEVER_ALONE,
      ...OVERLAYS,
    ]);
    expect(COLOUR_TOKENS.filter((name) => !placed.has(name))).toEqual([]);
    const card = colour("surface-card").light;
    for (const name of NEVER_ALONE)
      expect(contrast(colour(name).light, card), name).toBeLessThan(3);
  });
});

describe("motion", () => {
  test("the durations are the owner's", () => {
    expect(
      ["hover", "popup", "panel", "view"].map((n) => ms(`duration-${n}`)),
    ).toEqual([120, 160, 180, 240]);
    expect(ms("duration-pulse")).toBe(1200);
  });

  test.each([
    ["ease", [0.2, 0.7, 0.2, 1]],
    ["ease-pulse", [0.45, 0, 0.55, 1]],
  ])("%s has the owner's control points, all within 0 and 1", (name, value) => {
    const points = controlPoints(name);
    expect(points).toEqual(value);
    for (const point of points) {
      expect(point).toBeGreaterThanOrEqual(0);
      expect(point).toBeLessThanOrEqual(1);
    }
  });

  test.each(["hover", "popup", "panel", "view"])(
    "a move of duration-%s covers less in each frame than in the one before",
    (name) => {
      const frame = 1000 / 60 / ms(`duration-${name}`);
      const places = Array.from({ length: Math.ceil(1 / frame) + 1 }, (_, i) =>
        eased(controlPoints("ease"), Math.min(1, i * frame)),
      );
      const steps = places.slice(1).map((place, i) => place - (places[i] ?? 0));
      expect(steps).toEqual(steps.toSorted((a, b) => b - a));
    },
  );

  test("only the pulse takes the pulse's easing, which is the same there and back", () => {
    const [x1 = -1, y1 = -1, x2 = -1, y2 = -1] = controlPoints("ease-pulse");
    expect([x1 + x2, y1 + y2]).toEqual([1, 1]);
    const users = [...semantic, ...component].filter(([, value]) =>
      value.includes("var(--ofs-ease-pulse)"),
    );
    expect(users.map(([name]) => name)).toEqual(["animation-pulse"]);
  });
});
