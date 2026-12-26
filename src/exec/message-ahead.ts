/**
 * Whether a worker may still have a turn in a task, so that a message that waits for it can be read
 * (docs/execution.md, "A person's message to a running task"). It is read from where the task is
 * and every way its blueprint leads on from there, whichever way is taken in the end: a stage
 * behind an edge that is seldom taken is ahead. So "no turn is ahead" is certain, as long as nobody
 * opens the task again; "one is" is only possible.
 */
import { z } from "zod";
import type { Edge, Stage } from "../model/types.js";
import { factoryCopy } from "./factory-copy.js";
import { factoryState } from "./factory-digest.js";
import { BlueprintIndex } from "./graph.js";
import { taskThread, type ThreadEntry } from "./message-log.js";
import type { Phase, Position } from "./position.js";
import { TERMINAL_STATUSES, type Store } from "./store.js";

const END = "end";

/** A delivery that sends the task back to a stage (`x-ofs.deliver.rework`). */
const Reworks = z.looseObject({
  "x-ofs": z.looseObject({ deliver: z.looseObject({ rework: z.string() }) }),
});
const reworkOf = ({ ext }: Stage): string | undefined =>
  Reworks.safeParse(ext).data?.["x-ofs"].deliver.rework;

/** A stage whose work is a command (`x-ofs.run`), in which its worker's agent has no turn. */
const Runs = z.looseObject({
  "x-ofs": z.looseObject({ run: z.looseObject({}) }),
});
const isCommand = ({ ext }: Stage): boolean => Runs.safeParse(ext).success;

/** Whether the stage's own work is done: its gates are asked, and its agent has no turn in this visit. */
function isWorkDone(phase: Phase, stage: Stage): boolean {
  if (phase.kind === "gates") return true;
  return (
    phase.kind === "wait" &&
    phase.mode === "completion" &&
    // A gate of the runtime's own may enter the stage again.
    stage.gates.some(({ name }) => name === phase.gate)
  );
}

/** Collects the workers that have a turn on some way on. */
class WaysOn {
  readonly workers = new Set<string>();
  private readonly entered = new Set<string>();
  private readonly left = new Set<string>();
  private readonly graph: BlueprintIndex;

  constructor(graph: BlueprintIndex) {
    this.graph = graph;
  }

  from({ stack, phase }: Position): void {
    if (phase.kind === "done") return;
    // The worker of a scope may be asked at any edge or gate of it.
    for (const { worker } of stack) this.workers.add(worker);
    if (phase.kind === "edges") {
      const scope = stack.at(-1)?.scope ?? this.graph.root.name;
      if (phase.from === undefined)
        this.follow(this.graph.scope(scope).start, this.holderOf(scope));
      else this.leave(phase.from);
      return;
    }
    if (isWorkDone(phase, this.graph.stage(phase.stage)))
      this.leave(phase.stage);
    else this.enter(phase.stage);
    if (phase.kind === "enter")
      for (const stage of phase.path ?? []) this.enter(stage);
    if (phase.kind === "wait" && phase.limit !== undefined)
      this.enter(phase.limit.to);
  }

  /** The stage that holds the scope; the root has none. */
  private holderOf(scope: string): string | undefined {
    return this.graph.hasStage(scope) ? scope : undefined;
  }

  private follow(edges: readonly Edge[], holder: string | undefined): void {
    for (const { to } of edges)
      if (to !== END) this.enter(to);
      else if (holder !== undefined) this.leave(holder);
  }

  private enter(name: string): void {
    if (this.entered.has(name)) return;
    this.entered.add(name);
    const stage = this.graph.stage(name);
    if (stage.kind === "scope") {
      this.workers.add(stage.scope.worker);
      this.follow(stage.scope.start, name);
    } else if (!isCommand(stage)) this.workers.add(stage.worker);
    this.leave(name);
  }

  private leave(name: string): void {
    if (this.left.has(name)) return;
    this.left.add(name);
    const stage = this.graph.stage(name);
    this.follow(stage.to, this.graph.pathTo(name).at(-2));
    const rework = reworkOf(stage);
    if (rework !== undefined) this.enter(rework);
  }
}

/** The workers that may still have a turn in a task at `position`. */
export function workersAhead(
  graph: BlueprintIndex,
  position: Position,
): ReadonlySet<string> {
  const ways = new WaysOn(graph);
  ways.from(position);
  return ways.workers;
}

/**
 * Whether it is certain that the task, which has not ended, gives `worker` no turn any more. False
 * where that cannot be told: the runtime has no copy of the task's blueprint that it can read.
 */
export function hasNoTurnAhead(
  store: Store,
  taskId: string,
  worker: string,
): boolean {
  const { digest } = factoryState(store, taskId);
  const blueprint =
    digest === undefined ? undefined : factoryCopy(store, digest)?.blueprint;
  if (blueprint === undefined) return false;
  try {
    const graph = new BlueprintIndex(blueprint);
    return !workersAhead(graph, store.getPosition(taskId)).has(worker);
  } catch {
    // A position that names a stage this copy does not have.
    return false;
  }
}

/** The task's thread (`taskThread`), with the messages marked that wait for a worker with no turn ahead. */
export function messageThread(
  store: Store,
  taskId: string,
): ThreadEntry[] | undefined {
  const thread = taskThread(store, taskId);
  const status = store.getTask(taskId)?.status;
  if (status === undefined || TERMINAL_STATUSES.includes(status)) return thread;
  for (const entry of thread ?? [])
    if (
      entry.kind === "message" &&
      entry.deliveredAt === undefined &&
      hasNoTurnAhead(store, taskId, entry.to)
    )
      entry.noTurnAhead = true;
  return thread;
}
