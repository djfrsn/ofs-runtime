/**
 * What the model check holds the work pool to (docs/work-pool.md, "Checked"): the properties of
 * every state and of every step, and the explorer that visits every state the events of
 * `work-model.ts` can reach, breadth first, each once.
 */
import { lookAt, type PoolRow } from "../../src/runtime/work-core.js";
import { grantFor, inUse, unitsOf } from "../../src/runtime/work-rule.js";
import { keyOf } from "./work-model-key.js";
import {
  classOf,
  enabled,
  freeOf,
  goesFirst,
  grantsIn,
  liveRows,
  mayPass,
  ownClass,
} from "./work-model-pass.js";
import {
  hasTimes,
  hasUrgent,
  heldIn,
  idOf,
  poolRows,
  released,
  ruleOf,
  startOf,
  stepsOf,
  type Bounds,
  type State,
  type Step,
} from "./work-model.js";

/** A property that did not hold, with the events that led there. */
export interface Failure {
  property: string;
  detail: string;
  trace: string[];
}

interface Edge {
  kind: Step["kind"];
  r: number | undefined;
  to: Node;
}

export interface Node {
  state: State;
  edges: Edge[];
  /** How the explorer first got here. */
  from?: { node: Node; label: string };
}

export interface Explored {
  states: number;
  steps: number;
  failures: Failure[];
  nodes: readonly Node[];
}

type Found = [property: string, detail: string];

const weightOf = (bounds: Bounds, r: number) =>
  bounds.requesters[r]?.weight ?? 1;

/** Units the requesters were told they hold. */
const toldSum = (state: State): number =>
  state.requesters.reduce(
    (sum, q) => sum + (q.status === "holding" ? (q.told ?? 0) : 0),
    0,
  );

/** No unit is counted twice or lost: a row holds what its requester was told, and only then. */
function conservation(state: State, bounds: Bounds): Found[] {
  const out: Found[] = [];
  for (const row of state.rows) {
    const q = state.requesters[row.r];
    const holds = q?.status === "holding" || q?.status === "dead";
    if (row.granted !== undefined && !holds)
      out.push(["conservation", `${idOf(row.r)} has units and does not hold`]);
    if (q?.status === "holding" && row.granted !== q.told)
      out.push([
        "conservation",
        `${idOf(row.r)} was told ${q.told}, its row says ${row.granted}`,
      ]);
  }
  // A command that asked for the whole pool runs beside nothing, whatever the size became.
  const whole = state.rows.find(
    (row) => row.granted !== undefined && weightOf(bounds, row.r) === "all",
  );
  if (whole !== undefined && heldIn(state) !== whole.granted)
    out.push([
      "runs alone",
      `${idOf(whole.r)} asked for all and runs beside ${heldIn(state) - (whole.granted ?? 0)} units`,
    ]);
  // While no holder went silent and the size did not change, what runs fits the pool.
  if (
    state.silences === 0 &&
    state.resizes === 0 &&
    toldSum(state) > state.size
  )
    out.push(["safety", `${toldSum(state)} units held of ${state.size}`]);
  return out;
}

/** With waiters and room for one of them, a grant is enabled; and no two grants overdraw. */
function progress(state: State, bounds: Bounds): Found[] {
  const out: Found[] = [];
  const live = liveRows(state, bounds);
  const waiting = live.filter((row) => row.granted === undefined);
  const can = enabled(state, bounds);
  const free = freeOf(state, live);
  if (waiting.length > 0 && inUse(live) === 0 && can.size === 0)
    out.push(["no deadlock", "waiters, nothing held, and no grant enabled"]);
  // When some waiter fits and may pass every one that goes first by its class or its age, someone may
  // go.
  const fits = (row: PoolRow) => unitsOf(row.weight, state.size) <= free;
  const free1 = waiting.find(
    (row) =>
      fits(row) &&
      waiting.every(
        (heavy) =>
          !goesFirst(heavy, row, bounds) || mayPass(state, bounds, row, heavy),
      ),
  );
  if (free1 !== undefined && can.size === 0)
    out.push([
      "no deadlock",
      `${free1.id} fits, may go before all that go first, and no grant`,
    ]);
  const top = Math.min(...waiting.map((row) => classOf(row, bounds)));
  const first = waiting
    .filter((row) => row.enqueuedAt < 0 && classOf(row, bounds) === top)
    .toSorted((a, b) => a.seq - b.seq)[0];
  if (first !== undefined && fits(first) && !can.has(first.pid))
    out.push(["no deadlock", `${first.id} is first, fits, and may not go`]);
  const wanted = [...can.values()].reduce((a, b) => a + b, 0);
  if (state.silences === 0 && wanted > Math.max(0, free))
    out.push(["safety", `grants of ${wanted} enabled with ${free} free`]);
  return out;
}

