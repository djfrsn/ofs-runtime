/** Made-up answers of the server for the Blueprint, one for each state. Every name is made up. */
import type {
  DiagnosticView,
  FactoryLiveResponse,
  FactoryMapResponse,
  MapBlueprintView,
  MapStageView,
  OverviewResponse,
} from "../../../../src/ui/server/api-types.ts";
import { STAGE_ICONS, STAGE_TINTS } from "../../../../src/app/stage-looks.ts";
import { madeUpCard, madeUpOverview, minutesAgo } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";
import type { BlueprintCheckpointsResponse } from "../../../../src/ui/server/api/checkpoint-types.ts";
import { BLUEPRINT_CHECKPOINTS } from "./seed-checkpoints.ts";
import {
  FORTY,
  GROUPED,
  LANDING,
  madeUpBlueprint,
  madeUpGate,
  madeUpStage,
  NESTED,
  THREE,
  TWENTY,
} from "./layout/blueprints.ts";

const CARD = madeUpCard("storefront", 0);
export const FACTORY = CARD.id;

const OVERVIEW: OverviewResponse = madeUpOverview({
  factories: [CARD],
  registered: 1,
});

const PERMISSIONS = {
  default: "deny",
  rules: [],
  machineReplaced: false,
  factoryReplaced: false,
} as const;

const READY = {
  canRun: true,
  unmappedRoles: [],
  missingAdapters: [],
  missingCheckouts: [],
  other: [],
};

function madeUpMap(
  blueprint: MapBlueprintView | undefined,
  other: Partial<FactoryMapResponse> = {},
): FactoryMapResponse {
  const map: FactoryMapResponse = {
    now: minutesAgo(0),
    factory: {
      id: FACTORY,
      name: CARD.name,
      description:
        "Changes to the shop, from a request to a merged pull request.",
      repositories: ["acme/storefront"],
    },
    factories: [{ id: FACTORY, name: CARD.name }],
    workers: [],
    components: [
      {
        kind: "blueprint",
        ref: "ofs/core@^1",
        version: "1.4.0",
        source: "registry",
      },
    ],
    permissions: { ...PERMISSIONS, rules: [] },
    diagnostics: [],
    readiness: { ...READY },
  };
  if (blueprint !== undefined) map.blueprint = blueprint;
  return { ...map, ...other };
}

const TASKS = [
  ["t-gift", "Let a customer add a gift message", "waiting_gate", "triage"],
  ["t-index", "Build the search index at night", "running", "implement"],
  [
    "t-limit",
    "Raise the limit of a basket to 200 lines",
    "running",
    "implement",
  ],
  ["t-notes", "Answer what the returns policy covers", "running", "research"],
  ["t-tax", "Show the tax of each line", "running", "review"],
  ["t-refund", "Refund a part of an order", "waiting_gate", "ship"],
] as const;

export function madeUpLive(
  blueprint: MapBlueprintView,
  other: Partial<FactoryLiveResponse> = {},
): FactoryLiveResponse {
  const names = new Set(blueprint.stages.map((s) => s.name));
  const positions = TASKS.filter(([, , , stage]) => names.has(stage)).map(
    ([id, title, status, stage], at) => ({
      id,
      title,
      status,
      stage,
      since: minutesAgo(4 + 9 * at),
    }),
  );
  return {
    now: minutesAgo(0),
    stages: Object.fromEntries(
      blueprint.stages.map((stage, at) => [
        stage.name,
        {
          here: positions.filter((p) => p.stage === stage.name).length,
          tasks: Math.max(0, 14 - 2 * at) + (at % 3),
          // Now and then a task comes back to a stage.
          entries: Math.max(0, 14 - 2 * at) + (at % 3) + (at % 2),
        },
      ]),
    ),
    positions,
    visits: [],
    ...other,
  };
}

const VISITS: FactoryLiveResponse["visits"] = [
  {
    taskId: "t-gift",
    title: "Let a customer add a gift message",
    status: "waiting_gate",
    visit: 1,
    at: minutesAgo(13),
  },
  {
    taskId: "t-coupon",
    title: "Refuse a coupon that has run out",
    status: "completed",
    visit: 2,
    at: minutesAgo(190),
  },
];

