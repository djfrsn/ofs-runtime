/**
 * Every colour token of a built-in theme, made from its palette's parts (`roles.ts`): a surface
 * is a part or a part with a little of the text in it, a wash is a hue thinned into the card, and
 * a hue that is read as text is that hue moved toward the palette's strongest text until it holds
 * the contrast of each pair it is in (`src/theme/pairs.ts`). What had to move is kept, and
 * written into `../themes.css` beside the theme.
 */
import { COLOUR_TOKENS } from "../../../../../src/app/server/colour-tokens.ts";
import { contrast } from "../../../theme/contrast.ts";
import {
  type ColourToken,
  LEAST_CONTRAST,
  PAIR_RULES,
} from "../../../theme/pairs.ts";
import { apart, mix, shade } from "./colour.ts";
import type { Roles } from "./roles.ts";

export type Mode = "light" | "dark";

type Tokens = Readonly<Record<ColourToken, string>>;

/** A token the pairs moved: what the palette gave, and what holds. */
export interface Moved {
  readonly token: ColourToken;
  readonly from: string;
  readonly to: string;
}

export interface Derived {
  readonly tokens: Tokens;
  readonly moved: readonly Moved[];
}

/** The grounds and the line a palette leaves out, made from its window and its strongest text. */
function grounds(roles: Roles, mode: Mode) {
  const light = mode === "light";
  const { window, ink } = roles;
  const card = roles.card ?? window;
  const back = light ? ink : "#000000";
  return {
    card,
    sidebar: roles.sidebar ?? mix(window, back, light ? 0.03 : 0.15),
    canvas: roles.canvas ?? mix(window, back, light ? 0.07 : 0.3),
    hover: roles.hover ?? mix(card, ink, light ? 0.06 : 0.08),
    active: roles.active ?? mix(card, ink, light ? 0.11 : 0.14),
    line: roles.line ?? mix(card, ink, light ? 0.12 : 0.16),
  };
}

/** The parts of a palette, with each one it leaves out made from the others. */
function whole(roles: Roles, mode: Mode): Required<Roles> {
  const made = grounds(roles, mode);
  const { ink } = roles;
  return {
    ...roles,
    ...made,
    body: roles.body ?? mix(ink, made.card, 0.2),
    sub: roles.sub ?? mix(ink, made.card, 0.38),
    faint: roles.faint ?? mix(ink, made.card, 0.6),
    primary: roles.primary ?? roles.accent,
  };
}

/** A little over the least, so that rounding to a whole colour never lands under it. */
const MARGIN = 0.04;
/** A step of lightness, of the way from black to white. */
const STEP = 0.01;

/**
 * The ink of a number on a full hue: of the two inks the one nearer to black or to white,
 * whichever of these reads better on the fill, moved that way until it holds.
 */
function inkOn(fill: string, [one, other]: readonly [string, string]): string {
  const dark = contrast("#000000", fill) > contrast("#ffffff", fill);
  const end = dark ? "#000000" : "#ffffff";
  let ink = contrast(one, end) < contrast(other, end) ? one : other;
  while (ink !== end && contrast(ink, fill) < LEAST_CONTRAST.text + MARGIN)
    ink = shade(ink, dark ? -STEP : STEP);
  return ink;
}

function surfaces(parts: Required<Roles>, mode: Mode) {
  const light = mode === "light";
  const { card, ink } = parts;
  return {
    "surface-window": parts.window,
    "surface-card": card,
    "surface-sidebar": parts.sidebar,
    "surface-canvas": parts.canvas,
    "surface-node": mix(card, ink, light ? 0.035 : 0.05),
    "surface-hover": parts.hover,
    "surface-row": mix(card, ink, light ? 0.035 : 0.08),
    "surface-active": parts.active,
    "surface-muted": mix(card, ink, light ? 0.05 : 0.07),
    "surface-ink": parts.primary,
    // Under the pointer and pressed, the fill goes the way text goes from its ground.
    "surface-ink-hover": shade(parts.primary, light ? -0.05 : 0.05),
    "surface-ink-pressed": shade(parts.primary, light ? -0.1 : 0.1),
    "surface-wizard-blue": mix(card, parts.blue, 0.1),
    "surface-wizard-yellow": mix(card, parts.yellow, 0.16),
    "surface-wizard-lavender": mix(card, parts.purple, 0.1),
    "surface-avatar": parts.blue,
    tooltip: ink,
    backdrop: "#000000",
  } satisfies Partial<Tokens>;
}

