/**
 * One scope of a blueprint, from the top down: its path, beside each stage of it the detours that
 * leave there, and at the last the routes that run beside everything. What a scope holds is laid
 * out first, by the same rules, and then placed as one part.
 */
import { BoxSheet } from "./boxes.ts";
import {
  type Body,
  type Context,
  frameOf,
  groupCard,
  isOpen,
  scopeBox,
  stageCard,
} from "./cards.ts";
import { type Aside, boxEdges, type Group, groupsOf } from "./columns.ts";
import { folded } from "./fold.ts";
import { laneLook, underBoxes } from "./lane-looks.ts";
import { type DrawnNode, METRICS, round } from "./geometry.ts";
import type { LabelGroup } from "./label-groups.ts";
import { drawLinks, type Link, linksOf, withLoops } from "./lanes.ts";
import {
  type Extent,
  type Part,
  type PathEnd,
  pillPart,
  pointPart,
  rejoinsAt,
  rightOf,
  tagOf,
  toDetours,
} from "./part.ts";
import type { ScopeRead } from "./routes.ts";
import { idsOf, ownEnds, type Placed } from "./sheet.ts";

const { step, close, indent, beside, column: between } = METRICS;

/** A column beside the path: where the lines in it run, and how far its parts reach from there. */
interface Column {
  rail: number;
  before: number;
  after: number;
}

class ScopeLayout extends BoxSheet {
  private readonly parts = new Map<string, Part>();
  private readonly columns: Column[] = [];
  /** Where the line from a detour to one in another column runs. */
  private readonly channelOf = new Map<string, number>();
  private readonly groups: readonly Group[];
  private readonly links: readonly Link[];
  private readonly rail: number;
  private readonly ctx: Context;
  private readonly width: number;
  /** It stands inside another: its start and its end are points on the path's line. */
  private readonly nested: boolean;
  /** Every group of the scope, by its id: a closed one is a card on the path. */
  private readonly named: ReadonlyMap<string, LabelGroup>;
  /** In a narrow window: what a stage in a box leads to outside of it stands under the box. */
  private readonly put: ReadonlySet<string>;
  private readonly later: Aside[] = [];
  /** From what was placed last down to the next of the path. */
  private apart: number = step;

  constructor(ctx: Context, read: ScopeRead, width: number, nested: boolean) {
    super(folded(read, ctx.closed));
    this.named = new Map(read.groups.map((group) => [group.id, group]));
    this.ctx = ctx;
    this.width = width;
    this.nested = nested;
    this.rail = ctx.narrow ? METRICS.rail : width / 2;
    this.groups = groupsOf(this.read, nested);
    this.put = new Set(ctx.narrow ? underBoxes(this.read) : []);
    this.links = linksOf(this.read.routes, (route) =>
      laneLook(this.read, route, ctx.narrow, this.put),
    );
  }

  body(): Body {
    const { read, rail } = this;
    const path = read.path.flatMap((name) => {
      const part = this.make(name, this.width, false);
      return part === undefined ? [] : [part];
    });
    if (!this.ctx.narrow) this.makeColumns(path);
    const start = this.start();
    let above: Part | undefined = start;
    let enter: PathEnd | undefined;
    let name = "start";
    this.beside(-1);
    for (const [at, stage] of read.path.entries()) {
      const made = path[at];
      if (made === undefined) continue;
      const first = this.nodes.length === 0 && above === undefined;
      let top = first ? 0 : this.bottom + this.apart;
      const box = read.groups.find((group) => group.path[0] === stage);
      if (box !== undefined) {
        const parts = path.slice(at, at + box.path.length);
        top = this.openBox(box, top, parts, this.ctx.narrow);
      }
      const part = this.stand(stage, made, 0, top);
      const routes = this.routes("path", name, stage);
      if (this.nested && name === "start")
        enter = {
          y: part.enter.y,
          routes: [...idsOf(routes), ...part.enter.routes],
        };
      else if (above !== undefined)
        this.down("path", { name, part: above }, { name: stage, part });
      above = part;
      name = stage;
      this.beside(at);
    }
    const leave = this.end(name, above);
    if (!this.nested) this.otherStarts();
    const sides = this.sides();
    const links = drawLinks(this.links, this.stands, sides, this.ctx.narrow);
    return {
      nodes: this.nodes,
      lines: [...this.lines, ...links.lines],
      headings: this.headings,
      rail,
      enter: enter ?? leave,
      leave,
      ...sides,
      reach: { left: links.left, right: links.right },
      bottom: this.bottom,
    };
  }

