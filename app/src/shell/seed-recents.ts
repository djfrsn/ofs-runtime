/** The tasks that changed last, as the made-up server's `/api/frame` lists them for the sidebar. */
import type {
  FactoryCardView,
  RecentTaskView,
} from "../../../src/ui/server/api-types.ts";

/** How long before the server's clock each task changed, in minutes, and its state. */
const TASKS = [
  [12, "waiting_gate"],
  [18, "running"],
  [60 * 5, "failed"],
  [60 * 49, "completed"],
] as const;

/** Tasks of these names, of the factories in turn. Without a runner the one under way is paused. */
export const recentsOf = (
  names: readonly string[],
  factories: readonly FactoryCardView[],
  runtimeAlive: boolean,
  now: Date,
): RecentTaskView[] =>
  names.flatMap((name, at) => {
    const factory = factories[at % Math.max(factories.length, 1)];
    const task = TASKS[at % TASKS.length];
    if (factory === undefined || task === undefined) return [];
    const [age, status] = task;
    return {
      factory: { id: factory.id, name: factory.name },
      id: `t-recent${at}`,
      name,
      title: "Made up",
      status,
      ...(status === "running" && !runtimeAlive && { paused: true as const }),
      changedAt: new Date(now.getTime() - age * 60_000).toISOString(),
    };
  });
