/**
 * The one time axis of a task's stages, and what is drawn on it. Places are shares of the axis, from
 * 0 to 100. A wait so long that nothing beside it could be told apart is cut: it has a fixed share
 * of the axis, with a gap in it.
 */
import type { TimeKind } from "../../kit/elapsed.tsx";
import type { FallPiece, FallTrack } from "../../kit/waterfall.tsx";
import type { Stretch, TaskSpent } from "./elapsed.ts";
import { durationText } from "./words.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** A wait is cut when it is longer than this, and than this share of all the time not cut yet. */
const LONG = 30 * MINUTE;
const LONG_SHARE = 0.4;
/** The share of the axis a cut wait has, and that all of them have together at the most. */
const CUT = 16;
const CUTS = 40;

export interface Axis {
  /** Where a time of the task is, in milliseconds from its start. */
  readonly at: (ms: number) => number;
  readonly cuts: readonly { readonly from: number; readonly to: number }[];
  readonly ticks: readonly { readonly at: number; readonly text: string }[];
}

/** Every stretch of the task, in the order of their times. */
const stretchesOf = (task: TaskSpent): readonly Stretch[] =>
  task.visits
    .flatMap(({ attempts }) => attempts.flatMap(({ stretches }) => stretches))
    .toSorted((a, b) => a.from - b.from);

/** The waits that are cut, in the order of their times, and what is left of the time without them. */
function cutsOf(task: TaskSpent) {
  const cuts: Stretch[] = [];
  let rest = task.ms;
  const waits = stretchesOf(task)
    .filter(({ waits: isWait }) => isWait)
    .toSorted((a, b) => b.to - b.from - (a.to - a.from));
  for (const wait of waits) {
    const ms = wait.to - wait.from;
    if (ms <= LONG || ms <= rest * LONG_SHARE) break;
    cuts.push(wait);
    rest -= ms;
  }
  return { cuts: cuts.toSorted((a, b) => a.from - b.from), rest };
}

const STEPS = [
  MINUTE,
  2 * MINUTE,
  5 * MINUTE,
  10 * MINUTE,
  20 * MINUTE,
  30 * MINUTE,
  HOUR,
  2 * HOUR,
  4 * HOUR,
  12 * HOUR,
  24 * HOUR,
];
/** The most ticks the time that is not cut gets, how far each is from the one before, and the last. */
const TICKS = 6;
const APART = 9;
const LAST_TICK = 86;

function ticksOf(
  ms: number,
  rest: number,
  cuts: Axis["cuts"],
  at: Axis["at"],
): Axis["ticks"] {
  const step =
    STEPS.find((one) => rest / one <= TICKS) ??
    Math.ceil(rest / TICKS / (24 * HOUR)) * 24 * HOUR;
  const ticks: { at: number; text: string }[] = [];
  // Between the cuts, so that a wait of days is not gone through minute by minute.
  const edges = [0, ...cuts.flatMap(({ from, to }) => [from, to]), ms];
  for (let edge = 0; edge < edges.length; edge += 2) {
    const [from = 0, to = 0] = edges.slice(edge, edge + 2);
    for (let time = Math.ceil(from / step) * step; time <= to; time += step) {
      const place = at(time);
      const last = ticks.at(-1)?.at ?? -APART;
      if (place < LAST_TICK && place - last >= APART)
        ticks.push({
          at: place,
          text: time === 0 ? "0" : durationText(time),
        });
    }
  }
  return ticks;
}

export function axisOf(task: TaskSpent): Axis {
  const { cuts, rest } = cutsOf(task);
  const each =
    rest <= 0
      ? 100 / Math.max(1, cuts.length)
      : Math.min(CUT, CUTS / cuts.length);
  const scale = rest <= 0 ? 0 : (100 - each * cuts.length) / rest;
  const at = (ms: number) => {
    let place = ms * scale;
    for (const { from, to } of cuts) {
      const gone = Math.min(Math.max(ms - from, 0), to - from);
      place += gone * (each / (to - from) - scale);
    }
    return place;
  };
  return { at, cuts, ticks: ticksOf(task.ms, rest, cuts, at) };
}

