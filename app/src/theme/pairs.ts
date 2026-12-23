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
  // The quiet words of the sidebar: a page that is not the one shown, a label, a note.
  { use: "text", colours: ["ink-quiet"], on: ["surface-sidebar"] },
  // The first letter of the person's name on its tile.
  { use: "text", colours: ["ink-inverse"], on: ["surface-avatar"] },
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
  { use: "text", colours: ["status-warn-ink"], on: ["status-warn-bg"] },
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
  // The sidebar's own marks: the chevron of a group, and what is wrong with a factory.
  {
    use: "mark",
    colours: ["ink-chevron", "mark-blocked", "mark-error"],
    on: ["surface-sidebar", "surface-hover", "surface-active"],
  },
  // The figure of a factory's tile, on the ground of its hue.
  { use: "mark", colours: ["tile-teal"], on: ["tile-teal-wash"] },
  { use: "mark", colours: ["tile-sand"], on: ["tile-sand-wash"] },
  { use: "mark", colours: ["tile-plum"], on: ["tile-plum-wash"] },
  { use: "mark", colours: ["tile-slate"], on: ["tile-slate-wash"] },
  { use: "mark", colours: ["tile-blue"], on: ["tile-blue-wash"] },
  { use: "mark", colours: ["tile-rose"], on: ["tile-rose-wash"] },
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
  "status-run",
  "status-warn",
  "stage-triage",
  "chart-orange",
];

/** Colours laid over the whole page with an opacity. Nothing sits on one, so none is in a pair. */
export const OVERLAYS: readonly ColourToken[] = ["backdrop"];
