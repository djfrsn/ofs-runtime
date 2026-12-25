/**
 * A small model of the machine's work pool for the model check (`work-model.test.ts`): a few
 * requesters that ask, look, hold, release, cancel, die and go silent, in every order. The model
 * holds no rule of its own. Every decision is asked of the pool's real code (`work-core.ts`,
 * `work-rule.ts`): the model only keeps the rows between the calls, as SQLite does for the pool.
 *
 * Time is two facts of a row: whether its waiter has waited past the pass limit (`aged`) and
 * whether its heartbeat is old (`silent`). Beside a task that goes first there is a third: whether
 * it has waited so long that no such task goes before it any more (`late`). Beside commands whose
 * earlier runs are known there are two more: whether it is past the bound on being passed by those
 * (`shut`), and of a holder how many of its earlier runs it has outlasted (`ran`). A holder may
 * release at any of these moments, so what its runs say is wrong in both directions. Arrival order
 * is kept as a rank, so a state reached by requesters that ask again and again is one of finitely
 * many.
 */
import { entersPool, type Weight } from "../../src/exec/work.js";
import {
  lookAt,
  type PoolRow,
  type PoolRule,
} from "../../src/runtime/work-core.js";
import { turnTaken } from "../../src/runtime/work-rule.js";

/** What a run of the explorer is bounded by. */
export interface Bounds {
  /**
   * The weight each requester asks with, and whose command it is. With `noTask` it is a command
   * of no task: the pool remembers no grant of it, as each such command is an asker of its own.
   * With `urgent` it is a command of a task that goes first. `walls` is how long its earlier runs
   * took, each less than `SHUT`; without it they are not known.
   */
  requesters: readonly {
    weight: Weight;
    party: string;
    noTask?: boolean;
    urgent?: boolean;
    walls?: readonly number[] | undefined;
  }[];
  /** The sizes the pool may have; it starts at the first. */
  sizes: readonly number[];
  /** How many times one requester may ask; `Infinity` lets it ask for ever. */
  asks: number;
  /** How many requesters may die, go silent, and how often the size may change. */
  deaths: number;
  silences: number;
  resizes: number;
  /** The model with the pass limit taken out: no waiter ever counts as aged. Default false. */
  neverAges?: boolean;
  /** The model with the turns taken out: the rule is told of no earlier grant. Default false. */
  noTurns?: boolean;
  /** The model with the bound on urgent tasks taken out: no waiter is ever late. Default false. */
  neverLate?: boolean;
  /** The model with the bound on being passed by commands of known time taken out. Default false. */
  neverShut?: boolean;
}

/** On the model's clock: the pass limit, the bound on being passed after it, that on urgent tasks. */
const AGED = 1;
const SHUT = 100;
const LATE = 200;

/** Whether a task goes first in these bounds. Without one no row becomes late. */
export const hasUrgent = (bounds: Bounds): boolean =>
  bounds.requesters.some((q) => q.urgent === true);

/** Whether the earlier runs of some command are known. Without one no row becomes shut. */
export const hasTimes = (bounds: Bounds): boolean =>
  bounds.requesters.some((q) => q.walls !== undefined);

interface ModelRow {
  /** The requester it belongs to. */
  r: number;
  /** Arrival order among the rows that are there. */
  seq: number;
  granted?: number;
  aged: boolean;
  /** It has waited past the bound on what an urgent task may do; it has aged too. */
  late: boolean;
  /** It has waited past the bound on being passed by commands of known time; it has aged too. */
  shut: boolean;
  /** Of a holder: how many of the different times of its earlier runs it has outlasted. */
  ran: number;
  silent: boolean;
}

interface Requester {
  status: "idle" | "waiting" | "holding" | "dead";
  /** The units it was told it holds. */
  told?: number;
  asked: number;
}

export interface State {
  size: number;
  rows: readonly ModelRow[];
  requesters: readonly Requester[];
  /**
   * The tasks that were granted units, the one granted longest ago first, as the pool keeps
   * them; less what decides nothing (`withTurn`).
   */
  turns: readonly string[];
  deaths: number;
  silences: number;
  resizes: number;
}

export interface Step {
  /** What happened, in words: `r1 looks: granted 2`. */
  label: string;
  kind:
    | "ask"
    | "look"
    | "grant"
    | "age"
    | "release"
    | "cancel"
    | "die"
    | "silent"
    | "resize";
  /** The requester that acted, when one did. */
  r?: number;
  to: State;
}

