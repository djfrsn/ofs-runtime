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
  // The first letter of the person's name on its tile.
  { use: "text", colours: ["ink-inverse"], on: ["surface-avatar"] },
  // The fill of what is chosen where no word stands on it: the line under a tab, a meter's bar.
  { use: "mark", colours: ["surface-ink"], on: PAPER },
  // A primary button under the pointer, and pressed.
  {
    use: "text",
    colours: ["ink-inverse"],
    on: ["surface-ink-hover", "surface-ink-pressed"],
  },
  // The pill of something merged: that state has no background of its own.
  { use: "text", colours: ["status-merge"], on: ["surface-muted"] },
  // What opens a long message, and a link in one, on the fill of a message that was delivered.
  { use: "text", colours: ["status-run-ink"], on: ["accent-bubble"] },
  // The cross of one the task ended without delivering, closed to its line.
  { use: "mark", colours: ["status-fail-ink"], on: ["accent-bubble"] },
  { use: "text", colours: ["ink-500"], on: ["heat-1"] },
  { use: "text", colours: ["ink-700"], on: ["heat-2"] },
  { use: "text", colours: ["ink-900"], on: ["heat-3"] },
  {
    use: "text",
    colours: [
      "accent",
      "status-ok-ink",
      "status-fail",
      "status-merge",
      "status-run-ink",
    ],
    on: ["surface-window", "surface-card"],
  },
  // A setting whose value needs a look (Settings), and the mark of a file on a theme's card.
  {
    use: "text",
    colours: ["status-warn-ink"],
    on: ["surface-window", "surface-card"],
  },
  // A link on the quiet ground of Metrics' "Done autonomously".
  {
    use: "text",
    colours: ["banner-fail-link"],
    on: ["surface-node", "surface-card"],
  },
  { use: "mark", colours: ["ink-chevron"], on: ["surface-row"] },
  // The path of the Blueprint, on its canvas and through the box of a group.
  {
    use: "mark",
    colours: ["line-path"],
    on: ["surface-canvas", "surface-window"],
  },
  { use: "text", colours: ["status-run-ink"], on: ["status-run-bg"] },
  { use: "text", colours: ["status-ok-ink"], on: ["status-ok-bg"] },
  { use: "text", colours: ["status-fail"], on: ["status-fail-bg"] },
  { use: "text", colours: ["status-fail-ink"], on: ["status-fail-bg"] },
  { use: "text", colours: ["status-held-ink"], on: ["status-held-tile"] },
  // A row of a long list that waits on a person: its name and what is said in passing beside it.
  {
    use: "text",
    colours: ["ink-900", "ink-quiet"],
    on: ["status-warn-row"],
  },
  // What is said in passing (the quiet words of the sidebar too: a page that is not the one shown, a
  // label, a note), on every surface but a pressed one, where `ink-400` takes its place.
  {
    use: "text",
    colours: ["ink-quiet"],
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
    colours: ["ink-chevron"],
    on: ["surface-window", "surface-card"],
  },
  // A banner in a card: its words, its icon, the arrow at its end, and the link of the one that fails.
  { use: "text", colours: ["banner-fix-ink"], on: ["banner-fix-bg"] },
  { use: "text", colours: ["banner-fix-note"], on: ["banner-fix-bg"] },
  {
    use: "mark",
    colours: ["mark-blocked", "ink-500"],
    on: ["banner-fix-bg"],
  },
  {
    use: "text",
    colours: ["banner-fail-ink", "banner-fail-link"],
    on: ["banner-fail-bg"],
  },
  { use: "mark", colours: ["mark-error"], on: ["banner-fail-bg"] },
  // A notice over a record that failed, and the stage a gate follows on the fill of what waits.
  {
    use: "text",
    colours: ["notice-fail-title", "notice-fail-text"],
    on: ["status-fail-bg"],
  },
  { use: "text", colours: ["gate-after"], on: ["status-warn-bg"] },
  // The squares before the counts by state.
  {
    use: "mark",
    colours: ["mark-blocked"],
    on: ["surface-card"],
  },
  { use: "text", colours: ["status-warn-ink"], on: ["status-warn-bg"] },
  // The number at the icon of a factory in the collapsed sidebar.
  { use: "text", colours: ["status-warn-on"], on: ["status-warn"] },
  // The number of running tasks in the sidebar, on a row at rest, pointed at and pressed.
  {
    use: "text",
    colours: ["status-run-ink"],
    on: ["surface-sidebar", "surface-hover", "surface-active"],
  },
  { use: "text", colours: ["status-held"], on: ["status-held-bg"] },
  { use: "mark", colours: ["status-held"], on: PAPER },
  // A checkpoint and a policy's assessment: their words on their own fill and on a page.
  {
    use: "text",
    colours: ["status-checkpoint"],
    on: ["status-checkpoint-bg", "surface-window", "surface-card"],
  },
  { use: "text", colours: ["ink-inverse"], on: ["status-checkpoint"] },
  {
    use: "text",
    colours: ["status-policy", "status-policy-ink", "ink-900", "ink-quiet"],
    on: ["status-policy-bg"],
  },
  {
    use: "text",
    colours: ["status-policy", "status-policy-ink"],
    on: ["surface-window", "surface-card"],
  },
  // The marks at the start of a row that waits: a lock on its tile, and a cross on the row.
  { use: "mark", colours: ["status-held-ink"], on: ["status-held-tile"] },
  {
    use: "mark",
    colours: ["status-fail-mark"],
    on: ["surface-card", "surface-hover", "surface-active"],
  },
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
  // The words of code (`kit/syntax.css`) on the tints of a diff's lines put in and taken away.
  {
    use: "text",
    colours: [
      "code-line-number",
      "code-key",
      "code-value",
      "code-string",
      "status-merge",
    ],
    on: ["status-ok-bg", "status-fail-bg"],
  },
  // Before those lines: the numbers and the sign.
  {
    use: "text",
    colours: ["ink-800"],
    on: ["diff-added", "diff-removed"],
  },
  { use: "text", colours: ["diff-added-ink"], on: ["diff-added"] },
  { use: "text", colours: ["diff-removed-ink"], on: ["diff-removed"] },
  // The 300 ink is for lines and disabled marks: it is on no text pair (a test holds that).
  {
    use: "mark",
    colours: ["ink-300", "line-strong", "accent", "status-run"],
    on: PAPER,
  },
  {
    use: "mark",
    colours: ["accent-ring"],
    on: ["surface-canvas", "surface-node"],
  },
  { use: "mark", colours: ["accent"], on: ["accent-wash"] },
  // A step of a task's path, whose stage is open: how often it ran, and its dot in each state.
  { use: "text", colours: ["ink-500", "ink-400"], on: ["accent-wash"] },
  {
    use: "mark",
    colours: ["status-ok-ink", "status-run", "status-fail-mark"],
    on: ["accent-wash"],
  },
  // The dashes around a message that waits for its worker.
  {
    use: "mark",
    colours: ["accent-ring"],
    on: ["surface-window", "surface-card"],
  },
  { use: "mark", colours: ["status-run"], on: ["status-run-bg"] },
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
  // A pull request named in a row: the count of its checks, which is in the ink on the two darker
  // fills, and its mark.
  {
    use: "text",
    colours: ["status-ok-ink", "status-fail", "status-run-ink"],
    on: ["surface-row", "status-warn-row"],
  },
  { use: "text", colours: ["ink-400"], on: ["status-warn-row"] },
  {
    use: "mark",
    colours: ["status-merge"],
    on: ["surface-hover", "surface-row", "surface-active", "status-warn-row"],
  },
  {
    use: "mark",
    colours: ["status-run"],
    on: ["status-warn-row"],
  },
  // The sidebar's own marks: the chevron of a group, and what is wrong with a factory.
  {
    use: "mark",
    colours: ["ink-chevron", "mark-blocked", "mark-error"],
    on: ["surface-sidebar", "surface-hover", "surface-active"],
  },
  // The cross of a failed task among those that changed last, in the red of the task's own page.
  { use: "mark", colours: ["status-fail-mark"], on: ["surface-sidebar"] },
  // The figure of a factory's tile, or the icon of a tile before a thing's name, on the ground of its hue.
  // The kind of a case: its word in a badge, and its icon on a tile.
  { use: "text", colours: ["kind-factory"], on: ["kind-factory-wash"] },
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
      // A stage's icon in a tint its factory chose, on its box and in a list of the panel.
      "tile-teal",
      "tile-sand",
      "tile-plum",
      "tile-slate",
      "tile-blue",
      "tile-rose",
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
 * stands beside its word (`status-warn`, a stage's icon), and a chart's series also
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
  "line-wire",
  "line-detour",
  "line-gate",
  "line-queued",
  "banner-fix-line",
  "status-warn",
  "status-wait",
  "status-ok-ring",
  "status-held-line",
  "status-checkpoint-line",
  "status-policy-line",
  "notice-fail-line",
  "stage-triage",
  "chart-orange",
];

/** Colours laid over the whole page with an opacity. Nothing sits on one, so none is in a pair. */
export const OVERLAYS: readonly ColourToken[] = ["backdrop"];
