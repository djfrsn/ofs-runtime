/**
 * Blueprints for the layout's tests: one stage, a small one with a loop and a fan-out, a nested
 * one, and a large one (forty stages in five scopes, loops, a self-loop, skipping transitions),
 * the same as the current page's own layout tests use.
 */
import type {
  MapBlueprintView,
  MapEdgeView,
  MapScopeView,
  MapStageView,
} from "../../../../../src/ui/web/api-types.ts";

export function stage(
  name: string,
  options: Partial<MapStageView> = {},
): MapStageView {
  return {
    name,
    scope: "root",
    kind: "leaf",
    worker: "worker",
    adapter: "claude-code",
    model: "test-model",
    session: "inline",
    conversation: "worker",
    maxVisits: 5,
    maxAttempts: 3,
    gates: [],
    checks: [],
    to: [{ to: "end" }],
    prompt: "Do the work.",
    ...options,
  };
}

export function scope(
  name: string,
  stages: string[],
  start: MapEdgeView[],
  depth = 0,
): MapScopeView {
  return { name, worker: "worker", start, stages, depth };
}

/** One stage between start and end. */
export function single(): MapBlueprintView {
  return {
    scopes: [scope("root", ["only"], [{ to: "only" }])],
    stages: [stage("only")],
  };
}

/** A small blueprint: a loop back from `check` to `build`, and a conditional fan-out from start. */
export function small(): MapBlueprintView {
  return {
    scopes: [
      scope(
        "root",
        ["plan", "build", "check", "report"],
        [{ to: "plan", when: "The request needs a change." }, { to: "report" }],
      ),
    ],
    stages: [
      stage("plan", { to: [{ to: "build" }] }),
      stage("build", { to: [{ to: "check" }] }),
      stage("check", {
        to: [
          { to: "build", when: "The check failed and the work goes back." },
          { to: "report", when: "Every check passed." },
        ],
      }),
      stage("report", { to: [{ to: "end" }] }),
    ],
  };
}

/** A scope stage `build` holding `compile`, which loops on itself, then `ship`. */
export function nested(): MapBlueprintView {
  return {
    scopes: [
      scope("root", ["build", "ship"], [{ to: "build" }]),
      scope("build", ["compile"], [{ to: "compile" }], 1),
    ],
    stages: [
      stage("build", {
        kind: "scope",
        worker: "builder",
        to: [{ to: "ship" }],
        prompt: "",
      }),
      stage("compile", {
        scope: "build",
        to: [
          { to: "compile", when: "It did not compile." },
          { to: "end", when: "It compiled." },
        ],
      }),
      stage("ship", { maxVisits: 2, to: [{ to: "end" }] }),
    ],
  };
}

const ROOT_JUMPS: ReadonlyMap<number, MapEdgeView[]> = new Map([
  [
    3,
    [
      { to: "batch-0", when: "The request needs a build." },
      { to: "step-4", when: "The request is text only." },
    ],
  ],
  [
    6,
    [
      {
        to: "step-2",
        when: "A reviewer sent the work back to the second step.",
      },
      { to: "step-7", when: "The review passed." },
    ],
  ],
  [
    8,
    [
      { to: "step-8", when: "More batches are left in this step." },
      { to: "step-9", when: "No batch is left." },
    ],
  ],
  [
    9,
    [
      { to: "batch-2", when: "The step produced artefacts." },
      { to: "step-10", when: "The step produced nothing to package." },
    ],
  ],
  [
    12,
    [
      { to: "batch-3", when: "The release has to be signed." },
      { to: "step-13", when: "The release needs no signature." },
    ],
  ],
  [
    14,
    [
      { to: "step-0", when: "The whole run starts again from the first step." },
      { to: "step-15", when: "The run is done." },
    ],
  ],
  [15, [{ to: "end" }]],
]);

const ROOT_STAGES = [
  "step-0",
  "step-1",
  "step-2",
  "step-3",
  "step-4",
  "step-5",
  "batch-0",
  "step-6",
  "step-7",
  "step-8",
  "step-9",
  "step-10",
  "step-11",
  "batch-2",
  "step-12",
  "step-13",
  "step-14",
  "step-15",
  "batch-3",
];

function chain(
  stages: MapStageView[],
  prefix: string,
  count: number,
  last: MapEdgeView[],
): string[] {
  const names: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const id = `${prefix}-${i}`;
    names.push(id);
    stages.push(
      stage(id, {
        scope: `batch-${prefix.slice(1)}`,
        worker: `${prefix}-worker`,
        to: i === count - 1 ? last : [{ to: `${prefix}-${i + 1}` }],
      }),
    );
  }
  return names;
}

/**
 * Forty leaf stages in five scopes (one of them two deep), with four scope stages on top: a chain
 * of sixteen steps at the root, a self-loop, three loops back to an earlier stage, a loop from the
 * last step back to the first, and transitions that skip layers.
 */
export function large(): MapBlueprintView {
  const scopes: MapScopeView[] = [];
  const stages: MapStageView[] = [];
  for (let i = 0; i < 16; i += 1)
    stages.push(
      stage(`step-${i}`, {
        to: ROOT_JUMPS.get(i) ?? [{ to: `step-${i + 1}` }],
      }),
    );
  scopes.push(scope("root", ROOT_STAGES, [{ to: "step-0" }]));
  const batch = (
    name: string,
    holder: string,
    depth: number,
    inner: string[],
    to: MapEdgeView[],
  ): void => {
    scopes.push(scope(name, inner, [{ to: inner[0] ?? "end" }], depth));
    stages.push(
      stage(name, {
        scope: holder,
        kind: "scope",
        worker: `builder-${depth}`,
        to,
        prompt: "",
      }),
    );
  };
  const b0 = chain(stages, "b0", 6, [
    { to: "b0-1", when: "Something is left over." },
    { to: "end", when: "The batch is done." },
  ]);
  // `batch-1` sits inside `batch-0`: a scope two deep.
  b0.splice(3, 0, "batch-1");
  const b02 = stages.find((s) => s.name === "b0-2");
  if (b02 !== undefined)
    b02.to = [
      { to: "batch-1", when: "The batch has sub-batches." },
      { to: "b0-3", when: "The batch is flat." },
    ];
  batch("batch-0", "root", 1, b0, [{ to: "step-6" }]);
  const b1 = chain(stages, "b1", 6, [
    { to: "b1-2", when: "A sub-batch failed." },
    { to: "end", when: "Every sub-batch passed." },
  ]);
  batch("batch-1", "batch-0", 2, b1, [{ to: "b0-3" }]);
  const b2 = chain(stages, "b2", 6, [
    { to: "b2-0", when: "The package did not build." },
    { to: "end", when: "The package built." },
  ]);
  batch("batch-2", "root", 1, b2, [{ to: "step-10" }]);
  const b3 = chain(stages, "b3", 6, [{ to: "end" }]);
  batch("batch-3", "root", 1, b3, [{ to: "step-13" }]);
  return { scopes, stages };
}