function inksAndLines(parts: Required<Roles>, mode: Mode) {
  const { ink, body, sub, faint, line, window, yellow } = parts;
  const quiet = mix(sub, faint, 0.3);
  return {
    "ink-900": ink,
    "ink-800": mix(ink, body, 0.5),
    "ink-700": body,
    "ink-500": sub,
    "ink-400": mix(sub, faint, 0.2),
    "ink-300": quiet,
    "ink-quiet": quiet,
    "ink-chevron": mix(sub, faint, 0.6),
    "ink-disabled": faint,
    "ink-inverse": mode === "light" ? parts.card : parts.canvas,
    "line-hairline": line,
    "line-node": mix(line, ink, 0.1),
    "line-edge": mix(line, ink, 0.05),
    "line-group": mix(line, ink, 0.22),
    "line-row": mix(line, window, 0.45),
    "line-quiet": mix(line, window, 0.6),
    "line-strong": ink,
    "line-wire": mix(line, ink, 0.4),
    "line-path": mix(line, ink, 0.5),
    "line-detour": mix(line, ink, 0.25),
    "line-gate": yellow,
    "status-warn-on": inkOn(yellow, [parts.card, ink]),
    "line-queued": mix(parts.card, parts.blue, 0.35),
    "count-line": faint,
    "count-held": mix(sub, parts.card, 0.5),
  } satisfies Partial<Tokens>;
}

function accents(parts: Required<Roles>) {
  const { accent, card, ink, body, sub, teal, blue } = parts;
  return {
    accent,
    "accent-ring": mix(accent, sub, 0.35),
    "accent-wash": mix(card, accent, 0.12),
    "accent-bubble": mix(card, accent, 0.15),
    "tour-bg": mix(card, accent, 0.5),
    "tour-head": ink,
    "tour-body": mix(ink, body, 0.5),
    "tour-button": mix(card, accent, 0.7),
    "code-line-number": mix(sub, parts.faint, 0.3),
    "code-key": mix(blue, sub, 0.5),
    "code-value": body,
    "code-string": teal,
    "code-highlight": mix(card, accent, 0.08),
  } satisfies Partial<Tokens>;
}

/** The share of its hue in the tint of what is done, and of what failed: a diff's rows. */
const ROW = 0.12;

/** The hue thinned into the card until it stands as `far` from it as another tint does. */
function asFar(card: string, hue: string, far: number): string {
  let share = 0;
  while (share < 1 && apart(card, mix(card, hue, share)) < far) share += 0.01;
  return mix(card, hue, share);
}

/** How much further than the lines they stand before, on the way from the card (Oklab). */
const GUTTER = 0.035;

/** The two gutters of a diff weigh the same, and more than the stronger of its two rows. */
function diffs({ card, green, red }: Required<Roles>) {
  const row = (hue: string) => apart(card, mix(card, hue, ROW));
  const far = Math.max(row(green), row(red)) + GUTTER;
  return {
    "diff-added": asFar(card, green, far),
    "diff-added-ink": green,
    "diff-removed": asFar(card, red, far),
    "diff-removed-ink": red,
  } satisfies Partial<Tokens>;
}

function states(parts: Required<Roles>) {
  const { card, ink, sub, red, green, yellow, blue, orange } = parts;
  return {
    "status-ok": green,
    "status-ok-bg": mix(card, green, ROW),
    "status-ok-ink": green,
    "status-ok-ring": mix(card, green, 0.22),
    "status-fail": red,
    "status-fail-mark": red,
    "status-fail-bg": mix(card, red, ROW),
    "status-fail-ink": red,
    "status-run": blue,
    "status-run-bg": mix(card, blue, 0.12),
    "status-run-ink": blue,
    "status-warn": yellow,
    "status-wait": yellow,
    "status-warn-ink": yellow,
    "status-warn-bg": mix(card, yellow, 0.16),
    "status-warn-row": mix(card, yellow, 0.07),
    "status-merge": parts.purple,
    "status-held": sub,
    "status-held-bg": mix(card, sub, 0.1),
    "status-held-tile": mix(card, sub, 0.1),
    "status-held-line": mix(card, sub, 0.35),
    "status-held-ink": sub,
    "status-checkpoint": parts.purple,
    "status-checkpoint-bg": mix(card, parts.purple, 0.12),
    "status-checkpoint-line": mix(card, parts.purple, 0.35),
    "status-policy": sub,
    "status-policy-ink": mix(sub, ink, 0.4),
    "status-policy-bg": mix(card, sub, 0.1),
    "status-policy-line": mix(card, sub, 0.35),
    "status-fix": orange,
    "status-fix-bg": mix(card, orange, 0.12),
    "banner-fix-bg": mix(card, orange, 0.1),
    "banner-fix-ink": mix(orange, ink, 0.3),
    "banner-fix-line": mix(card, orange, 0.35),
    "banner-fix-note": mix(orange, ink, 0.2),
    "banner-fail-bg": mix(card, red, 0.08),
    "banner-fail-ink": mix(red, ink, 0.2),
    "banner-fail-link": parts.accent,
    "notice-fail-title": mix(red, ink, 0.2),
    "notice-fail-text": mix(red, ink, 0.4),
    "notice-fail-line": mix(card, red, 0.3),
    "gate-after": mix(yellow, ink, 0.4),
    "mark-blocked": orange,
    "mark-error": red,
  } satisfies Partial<Tokens>;
}

