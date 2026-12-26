/** The card of a stage, and the box of one that holds others, before they are placed. */
import { stageName } from "../../../kit/stage-words.ts";
import type { DrawnLine, DrawnNode, Point } from "./geometry.ts";
import { METRICS } from "./geometry.ts";
import type { Extent } from "./lanes.ts";
import { type LabelGroup, membersOf } from "./label-groups.ts";
import { boxPart, cardPart, moved, type Part, type PathEnd } from "./part.ts";
import { countsOf, nextOf, type PlanStage, type ScopeRead } from "./routes.ts";
import {
  cardWords,
  groupWords,
  headEnd,
  headWords,
  tagWords,
} from "./words.ts";

export interface Context {
  readonly stages: ReadonlyMap<string, PlanStage>;
  readonly reads: ReadonlyMap<string, ScopeRead>;
  /** The scopes that are drawn as a card alone. */
  readonly closed: ReadonlySet<string>;
  /** The window holds one column: what stands beside the path is set in under it. */
  readonly narrow: boolean;
}

/** What a scope holds, laid out from its own zero. */
export interface Body extends Extent {
  readonly nodes: readonly DrawnNode[];
  readonly lines: readonly DrawnLine[];
  readonly headings: readonly Point[];
  readonly rail: number;
  readonly enter?: PathEnd | undefined;
  readonly leave?: PathEnd | undefined;
  readonly bottom: number;
}

const HEAD_ICON = 22;

const decides = (stage: PlanStage) =>
  stage.gates.some((gate) => gate.picksRoute === true);

const labelOf = (stage: PlanStage) =>
  stage.displayName ?? stageName(stage.name);

const placeName = ({ stages }: Context, name: string) => {
  const stage = stages.get(name);
  return stage === undefined ? "End" : labelOf(stage);
};

const countsIn = ({ reads }: Context, stage: PlanStage): number[] => {
  const { back, ahead } = countsOf(reads.get(stage.scope), stage.name);
  return [back, ahead];
};

const base = (stage: PlanStage) => ({
  id: `stage:${stage.name}`,
  scope: stage.scope,
  stage: stage.name,
  x: 0,
  y: 0,
});

/** Whether a stage is drawn as a box around what it holds. */
export const isOpen = ({ closed }: Context, stage: PlanStage) =>
  stage.kind === "scope" && !closed.has(stage.name);

/** The label of a stage that no group holds, over its card. */
function tagged(ctx: Context, stage: PlanStage, part: Part): Part {
  const [node, ...held] = part.nodes;
  const label = stage.group;
  const inBox = ctx.reads
    .get(stage.scope)
    ?.groups.some((group) => membersOf(group).includes(stage.name));
  if (node === undefined || label === undefined || inBox === true) return part;
  const rail = part.rail - node.x;
  // The line to the card comes from above: the label ends before it, or begins after it.
  const x = ctx.narrow ? rail + 8 : 2;
  const lines = tagWords(label, (ctx.narrow ? node.w : rail - 8) - x);
  const h = lines.length * METRICS.tagLine + METRICS.tagGap;
  return {
    ...part,
    nodes: [{ ...node, tag: { lines, x, h } }, ...held],
    box: { ...part.box, y: part.box.y - h, h: part.box.h + h },
  };
}

/** The card of a group that is closed: it stands on the path for all that the group holds. */
export function groupCard(
  ctx: Context,
  scope: string,
  group: LabelGroup,
  width: number,
): Part {
  const name = groupWords(group.label, width);
  const h = METRICS.closedH + (name.length - 1) * METRICS.line;
  const node: DrawnNode = {
    id: group.id,
    kind: "group",
    scope,
    x: 0,
    y: 0,
    w: width,
    h,
    name,
    members: membersOf(group),
    small: false,
    open: false,
    inset: 0,
    marksUnder: false,
  };
  const part = cardPart(node, h / 2);
  return ctx.narrow ? { ...part, rail: METRICS.rail } : part;
}

export function stageCard(
  ctx: Context,
  stage: PlanStage,
  width: number,
  small: boolean,
): Part {
  const read = ctx.reads.get(stage.scope);
  const strip = decides(stage);
  const alone = read?.starts.includes(stage.name) === true;
  const next = read !== undefined && alone ? nextOf(read, stage.name) : [];
  const words = cardWords({
    width,
    small,
    name: labelOf(stage),
    counts: countsIn(ctx, stage),
    strip,
    next: next.map((name) => placeName(ctx, name)),
    button: stage.kind === "scope",
  });
  const one = small ? METRICS.smallH : METRICS.cardH;
  const name = (stage.kind === "scope" ? METRICS.closedH : one) + words.more;
  const node: DrawnNode = {
    ...base(stage),
    kind: stage.kind === "scope" ? "scope" : "stage",
    w: width,
    h: name + (strip ? METRICS.strip : 0),
    name: words.name,
    small,
    open: false,
    inset: 0,
    next: words.next,
    marksUnder: words.marksUnder,
  };
  const part = cardPart(node, name / 2);
  return tagged(
    ctx,
    stage,
    ctx.narrow ? { ...part, rail: METRICS.rail } : part,
  );
}

/** The box of an open scope around `body`, its head above and its strip under it. */
export function scopeBox(ctx: Context, stage: PlanStage, body: Body): Part {
  const { pad, head, foot, strip, line } = METRICS;
  const end = headEnd(countsIn(ctx, stage));
  // In a wide window the name ends before the path's line, in a narrow one it begins after it.
  const x = ctx.narrow
    ? body.left - pad
    : Math.min(body.left - pad, body.rail - 146);
  const right = Math.max(
    body.right + pad,
    ctx.narrow ? 0 : body.rail + 8 + end,
  );
  const inset = ctx.narrow ? body.rail - x + 10 : pad;
  const room = ctx.narrow
    ? right - x - inset - HEAD_ICON - end
    : body.rail - x - inset - HEAD_ICON - 8;
  const name = headWords(labelOf(stage), room);
  const top = head + (name.length - 1) * line;
  const node: DrawnNode = {
    ...base(stage),
    kind: "scope",
    x,
    w: right - x,
    h: top + body.bottom + foot + (decides(stage) ? strip : 0),
    name,
    small: false,
    open: true,
    inset,
    marksUnder: false,
  };
  const under = (at: PathEnd | undefined) =>
    at === undefined ? undefined : { ...at, y: at.y + top };
  return tagged(
    ctx,
    stage,
    boxPart(node, {
      ...moved(body, 0, top),
      rail: body.rail,
      enter: under(body.enter),
      leave: under(body.leave),
    }),
  );
}