/** Weight 0 is always granted, takes nothing, and is never a row another command could be behind. */
function weightZero(state: State, bounds: Bounds): Found[] {
  const out: Found[] = [];
  state.requesters.forEach((q, r) => {
    if (weightOf(bounds, r) !== 0) return;
    if (state.rows.some((row) => row.r === r))
      out.push(["weight 0", `${idOf(r)} has a row in the pool`]);
    if (q.status === "waiting") out.push(["weight 0", `${idOf(r)} waits`]);
    if (q.status === "holding" && q.told !== 0)
      out.push(["weight 0", `${idOf(r)} was told ${q.told} units`]);
  });
  return out;
}

/** A second look of a holder gives the same units, and a second release changes nothing. */
function idempotence(state: State, bounds: Bounds): Found[] {
  const out: Found[] = [];
  state.requesters.forEach((q, r) => {
    if (q.status !== "holding") return;
    const once = released(state, r);
    if (keyOf(released(once, r)) !== keyOf(once))
      out.push([
        "idempotence",
        `a second release of ${idOf(r)} changed the pool`,
      ]);
    if (!state.rows.some((x) => x.r === r)) return;
    const again = lookAt(
      poolRows(state, bounds),
      idOf(r),
      ruleOf(state, bounds),
    );
    if (again.units !== q.told)
      out.push([
        "idempotence",
        `${idOf(r)} looks again and gets ${again.units}`,
      ]);
  });
  return out;
}

/**
 * Ordinary again: while no command of an urgent task waits, the grants are the ones the rule gives
 * when no task is urgent. So all that is shown of ordinary tasks holds for them from then on.
 */
function ordinaryAgain(state: State, bounds: Bounds): Found[] {
  if (!hasUrgent(bounds)) return [];
  const asks = state.requesters.some(
    (q, r) => q.status === "waiting" && ownClass(bounds, r) === 1,
  );
  // The row of one that died is reaped by the look itself, so it keeps nobody waiting.
  if (asks) return [];
  const requesters = bounds.requesters.map((q) => ({ ...q, urgent: false }));
  const plain = grantsIn(state, { ...bounds, requesters });
  const now = enabled(state, bounds);
  const same =
    now.size === plain.size &&
    [...plain].every(([r, units]) => now.get(r) === units);
  return same
    ? []
    : [["ordinary again", "no urgent command waits, and the grants differ"]];
}

export function stateFailures(state: State, bounds: Bounds): Found[] {
  return [
    ...conservation(state, bounds),
    ...progress(state, bounds),
    ...weightZero(state, bounds),
    ...idempotence(state, bounds),
    ...ordinaryAgain(state, bounds),
  ];
}

/**
 * Urgent first. A grant to a command of an ordinary task that is not past the bound finds every
 * urgent waiter able to go before it, and leaves each able to go after it.
 */
function urgentFailures(from: State, step: Step, bounds: Bounds): Found[] {
  const r = step.r ?? -1;
  if (!hasUrgent(bounds) || (step.to.requesters[r]?.told ?? 0) === 0) return [];
  const live = liveRows(from, bounds);
  const mine = live.find((row) => row.pid === r);
  if ((mine ? classOf(mine, bounds) : ownClass(bounds, r)) < 2) return [];
  const before = enabled(from, bounds);
  const after = enabled(step.to, bounds);
  return live
    .filter((row) => row.granted === undefined && classOf(row, bounds) === 1)
    .filter((row) => !before.has(row.pid) || !after.has(row.pid))
    .map((row) => ["urgent first", `${idOf(r)} went before ${row.id}`]);
}

/**
 * Nothing passes a waiter that has aged: one that could not go before this grant was not passed,
 * and one that could go before it can still go after it. An urgent command may pass one that has
 * aged, until that one is past the bound on urgent tasks; any other only while it is expected to
 * have ended before that one could start, until that one is past the bound on this (`mayPass`).
 */
