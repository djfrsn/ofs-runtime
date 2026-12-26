/** Gates of the made-up server that open and close while its page is open. */
import type { OverviewResponse } from "../../../src/ui/server/api-types.ts";
import { madeUpGate } from "../data/made-up.ts";

type Gate = OverviewResponse["gates"][number];

/** The answer of `/api/overview` after a change, and the gates that opened or closed by it. */
export interface GatesChanged {
  readonly next: OverviewResponse;
  readonly gates: readonly Gate[];
}

const TASKS = ["checkout-limits", "search-index", "gift-message"];

const changed = (
  overview: OverviewResponse,
  gates: Gate[],
  factory: string,
  by: number,
): OverviewResponse => ({
  ...overview,
  gates,
  factories: overview.factories.map((one) =>
    one.id === factory ? { ...one, openGates: one.openGates + by } : one,
  ),
});

/** That many more gates of the first factory. */
export function withGates(
  overview: OverviewResponse,
  count: number,
): GatesChanged {
  const [first] = overview.factories;
  if (first === undefined) return { next: overview, gates: [] };
  const gates = Array.from({ length: count }, (_, at) => {
    const number = overview.gates.length + at;
    const name = TASKS[at % TASKS.length] ?? "gift-message";
    return madeUpGate(first, `new${number}`, { name });
  });
  const all = [...overview.gates, ...gates];
  return { next: changed(overview, all, first.id, count), gates };
}

/** Without the gate that opened last. */
export function withoutNewest(overview: OverviewResponse): GatesChanged {
  const gate = overview.gates.at(-1);
  if (gate === undefined) return { next: overview, gates: [] };
  const others = overview.gates.slice(0, -1);
  return {
    next: changed(overview, others, gate.factory.id, -1),
    gates: [gate],
  };
}
