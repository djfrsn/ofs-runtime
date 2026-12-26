/** The card of a stage, and the box of one that holds others, before they are placed. */
import { stageName } from "../../../kit/stage-words.ts";
import type { DrawnLine, DrawnNode, Point } from "./geometry.ts";
import { METRICS } from "./geometry.ts";
import { type LabelGroup, membersOf } from "./label-groups.ts";
import {
  boxPart,
  cardPart,
  type Extent,
  moved,
  type Part,
  type PathEnd,
} from "./part.ts";
import { countsOf, nextOf, type PlanStage, type ScopeRead } from "./routes.ts";
import {
  blockWords,
  cardWords,
  CLOSE_ICON,
  HEAD_ICON,
  headEnd,
  headWord,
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

/**
 * What a scope holds, laid out from its own zero: across from its first card to its last, or of one
 * inside another from one side of its frame to the other.
 */
export interface Body extends Extent {
  /** With the lanes beside them. */
  readonly reach: Extent;
  readonly nodes: readonly DrawnNode[];
  readonly lines: readonly DrawnLine[];
  readonly headings: readonly Point[];
  readonly rail: number;
  readonly enter?: PathEnd | undefined;
  readonly leave?: PathEnd | undefined;
  readonly bottom: number;
}

const decides = (stage: PlanStage) =>
  stage.gates.some((gate) => gate.picksRoute === true);

/** Whether a person decides at one of these stages, or at one they hold. */
const decidesIn = ({ stages }: Context, names: readonly string[]): boolean => {
  const held = new Set(names);
  // The set grows while it is read.
  for (const name of held)
    for (const stage of stages.values())
      if (stage.scope === name) held.add(stage.name);
  return [...held].some((name) => {
    const stage = stages.get(name);
    return stage !== undefined && decides(stage);
  });
};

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

/** Where a stage that starts on its own goes next. */
function nextNames(ctx: Context, stage: PlanStage): string[] {
  const read = ctx.reads.get(stage.scope);
  return read?.starts.includes(stage.name) === true
    ? nextOf(read, stage.name).map((name) => placeName(ctx, name))
    : [];
}

/** The card of a group that is closed: it stands on the path for all that the group holds. */
export function groupCard(
  ctx: Context,
  scope: string,
  group: LabelGroup,
  width: number,
): Part {
  const members = membersOf(group);
  const { more, ...words } = blockWords({
    width,
    name: group.label,
    counts: [],
    stages: members.length,
    decides: decidesIn(ctx, members),
    marks: 2,
    next: [],
  });
  const h = METRICS.closedH + more;
  const node: DrawnNode = {
    id: group.id,
    kind: "group",
    scope,
    x: 0,
    y: 0,
    w: width,
    h,
    ...words,
    members,
    small: false,
    open: false,
    inset: 0,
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
  if (stage.kind === "scope") return closedScope(ctx, stage, width, small);
  const strip = decides(stage);
  const words = cardWords({
    width,
    small,
    name: labelOf(stage),
    counts: countsIn(ctx, stage),
    strip,
    next: nextNames(ctx, stage),
  });
  const name = (small ? METRICS.smallH : METRICS.cardH) + words.more;
  const node: DrawnNode = {
    ...base(stage),
    kind: "stage",
    w: width,
    h: name + (strip ? METRICS.strip : 0),
    name: words.name,
    small,
    open: false,
    inset: 0,
    next: words.next,
    marksUnder: words.marksUnder,
  };
  return standing(ctx, stage, cardPart(node, name / 2));
}

/** The card of a stage or a closed scope, with its label, as the path's line meets it. */
const standing = (ctx: Context, stage: PlanStage, part: Part): Part =>
  tagged(ctx, stage, ctx.narrow ? { ...part, rail: METRICS.rail } : part);

function closedScope(
  ctx: Context,
  stage: PlanStage,
  width: number,
  small: boolean,
): Part {
  const held = [...ctx.stages.values()].filter(
    (one) => one.scope === stage.name,
  );
  const { more, ...words } = blockWords({
    width,
    name: labelOf(stage),
    counts: countsIn(ctx, stage),
    stages: held.length,
    decides: decidesIn(
      ctx,
      held.map((one) => one.name),
    ),
    marks: small ? 1 : 2,
    next: nextNames(ctx, stage),
  });
  const strip = decides(stage) ? METRICS.strip : 0;
  const h = METRICS.closedH + more;
  const node: DrawnNode = {
    ...base(stage),
    kind: "scope",
    w: width,
    h: h + strip,
    ...words,
    small,
    open: false,
    inset: 0,
  };
  return standing(ctx, stage, cardPart(node, h / 2));
}

/** The sides of the frame of an open scope around what it holds, with room for its head. */
export function frameOf(
  ctx: Context,
  stage: PlanStage,
  held: Extent,
  rail: number,
): Extent {
  const left = held.left - METRICS.pad;
  const right = held.right + METRICS.pad;
  if (ctx.narrow) return { left, right: Math.max(right, 0) };
  // The name ends before the path's line, and the marks begin after it.
  const named = METRICS.pad + HEAD_ICON + headWord(labelOf(stage)) + CLOSE_ICON;
  return {
    left: Math.min(left, rail - Math.min(146, named)),
    right: Math.max(right, rail + headEnd(countsIn(ctx, stage))),
  };
}

/** The box of an open scope around `body`, its head above and its strip under it. */
export function scopeBox(ctx: Context, stage: PlanStage, body: Body): Part {
  const { pad, head, foot, strip, line } = METRICS;
  const end = headEnd(countsIn(ctx, stage));
  const { left: x, right } = body;
  // In a wide window the name ends before the path's line, in a narrow one it begins after it.
  const inset = ctx.narrow ? body.rail - x + 10 : pad;
  const until = ctx.narrow ? right - end : body.rail;
  const room = until - x - inset - HEAD_ICON - CLOSE_ICON;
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
      reach: body.reach,
      rail: body.rail,
      enter: under(body.enter),
      leave: under(body.leave),
    }),
  );
}
