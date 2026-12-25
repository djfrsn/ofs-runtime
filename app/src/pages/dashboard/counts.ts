/**
 * The counts of a factory's card, each with the address of the list it counts: the factory's Tasks
 * page with that state chosen. The server counts as that page lists (`listed`), so the two agree.
 */
import type { StateCount } from "../../kit/state-counts.tsx";
import { pageAddress } from "../../shell/address.ts";
import {
  type Filters,
  filtersSearch,
  NO_FILTERS,
  type TabId,
} from "../tasks/filters.ts";
import type { CardData } from "./reads.ts";

/** How many tasks of a factory are held, and how many have a gate that nobody answered yet. */
export interface Waiting {
  /** Undefined where the server does not say. */
  readonly held: number | undefined;
  readonly atOpenGate: number;
}

/** Tasks of one state: how many, and which where the server names them. */
interface Tasks {
  readonly count: number | undefined;
  readonly ids?: readonly string[];
}

const named = (ids: readonly string[]): Tasks => ({ count: ids.length, ids });

interface Counted {
  readonly waiting: Tasks;
  readonly answered: Tasks;
  readonly running: Tasks;
  readonly retrying: Tasks;
  readonly queued: Tasks;
  readonly blocked: Tasks;
  readonly held: Tasks;
  readonly failed: Tasks;
}

/** By the page's own rule where the server says it; an older one counts by status alone. */
function countedOf(
  { counts, listed, openGates }: CardData,
  { held, atOpenGate }: Waiting,
): Counted {
  if (listed !== undefined)
    return {
      waiting: named(listed.waiting),
      answered: named(listed.answered),
      running: named(listed.running),
      retrying: named(listed.retrying),
      queued: { count: listed.queued },
      blocked: { count: listed.blocked },
      held: { count: listed.held },
      failed: { count: listed.failed },
    };
  return {
    waiting: { count: openGates },
    answered: { count: counts.waiting_gate - atOpenGate },
    running: { count: counts.running },
    retrying: { count: counts.waiting_retry },
    queued: { count: counts.queued },
    blocked: { count: undefined },
    held: { count: held },
    failed: { count: counts.failed },
  };
}

/**
 * The seven the design has, zeros too. A task may be in a state it has no place for: at a gate that is
 * answered, until a runner takes it, or between two runs of a command that waits. Those are added
 * when there are any.
 */
export function stateCounts(card: CardData, waiting: Waiting): StateCount[] {
  const of = countedOf(card, waiting);
  const list = (tab: TabId, more: Partial<Filters> = {}) =>
    ({
      kind: "inside",
      path:
        pageAddress(card.id, "tasks") +
        filtersSearch({ ...NO_FILTERS, tab, ...more }),
    }) as const;
  /**
   * Of two states under one tab: that tab, narrowed to the tasks counted while it has others too.
   * No address lists none of them, so a zero beside others leads nowhere.
   */
  const shared = (tab: TabId, { count, ids = [] }: Tasks, other: Tasks) => {
    if ((other.count ?? 0) <= 0) return list(tab);
    return count === 0 ? undefined : list(tab, { ids });
  };
  const more: StateCount[] = [
    {
      state: "none",
      label: "At an answered gate",
      count: of.answered.count,
      to: shared("waiting_gate", of.answered, of.waiting),
    },
    {
      state: "run",
      label: "Retrying",
      count: of.retrying.count,
      to: shared("running", of.retrying, of.running),
    },
  ];
  return [
    {
      state: "warn",
      label: "Waiting on you",
      count: of.waiting.count,
      to: shared("waiting_gate", of.waiting, of.answered),
    },
    {
      state: "run",
      label: "Running",
      count: of.running.count,
      to: shared("running", of.running, of.retrying),
    },
    {
      state: "none",
      label: "Queued",
      count: of.queued.count,
      to: list("queued"),
    },
    {
      state: "blocked",
      label: "Blocked",
      count: of.blocked.count,
      to: list("blocked"),
    },
    { state: "held", label: "Held", count: of.held.count, to: list("held") },
    {
      state: "fail",
      label: "Failed",
      count: of.failed.count,
      to: list("failed"),
    },
    {
      state: "ok",
      label: "Completed · 7 days",
      count: card.completedWeek,
      // The page has no such range: by when each finished, those of the 7 days are its first rows.
      to: list("completed", { sort: "finished" }),
    },
    ...more.filter(({ count = 0 }) => count > 0),
  ];
}