/** In shares of the axis: what is narrower than the first is drawn with its neighbours, up to the second. */
const THIN = 0.45;
const DRAWN_TOGETHER = 1.2;
/** A stage narrower than this is one mark. */
const MARK = 0.7;

/** Adjoining stretches as one, for the grey of a stage. */
function extentsOf(stretches: readonly Stretch[]): Stretch[] {
  const extents: Stretch[] = [];
  for (const one of stretches) {
    const last = extents.at(-1);
    // Times are of a millisecond each, and so may be a gap that is none.
    if (last !== undefined && one.from - last.to <= 1)
      extents[extents.length - 1] = { ...last, to: one.to };
    else extents.push(one);
  }
  return extents;
}

/** The kind most of the time is of. */
function mostOf(stretches: readonly Stretch[]): TimeKind | undefined {
  const sums = new Map<TimeKind, number>();
  for (const { kind, from, to } of stretches)
    sums.set(kind, (sums.get(kind) ?? 0) + to - from);
  return [...sums].toSorted(([, a], [, b]) => b - a)[0]?.[0];
}

/** Stretches too thin to see, drawn as one per kind with their true shares. */
function gathered(thin: readonly Stretch[]): Stretch[] {
  const [first] = thin;
  if (first === undefined) return [];
  let { from } = first;
  return [...new Set(thin.map(({ kind }) => kind))].map((kind) => {
    const those = thin.filter((one) => one.kind === kind);
    const to = from + those.reduce((sum, one) => sum + one.to - one.from, 0);
    const piece = { ...(those[0] ?? first), from, to };
    from = to;
    return piece;
  });
}

function piecesOf(stretches: readonly Stretch[], axis: Axis): Stretch[] {
  const wide = ({ from, to }: Pick<Stretch, "from" | "to">) =>
    axis.at(to) - axis.at(from);
  const pieces: Stretch[] = [];
  let thin: Stretch[] = [];
  const flush = () => {
    pieces.push(...gathered(thin));
    thin = [];
  };
  for (const one of stretches) {
    const before = thin.at(-1);
    if (before !== undefined && one.from - before.to > 1) flush();
    if (wide(one) >= THIN || one.live) {
      flush();
      pieces.push(one);
      continue;
    }
    thin.push(one);
    const from = thin[0]?.from ?? one.from;
    if (wide({ from, to: one.to }) > DRAWN_TOGETHER) flush();
  }
  flush();
  return pieces;
}

/** What is drawn of a stage or an attempt: all of its kinds, or one of them over the rest in grey. */
export function trackOf(
  all: readonly Stretch[],
  axis: Axis,
  kind: TimeKind | undefined,
): FallTrack {
  const stretches = all
    .filter(({ from, to, live }) => live || to > from)
    // An attempt that a retry took up again goes on after those that followed it.
    .toSorted((a, b) => a.from - b.from);
  const [first] = stretches;
  const last = stretches.at(-1);
  if (first === undefined || last === undefined)
    return { pieces: [], cuts: [] };
  const drawn = (
    { from, to, live }: Pick<Stretch, "from" | "to" | "live">,
    as: FallPiece["kind"],
    mark = false,
  ): FallPiece => ({
    kind: as,
    from: axis.at(from),
    width: axis.at(to) - axis.at(from),
    ...(live && { live }),
    ...(mark && { mark }),
  });
  const whole = { from: first.from, to: last.to, live: last.live };
  const has = kind === undefined || stretches.some((one) => one.kind === kind);
  const cuts = axis.cuts
    .filter(({ from, to }) =>
      stretches.some((one) => one.from <= from && one.to >= to),
    )
    .map(({ from, to }) => (axis.at(from) + axis.at(to)) / 2);
  if (has && axis.at(whole.to) - axis.at(whole.from) < MARK)
    return {
      pieces: [drawn(whole, kind ?? mostOf(stretches) ?? "rest", true)],
      cuts,
    };
  const pieces = piecesOf(stretches, axis).map((one) => drawn(one, one.kind));
  if (kind === undefined) return { pieces, cuts };
  return {
    pieces: [
      ...extentsOf(stretches).map((one) =>
        drawn({ ...one, live: false }, "rest", true),
      ),
      ...pieces.filter((one) => one.kind === kind),
    ],
    cuts,
  };
}
