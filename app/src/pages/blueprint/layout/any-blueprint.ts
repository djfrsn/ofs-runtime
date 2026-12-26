/** Blueprints made by chance from a seed, for the tests of the layout. */
import type { MapBlueprintView } from "../../../../../src/ui/server/api-types.ts";
import { madeUpBlueprint, madeUpGate, madeUpStage } from "./blueprints.ts";

/** A number from 0 up to 1, the same row of them for a seed. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

/** A blueprint nobody would write: any stage leads anywhere, scopes hold scopes. */
export function anyBlueprint(seed: number) {
  const next = numbers(seed);
  const pick = (most: number) => Math.floor(next() * most);
  const names = ["root", "in-1", "in-2"];
  const scopes = names.slice(0, 1 + pick(3));
  const stages = scopes.flatMap((scope, depth) => {
    const own = Array.from(
      { length: 2 + pick(6) },
      (_, at) => `${scope}-${at}`,
    );
    const inner = scopes[depth + 1];
    if (inner !== undefined) own.splice(pick(own.length), 0, inner);
    const anywhere = () => own[pick(own.length + 1)] ?? "end";
    return own.map((name) =>
      madeUpStage(
        name,
        Array.from({ length: pick(4) }, () => ({
          to: anywhere(),
          when: "It holds.",
        })),
        {
          scope,
          kind: name === inner ? "scope" : "leaf",
          displayName:
            pick(4) === 0 ? "A name that takes more room than a card" : name,
          gates:
            pick(4) === 0 ? [madeUpGate("asks", { picksRoute: true })] : [],
          otherRoutes:
            pick(4) === 0
              ? [{ by: "limit", to: anywhere(), when: "At the limit." }]
              : [],
        },
      ),
    );
  });
  const starts = scopes.map((scope) => {
    const own = stages.filter((stage) => stage.scope === scope);
    const to = Array.from(
      { length: 1 + pick(2) },
      () => own[pick(own.length)]?.name ?? "end",
    );
    return [scope, to] as const;
  });
  return madeUpBlueprint(Object.fromEntries(starts), stages);
}

/** The same with a label on most of its stages, out of three: neighbours often have one. */
export function anyLabelled(seed: number): MapBlueprintView {
  const next = numbers(seed + 1000);
  const plan = anyBlueprint(seed);
  const labels = ["Build", "Check and prepare the release", "Land"];
  const stages = plan.stages.map((stage) => {
    const group = labels[Math.floor(next() * 4)];
    return group === undefined ? stage : { ...stage, group };
  });
  return { ...plan, stages };
}
