/**
 * What the page of a task reads beyond the task itself: its evidence, what `ofs verify` finds, the
 * course of its visits (delivery, review, command) and one visit in depth with its events. The
 * answers are those of `src/ui/server/api/evidence-types.ts`, `course-types.ts` and
 * `visit-types.ts`. A server of an older version has none of these routes: its 404 is read as
 * "nothing to say", and the page is then the one it was before.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";

const text = z.string().optional().catch(undefined);
const count = z.number().optional().catch(undefined);

/** Null when the server has no such route or no such thing. */
async function readOr<T>(ask: Ask, path: string, schema: z.ZodType<T>) {
  const reply = await ask(path);
  if (reply.status === 404 || reply.status === 400) return null;
  if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
  return schema.parse(await reply.json());
}

const under = (task: string, rest: string) =>
  `/api/task/${encodeURIComponent(task)}/${rest}`;

const ProofRun = z.object({
  label: z.string(),
  command: z.string(),
  commit: z.string(),
  exitCode: z.number().nullable(),
  timedOut: z.boolean(),
  durationMs: z.number(),
  output: z.object({ event: z.string(), path: z.string() }),
});

const Proof = z.object({
  type: z.string().nullable(),
  status: z
    .enum(["passed", "failed", "unproven", "needs_human", "not_collected"])
    .catch("not_collected"),
  reason: z.string(),
  repository: text,
  baseCommit: text,
  headCommit: text,
  runs: z.array(ProofRun),
  files: z.array(
    z.object({
      path: z.string(),
      mediaType: z.string(),
      size: z.number(),
      viewport: z
        .object({ width: z.number(), height: z.number() })
        .optional()
        .catch(undefined),
    }),
  ),
  tamper: z.array(z.object({ file: z.string(), change: z.string() })),
});

const Criterion = z.object({
  id: z.string(),
  text: z.string(),
  review: z.object({ met: z.boolean(), evidence: z.string() }).optional(),
  proof: Proof.optional(),
});

const Decision = z.object({
  id: z.string(),
  unclear: z.string(),
  chosen: z.string(),
  alternative: z.string(),
  where: text,
  changes: text,
  stage: z.string(),
  visit: z.number(),
  at: text,
  worker: text,
  model: text,
  changedBy: text,
  namedIn: z.array(z.string()).optional().catch(undefined),
});

/** One thing that happened to a criterion: proposed, approved, added, changed or removed. */
const Step = z.object({
  what: z.string(),
  text,
  at: text,
  by: text,
  gate: text,
});

const Evidence = z.object({
  criteria: z.array(Criterion),
  criteriaFrom: z.enum(["request", "answer", "plan", "none"]).catch("none"),
  // The three a server of an older version does not say: the list is then drawn without its story.
  change: z
    .object({ gate: text, by: z.string(), at: text, proposedBy: text })
    .optional()
    .catch(undefined),
  proposal: z
    .object({
      criteria: z.array(z.object({ id: z.string(), text: z.string() })),
      by: z.string(),
      stage: text,
      at: text,
      gate: text,
      waiting: z.boolean(),
      problem: text,
    })
    .optional()
    .catch(undefined),
  history: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        removed: z.boolean(),
        steps: z.array(Step),
      }),
    )
    .catch([]),
  review: z
    .object({
      stage: z.string(),
      visit: z.number(),
      at: z.string(),
      verdict: z.enum(["approved", "changes_requested"]),
      adapter: text,
      model: text,
      skipped: z.boolean(),
    })
    .optional(),
  plan: z
    .object({
      digest: z.string(),
      stage: z.string(),
      gate: z.string(),
      approved: z.boolean(),
      approvedBy: text,
    })
    .nullable(),
  notProven: z.array(z.string()),
  sheet: z.boolean(),
  decisions: z.array(Decision),
});

export type EvidenceData = z.infer<typeof Evidence>;
export type CriterionData = z.infer<typeof Criterion>;
export type ProofData = z.infer<typeof Proof>;
export type ProofRunData = z.infer<typeof ProofRun>;
export type DecisionData = z.infer<typeof Decision>;

/** The evidence of a task. Every event of the task makes it stale. */
export const evidenceQuery = (ask: Ask, factory: string, task: string) =>
  queryOptions({
    queryKey: ["task", task, "evidence"],
    queryFn: () => readOr(ask, under(task, "evidence"), Evidence),
    meta: { follows: [{ factory, kind: `task:${task}` }] },
  });

const Verify = z.object({
  checkedAt: z.string(),
  events: z.number(),
  consistent: z.boolean(),
  differences: z.array(z.object({ kind: z.string(), message: z.string() })),
});

export type VerifyData = z.infer<typeof Verify>;

