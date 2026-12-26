/**
 * Every value of the kit, of the frame (`src/shell`), of the pages (`src/pages`) and of the plans
 * (`src/plans`) is a token
 * (docs/design/language.md): no length, time or curve is written in a component, and every token it
 * names exists. Colours are `quality/colour-rules.ts`'s, run here too, so that one test says it for
 * all. A part's own tokens are in a file of its name (`styles/tokens/parts/`), and only the part's
 * stylesheet names them.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { colourProblems, declaredNames } from "../../quality/colour-rules.ts";

const TOKENS = join("src", "styles", "tokens");

const files = ["kit", "shell", "pages", "plans"].flatMap((folder) =>
  readdirSync(join("src", folder), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.(css|tsx?)$/.test(name) && !name.includes(".test."))
    .map((name) => ({
      name,
      text: readFileSync(join("src", folder, name), "utf8"),
    })),
);

const tokenFile = (name: string) =>
  declaredNames(readFileSync(join(TOKENS, name), "utf8"));
const primitives = tokenFile("primitives.css");
const shared = new Set([
  ...tokenFile("semantic.css"),
  ...tokenFile("component.css"),
]);
/** The tokens of one part each, by the part's name: `parts/<part>.css`. */
const parts = new Map(
  readdirSync(join(TOKENS, "parts"))
    .filter((name) => name.endsWith(".css"))
    .map((name) => [
      name.replace(/\.css$/, ""),
      tokenFile(join("parts", name)),
    ]),
);
/** The part a stylesheet is of: `kit/first-use.css` is of `first-use`. */
const partOf = (name: string) => /([\w-]+)\.css$/.exec(name)?.[1] ?? "";

