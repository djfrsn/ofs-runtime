/** The slots of a factory as its queue is drawn: which lane has how many, and what is in each. Pure. */
import { slotWords } from "../kit/slot-stepper.tsx";
import type { SlotCell, SlotsPart } from "../kit/slots-bar.tsx";
import type { QueueData } from "./queue-reads.ts";

/** What slots can be kept for, as it is named, and with one word in the bar. */
export const OTHER_WORK = [
  { id: "benchmarks", name: "Benchmarks", short: "Benchmarks" },
  { id: "automations", name: "Automations and loops", short: "Automations" },
  { id: "repairs", name: "Repairs of main", short: "Repairs" },
] as const;
export type OtherWork = (typeof OTHER_WORK)[number]["id"];

/** Slots that go from one lane to the one beside it, or back: how many the first has then. */
export interface Trade {
  readonly lane: string;
  readonly with: string;
  readonly slots: number;
}

/** What runs and has no lane on the page. */
interface InSlots {
  readonly name: string;
  readonly slots: number;
  /** How many of its tasks are in a slot. */
  readonly runs: number;
}

export interface SlotsData {
  readonly total: number;
  /** What tasks have of it. */
  readonly tasks: number;
  readonly own: boolean;
  readonly kept: Readonly<Record<OtherWork, number>>;
  readonly lanes: readonly InSlots[];
  readonly bar: {
    readonly lanes: readonly SlotsPart[];
    readonly kept: readonly SlotsPart[];
  };
}

/** What the queue without lanes is called where it has slots. */
const TASKS = "Tasks";

export const keptIn = (kept: SlotsData["kept"]): number =>
  OTHER_WORK.reduce((all, { id }) => all + kept[id], 0);

/** The lanes once their slots went where a line was moved to. */
function traded(
  lanes: readonly InSlots[],
  { lane, with: other, slots }: Trade,
): readonly InSlots[] {
  const both = lanes
    .filter(({ name }) => name === lane || name === other)
    .reduce((all, one) => all + one.slots, 0);
  const has = Math.min(slots, both);
  return lanes.map((one) =>
    one.name === lane
      ? { ...one, slots: has }
      : one.name === other
        ? { ...one, slots: both - has }
        : one,
  );
}

/** Who runs in slots of others, once for each of them. */
const borrowers = (all: readonly InSlots[]): string[] =>
  all.flatMap(({ name, slots, runs }) =>
    Array.from({ length: Math.max(0, runs - slots) }, () => name),
  );

/** The slots of one: in use by its own, then those that are lent, which are taken from `lent`. */
const cellsOf = (
  { slots, runs }: InSlots,
  lent: string[] | undefined,
): SlotCell[] =>
  Array.from({ length: slots }, (_, at) => {
    if (at < runs) return "used";
    const lentTo = lent?.shift();
    return lentTo === undefined ? "free" : { lentTo };
  });

const shareText = (slots: number, total: number) =>
  `${Number(((slots / total) * 100).toFixed(1))}%`;

const inSlots = (
  name: string,
  of: { slots?: number | undefined; running?: string[] | undefined } = {},
): InSlots => ({
  name,
  slots: of.slots ?? 0,
  runs: of.running?.length ?? 0,
});

/** Undefined for a server that does not say. */
export function slotsOf(
  queue: QueueData,
  trades: readonly Trade[] = [],
): SlotsData | undefined {
  const { slots, lanes, pool, unplanned } = queue;
  if (slots === undefined) return undefined;
  const { total, own, running, benchmarks, automations, repairs } = slots;
  const kept = { benchmarks, automations, repairs };
  const tasks = total - keptIn(kept);
  const drawn = trades.reduce(
    traded,
    lanes.length > 0
      ? lanes.map((lane) => inSlots(lane.name, lane))
      : [{ ...inSlots(TASKS, pool), slots: tasks }],
  );
  const others = OTHER_WORK.map((of) => ({
    ...of,
    slots: kept[of.id],
    runs: running[of.id],
  }));
  const lent = borrowers([
    ...drawn,
    ...(unplanned === undefined ? [] : [inSlots(unplanned.name, unplanned)]),
    ...others,
  ]);
  return {
    total,
    tasks,
    own,
    kept,
    lanes: drawn,
    bar: {
      lanes: drawn.map((lane) => ({
        id: lane.name,
        name: lane.name,
        share: shareText(lane.slots, total),
        cells: cellsOf(lane, lent),
      })),
      kept: others
        .filter((one) => one.slots > 0)
        .map((one) => ({
          id: one.id,
          name: one.name,
          short: one.short,
          // A slot that is kept for repairs is never lent (docs/queue.md).
          cells: cellsOf(one, one.id === "repairs" ? undefined : lent),
        })),
    },
  };
}

const numberOf = (name: string, slots: number) => `${name} ${slotWords(slots)}`;

/** Every number, as it is told once one of them has changed. */
export function slotsSaid({ total, lanes, kept }: SlotsData): string {
  return `${slotWords(total)}: ${[
    ...lanes.map(({ name, slots }) => numberOf(name, slots)),
    ...OTHER_WORK.filter(({ id }) => kept[id] > 0).map(({ id, name }) =>
      numberOf(name, kept[id]),
    ),
  ].join(", ")}`;
}