function kinds(parts: Required<Roles>) {
  const { card, ink, sub, purple, blue, orange, pink, teal, green } = parts;
  const sand = mix(orange, sub, 0.45);
  const plum = mix(purple, sub, 0.25);
  const rose = mix(pink, parts.red, 0.35);
  const wash = (hue: string) => mix(card, hue, 0.14);
  return {
    "stage-triage": orange,
    "stage-triage-wash": mix(card, orange, 0.12),
    "stage-spec": pink,
    "stage-spec-wash": mix(card, pink, 0.12),
    "stage-implement": purple,
    "stage-implement-wash": mix(card, purple, 0.12),
    "stage-security": blue,
    "stage-security-wash": mix(card, blue, 0.12),
    "stage-neutral": ink,
    "tile-teal": teal,
    "tile-teal-wash": wash(teal),
    "tile-sand": sand,
    "tile-sand-wash": wash(sand),
    "tile-plum": plum,
    "tile-plum-wash": wash(plum),
    "tile-slate": sub,
    "tile-slate-wash": wash(sub),
    "tile-blue": blue,
    "tile-blue-wash": wash(blue),
    "tile-rose": rose,
    "tile-rose-wash": wash(rose),
    "kind-factory": purple,
    "kind-factory-wash": wash(purple),
    "chart-purple": purple,
    "chart-green": green,
    "chart-blue": blue,
    "chart-orange": orange,
    "chart-pink": pink,
    "heat-1": mix(card, purple, 0.08),
    "heat-2": mix(card, purple, 0.25),
    "heat-3": mix(card, purple, 0.55),
    "heat-4": purple,
    "heat-5": mix(purple, ink, 0.45),
  } satisfies Partial<Tokens>;
}

/** Text of the page's own inks: where one fails on a wash, the wash gives way, not the ink. */
const INKS: ReadonlySet<ColourToken> = new Set([
  "ink-900",
  "ink-800",
  "ink-700",
  "ink-500",
  "ink-400",
  "ink-300",
  "ink-quiet",
  "tour-head",
  "tour-body",
]);

/** The surfaces a page is made of: these stay as the palette has them. */
const FIXED = /^surface-(?!avatar|ink|wizard)/;

const PAIRS = PAIR_RULES.flatMap(({ use, colours, on }) =>
  colours.flatMap((mark) =>
    on.map((surface) => ({ mark, surface, least: LEAST_CONTRAST[use] })),
  ),
);

/** Whether a pair that fails is mended by its surface: `card` then, toward which it moves. */
function surfaceGivesWay(pair: (typeof PAIRS)[number]): boolean {
  return INKS.has(pair.mark) && !FIXED.test(pair.surface);
}

/**
 * `first` with a token of each failing pair moved, a step at a time, until every pair holds. A
 * wash under the page's own text thins toward the card. Anything else goes the way text goes
 * from its ground, darker in light and lighter in dark, with its hue kept: the mark of the pair,
 * or under the ground's colour (`ink-inverse`) the fill it stands on.
 */
function held(first: Tokens, card: string, mode: Mode) {
  const tokens = { ...first };
  const step = mode === "light" ? -STEP : STEP;
  for (let round = 0; round < 400; round++) {
    const failing = PAIRS.filter(
      ({ mark, surface, least }) =>
        contrast(tokens[mark], tokens[surface]) < least + MARGIN,
    );
    if (failing.length === 0) return tokens;
    const turn = new Set<ColourToken>();
    for (const pair of failing) {
      const thins = surfaceGivesWay(pair);
      const token =
        thins || pair.mark === "ink-inverse" ? pair.surface : pair.mark;
      if (turn.has(token)) continue;
      turn.add(token);
      tokens[token] = thins
        ? mix(tokens[token], card, 0.08)
        : shade(tokens[token], step);
    }
  }
  throw new Error("the pairs of this palette do not come to rest");
}

/** Every colour token of one mode of a palette. */
export function derive(roles: Roles, mode: Mode): Derived {
  const parts = whole(roles, mode);
  const first = {
    ...surfaces(parts, mode),
    ...inksAndLines(parts, mode),
    ...accents(parts),
    ...diffs(parts),
    ...states(parts),
    ...kinds(parts),
  } satisfies Tokens;
  const tokens = held(first, parts.card, mode);
  // As in the default theme, where the two are one value: pages draw quiet words in either.
  tokens["ink-300"] = tokens["ink-quiet"];
  const moved = COLOUR_TOKENS.map((token) => ({
    token,
    from: first[token],
    to: tokens[token],
  })).filter(({ from, to }) => from !== to);
  return { tokens, moved };
}