/**
 * What `ofs verify` finds for the task. It reads the whole log again, so no event makes it stale:
 * it is asked for when the Evidence view opens, and again when a person asks.
 */
export const verifyQuery = (ask: Ask, task: string) =>
  queryOptions({
    queryKey: ["task-verify", task],
    queryFn: () => readOr(ask, under(task, "verify"), Verify),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

const Sync = z.object({
  at: z.string(),
  outcome: z.string(),
  base: text,
  head: text,
  target: text,
  merged: text,
  conflicts: z.array(z.string()),
  conflictCount: z.number(),
  overlapCount: z.number(),
  reason: text,
  durationMs: count,
});

const Delivery = z.object({
  repository: text,
  branch: text,
  base: text,
  syncs: z.array(Sync),
  pushed: z
    .object({ at: z.string(), branch: z.string(), commit: z.string() })
    .optional(),
  pullRequest: z
    .object({
      at: z.string(),
      action: z.string(),
      url: z.string(),
      number: z.number(),
      base: z.string(),
      head: z.string(),
      commit: text,
      draft: z.boolean(),
    })
    .optional(),
  failed: z
    .object({ at: z.string(), cause: z.string(), reason: z.string() })
    .optional(),
  stack: z.array(z.string()).optional(),
  artifacts: z.array(
    z.object({
      name: z.string(),
      kind: z.string(),
      published: z.boolean(),
      reason: text,
    }),
  ),
});

const Finding = z.object({
  file: z.string(),
  line: z.number(),
  severity: z.string(),
  description: z.string(),
  blocks: text,
});

const Review = z.object({
  round: z.number(),
  tier: text,
  tierReasons: z.array(z.string()),
  reviewer: z
    .object({
      role: text,
      adapter: z.string(),
      model: z.string(),
      independence: text,
      escalated: z.boolean().optional().catch(undefined),
    })
    .optional(),
  skipped: text,
  verdict: z.enum(["approved", "changes_requested"]).optional(),
  corrected: z.boolean().optional(),
  criteria: z.array(
    z.object({ id: z.string(), met: z.boolean(), evidence: z.string() }),
  ),
  findings: z.array(Finding),
  posted: z
    .object({
      url: z.string(),
      event: z.string(),
      comments: z.number(),
      inBody: z.number(),
    })
    .optional(),
  postFailed: z.object({ cause: z.string(), reason: z.string() }).optional(),
});

const CommandRun = z.object({
  run: z.number(),
  startedAt: z.string(),
  endedAt: text,
  exitCode: z.number().nullable().optional(),
  result: text,
  timedOut: z.boolean().optional(),
  durationMs: count,
  reason: text,
  event: text,
});

const CommandBody = z.object({
  command: z.string(),
  runs: z.array(CommandRun),
  wait: z
    .object({
      at: z.string(),
      intervalSeconds: z.number(),
      dueAt: z.string(),
      firstStartedAt: z.string(),
      maxRuns: count,
      timeoutSeconds: count,
      note: text,
    })
    .optional(),
});

const CourseVisit = z.object({
  n: z.number(),
  stage: z.string(),
  visit: z.number(),
  seq: z.number(),
  startedAt: z.string(),
  delivery: Delivery.optional(),
  review: Review.optional(),
  command: CommandBody.optional(),
});

const Course = z.object({ visits: z.array(CourseVisit) });

export type CourseData = z.infer<typeof Course>;
export type CourseVisitData = z.infer<typeof CourseVisit>;
export type DeliveryData = z.infer<typeof Delivery>;
export type SyncData = z.infer<typeof Sync>;
export type ReviewData = z.infer<typeof Review>;
export type FindingData = z.infer<typeof Finding>;
export type CommandData = z.infer<typeof CommandBody>;

/** A server that has no course says nothing of any visit. */
export const NO_COURSE: CourseData = { visits: [] };

/** The course of the task's visits. Every event of the task makes it stale. */
export const courseQuery = (ask: Ask, factory: string, task: string) =>
  queryOptions({
    queryKey: ["task", task, "course"],
    queryFn: async () =>
      (await readOr(ask, under(task, "course"), Course)) ?? NO_COURSE,
    meta: { follows: [{ factory, kind: `task:${task}` }] },
  });

const KINDS = [
  "turns",
  "checks",
  "permissions",
  "commits",
  "gates",
  "errors",
  "runtime",
  "other",
] as const;

export type EventKind = (typeof KINDS)[number];

const Counts = z.object({
  turns: z.number(),
  checks: z.number(),
  permissions: z.number(),
  commits: z.number(),
  gates: z.number(),
  errors: z.number(),
  runtime: z.number(),
  other: z.number(),
});

const VisitDepth = z.object({
  n: z.number(),
  of: z.number(),
  stage: z.string(),
  visit: z.number(),
  maxVisits: count,
  startedAt: z.string(),
  endedAt: text,
  worker: text,
  adapter: text,
  model: text,
  baseCommit: text,
  headCommit: text,
  checks: z.array(
    z.object({
      name: z.string(),
      command: z.string(),
      passed: z.boolean(),
      runs: z.array(
        z.object({
          attempt: z.number(),
          at: z.string(),
          passed: z.boolean(),
          exitCode: z.number().nullable(),
          timedOut: z.boolean(),
          durationMs: count,
          event: z.string(),
        }),
      ),
    }),
  ),
  allowed: z.number(),
  denied: z.number(),
  permissions: z.array(
    z.object({
      at: z.string(),
      tool: z.string(),
      toolKind: text,
      command: text,
      decision: z.enum(["allowed", "denied"]),
      event: z.string(),
    }),
  ),
  commits: z.array(
    z.object({
      at: z.string(),
      repository: z.string(),
      commit: z.string(),
      paths: z.array(z.string()),
      pathCount: z.number(),
      event: z.string(),
    }),
  ),
  turns: z.array(
    z.object({
      kind: z.string(),
      attempt: z.number(),
      startedAt: text,
      endedAt: text,
      toolCalls: count,
      inputTokens: count,
      outputTokens: count,
      usd: count,
      durationMs: count,
      stopReason: text,
      event: text,
    }),
  ),
  reviewedBy: z
    .object({
      n: z.number(),
      stage: z.string(),
      adapter: text,
      model: text,
      role: text,
      independence: text,
      tier: text,
      tierReasons: z.array(z.string()),
      skipped: text,
    })
    .optional(),
  counts: Counts,
  total: z.number(),
});

export type VisitDepthData = z.infer<typeof VisitDepth>;

/** One visit in depth. Every event of the task makes it stale. */
export const visitQuery = (
  ask: Ask,
  factory: string,
  task: string,
  n: number,
) =>
  queryOptions({
    queryKey: ["task", task, "visit", n],
    queryFn: () => readOr(ask, under(task, `visit/${n}`), VisitDepth),
    meta: { follows: [{ factory, kind: `task:${task}` }] },
  });

/** An event as the server lists it: what every event has, and whatever else its kind carries. */
const ListedEvent = z.looseObject({
  id: z.string(),
  seq: z.number(),
  type: z.string(),
  time: text,
  stage: text,
  worker: text,
  model: text,
  kind: z.enum(KINDS).catch("other"),
  payload: z.unknown().optional(),
});

export type ListedEventData = z.infer<typeof ListedEvent>;

const EventsPage = z.object({
  events: z.array(ListedEvent),
  next: z.number(),
  done: z.boolean(),
});

export type EventsPageData = z.infer<typeof EventsPage>;

/** How many events of a visit the page asks for at once. */
export const EVENTS_PAGE = 100;

/** A page of a visit's events, of the kinds that are asked for; of all but the runtime's without any. */
export const readVisitEvents = (
  ask: Ask,
  task: string,
  n: number,
  after: number,
  kinds: readonly EventKind[],
) => {
  const search = new URLSearchParams({
    after: String(after),
    limit: String(EVENTS_PAGE),
  });
  if (kinds.length > 0) search.set("kind", kinds.join(","));
  return readOr(ask, under(task, `visit/${n}/events?${search}`), EventsPage);
};

/** A page of all the task's events, as the server lists them; they carry no kind. */
export const readTaskEvents = (ask: Ask, task: string, after: number) =>
  readOr(
    ask,
    under(task, `events?after=${after}&limit=${EVENTS_PAGE}`),
    EventsPage,
  );

const VisitOf = z.object({ n: z.number().nullable(), seq: z.number() });

/** The visit an event is of; null where the server cannot say. An event never moves. */
export const visitOfQuery = (ask: Ask, task: string, event: string) =>
  queryOptions({
    queryKey: ["task-visit-of", task, event],
    queryFn: () =>
      readOr(
        ask,
        under(task, `visit/of/${encodeURIComponent(event)}`),
        VisitOf,
      ),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

/** The stored event, as it is. */
export const rawEventPath = (task: string, event: string) =>
  under(task, `event/${encodeURIComponent(event)}`);

/** The whole of one text of an event. */
export const textPath = (task: string, event: string, path: string) =>
  under(task, `text/${encodeURIComponent(event)}?path=${path}`);

/** A document of the task, as its own page. */
export const documentPath = (task: string, name: string) =>
  under(task, `document/${encodeURIComponent(name)}`);