  private make(name: string, width: number, small: boolean): Part | undefined {
    const group = this.named.get(name);
    if (group !== undefined)
      return groupCard(this.ctx, this.read.name, group, width);
    const stage = this.ctx.stages.get(name);
    if (stage === undefined) return undefined;
    if (!isOpen(this.ctx, stage))
      return stageCard(
        this.ctx,
        stage,
        small && !this.ctx.narrow ? METRICS.smallW : width,
        small,
      );
    const held = this.ctx.reads.get(name);
    if (held === undefined) return undefined;
    const box = (inner: number) =>
      scopeBox(
        this.ctx,
        stage,
        new ScopeLayout(this.ctx, held, inner, true).body(),
      );
    if (!small) return box(width);
    if (!this.ctx.narrow) return box(METRICS.besideW);
    // Set in under the path: what it holds is as wide as its box leaves it.
    const tried = box(width);
    const { left, right } = tried.reach;
    return box(Math.max(120, 2 * width - (right - left)));
  }

  private pill(kind: "start" | "end", y: number): Part {
    const { pillW, pillH } = METRICS;
    const node: DrawnNode = {
      id: `${kind}:${this.read.name}`,
      kind,
      scope: this.read.name,
      x: this.ctx.narrow ? 0 : this.rail - pillW / 2,
      y: 0,
      w: pillW,
      h: pillH,
      name: [kind === "start" ? "Start" : "End"],
      small: false,
      open: false,
      inset: 0,
      marksUnder: false,
    };
    return this.stand(kind, pillPart(node, this.rail), 0, y);
  }

  private point(name: "start" | "end", y: number): Part {
    return this.stand(name, pointPart({ x: this.rail, y }), 0, y);
  }

  private start(): Part | undefined {
    if (!this.nested) return this.pill("start", 0);
    return this.met("start") ? this.point("start", 6) : undefined;
  }

  /** The end of the scope, and of one inside another how the path leaves it. */
  private end(name: string, last: Part | undefined): PathEnd | undefined {
    const { read, nested, bottom } = this;
    if (!read.ends && !this.met("end")) {
      // The path's line leaves nothing: what its last stage holds comes to an end inside it.
      if (last !== undefined) this.lines.push(...ownEnds(last, true, false));
      return undefined;
    }
    if (!nested) {
      const end = this.pill("end", bottom + this.apart);
      if (last === undefined) return undefined;
      if (read.ends)
        this.down("path", { name, part: last }, { name: "end", part: end });
      else this.lines.push(...ownEnds(last, true, false));
      return undefined;
    }
    const routes = idsOf(this.routes("path", name, "end"));
    const point = this.met("end") || read.path.length === 0;
    const at = point ? this.point("end", bottom + 18) : undefined;
    if (last !== undefined && read.path.length > 0 && read.ends)
      return { y: last.leave.y, routes: [...last.leave.routes, ...routes] };
    if (last !== undefined) this.lines.push(...ownEnds(last, true, false));
    return at === undefined ? undefined : { y: at.enter.y, routes };
  }

  /** Under the end: the stages that start on their own. */
  private otherStarts(): void {
    const { starts } = this.read;
    if (starts.length === 0) return;
    const y = this.bottom + METRICS.apart;
    this.headings.push({ x: 0, y });
    this.bottom = y + METRICS.heading - METRICS.between;
    // In a narrow window they are as wide as the boxes over them.
    const boxes = this.ctx.narrow ? this.boxes.map(({ x, w }) => x + w) : [];
    const width = Math.max(this.width, ...boxes);
    for (const name of starts) {
      const part = this.make(name, width, false);
      if (part === undefined) continue;
      const made = this.stand(name, part, 0, this.bottom + METRICS.between);
      this.lines.push(...ownEnds(made, false, false));
    }
  }

  /** What stands beside stage number `under` of the path. */
  private beside(under: number): void {
    this.apart = step;
    const here = this.groups.filter((group) => group.under === under);
    const ends = this.endsBox(this.read.path[under]);
    const holds = here.some((group) => group.inOrder.some((a) => a.inside));
    if (ends && !holds) this.closeBox(this.ctx.narrow);
    for (const group of here) {
      if (ends && group.starts) this.finishBox();
      if (this.ctx.narrow) this.setIn(group, ends);
      else for (const row of group.rows) this.row(group, row);
    }
    if (ends) this.finishBox();
  }