function passingFailures(from: State, step: Step, bounds: Bounds): Found[] {
  const out: Found[] = [];
  const r = step.r ?? -1;
  if ((step.to.requesters[r]?.told ?? 0) === 0) return out;
  const live = liveRows(from, bounds);
  const mine = poolRows(from, bounds).find((row) => row.pid === r);
  const own = mine ? classOf(mine, bounds) : ownClass(bounds, r);
  const aged = mine !== undefined && mine.enqueuedAt < 0;
  const before = enabled(from, bounds);
  const after = enabled(step.to, bounds);
  for (const row of live) {
    if (row.pid === r || row.granted !== undefined || row.enqueuedAt >= 0)
      continue;
    const other = classOf(row, bounds);
    if (own < other || (own === other && aged && mine.seq < row.seq)) continue;
    if (!before.has(row.pid)) {
      if (mine === undefined || !mayPass(from, bounds, mine, row))
        out.push([
          "no passing",
          `${idOf(r)} went before ${row.id}, which had aged`,
        ]);
    } else if (!after.has(row.pid))
      out.push([
        "no passing",
        `${idOf(r)} took the units ${row.id} could have had`,
      ]);
  }
  return out;
}

/**
 * Costs nothing. Take a grant to `r` before a waiter of an ordinary task that has aged and could not
 * go. Whichever of the other holders end while `r` runs on, a waiter that had aged and that the pass
 * limit alone would serve then if `r` were not there is served also with `r` there.
 */
function costFailures(from: State, step: Step, bounds: Bounds): Found[] {
  const r = step.r ?? -1;
  if (!hasTimes(bounds) || ownClass(bounds, r) < 2) return [];
  const before = enabled(from, bounds);
  const mine = liveRows(from, bounds).find((row) => row.pid === r);
  const passed = liveRows(from, bounds).filter(
    (row) =>
      row.granted === undefined &&
      row.enqueuedAt < 0 &&
      !before.has(row.pid) &&
      (mine === undefined || mine.enqueuedAt >= 0 || mine.seq > row.seq),
  );
  if (passed.length === 0) return [];
  const rule = ruleOf(step.to, bounds);
  const live = liveRows(step.to, bounds);
  let sets: (typeof live)[] = [live.filter((row) => row.granted === undefined)];
  for (const row of live)
    if (row.granted !== undefined && row.pid !== r)
      sets = sets.flatMap((set) => [set, [...set, row]]);
  const own = live.filter((row) => row.pid === r);
  return passed
    .filter((row) =>
      sets.some(
        (set) =>
          grantFor(row.id, set, { ...rule, backfillMs: 0 }) !== undefined &&
          grantFor(row.id, [...set, ...own], rule) === undefined,
      ),
    )
    .map((row) => ["costs nothing", `${idOf(r)} may keep ${row.id} waiting`]);
}

/**
 * Fair turns. Take a grant to a command that has not aged, and the waiters that have not aged
 * whose task was granted less recently than its own (or never). None of them that could go
 * before the grant is kept from it by the grant; and when one of them fits in the units that are
 * free and not an aged waiter's, and may go before every aged one that cannot go, one of them
 * could go. So of two tasks that keep asking, neither is granted twice in a row while the other
 * waits and fits, unless both fit together or only the one is expected to end in time. It holds
 * among urgent tasks and among ordinary ones, not across the two.
 */
function turnFailures(from: State, step: Step, bounds: Bounds): Found[] {
  const r = step.r ?? -1;
  if ((step.to.requesters[r]?.told ?? 0) === 0) return [];
  if (from.rows.some((row) => row.r === r && row.aged)) return [];
  const turn = (x: number): number =>
    from.turns.indexOf(bounds.requesters[x]?.party ?? "");
  const before = enabled(from, bounds);
  const after = enabled(step.to, bounds);
  const live = liveRows(from, bounds);
  const others = live.filter(
    (row) => row.pid !== r && row.granted === undefined,
  );
  const own = ownClass(bounds, r);
  const ahead = others.filter((row) => {
    const other = classOf(row, bounds);
    return other < own || (other === own && row.enqueuedAt < 0);
  });
  const room = ahead.reduce(
    (free, row) => free - (before.get(row.pid) ?? 0),
    freeOf(from, live),
  );
  const first = others.filter(
    (row) =>
      row.enqueuedAt >= 0 &&
      classOf(row, bounds) === own &&
      turn(row.pid) < turn(r),
  );
  const out: Found[] = [];
  for (const row of first)
    if (before.has(row.pid) && !after.has(row.pid))
      out.push(["fair turns", `${idOf(r)} took the turn of ${row.id}`]);
  const barred = ahead.filter((row) => !before.has(row.pid));
  const fits = first.find(
    (row) =>
      unitsOf(row.weight, from.size) <= room &&
      barred.every((heavy) => mayPass(from, bounds, row, heavy)),
  );
  if (fits !== undefined && !first.some((row) => before.has(row.pid)))
    out.push([
      "fair turns",
      `${idOf(r)} went while ${fits.id} waited, fitted, and had the earlier turn`,
    ]);
  return out;
}