/** A number with a unit, or a curve by name or by numbers. A share (`%`, `fr`) is no size. */
const RAW =
  /(?<![\w-])\d*\.?\d+(?:px|rem|em|ch|ex|lh|v[wh]|vmin|vmax|pt|cm|mm|in|ms|s)\b|cubic-bezier|\blinear\b|(?<![\w-])ease(?:-in|-out|-in-out)?(?![\w-])|step-(?:start|end)|steps\(/;
/** What takes a token and nothing else, and what may stand beside one: also a movement's name. */
const TAKES_TOKENS =
  /^\s*(?:font|font-size|font-weight|line-height|letter-spacing|border-radius|box-shadow|gap|stroke-width|stroke-dasharray|(?:min-|max-)?(?:width|height)|padding|margin|animation)\s*:\s*([^;]+);/gm;
const BESIDE = /^(?:0|100%|auto|none|inherit|fit-content|token|ofs-[a-z-]+)$/;
/** In a component: a size or a time given to an element or a library as a number. */
const IN_CODE =
  /(?<![\w-])(?:barSize|maxBarSize|strokeWidth|strokeDasharray|fontSize|padding|margin|gap|borderRadius|boxShadow|transition|animation|animationDuration)\s*[=:]\s*[{"'`\s]*[\d.]|\d(?:px|rem|ms)\b/;
/** The components with a size that follows from their data, so it is no token: how many rows, how much is done, where a card stands, how much smaller a document is drawn. */
const MEASURED = new Set([
  "autonomy.tsx",
  "day-chart.tsx",
  "diagram-group.tsx",
  "diagram-node.tsx",
  "diagram.tsx",
  "documents.tsx",
  "elapsed.tsx",
  "guarantee-scale.tsx",
  "layout.tsx",
  "long-rows.tsx",
  "metric-bars.tsx",
  "metric-money.tsx",
  "metric-table.tsx",
  "plan-parts.tsx",
  "progress.tsx",
  "result-card.tsx",
  "rows.tsx",
  "scatter.tsx",
  "slots-bar.tsx",
  "table.tsx",
  "timeline.tsx",
  "trend.tsx",
  "trial-table.tsx",
  "waterfall.tsx",
  "week-plot.tsx",
  "worker-talk.tsx",
]);

/** Each `var()` and each sum of them, from the inside out, as one word. */
function tokensAsWords(value: string): string {
  const next = value.replaceAll(/\b(?:var|calc|min)\([^()]*\)/g, "token");
  return next === value ? value : tokensAsWords(next);
}

const withoutComments = (text: string) =>
  text.replaceAll(/\/\*[\s\S]*?\*\//g, "");

test("the rule sees a raw value", () => {
  for (const raw of [
    "4px",
    "0.5rem",
    "120ms",
    ".2s",
    "1.5px solid",
    "linear",
    "color var(--ofs-duration-hover) ease-in",
    "color var(--ofs-duration-hover) ease",
  ])
    expect(raw).toMatch(RAW);
  for (const fine of [
    "var(--ofs-space-4)",
    "0",
    "100%",
    "calc(-1 * var(--a))",
    "var(--ofs-ease)",
  ])
    expect(fine).not.toMatch(RAW);
  for (const raw of ["13", "500"]) expect(raw).not.toMatch(BESIDE);
  for (const raw of [
    "<Bar maxBarSize={24} />",
    'const style = { height: "24px" };',
    '<path strokeWidth="1.5" />',
  ])
    expect(raw).toMatch(IN_CODE);
});

const written = files.filter(
  ({ name }) => !name.includes(".bench.") && name !== "samples.ts",
);

test.each(written)("$name writes no raw value", ({ name, text }) => {
  const css = name.endsWith(".css");
  expect(
    withoutComments(text)
      .split("\n")
      .filter((line) => (css ? RAW : IN_CODE).test(line)),
  ).toEqual([]);
});

test.each(files)(
  "$name has no colour, and no style that is not measured",
  ({ name, text }) => {
    expect(colourProblems(name, text, primitives)).toEqual([]);
    // A stylesheet holds how a component looks.
    expect(/\bstyle=/.test(withoutComments(text)) && !MEASURED.has(name)).toBe(
      false,
    );
  },
);

test("every button of the workbench's sections is the kit's", () => {
  const benches = files.filter(({ name }) => name.includes(".bench."));
  expect(benches.length).toBeGreaterThan(20);
  expect(
    benches
      .filter(({ text }) => text.includes("<button"))
      .map(({ name }) => name),
  ).toEqual([]);
});

test.each(files.filter(({ name }) => name.endsWith(".css")))(
  "$name takes each size, space, radius, shadow and type from a token",
  ({ name, text }) => {
    const code = withoutComments(text);
    const loose = [...code.matchAll(TAKES_TOKENS)]
      .map((match) => (match[1] ?? "").trim())
      .filter(
        (value) =>
          !tokensAsWords(value)
            .split(/\s+/)
            .every((part) => BESIDE.test(part)),
      );
    expect(loose).toEqual([]);
    // Its own tokens are loaded with it; those of another part may not be on the page at all.
    const own = parts.get(partOf(name)) ?? new Set<string>();
    const unknown = [...code.matchAll(/var\((--ofs-[\w-]+)\)/g)]
      .map((match) => match[1] ?? "")
      .filter((token) => !shared.has(token) && !own.has(token));
    expect(unknown).toEqual([]);
  },
);

test.each([...parts])(
  "the tokens of %s are new names, and its stylesheet loads them",
  (part, own) => {
    expect(own.size).toBeGreaterThan(0);
    const taken = [...own].filter(
      (token) =>
        shared.has(token) ||
        primitives.has(token) ||
        [...parts].some(([other, names]) => other !== part && names.has(token)),
    );
    expect(taken).toEqual([]);
    const sheets = files.filter(
      ({ name }) => name.endsWith(".css") && partOf(name) === part,
    );
    expect(sheets.map(({ name }) => name)).toHaveLength(1);
    expect(sheets[0]?.text).toContain(
      `@import "../styles/tokens/parts/${part}.css";`,
    );
  },
);