  /** Ends the box, with what had to wait for that under it. */
  private finishBox(): void {
    this.closeBox(this.ctx.narrow);
    for (const aside of this.later.splice(0)) this.branch(aside, indent);
  }

  // In a wide window: columns at the right of the path.

  private makeColumns(path: readonly Part[]): void {
    for (const { inOrder } of this.groups)
      for (const { stage, column } of inOrder) {
        const part = this.make(stage, METRICS.smallW, true);
        if (part === undefined) continue;
        this.parts.set(stage, part);
        const held = (this.columns[column] ??= {
          rail: 0,
          before: 0,
          after: 0,
        });
        const right = withLoops(this.links, stage, part);
        held.before = Math.max(held.before, part.rail - part.reach.left);
        held.after = Math.max(held.after, right - part.rail);
      }
    const edges = boxEdges(this.read, this.groups);
    let x = Math.max(this.width, ...path.map((part) => part.reach.right));
    x += beside;
    for (const [at, column] of this.columns.entries()) {
      column.rail = x + column.before;
      x = column.rail + column.after + between;
      if (edges.has(at)) x += METRICS.pad;
    }
  }

  /** The lines that run under a row: to and from what has a neighbour, and on to other columns. */
  private channels(row: readonly Aside[]): Map<string, number> {
    const keys = row.flatMap((aside) => [
      ...(aside.children.some((child) => child.column !== aside.column)
        ? [`on:${aside.stage}`]
        : []),
      ...(aside.clear
        ? []
        : this.links
            .filter(
              ({ source, target }) =>
                source !== target &&
                (source === aside.stage || target === aside.stage),
            )
            .map((link) => link.target)),
    ]);
    return new Map([...new Set(keys)].map((key, at) => [key, at]));
  }

  /** Where a row begins: under its heading, when those in it start on their own. */
  private rowTop({ starts }: Group, [first]: readonly Aside[]): number {
    if (!starts || first === undefined)
      return this.bottom + (first?.level === 0 ? METRICS.rowTop : step);
    const { rail = 0, before = 0 } = this.columns[first.column] ?? {};
    const y = this.bottom + step;
    this.headings.push({ x: round(rail - before), y });
    return y + METRICS.heading;
  }

  private row(group: Group, row: readonly Aside[]): void {
    const top = this.rowTop(group, row);
    this.apart = METRICS.rowFoot;
    const channels = this.channels(row);
    const parts = row.flatMap((one) => this.parts.get(one.stage) ?? []);
    // The cards of a row begin at one height, under the labels some have over them.
    const tags = Math.max(...parts.map(tagOf));
    const heights = parts.map((part) => part.box.h - tagOf(part));
    const foot = top + tags + Math.max(...heights) + METRICS.firstChannel;
    const under = (key: string) =>
      foot + (channels.get(key) ?? 0) * METRICS.channel;
    for (const aside of row) {
      const part = this.parts.get(aside.stage);
      if (part === undefined) continue;
      const x = (this.columns[aside.column]?.rail ?? 0) - part.rail;
      const made = this.stand(aside.stage, part, x, top + tags - tagOf(part), {
        aside: true,
        under: aside.clear ? undefined : under,
      });
      this.reach(aside, made);
      const { stage, rejoins, children, parent } = aside;
      const left = rejoins !== undefined || children.length > 0;
      this.lines.push(...ownEnds(made, parent !== undefined, left));
      this.channelOf.set(stage, under(`on:${stage}`));
    }
    if (channels.size > 0)
      this.bottom = under("") + channels.size * METRICS.channel;
  }

  /** The line to a detour from what it leaves. */
  private reach({ stage, parent }: Aside, part: Part): void {
    const from = parent === undefined ? undefined : this.stands.get(parent);
    if (parent === undefined || from === undefined) return;
    if (from.aside) {
      const straight = from.part.rail === part.rail;
      const channel = straight ? undefined : this.channelOf.get(parent);
      this.down(
        "detour",
        { name: parent, part: from.part },
        { name: stage, part },
        channel,
      );
      return;
    }
    const y = toDetours(from.part);
    const x = from.part.box.w === 0 ? from.part.rail : rightOf(from.part);
    this.line(
      "detour",
      [parent, stage],
      [
        { x, y },
        { x: part.rail, y },
        { x: part.rail, y: part.enter.y },
      ],
      part.enter.routes,
    );
  }