export const idOf = (r: number): string => `r${r}`;

/** When a row's command asked, on a clock that stands at 0. */
function arrivedAt(row: ModelRow): number {
  if (row.late) return -LATE;
  if (row.shut) return -SHUT;
  return row.aged ? -AGED : 0;
}

/** Whether a row, as the pool's code reads it, is past the bound on urgent tasks. */
export const isLate = (row: PoolRow): boolean => row.enqueuedAt <= -LATE;

/** Whether it is past the bound on being passed by commands of known time. */
export const isShut = (row: PoolRow): boolean => row.enqueuedAt <= -SHUT;

const NO_STAGES: readonly number[] = [];
const stages = new WeakMap<readonly number[], readonly number[]>();

/** The different times the earlier runs of a requester took, the shortest first. */
function stagesOf(bounds: Bounds, r: number): readonly number[] {
  const walls = bounds.requesters[r]?.walls;
  if (walls === undefined) return NO_STAGES;
  const known = stages.get(walls);
  if (known !== undefined) return known;
  const made = [...new Set(walls)].toSorted((a, b) => a - b);
  stages.set(walls, made);
  return made;
}

/**
 * `of` with its last answer kept: the explorer asks the same of one state many times in a row, and
 * neither a state nor its bounds ever change.
 */
export function lastKept<T>(
  of: (state: State, bounds: Bounds) => T,
): (state: State, bounds: Bounds) => T {
  let last: { state: State; bounds: Bounds; is: T } | undefined;
  return (state, bounds) => {
    if (last?.state !== state || last.bounds !== bounds)
      last = { state, bounds, is: of(state, bounds) };
    return last.is;
  };
}

/** The state as the pool's code reads it: rows, and the rule of one look. */
export const poolRows = lastKept((state, bounds): readonly PoolRow[] =>
  state.rows.map((row) => {
    const out: PoolRow = {
      id: idOf(row.r),
      seq: row.seq,
      party: bounds.requesters[row.r]?.party ?? idOf(row.r),
      weight: bounds.requesters[row.r]?.weight ?? 1,
      enqueuedAt: arrivedAt(row),
      pid: row.r,
      heartbeatAt: row.silent ? -2 : 0,
    };
    const walls = bounds.requesters[row.r]?.walls;
    if (walls !== undefined) out.walls = walls;
    if (row.granted !== undefined) {
      out.granted = row.granted;
      out.grantedAt = 0 - (stagesOf(bounds, row.r)[row.ran - 1] ?? 0);
    }
    return out;
  }),
);

export const ruleOf = lastKept(
  (state, bounds): PoolRule => ({
    size: state.size,
    now: 0,
    passMs: bounds.neverAges === true ? Infinity : AGED,
    turns: bounds.noTurns === true ? [] : state.turns,
    urgent: new Set(
      bounds.requesters.filter((q) => q.urgent === true).map((q) => q.party),
    ),
    urgentPassMs: bounds.neverLate === true ? Infinity : LATE,
    backfillMs: bounds.neverShut === true ? Infinity : SHUT,
    staleMs: 1,
    alive: (pid) => state.requesters[pid]?.status !== "dead",
  }),
);

export function startOf(bounds: Bounds): State {
  return {
    size: bounds.sizes[0] ?? 1,
    rows: [],
    requesters: bounds.requesters.map(() => ({ status: "idle", asked: 0 })),
    turns: [],
    deaths: 0,
    silences: 0,
    resizes: 0,
  };
}

/** Arrival order as ranks from 0, so that two states that differ only in old numbers are one. */
function ranked(rows: readonly ModelRow[]): readonly ModelRow[] {
  if (rows.every((row, at) => row.seq === at)) return rows;
  return rows
    .toSorted((a, b) => a.seq - b.seq)
    .map((row, seq) => ({ ...row, seq }));
}

/**
 * The state after a grant to `r`: its task's turn is taken, as `WorkPool.look` writes it. Two
 * lists that give the same order are kept as one: a party that can never wait again is left out,
 * and so is the first when every other party is behind it, as it goes first either way.
 */
