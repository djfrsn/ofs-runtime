/**
 * What the Self-improvement page reads: the report of one factory (`/api/improve`), and one proposal
 * in full when its row is opened: a task (`/api/improve/change/<task>`), or a record of an older
 * version (`/api/improve/proposal/<id>`, and `/detail` under it for its change as lines and its
 * signals). A schema names only the fields that
 * are used here, and what a server of another version may not say is optional.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { CALLED } from "../../data/title.ts";

const Factory = z.object({ id: z.string(), name: z.string() });

const Pattern = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.string(),
  stage: z.string().optional(),
  worker: z.string().optional(),
  signals: z.number(),
  tasks: z.number(),
  candidate: z.boolean(),
  rollup: z
    .object({
      members: z.number(),
      top: z.array(
        z.object({ id: z.string(), label: z.string(), count: z.number() }),
      ),
    })
    .optional(),
  openProposals: z.array(z.string()),
  proposeCommand: z.string().optional(),
  firstAt: z.string(),
  lastAt: z.string(),
});

/** Where a proposal's change is. A kind this page does not know is read as nothing kept. */
const Where = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("branch"),
      repository: z.string(),
      branch: z.string(),
      base: z.string(),
      commit: z.string().optional(),
    }),
    z.object({ kind: z.literal("patch"), file: z.string() }),
    z.object({ kind: z.literal("none") }),
  ])
  .catch({ kind: "none" });

const Row = z.object({
  id: z.string(),
  /** A state of `words.ts`; another word is shown as it is. */
  state: z.string(),
  pattern: z.object({ id: z.string(), label: z.string() }),
  createdAt: z.string(),
  where: Where,
  cost: z.string(),
  summary: z.string(),
  evidence: z.object({ signals: z.number(), tasks: z.number() }).optional(),
  /** On a proposal that is a task, and only there. */
  change: z
    .object({
      kind: z.string().optional(),
      task: z.object({ stage: z.string().optional() }).optional(),
    })
    .optional(),
});

const Improvement = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  factory: Factory,
  settings: z.object({ minSignals: z.number(), minTasks: z.number() }),
  candidateRule: z.string(),
  signals: z.number(),
  excluded: z.object({
    used: z.number(),
    beforeSince: z.number(),
    otherTasks: z.number(),
  }),
  patterns: z.array(Pattern),
  proposals: z.array(Row),
  /** Scorers that are not validated: their failing scores are not counted. */
  hiddenJudges: z
    .array(
      z.object({
        slug: z.string(),
        graded: z.number(),
        labelled: z.number(),
        needs: z.number(),
        cost: z.object({
          usd: z.number().nullable(),
          estimatedUsd: z.number().nullable(),
        }),
      }),
    )
    .optional(),
  problem: z.string().optional(),
  pluginProblem: z.string().optional(),
  unreadable: z.object({ message: z.string() }).optional(),
});

const Proposal = z.object({
  factory: Factory,
  proposal: Row,
  summary: z.string(),
  by: z.string(),
  channel: z.string(),
  interactive: z.boolean(),
  session: z.object({
    worker: z.string(),
    adapter: z.string(),
    model: z.string(),
    maxTurns: z.number(),
  }),
  changes: z.array(
    z.object({ file: z.string(), why: z.string(), prevents: z.string() }),
  ),
  files: z.array(z.string()),
  events: z.array(z.object({ eventId: z.string(), taskId: z.string() })),
  diff: z.string().optional(),
  diffCommand: z.string().optional(),
  recordFolder: z.string().optional(),
  bench: z.object({
    commands: z.array(z.string()),
    note: z.string().optional(),
  }),
  dismissCommand: z.string().optional(),
  refusals: z.array(
    z.object({ turn: z.number(), rule: z.string(), message: z.string() }),
  ),
  dismissed: z
    .object({ at: z.string(), by: z.string(), reason: z.string().optional() })
    .optional(),
});

const Task = z.object({
  id: z.string(),
  ...CALLED,
  title: z.string(),
  stage: z.string().optional(),
  createdAt: z.string(),
});

/** A proposal that is a task (`src/ui/server/api/improve-change-types.ts`). */
const Asked = z.object({
  factory: Factory,
  proposal: Row,
  problem: z.string(),
  by: z.string(),
  channel: z.string(),
  automation: z.string().optional(),
  task: Task,
  versions: z.array(
    z.object({
      at: z.string(),
      kind: z.string(),
      title: z.string(),
      finding: z.string(),
      request: z.string().optional(),
    }),
  ),
  answers: z.array(
    z.object({
      at: z.string(),
      by: z.string(),
      choice: z.string(),
      text: z.string().optional(),
    }),
  ),
  cases: z.array(
    z.object({
      eventId: z.string(),
      taskId: z.string(),
      ...CALLED,
      title: z.string().optional(),
      what: z.string(),
      shows: z.boolean(),
    }),
  ),
  /** Of its signals, the grades of a scorer that is not validated: the server leaves them out. */
  hiddenSignals: z.number().default(0),
  gateId: z.string().optional(),
  approved: z.object({ request: z.string(), changed: z.boolean() }).optional(),
  change: Task.extend({ gateId: z.string().optional() }).optional(),
});

