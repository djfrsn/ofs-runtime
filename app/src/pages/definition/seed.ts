/**
 * Made-up answers of a factory's files, of the text of each and of the map, for each state of the
 * Factory definition page: what the workbench and the tests draw. Every name in them is made up.
 */
import type { DiagnosticView } from "../../../../src/ui/server/api-types.ts";
import type {
  FactoryFileKind,
  FactoryFileResponse,
  FactoryFilesResponse,
} from "../../../../src/ui/server/api/files-types.ts";
import { madeUpCard, madeUpId, madeUpOverview } from "../../data/made-up.ts";
import type { PageState } from "../bench.ts";

/** Two minutes before the clock of the made-up server (`shell/seed.ts`), which is the reader's. */
const READ_AT = new Date(2026, 0, 15, 10, 40).toISOString();

const NAME = "storefront";
export const FACTORY = { id: madeUpId(NAME, 0), name: NAME };

const LONG =
  "storefront-checkout-and-payments-for-every-region-and-every-currency-with-a-name-that-does-not-fit";

const overview = madeUpOverview({
  factories: [madeUpCard(NAME, 0), madeUpCard("docs-site", 1)],
  registered: 2,
});

const FACTORY_YAML = `# The storefront factory: every name in it is made up.
ofs: "0.2"
name: storefront
description: Changes to the shop, from a request to a merged pull request
repositories:
  - example-org/storefront

workers:
  default: foreman

start:
  - to: triage

stages:
  triage:
    worker: triage
    prompt: prompts/triage.md
    to:
      - to: spec
        when: the request changes what the shop does
      - to: end
  spec:
    worker: planner
    prompt: prompts/spec.md
    gates:
      approve:
        prompt: "Is this what should be built?"
    to:
      - to: implement
  implement:
    worker: implementer
    prompt: prompts/implement.md
    checks:
      - name: tests
        run: npm test
    to:
      - to: review
  review:
    worker: reviewer
    x-ofs:
      review: {}
    to:
      - to: implement
        when: the review asks for changes
      - to: end

x-ofs:
  permissions:
    rules:
      - action: deny
        kinds: [execute]
        commands: ["git push"] # the runtime pushes
`;

const WORKER_MD = `---
description: Makes the change and proves it
x-role: implementer
---

# Implementer

You make the change the spec describes, in the worktree you are given.

<script>this is text, never markup</script>
`;

const KINDS: readonly (readonly [string, FactoryFileKind])[] = [
  ["factory.yaml", "factory"],
  ["workers/foreman/worker.md", "worker"],
  ["workers/implementer/worker.md", "worker"],
  ["workers/planner/worker.md", "worker"],
  ["workers/reviewer/worker.md", "worker"],
  ["workers/triage/worker.md", "worker"],
  ["scorers/review-quality/scorer.yaml", "scorer"],
  ["automations/nightly/automation.yaml", "automation"],
  ["benchmarks/checkout/suite.yaml", "benchmark"],
  ["benchmarks/checkout/tasks/gift-message.yaml", "benchmark"],
  ["benchmarks/checkout/tasks/rounding.yaml", "benchmark"],
  ["prompts/implement.md", "stage"],
  ["prompts/spec.md", "stage"],
  ["prompts/triage.md", "stage"],
];

const textOf = (name: string) => {
  if (name === "factory.yaml") return FACTORY_YAML;
  if (name.endsWith(".md")) return WORKER_MD;
  return `name: ${name.split("/").at(-2) ?? name}\ndescription: "Made up"\n`;
};

function files(
  names: readonly (readonly [string, FactoryFileKind])[] = KINDS,
  other: Partial<FactoryFilesResponse> = {},
): FactoryFilesResponse {
  return {
    now: READ_AT,
    factory: FACTORY,
    files: names.map(([name, kind]) => ({
      name,
      kind,
      bytes: textOf(name).length,
    })),
    maxBytes: 262_144,
    ...other,
  };
}

function file(name: string, kind: FactoryFileKind): FactoryFileResponse {
  const text = name.includes(LONG)
    ? `key: "${LONG} ${LONG} ${LONG}"\n`
    : textOf(name);
  return {
    now: READ_AT,
    name,
    kind,
    bytes: text.length,
    lines: text.replace(/\n$/, "").split("\n").length,
    text,
  };
}