function withTurn(state: State, bounds: Bounds, r: number): State {
  const asker = bounds.requesters[r];
  const mayWait = new Set<string>();
  state.requesters.forEach((q, i) => {
    const other = bounds.requesters[i];
    if (other === undefined || !entersPool(other.weight)) return;
    if (q.status === "dead") return;
    if (q.status === "waiting" || q.asked < bounds.asks)
      mayWait.add(other.party);
  });
  const all =
    asker === undefined || asker.noTask === true
      ? state.turns
      : turnTaken(state.turns, asker.party);
  const turns = all.filter((party) => mayWait.has(party));
  return {
    ...state,
    turns: turns.length === mayWait.size ? turns.slice(1) : turns,
  };
}

/** The units the rows hold. */
export const heldIn = (state: State): number =>
  state.rows.reduce((sum, row) => sum + (row.granted ?? 0), 0);

function withRequester(
  state: State,
  r: number,
  next: Requester,
  rows: readonly ModelRow[] = state.rows,
): State {
  return {
    ...state,
    rows: ranked(rows),
    requesters: state.requesters.map((q, i) => (i === r ? next : q)),
  };
}

const without = (rows: readonly ModelRow[], r: number): ModelRow[] =>
  rows.filter((row) => row.r !== r);

const arrived = (rows: readonly ModelRow[], r: number): ModelRow[] => [
  ...rows,
  {
    r,
    seq: rows.length,
    aged: false,
    late: false,
    shut: false,
    ran: 0,
    silent: false,
  },
];

/** What a look finds: the rows it leaves, and the units it may take. */
interface Found {
  rows: readonly ModelRow[];
  units: number | undefined;
}

/** What the looks at a state found, by requester. */
const looksAt = lastKept((): (Found | undefined)[] => []);

/**
 * What the pool's code says to a look of `r`. The explorer asks it of a state for the grants that
 * are enabled there and again for the step of the look, so the answer is kept.
 */
export function lookOf(state: State, bounds: Bounds, r: number): Found {
  return (looksAt(state, bounds)[r] ??= askPool(state, bounds, r));
}

function askPool(state: State, bounds: Bounds, r: number): Found {
  const id = idOf(r);
  const rule = ruleOf(state, bounds);
  let found = lookAt(poolRows(state, bounds), id, rule);
  let rows = state.rows;
  if (found.gone.length > 0)
    rows = rows.filter((row) => !found.gone.includes(idOf(row.r)));
  if (found.missing) {
    rows = arrived(rows, r);
    found = lookAt(poolRows({ ...state, rows }, bounds), id, rule);
  }
  return { rows, units: found.units };
}

/**
 * One look of a waiter, as `WorkPool.look` does it: the stale rows go, a row that was taken for
 * stale is written again, the units are taken when the rule gives them, and the look is a
 * heartbeat.
 */
export function looked(state: State, bounds: Bounds, r: number): Step {
  const id = idOf(r);
  const { rows, units } = lookOf(state, bounds, r);
  const asked = state.requesters[r]?.asked ?? 0;
  if (units === undefined) {
    const beaten = rows.map((row) =>
      row.r === r ? { ...row, silent: false } : row,
    );
    const to = withRequester(state, r, { status: "waiting", asked }, beaten);
    return { label: `${id} looks: waits`, kind: "look", r, to };
  }
  const held = rows.map((row) =>
    row.r === r ? { ...row, granted: units, silent: false } : row,
  );
  return {
    label: `${id} looks: granted ${units}`,
    kind: "grant",
    r,
    to: withTurn(
      withRequester(state, r, { status: "holding", told: units, asked }, held),
      bounds,
      r,
    ),
  };
}

/** A release, as `done` and `leave` do it: the row goes when it is there. */
export function released(state: State, r: number): State {
  const asked = state.requesters[r]?.asked ?? 0;
  return withRequester(
    state,
    r,
    { status: "idle", asked },
    without(state.rows, r),
  );
}

/**
 * Time passes for a waiter: past the pass limit, then past the bound on commands of known time, then
 * past the one on urgent tasks, each bound where there are such commands. The bounds are passed in
 * the order of arrival, as they are on a clock.
 */
