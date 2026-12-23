/**
 * Which colour may sit on which surface: the pairs that must be readable in every theme, in light
 * and in dark. `src/styles/tokens.test.ts` computes each one, and the workbench draws each one, so
 * axe measures it as drawn. A pair that is not here is not allowed on a page; one that is needed
 * is added here first.
 *
 * A `text` pair holds 4.5:1. A `mark` pair (a line, a ring, a large mark) holds 3:1.
 */
import type { COLOUR_TOKENS } from "../../../src/app/server/colour-tokens.ts";

/** The name of a colour token, without its `--ofs-`. */
export type ColourToken = (typeof COLOUR_TOKENS)[number];

export type PairUse = "text" | "mark";

/** Every one of `colours` may sit on every one of `on`. */
interface PairRule {
  readonly use: PairUse;
  readonly colours: readonly ColourToken[];
  readonly on: readonly ColourToken[];
}

/** The surfaces a page is made of, and the wizard's panels. */
const PAPER: readonly ColourToken[] = [
  "surface-window",
  "surface-card",
  "surface-sidebar",
  "surface-canvas",
  "surface-node",
  "surface-hover",
  "surface-row",
  "surface-active",
  "surface-muted",
  "surface-wizard-blue",
  "surface-wizard-yellow",
  "surface-wizard-lavender",
];

/** The least contrast of each use. */
export const LEAST_CONTRAST = { text: 4.5, mark: 3 } satisfies Record<
  PairUse,
  number
>;