/** The answers of one state: the map, where the tasks are, and the visits of each stage. */
function answersOf(
  map: FactoryMapResponse,
  live: FactoryLiveResponse | undefined,
): ReadonlyMap<string, object> {
  const path = `/api/factory/${FACTORY}`;
  const answers = new Map<string, object>([[path, map]]);
  if (live === undefined) return answers;
  answers.set(`${path}/live`, live);
  for (const { name } of map.blueprint?.stages ?? [])
    answers.set(`${path}/live?stage=${encodeURIComponent(name)}`, {
      ...live,
      visits: name === "triage" ? VISITS : [],
    });
  return answers;
}

function state(
  name: string,
  blueprint: MapBlueprintView,
  other: {
    readonly at?: string;
    readonly map?: Partial<FactoryMapResponse>;
    readonly live?: FactoryLiveResponse | "absent";
    readonly checkpoints?: BlueprintCheckpointsResponse;
  } = {},
): PageState {
  const map = madeUpMap(blueprint, other.map);
  const live =
    other.live === "absent" ? undefined : (other.live ?? madeUpLive(blueprint));
  const answers = new Map(answersOf(map, live));
  if (other.checkpoints !== undefined)
    answers.set(`/api/factory/${FACTORY}/checkpoints`, other.checkpoints);
  return {
    name,
    at: other.at === undefined ? "blueprint" : `blueprint?at=${other.at}`,
    overview: OVERVIEW,
    answers,
  };
}

const PROBLEMS: DiagnosticView[] = [
  {
    code: "blueprint.transition.unknown-stage",
    severity: "error",
    message:
      "The stage review has a transition to the stage polish, which the blueprint does not have.",
    file: "factory.yaml",
    pointer: "/blueprint/stages/review/to/0",
  },
  {
    code: "worker.prompt.missing",
    severity: "error",
    message: "The prompt file stages/spec.md of the stage spec is not there.",
    file: "factory.yaml",
    pointer: "/blueprint/stages/spec/prompt/file",
  },
  {
    code: "roles.unmapped",
    severity: "warning",
    message:
      "The worker reviewer declares the role review, which this machine's config does not map.",
  },
];

const LONG = madeUpBlueprint(
  {
    root: ["collect-every-requirement-from-the-request-and-its-attachments"],
    "a-scope-with-a-name-that-is-far-longer-than-its-card-is-wide": [
      "verification",
    ],
  },
  [
    madeUpStage(
      "collect-every-requirement-from-the-request-and-its-attachments",
      ["implementation-of-the-change-across-all-affected-repositories"],
      {
        gates: [
          madeUpGate("approval-of-the-collected-requirements-by-the-owner"),
        ],
      },
    ),
    madeUpStage(
      "implementation-of-the-change-across-all-affected-repositories",
      ["a-scope-with-a-name-that-is-far-longer-than-its-card-is-wide"],
      { worker: "a-worker-with-a-long-name/from-a-shared-component@2.11.0" },
    ),
    madeUpStage(
      "a-scope-with-a-name-that-is-far-longer-than-its-card-is-wide",
      ["end"],
      { kind: "scope", prompt: "" },
    ),
    madeUpStage(
      "verification",
      [
        {
          to: "end",
          when: "Every check of the change passed, the review approved it, and no reviewer asked for another round within the time the factory allows for one.",
        },
      ],
      { scope: "a-scope-with-a-name-that-is-far-longer-than-its-card-is-wide" },
    ),
  ],
  {
    "a-scope-with-a-name-that-is-far-longer-than-its-card-is-wide":
      "an-orchestrating-worker-with-a-very-long-name/from-a-shared-component@2.11.0",
  },
);

const NO_TASKS: FactoryLiveResponse = {
  now: minutesAgo(0),
  stages: {},
  positions: [],
  visits: [],
};

// The tints by their place in the list: this file, as every page's, writes no colour's name.
const [TEAL, SAND, PLUM, SLATE, BLUE, ROSE] = STAGE_TINTS;

/** Stages whose names say nothing to the control room, each drawn as its factory chose. */
const chosen = (research: Partial<MapStageView>) =>
  madeUpBlueprint({ root: ["intake"], assemble: ["typeset"] }, [
    madeUpStage("intake", ["research"], { icon: "tray", tint: SAND }),
    madeUpStage("research", ["draft"], {
      tint: TEAL,
      gates: [madeUpGate("sources", { icon: "check", tint: ROSE })],
      ...research,
    }),
    madeUpStage("draft", ["assemble"], { icon: "code", tint: BLUE }),
    madeUpStage("assemble", ["end"], {
      kind: "scope",
      prompt: "",
      icon: "factory",
      tint: SLATE,
    }),
    madeUpStage("typeset", ["proofread"], {
      scope: "assemble",
      icon: "map",
      tint: PLUM,
    }),
    // A tint by itself, and nothing: the icon is then the usual one.
    madeUpStage("proofread", ["hand-over"], {
      scope: "assemble",
      tint: ROSE,
    }),
    madeUpStage("hand-over", ["end"], { scope: "assemble" }),
  ]);