function ageStep(
  state: State,
  bounds: Bounds,
  row: ModelRow,
): Step | undefined {
  const id = idOf(row.r);
  const older = (label: string, change: Partial<ModelRow>): Step => ({
    label,
    kind: "age",
    r: row.r,
    to: {
      ...state,
      rows: state.rows.map((x) => (x.r === row.r ? { ...x, ...change } : x)),
    },
  });
  if (!row.aged)
    return older(`${id} has waited past the pass limit`, { aged: true });
  const first = (past: "shut" | "late"): boolean =>
    state.rows.every(
      (x) => x.granted !== undefined || x[past] || x.seq >= row.seq,
    );
  if (!row.shut && hasTimes(bounds))
    return first("shut")
      ? older(`${id} has waited past the bound on known times`, { shut: true })
      : undefined;
  if (row.late || !first("late") || !hasUrgent(bounds)) return undefined;
  return older(`${id} has waited past the bound on urgent tasks`, {
    late: true,
  });
}

/** Time passes for a holder: it outlasts the next longer one of its earlier runs. */
function runStep(
  state: State,
  bounds: Bounds,
  row: ModelRow,
): Step | undefined {
  const wall = stagesOf(bounds, row.r)[row.ran];
  if (row.granted === undefined || wall === undefined) return undefined;
  const rows = state.rows.map((x) =>
    x.r === row.r ? { ...x, ran: x.ran + 1 } : x,
  );
  return {
    label: `${idOf(row.r)} has run for ${wall}`,
    kind: "age",
    r: row.r,
    to: { ...state, rows },
  };
}

function ownSteps(state: State, bounds: Bounds, r: number): Step[] {
  const q = state.requesters[r];
  if (q === undefined || q.status === "dead") return [];
  const id = idOf(r);
  const steps: Step[] = [];
  const row = state.rows.find((x) => x.r === r);
  if (q.status === "idle" && q.asked < bounds.asks) {
    const asked = Number.isFinite(bounds.asks) ? q.asked + 1 : 0;
    // Weight 0 is not the pool's to grant: the command runs at once and no row is written.
    const to = entersPool(bounds.requesters[r]?.weight ?? 1)
      ? withRequester(
          state,
          r,
          { status: "waiting", asked },
          arrived(state.rows, r),
        )
      : withRequester(state, r, { status: "holding", told: 0, asked });
    steps.push({ label: `${id} asks`, kind: "ask", r, to });
  }
  if (q.status === "waiting") {
    steps.push(looked(state, bounds, r));
    const to = withRequester(
      state,
      r,
      { status: "idle", asked: q.asked },
      without(state.rows, r),
    );
    steps.push({ label: `${id} cancels`, kind: "cancel", r, to });
    const older = row === undefined ? undefined : ageStep(state, bounds, row);
    if (older !== undefined) steps.push(older);
  }
  if (q.status === "holding")
    steps.push({
      label: `${id} releases`,
      kind: "release",
      r,
      to: released(state, r),
    });
  const ran = row === undefined ? undefined : runStep(state, bounds, row);
  if (ran !== undefined) steps.push(ran);
  return steps;
}

function faultSteps(state: State, bounds: Bounds, r: number): Step[] {
  const q = state.requesters[r];
  if (q === undefined || (q.status !== "waiting" && q.status !== "holding"))
    return [];
  const id = idOf(r);
  const steps: Step[] = [];
  if (state.deaths < bounds.deaths) {
    const to = withRequester({ ...state, deaths: state.deaths + 1 }, r, {
      status: "dead",
      asked: q.asked,
    });
    steps.push({ label: `${id} dies`, kind: "die", r, to });
  }
  const row = state.rows.find((x) => x.r === r);
  if (state.silences < bounds.silences && row !== undefined && !row.silent) {
    const rows = state.rows.map((x) =>
      x.r === r ? { ...x, silent: true } : x,
    );
    steps.push({
      label: `${id} goes silent`,
      kind: "silent",
      r,
      to: { ...state, rows, silences: state.silences + 1 },
    });
  }
  return steps;
}

/** Every event that can happen in `state`, with the state it leads to. */
export function stepsOf(state: State, bounds: Bounds): Step[] {
  const steps: Step[] = [];
  for (let r = 0; r < bounds.requesters.length; r += 1)
    steps.push(...ownSteps(state, bounds, r), ...faultSteps(state, bounds, r));
  if (state.resizes < bounds.resizes)
    for (const size of bounds.sizes)
      if (size !== state.size)
        steps.push({
          label: `the pool's size becomes ${size}`,
          kind: "resize",
          to: { ...state, size, resizes: state.resizes + 1 },
        });
  return steps;
}