/** The map, as far as the page reads it. */
const map = (diagnostics: DiagnosticView[] = [], workers = 5) => ({
  blueprint: {
    stages: ["triage", "spec", "implement", "review"].map((name) => ({ name })),
  },
  workers: Array.from({ length: workers }, (_, at) => ({ id: `w${at}` })),
  diagnostics,
});

const base = `/api/factory/${encodeURIComponent(FACTORY.id)}`;
const filePath = (name: string) =>
  `${base}/file?name=${encodeURIComponent(name)}`;

function state(
  name: string,
  listing: FactoryFilesResponse,
  other: Partial<PageState> & {
    readonly diagnostics?: DiagnosticView[];
    /** Files of the listing the server then does not show. */
    readonly gone?: readonly string[];
  } = {},
): PageState {
  const { diagnostics = [], gone = [], ...rest } = other;
  return {
    name,
    overview,
    answers: new Map<string, object>([
      [`${base}/files`, listing],
      [base, map(diagnostics)],
      ...listing.files
        .filter((one) => !gone.includes(one.name))
        .map((one): [string, object] => [
          filePath(one.name),
          file(one.name, one.kind),
        ]),
    ]),
    ...rest,
  };
}

const WARNING: DiagnosticView = {
  code: "role-unmapped",
  severity: "warning",
  message: "the role reviewer is not mapped on this machine",
  file: "workers/reviewer/worker.md",
  pointer: "/x-role",
};

const ERROR: DiagnosticView = {
  code: "stage-worker-unknown",
  severity: "error",
  message: "the stage review names a worker the factory does not have",
  file: "factory.yaml",
  pointer: "/stages/review/worker",
};

/** As `behindText` of `src/registry/source-behind.ts` writes it. */
const BEHIND: DiagnosticView = {
  code: "factory/behind",
  severity: "warning",
  message:
    "the factory's files are old: behind origin/main since 2026-01-12 09:10 UTC by 4 commits that change the factory, 100 with those that do not (origin/main as last fetched 2026-01-15 08:30 UTC); new tasks run on the older files",
};

const LONG_NAMES: readonly (readonly [string, FactoryFileKind])[] = [
  ["factory.yaml", "factory"],
  [`workers/${LONG}/worker.md`, "worker"],
  [`prompts/${LONG}/${LONG}.md`, "stage"],
];

export const DEFINITION_STATES = {
  files: state("The files of a factory", files()),
  "a-worker": state("A worker's file open", files(), {
    at: `definition?file=${encodeURIComponent("workers/implementer/worker.md")}`,
  }),
  "in-a-closed-folder": state(
    "A file in a folder that is closed at first",
    files(),
    {
      at: `definition?file=${encodeURIComponent("benchmarks/checkout/tasks/rounding.yaml")}`,
    },
  ),
  warning: state("A warning", files(), { diagnostics: [WARNING] }),
  behind: state("Files that are behind the remote branch", files(), {
    diagnostics: [BEHIND],
  }),
  errors: state("An error and a warning", files(), {
    diagnostics: [ERROR, WARNING],
  }),
  "file-gone": state("A file the server does not show", files(), {
    gone: ["factory.yaml"],
  }),
  "not-listed": state(
    "An address that names a file that is not listed",
    files(),
    {
      at: `definition?file=${encodeURIComponent("../secrets.txt")}`,
    },
  ),
  empty: state("A factory without files", files([])),
  "folder-unreadable": state(
    "A factory whose folder cannot be read",
    files([], { problem: "the folder of this factory is not there" }),
  ),
  "long-names": state("Long names", files(LONG_NAMES), {
    at: `definition?file=${encodeURIComponent(`prompts/${LONG}/${LONG}.md`)}`,
    diagnostics: [
      {
        ...WARNING,
        file: `workers/${LONG}/worker.md`,
        message: `${LONG} ${LONG}`,
      },
    ],
  }),
  loading: { name: "The server has not answered yet", server: "not yet" },
  unavailable: { name: "The server does not answer", server: "no" },
} satisfies Record<string, PageState>;