const Line = z.object({
  kind: z.enum(["same", "removed", "added"]),
  before: z.number().optional(),
  after: z.number().optional(),
  text: z.string(),
});

const FileChange = z.object({
  name: z.string(),
  from: z.string().optional(),
  change: z.enum(["changed", "added", "removed", "renamed"]),
  added: z.number(),
  removed: z.number(),
  binary: z.boolean().default(false),
  hunks: z.array(z.object({ header: z.string(), lines: z.array(Line) })),
});

/** The change as lines. What this page does not know of it is read as a change that is gone. */
const Change = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("lines"),
      files: z.array(FileChange),
      cut: z.boolean(),
    }),
    z.object({ kind: z.literal("none") }),
    z.object({ kind: z.literal("gone") }),
  ])
  .catch({ kind: "gone" });

const Signal = z.object({
  eventId: z.string(),
  taskId: z.string(),
  ...CALLED,
  title: z.string().optional(),
  kind: z.string(),
  stage: z.string().optional(),
  worker: z.string().optional(),
  detail: z.string().optional(),
  time: z.string(),
  excerpt: z.string().optional(),
  link: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("outside"), url: z.string() }),
      z.object({ kind: z.literal("inside"), path: z.string() }),
    ])
    .optional()
    .catch(undefined),
});

/** What the record and the repository hold beyond the proposal itself (`/detail`). */
const Detail = z.object({
  change: Change,
  signals: z.array(Signal),
  signalCount: z.number(),
  /** Of those, the grades of a scorer that is not validated: the server leaves them out. */
  hiddenSignals: z.number().default(0),
  turns: z.number(),
  compare: z.array(
    z.object({
      suite: z.string(),
      currentAt: z.string().optional(),
      proposedAt: z.string().optional(),
    }),
  ),
});

export type ImprovementData = z.infer<typeof Improvement>;
export type DetailData = z.infer<typeof Detail>;
export type SignalData = z.infer<typeof Signal>;
export type PatternData = z.infer<typeof Pattern>;
export type RowData = z.infer<typeof Row>;
export type ProposalData = z.infer<typeof Proposal>;
export type AskedData = z.infer<typeof Asked>;

async function read<T>(
  ask: Ask,
  path: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const reply = await ask(path);
  if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
  return schema.parse(await reply.json());
}

const of = (factory: string) => `factory=${encodeURIComponent(factory)}`;

/**
 * The report of a factory. It is read again when a task of the factory ends and when something
 * happens to a proposal, not at each event: the report is counted from the whole log, and by the end
 * of a task its signals are all in it.
 */
export const improvementQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["improvement", factory],
    queryFn: () => read(ask, `/api/improve?${of(factory)}`, Improvement),
    meta: { follows: [{ factory, kind: "proposals" }] },
  });

/** One proposal that is a task. Every event of that task makes it stale. */
export const askedQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["improvement", factory, "change", id],
    queryFn: () =>
      read(
        ask,
        `/api/improve/change/${encodeURIComponent(id)}?${of(factory)}`,
        Asked,
      ),
    meta: {
      follows: [
        { factory, kind: "proposals" },
        { factory, kind: `task:${id}` },
      ],
    },
  });

/** One older proposal in full. Its record does not change while it is read. */
export const proposalQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["improvement", factory, "proposal", id],
    queryFn: () =>
      read(
        ask,
        `/api/improve/proposal/${encodeURIComponent(id)}?${of(factory)}`,
        Proposal,
      ),
    meta: { follows: [{ factory, kind: "proposals" }] },
  });

/**
 * The change of a proposal as lines, its signals and its comparison. Undefined from a server that
 * does not have the route: the page then shows what the proposal itself says, as it did.
 */
export const detailQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["improvement", factory, "proposal", id, "detail"],
    queryFn: async () => {
      const path = `/api/improve/proposal/${encodeURIComponent(id)}/detail?${of(factory)}`;
      const reply = await ask(path);
      if (reply.status === 404) return null;
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Detail.parse(await reply.json());
    },
    meta: { follows: [{ factory, kind: "proposals" }] },
  });