const CHOSEN = chosen({ icon: "search" });

/**
 * As the server answers for a file that names an icon it does not have: the name is left out, so
 * the stage has its usual icon, and `ofs validate`'s warning is among the problems.
 */
const UNKNOWN = chosen({});
const UNKNOWN_ICON: DiagnosticView = {
  code: "x-ofs/unknown-icon",
  severity: "warning",
  message: `stage research: x-ofs.ui.icon is "rocket", which is no icon of the control room; it is one of ${STAGE_ICONS.join(", ")}`,
  file: "factory.yaml",
  pointer: "/blueprint/stages/research/x-ofs/ui/icon",
};

export const STATES: readonly (readonly [string, PageState])[] = [
  ["overview", state("A blueprint with a scope", NESTED)],
  ["landing", state("A factory that lands its own work", LANDING)],
  [
    "landing-stage",
    state("A stage with routes back chosen", LANDING, {
      at: "stage:land",
    }),
  ],
  ["groups", state("A factory whose file names groups", GROUPED)],
  ["stage", state("A stage chosen", NESTED, { at: "stage:triage" })],
  ["scope", state("A scope chosen", NESTED, { at: "stage:work" })],
  ["gate", state("A gate chosen", NESTED, { at: "gate:triage/scoping" })],
  [
    "decides",
    state("A stage where a person decides chosen", LANDING, {
      at: "stage:ship",
    }),
  ],
  ["end", state("The end chosen", NESTED, { at: "end:root" })],
  [
    "chosen-icons",
    state("Icons and tints the factory chose", CHOSEN, {
      at: "stage:research",
    }),
  ],
  [
    "unknown-icon",
    state("An icon the control room does not have", UNKNOWN, {
      map: { diagnostics: [UNKNOWN_ICON] },
    }),
  ],
  [
    "checkpoints",
    state("A blueprint with checkpoints", NESTED, {
      checkpoints: BLUEPRINT_CHECKPOINTS,
    }),
  ],
  ["three-stages", state("Three stages", THREE)],
  ["twenty-stages", state("Twenty stages", TWENTY)],
  ["forty-stages", state("Forty stages", FORTY)],
  ["long-names", state("Long names", LONG)],
  ["no-tasks", state("No task yet", NESTED, { live: NO_TASKS })],
  [
    "no-tasks-stage",
    state("A stage no task has come to", NESTED, {
      live: NO_TASKS,
      at: "stage:triage",
    }),
  ],
  [
    "fields-absent",
    state("A server that does not say where the tasks are", NESTED, {
      live: "absent",
    }),
  ],
  [
    "problems",
    state("Files with warnings", NESTED, {
      map: { diagnostics: PROBLEMS.slice(2) },
    }),
  ],
  [
    "invalid-files",
    {
      name: "Files that do not validate",
      at: "blueprint",
      overview: OVERVIEW,
      answers: answersOf(
        madeUpMap(undefined, {
          diagnostics: PROBLEMS,
          components: [],
          readiness: { ...READY, canRun: false },
        }),
        undefined,
      ),
    },
  ],
  [
    "cannot-be-read",
    {
      name: "A blueprint that cannot be read",
      at: "blueprint",
      overview: OVERVIEW,
      answers: new Map(),
    },
  ],
  [
    "cannot-run",
    state("A factory this machine cannot run", NESTED, {
      map: {
        readiness: {
          canRun: false,
          unmappedRoles: [{ role: "review", workers: ["reviewer"] }],
          missingAdapters: [{ adapter: "codex", workers: ["task-worker"] }],
          missingCheckouts: [
            {
              repository: "acme/storefront",
              reason: "unmapped",
              command: "ofs checkout add acme/storefront ~/code/storefront",
            },
          ],
          other: [],
        },
      },
    }),
  ],
  [
    "long-stage",
    state("A stage with a long name chosen", LONG, {
      at: "stage:implementation-of-the-change-across-all-affected-repositories",
    }),
  ],
  ["loading", { name: "Loading", at: "blueprint", server: "not yet" }],
  ["unavailable", { name: "Unavailable", at: "blueprint", server: "no" }],
];
