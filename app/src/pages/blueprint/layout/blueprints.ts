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
  to.map((one) => (one instanceof Object ? one : { to: one }));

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
    model: "claude-sonnet-5-6",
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
 * Research, then a scope of five stages: a way past the second, a gate whose answer sends the
 * task back to the same stage, a loop from the review, and after it a gate that sends all back.
 */
export const NESTED = madeUpBlueprint(
  { root: ["research"], work: ["triage"] },
  [
    madeUpStage("research", ["work"]),
    madeUpStage("work", [{ to: "ship", when: "The work is done." }], {
      kind: "scope",
      prompt: "",
    }),
    madeUpStage(
      "triage",
      [
        { to: "implement", when: "The change is small." },
        { to: "spec", when: "Any other change.", fallback: true },
      ],
      {
        ...inWork,
        gates: [
          madeUpGate("scoping", {
            opens: "when",
            when: "The scope is not clear from the request.",
            answers: ["go-on", "stop"],
          }),
        ],
      },
    ),
    madeUpStage(
      "spec",
      [
        { to: "spec", when: "The gate spec was answered 'again'." },
        { to: "implement", when: "Any other answer.", fallback: true },
      ],
      {
        ...inWork,
        gates: [
          madeUpGate("spec", {
            answers: ["approve", "again"],
            picksRoute: true,
          }),
        ],
      },
    ),
    madeUpStage("implement", ["security-check"], {
      ...inWork,
      checks: [{ name: "unit-tests", run: "npm test", timeoutSeconds: 600 }],
    }),
    madeUpStage("security-check", ["review"], inWork),
    madeUpStage(
      "review",
      [
        { to: "implement", when: "The review asked for changes." },
        { to: "end", when: "The review approved the change." },
      ],
      { ...inWork, worker: "reviewer", review: { maxDiffBytes: 200_000 } },
    ),
    madeUpStage(
      "ship",
      [
        { to: "work", when: "The gate ship was answered 'rework'." },
        { to: "end", when: "Any other answer.", fallback: true },
      ],
      {
        gates: [
          madeUpGate("ship", { answers: ["ship", "rework"], picksRoute: true }),
        ],
      },
    ),
  ],
);

/**
 * A factory that lands its own work, with each kind of route there is: detours, other starts,
 * ways back and ahead, a visit limit's and a delivery's.
 */
export const LANDING = madeUpBlueprint({ root: ["implement"] }, [
  madeUpStage(
    "criteria",
    [
      { to: "criteria", when: "The proposal was rejected." },
      { to: "implement", when: "The criteria were approved.", fallback: true },
    ],
    {
      description: "Writes the criteria of a request that came without any.",
      gates: [
        madeUpGate("criteria", {
          answers: ["approve", "reject"],
          picksRoute: true,
        }),
      ],
    },
  ),
  madeUpStage(
    "implement",
    [
      { to: "mended", when: "The task is to mend a measure." },
      { to: "review", when: "Any other task.", fallback: true },
    ],
    {
      description:
        "Makes the change with its tests, and mends what comes back.",
      maxVisits: 6,
      gates: [
        madeUpGate("blocked", {
          opens: "requested",
          answers: ["go-on", "stop"],
        }),
      ],
      checks: [{ name: "unit-tests", run: "npm test", timeoutSeconds: 600 }],
      otherRoutes: [
        {
          by: "limit",
          to: "deliver",
          when: "After 6 visits, when a person accepts the work as it is.",
        },
      ],
    },
  ),
  madeUpStage("broken", ["implement"]),
  madeUpStage("mended", [
    { to: "implement", when: "The measure is still broken." },
    { to: "review", when: "It is mended." },
  ]),
  madeUpStage(
    "review",
    [
      { to: "implement", when: "The review requested changes." },
      { to: "pages-changed", when: "The review approved the change." },
    ],
    { worker: "reviewer", review: { maxDiffBytes: 200_000 } },
  ),
  madeUpStage("pages-changed", [
    { to: "walkthrough", when: "The change touches a page." },
    { to: "deliver", when: "Any other change.", fallback: true },
  ]),
  madeUpStage("walkthrough", ["deliver"]),
  madeUpStage(
    "deliver",
    [
      { to: "end", when: "There was nothing to deliver." },
      { to: "ship", when: "It is the next repair of main." },
      { to: "land", when: "A person said 'ship' for this change before." },
      { to: "ship", when: "Any other change.", fallback: true },
    ],
    {
      otherRoutes: [
        {
          by: "rework",
          to: "implement",
          when: "The change conflicts with the target branch.",
        },
      ],
    },
  ),
  madeUpStage(
    "ship",
    [
      { to: "implement", when: "The ship gate was answered 'rework'." },
      { to: "land", when: "The ship gate was answered 'ship'." },
    ],
    {
      gates: [
        madeUpGate("ship", { answers: ["ship", "rework"], picksRoute: true }),
      ],
    },
  ),
  madeUpStage(
    "land",
    [
      { to: "implement", when: "The change fails the check on main." },
      { to: "ship", when: "Main did not take the push." },
      { to: "mend", when: "The change is a repair, and it landed." },
      { to: "end", when: "The change is on main." },
    ],
    {
      maxVisits: 4,
      otherRoutes: [
        {
          by: "limit",
          to: "merge",
          when: "After 4 visits, when a person accepts the work as it is.",
        },
      ],
    },
  ),
  madeUpStage("merge", ["end"]),
  madeUpStage(
    "mend",
    [
      { to: "implement", when: "A person answered 'again'." },
      { to: "deliver", when: "The landing is taken back out." },
      { to: "end", when: "The repair helped." },
    ],
    {
      gates: [
        madeUpGate("mend", { answers: ["again", "stop"], picksRoute: true }),
      ],
    },
  ),
]);

/** Twenty stages: forks that join late or never, loops, and a scope in a scope. */
export const TWENTY = madeUpBlueprint(
  { root: ["intake"], build: ["design"], verify: ["unit"] },
  [
    madeUpStage("intake", ["classify"]),
    madeUpStage("classify", [
      { to: "research", when: "It is a question." },
      { to: "plan", when: "It is a change.", fallback: true },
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

/** Forty stages in a line, some with a way round them, back or ahead. */
export const FORTY = madeUpBlueprint(
  { root: ["step-1"] },
  Array.from({ length: 40 }, (_, at) => {
    const next = (steps: number) =>
      at + 1 + steps > 40 ? "end" : `step-${at + 1 + steps}`;
    const name = `step-${at + 1}`;
    if (at % 10 === 2)
      return madeUpStage(name, [
        { to: next(1), when: "It touches the data." },
        { to: next(2), when: "Any other change.", fallback: true },
      ]);
    if (at % 10 === 6)
      return madeUpStage(name, [
        { to: `step-${at - 1}`, when: "A check failed." },
        { to: next(1), when: "All is well.", fallback: true },
      ]);
    return madeUpStage(name, [next(1)]);
  }),
);

const LABELS = new Map([
  ["implement", "Build"],
  ["review", "Build"],
  ["pages-changed", "Prepare"],
  ["walkthrough", "Prepare"],
  ["deliver", "Prepare"],
  ["ship", "Land"],
  ["land", "Land"],
  ["merge", "Land"],
  ["broken", "Repair main"],
  ["mended", "Repair main"],
  ["mend", "Repair main"],
]);

/** The factory that lands its work, with the labels of the design in its file. */
export const GROUPED: MapBlueprintView = {
  ...LANDING,
  stages: LANDING.stages.map((stage) => {
    const group = LABELS.get(stage.name);
    return group === undefined ? stage : { ...stage, group };
  }),
};