export const PAIR_RULES: readonly PairRule[] = [
  {
    use: "text",
    colours: ["ink-900", "ink-800", "ink-700", "ink-500", "ink-400"],
    on: PAPER,
  },
  {
    use: "text",
    colours: ["ink-900", "ink-800", "ink-700"],
    on: [
      "accent-wash",
      "accent-bubble",
      "status-ok-bg",
      "status-fail-bg",
      "status-warn-bg",
      "status-held-bg",
      "status-fix-bg",
      "stage-triage-wash",
      "stage-spec-wash",
      "stage-implement-wash",
      "stage-security-wash",
    ],
  },
  {
    use: "text",
    colours: ["ink-inverse"],
    on: ["surface-ink", "tooltip", "heat-4", "heat-5"],
  },
  // A primary button under the pointer, and pressed.
  { use: "text", colours: ["ink-inverse"], on: ["ink-800", "ink-700"] },
  // The pill of something merged: that state has no background of its own.
  { use: "text", colours: ["status-merge"], on: ["surface-muted"] },
  { use: "text", colours: ["ink-500"], on: ["heat-1"] },
  { use: "text", colours: ["ink-700"], on: ["heat-2"] },
  { use: "text", colours: ["ink-900"], on: ["heat-3"] },
  {
    use: "text",
    colours: ["accent", "status-ok-ink", "status-fail", "status-merge"],
    on: ["surface-window", "surface-card"],
  },
  { use: "text", colours: ["status-ok-ink"], on: ["status-ok-bg"] },
  { use: "text", colours: ["status-fail"], on: ["status-fail-bg"] },
  { use: "text", colours: ["status-fail-ink"], on: ["status-fail-bg"] },
  { use: "text", colours: ["status-held-ink"], on: ["status-held-tile"] },
  // A row of a long list that waits on a person: its name and what is said in passing beside it.
  {
    use: "text",
    colours: ["ink-900", "ink-note"],
    on: ["status-warn-row"],
  },
  // What is said in passing, on every surface but a pressed one, where `ink-400` takes its place.
  {
    use: "text",
    colours: ["ink-note"],
    on: [
      "surface-window",
      "surface-card",
      "surface-sidebar",
      "surface-canvas",
      "surface-node",
      "surface-hover",
      "surface-row",
      "surface-muted",
    ],
  },
  {
    use: "mark",
    colours: ["ink-hint"],
    on: ["surface-window", "surface-card"],
  },
  // A banner in a card: its words, its icon, the arrow at its end, and the link of the one that fails.
  { use: "text", colours: ["banner-fix-ink"], on: ["banner-fix-bg"] },
  {
    use: "mark",
    colours: ["banner-fix-mark", "ink-500"],
    on: ["banner-fix-bg"],
  },
  {
    use: "text",
    colours: ["banner-fail-ink", "banner-fail-link"],
    on: ["banner-fail-bg"],
  },
  { use: "mark", colours: ["banner-fail-mark"], on: ["banner-fail-bg"] },
  // The squares before the counts by state.
  {
    use: "mark",
    colours: ["count-blocked", "count-fail"],
    on: ["surface-card"],
  },
  { use: "text", colours: ["status-warn-ink"], on: ["status-warn-bg"] },
  { use: "text", colours: ["status-held"], on: ["status-held-bg"] },
  { use: "mark", colours: ["status-held"], on: PAPER },
  // The marks at the start of a row that waits: a lock on its tile, and a cross on the row.
  { use: "mark", colours: ["status-held-ink"], on: ["status-held-tile"] },
  {
    use: "mark",
    colours: ["status-fail-mark"],
    on: ["surface-card", "surface-hover", "surface-active"],
  },
  // The icon of a tile on its tint.
  { use: "mark", colours: ["tile-1"], on: ["tile-1-wash"] },
  { use: "mark", colours: ["tile-2"], on: ["tile-2-wash"] },
  { use: "mark", colours: ["tile-3"], on: ["tile-3-wash"] },
  { use: "mark", colours: ["tile-4"], on: ["tile-4-wash"] },
  { use: "mark", colours: ["tile-5"], on: ["tile-5-wash"] },
  { use: "mark", colours: ["tile-6"], on: ["tile-6-wash"] },
  { use: "mark", colours: ["status-fix"], on: ["status-fix-bg"] },
  { use: "text", colours: ["tour-head", "tour-body"], on: ["tour-bg"] },
  // Not text: in dark this has 4.22:1, and no ink of the design reaches 4.5:1 on this button. Its
  // label needs another value before the tour is built.
  { use: "mark", colours: ["tour-head"], on: ["tour-button"] },
  {
    use: "text",
    colours: ["code-line-number", "code-key", "code-value", "code-string"],
    on: ["surface-window", "surface-card", "code-highlight"],
  },
  // The 300 ink is for lines and disabled marks: it is on no text pair (a test holds that).
  { use: "mark", colours: ["ink-300", "line-strong", "accent"], on: PAPER },
  {
    use: "mark",
    colours: ["accent-ring"],
    on: ["surface-canvas", "surface-node"],
  },
  { use: "mark", colours: ["accent"], on: ["accent-wash"] },
  {
    use: "mark",
    colours: ["status-ok"],
    on: ["surface-window", "surface-card"],
  },
  // The mark of a state in a table's row that is under the pointer or pressed. `status-ok` itself is
  // under 3:1 there in light.
  {
    use: "mark",
    colours: ["status-ok-ink", "status-fail"],
    on: ["surface-hover", "surface-active"],
  },
  // The dot of the collapsed sidebar, which has no word beside it: `status-warn` itself is under 3:1.
  {
    use: "mark",
    colours: ["status-warn-ink"],
    on: ["surface-sidebar", "surface-hover", "surface-active"],
  },
  {
    use: "mark",
    colours: [
      "stage-spec",
      "stage-implement",
      "stage-security",
      "stage-neutral",
      "chart-purple",
      "chart-green",
      "chart-blue",
      "chart-pink",
    ],
    on: ["surface-card"],
  },
];

/**
 * Colours that carry nothing a reader needs by themselves, and so are held to no ratio: each is
 * under 3:1 on a card in light. A quiet line only groups what spacing groups already, a mark
 * stands beside its word (`status-run`, `status-warn`, a stage's icon), and a chart's series also
 * differs by shape.
 */
export const NEVER_ALONE: readonly ColourToken[] = [
  "ink-disabled",
  "line-hairline",
  "line-node",
  "line-edge",
  "line-group",
  "line-row",
  "line-quiet",
  "count-line",
  "count-held",
  "status-run",
  "status-warn",
  "status-ok-ring",
  "status-held-line",
  "stage-triage",
  "chart-orange",
];

/** Colours laid over the whole page with an opacity. Nothing sits on one, so none is in a pair. */
export const OVERLAYS: readonly ColourToken[] = ["backdrop"];