/** What a grant must be: within the pool, the clamp of its weight, and not past an aged waiter. */
function grantFailures(from: State, step: Step, bounds: Bounds): Found[] {
  const out: Found[] = [];
  const r = step.r ?? -1;
  const units = step.to.requesters[r]?.told ?? 0;
  const weight = weightOf(bounds, r);
  const used = inUse(liveRows(step.to, bounds));
  if (units > 0 && used > step.to.size)
    out.push(["safety", `${used} units in use of ${step.to.size}`]);
  const expected = weight === 0 ? 0 : unitsOf(weight, from.size);
  if (units !== expected || units > from.size)
    out.push(["weight", `weight ${weight} of ${from.size} took ${units}`]);
  if (
    weight !== 0 &&
    unitsOf(weight, from.size) === from.size &&
    used !== units
  )
    out.push([
      "runs alone",
      `a whole-pool command runs beside ${used - units}`,
    ]);
  out.push(...passingFailures(from, step, bounds));
  out.push(...costFailures(from, step, bounds));
  out.push(...turnFailures(from, step, bounds));
  out.push(...urgentFailures(from, step, bounds));
  return out;
}

export function stepFailures(from: State, step: Step, bounds: Bounds): Found[] {
  const out: Found[] = [];
  if (step.kind === "grant") out.push(...grantFailures(from, step, bounds));
  if (step.kind === "grant" || step.kind === "look") {
    // Recovery: after any look, nothing of a process that is gone or silent is left.
    const stale = step.to.rows.filter(
      (row) => step.to.requesters[row.r]?.status === "dead" || row.silent,
    );
    if (stale.length > 0)
      out.push([
        "recovery",
        `a look left the row of ${idOf(stale[0]?.r ?? 0)}`,
      ]);
  } else if (heldIn(step.to) > heldIn(from))
    out.push(["conservation", `"${step.label}" added units`]);
  return out;
}

/** The events from the start to the state of `node`. */
export function traceTo(node: Node): string[] {
  const labels: string[] = [];
  for (let { from } = node; from !== undefined; { from } = from.node)
    labels.push(from.label);
  return labels.toReversed();
}

/**
 * Visits every reachable state once. The first failure of each property is kept, with the
 * events that led to it. A step to a state that was found before is held to the properties with
 * that state itself, so what is computed of a state (`enabled`) is computed once.
 */
export function explore(bounds: Bounds): Explored {
  const start = startOf(bounds);
  const first: Node = { state: start, edges: [] };
  const nodes = [first];
  const known = new Map([[keyOf(start), first]]);
  const failures = new Map<string, Failure>();
  const fail = (found: Found[], node: Node, last?: string): void => {
    for (const [property, detail] of found) {
      if (failures.has(property)) continue;
      const trace = traceTo(node);
      if (last !== undefined) trace.push(last);
      failures.set(property, { property, detail, trace });
    }
  };
  let steps = 0;
  // The nodes found on the way are visited too: the loop goes on to those it adds.
  for (const node of nodes) {
    fail(stateFailures(node.state, bounds), node);
    for (const step of stepsOf(node.state, bounds)) {
      steps += 1;
      const key = keyOf(step.to);
      let to = known.get(key);
      if (to === undefined) {
        const from = { node, label: step.label };
        to = { state: step.to, edges: [], from };
        known.set(key, to);
        nodes.push(to);
      }
      const same = { ...step, to: to.state };
      fail(stepFailures(node.state, same, bounds), node, step.label);
      node.edges.push({ kind: step.kind, r: step.r, to });
    }
  }
  return {
    states: nodes.length,
    steps,
    failures: [...failures.values()],
    nodes,
  };
}
