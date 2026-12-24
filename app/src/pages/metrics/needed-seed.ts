/** Made-up numbers of how often a person was needed: in all, by kind and by day. */
import type {
  MeasureView,
  NumbersDayView,
  NumbersGroupView,
} from "../../../../src/ui/server/api-types.ts";

/** How many of each kind: `{ retried: 21, limit: 18 }`. */
type Kinds = Readonly<Record<string, number>>;

/** A number with as many made-up tasks behind it as `tasks` says. */
export const of = (
  value: number | null,
  tasks: number,
  from = 0,
): MeasureView => ({
  value,
  tasks: Array.from(
    { length: tasks },
    (_, at) => `t-${String(from + at + 1).padStart(3, "0")}`,
  ),
});

const sum = (kinds: Kinds) =>
  Object.values(kinds).reduce((all, count) => all + count, 0);

const named = (kinds: Kinds) =>
  Object.entries(kinds)
    .filter(([, count]) => count > 0)
    .map(([name, count]) => ({ name, ...of(count, count) }))
    .toSorted((a, b) => (b.value ?? 0) - (a.value ?? 0));

const act = (kinds: Kinds, tasks: number) => ({
  count: of(sum(kinds), sum(kinds)),
  mean: tasks === 0 ? null : sum(kinds) / tasks,
});

/** What the server says of some tasks: how many were done autonomously, and what a person did. */
export function needed(
  tasks: number,
  done: number,
  hands: Kinds,
  minds: Kinds,
  interrupts: number,
): Partial<NumbersGroupView> {
  return {
    clean: { share: of(tasks === 0 ? null : done / tasks, done), of: tasks },
    hands: act(hands, tasks),
    handKinds: named(hands),
    changesOfMind: act(minds, tasks),
    mindKinds: named(minds),
    workBetweenInterrupts: {
      mean: of(interrupts === 0 ? null : tasks / interrupts, interrupts),
      failed: of(0, 0),
      assisted: of(interrupts, interrupts),
    },
  };
}

const DAY = 86_400_000;

/** `total` spread over the days as evenly as whole numbers can be. */
const spread = (total: number, days: number, at: number) =>
  Math.floor((total * (at + 1)) / days) - Math.floor((total * at) / days);

/** `total` thrown on the days as people are needed: some days twice, and many not at all. */
function scattered(total: number, days: number): number[] {
  const each = Array.from({ length: days }, () => 0);
  for (let one = 1; one <= total; one += 1) {
    const at = Math.floor(days * ((one * 0.754_877_666 + one ** 2 * 0.31) % 1));
    each[at] = (each[at] ?? 0) + 1;
  }
  return each;
}

/** The days up to `last`; those `without` a task are counted back from it, today being 0. */
export function daysOf(
  last: Date,
  count: number,
  all: { tasks: number; share: number; hands: number },
  without: readonly number[] = [],
): NumbersDayView[] {
  const working = count - without.length;
  const hands = scattered(all.hands, working);
  let place = 0;
  return Array.from({ length: count }, (_, at): NumbersDayView => {
    const back = count - 1 - at;
    const none = without.includes(back);
    const tasks = none ? 0 : spread(all.tasks, working, place);
    const uneven = none ? 0 : (hands[place] ?? 0);
    if (!none) place += 1;
    const wave = 0.05 * Math.sin(at * 0.9) + 0.03 * Math.sin(at * 0.31);
    const share = Math.min(1, Math.max(0, all.share + wave));
    return {
      day: new Date(last.getTime() - back * DAY).toISOString().slice(0, 10),
      tasks,
      completed: tasks,
      failed: 0,
      cancelled: 0,
      withHand: uneven,
      hands: uneven,
      changesOfMind: 0,
      clean: tasks === 0 ? null : share,
      cleanWeek: share,
      workBetweenInterrupts: null,
    };
  });
}
