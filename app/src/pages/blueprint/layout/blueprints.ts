/** Made-up blueprints for the tests of the layout, and for the states of the page. */
import type {
  MapBlueprintView,
  MapEdgeView,
  MapGateView,
  MapScopeView,
  MapStageView,
} from "../../../../../src/ui/server/api-types.ts";

type To = string | MapEdgeView;

const edges = (to: readonly To[]): MapEdgeView[] =>
  to.map((one) => (typeof one === "string" ? { to: one } : one));

export function madeUpGate(
  name: string,
  other: Partial<MapGateView> = {},
): MapGateView {
  return {
    name,
    opens: "always",
    prompt: `Approve what ${name} asks.`,
    outputs: "The decision, and why.",
    ...other,
  };
}

export function madeUpStage(
  name: string,
  to: readonly To[],
  other: Partial<MapStageView> = {},
): MapStageView {
  return {
    name,
    scope: "root",
    kind: "leaf",
    worker: "implementer",
    adapter: "claude-code",
    model: "sonnet",
    session: "inline",
    conversation: "worker",
    maxVisits: 5,
    maxAttempts: 3,
    gates: [],
    checks: [],
    to: edges(to),
    prompt: `Do the work of ${name}.`,
    ...other,
  };
}

/** A blueprint from its stages: the scopes follow from where each stage says it is. */
export function madeUpBlueprint(
  start: Readonly<Record<string, readonly To[]>>,
  stages: readonly MapStageView[],
  workers: Readonly<Record<string, string>> = {},
): MapBlueprintView {
  const depthOf = (scope: string): number => {
    const holder = stages.find((s) => s.name === scope);
    return holder === undefined ? 0 : depthOf(holder.scope) + 1;
  };
  const names = [
    "root",
    ...stages.filter((s) => s.kind === "scope").map((s) => s.name),
  ];
  const scopes: MapScopeView[] = names.map((name) => ({
    name,
    worker: workers[name] ?? (name === "root" ? "foreman" : "task-worker"),
    start: edges(start[name] ?? []),
    stages: stages.filter((s) => s.scope === name).map((s) => s.name),
    depth: depthOf(name),
  }));
  return { scopes, stages: [...stages] };
}

/** Three stages in a line. */
export const THREE = madeUpBlueprint({ root: ["plan"] }, [
  madeUpStage("plan", ["build"]),
  madeUpStage("build", ["check"]),
  madeUpStage("check", ["end"]),
]);

const inWork = { scope: "work", worker: "task-worker" } as const;

/**
 * The blueprint of the design: research, then a scope of five stages with a gate after the first,
 * a loop from the last back to the first, and a way from research straight to the end.
 */
export const NESTED = madeUpBlueprint(
  { root: ["research"], work: ["triage"] },
  [
    madeUpStage("research", [
      { to: "work", when: "The request needs a change." },
      { to: "end", when: "The request is answered by what was found." },
    ]),
    madeUpStage("work", ["end"], { kind: "scope", prompt: "" }),
    madeUpStage("triage", ["spec"], {
      ...inWork,
      gates: [
        madeUpGate("scoping", {
          opens: "when",
          when: "The scope is not clear from the request.",
          answers: ["approve", "narrow"],
        }),
      ],
    }),
    madeUpStage("spec", ["implement"], inWork),
    madeUpStage("implement", ["security-check"], {
      ...inWork,
      checks: [{ name: "unit-tests", run: "npm test", timeoutSeconds: 600 }],
    }),
    madeUpStage("security-check", ["review"], inWork),
    madeUpStage(
      "review",
      [
        { to: "triage", when: "The review asked for changes." },
        { to: "end", when: "The review approved the change." },
      ],
      { ...inWork, worker: "reviewer", review: { maxDiffBytes: 200_000 } },
    ),
  ],
);

/** Twenty stages: a line with a fork, loops that lead back over several rows, and a scope in a scope. */
export const TWENTY = madeUpBlueprint(
  { root: ["intake"], build: ["design"], verify: ["unit"] },
  [
    madeUpStage("intake", ["classify"]),
    madeUpStage("classify", [
      { to: "research", when: "It is a question." },
      { to: "plan", when: "It is a change." },
      { to: "end", when: "It is a duplicate." },
    ]),
    madeUpStage("research", ["answer"]),
    madeUpStage("answer", ["end"]),
    madeUpStage("plan", ["estimate"], { gates: [madeUpGate("plan-review")] }),
    madeUpStage("estimate", ["build"]),
    madeUpStage("build", ["document"], { kind: "scope", prompt: "" }),
    madeUpStage("design", ["implement"], { scope: "build" }),
    madeUpStage("implement", ["verify"], { scope: "build" }),
    madeUpStage(
      "verify",
      [{ to: "implement", when: "A check failed." }, { to: "review" }],
      { scope: "build", kind: "scope", prompt: "" },
    ),
    madeUpStage("unit", ["integration"], { scope: "verify" }),
    madeUpStage("integration", [{ to: "unit", when: "Flaky." }, "end"], {
      scope: "verify",
    }),
    madeUpStage(
      "review",
      [
        { to: "design", when: "The design is wrong." },
        { to: "implement", when: "The code is wrong." },
        { to: "end" },
      ],
      { scope: "build", review: { maxDiffBytes: 200_000 } },
    ),
    madeUpStage("document", ["changelog"]),
    madeUpStage("changelog", ["deliver"]),
    madeUpStage("deliver", ["canary"], { gates: [madeUpGate("ship")] }),
    madeUpStage("canary", [
      { to: "rollout" },
      { to: "plan", when: "The canary failed." },
    ]),
    madeUpStage("rollout", ["announce", "monitor"]),
    madeUpStage("announce", ["end"]),
    madeUpStage("monitor", [
      { to: "monitor", when: "Still within the watch window." },
      { to: "end" },
    ]),
  ],
);