  /** The lines on which detours join the path again, when everything has its place. */
  private rejoin(): void {
    for (const { stage, rejoins } of this.groups.flatMap((g) => g.inOrder)) {
      const from = this.stands.get(stage)?.part;
      const to = this.stands.get(rejoins ?? "")?.part;
      if (rejoins === undefined || from === undefined || to === undefined)
        continue;
      const y = rejoinsAt(to);
      this.line(
        "detour",
        [stage, rejoins],
        [
          { x: from.rail, y: from.leave.y },
          { x: from.rail, y },
          { x: rightOf(to), y },
        ],
        from.leave.routes,
      );
    }
  }

  // In a narrow window: set in under the stage they leave.

  private setIn(group: Group, endsBox: boolean): void {
    const trees = group.rows[0] ?? [];
    if (group.starts) {
      const y = this.bottom + step;
      this.headings.push({ x: indent, y });
      this.bottom = y + METRICS.heading - close;
    }
    for (const tree of trees) {
      if (!tree.inside && endsBox) this.closeBox(true);
      if (this.put.has(tree.stage)) this.later.push(tree);
      else this.branch(tree, indent);
    }
  }

  /** A detour with those it leads to: the first goes on straight under it, after the others. */
  private branch(aside: Aside, x: number, straight = false): void {
    const width = Math.max(120, this.width - x);
    const part = this.make(aside.stage, width, true);
    if (part === undefined) return;
    const { stage, parent } = aside;
    const children = aside.children.filter((one) => !this.put.has(one.stage));
    this.later.push(...aside.children.filter((one) => this.put.has(one.stage)));
    const from =
      parent === undefined || this.put.has(stage)
        ? undefined
        : this.stands.get(parent);
    const made = this.stand(
      stage,
      part,
      x - part.reach.left,
      this.bottom + (straight ? step : close),
      { aside: true },
    );
    const open = made.nodes[0]?.open === true;
    this.lines.push(...ownEnds(made, straight, children.length > 0 && !open));
    if (from !== undefined && parent !== undefined) {
      const above = { name: parent, part: from.part };
      const under = { name: stage, part: made };
      if (straight) this.down("detour", above, under);
      else this.sideways(above, under, from.aside);
    }
    const [first, ...others] = children;
    if (first === undefined) return;
    const goesOn = !open && !this.opens(first.stage);
    // A box with lanes at its left begins further in, and its line with it.
    const under = made.box.x + indent;
    for (const child of others) this.branch(child, under);
    this.branch(first, goesOn ? x : under, goesOn);
  }

  /**
   * The line to a detour that is set in: across to its card from the path's line, which runs down
   * past it. Where none does, it comes down from what it leaves first.
   */
  private sideways(from: Placed, to: Placed, aside: boolean): void {
    const { rail, leave, box, nodes } = from.part;
    // The path's line may run far inside a box: what it leads to begins at its left edge.
    const boxed = aside && nodes[0]?.open === true;
    const at = boxed
      ? { x: box.x + METRICS.rail, y: box.y + box.h }
      : { x: rail, y: leave.y };
    const y = to.part.inAt;
    const down = aside || !this.leadsOn(from.name) ? [at] : [];
    this.line(
      "detour",
      [from.name, to.name],
      [...down, { x: at.x, y }, { x: to.part.box.x, y }],
      boxed ? [] : leave.routes,
    );
  }

  private opens(name: string): boolean {
    const stage = this.ctx.stages.get(name);
    return stage !== undefined && isOpen(this.ctx, stage);
  }

  /** What the lanes run beside: everything that is placed, and the frame around it. */
  private sides(): Extent {
    if (!this.ctx.narrow) this.rejoin();
    const placed = [
      ...[...this.stands.values()].map((stand) => stand.part.reach),
      ...this.boxes.map(({ x, w }) => ({ left: x, right: x + w })),
    ];
    const held = {
      left: Math.min(0, ...placed.map((one) => one.left)),
      right: Math.max(this.width, ...placed.map((one) => one.right)),
    };
    const stage = this.ctx.stages.get(this.read.name);
    return this.nested && stage !== undefined
      ? frameOf(this.ctx, stage, held, this.rail)
      : held;
  }
}

/** What the scope `name` holds, with cards `width` wide on its path. */
export function layScope(ctx: Context, name: string, width: number): Body {
  const read = ctx.reads.get(name) ?? {
    name,
    routes: [],
    path: [],
    ends: false,
    detours: [],
    starts: [],
    groups: [],
  };
  return new ScopeLayout(ctx, read, width, false).body();
}
