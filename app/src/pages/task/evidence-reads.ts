/**
 * What the page of a task reads of its evidence: the acceptance criteria with what the review and
 * the proofs say of each, the story of the criteria, the recorded decisions, and the comparison of
 * the task's tables with its log. The shapes are the server's (`src/ui/server/api/evidence-types.ts`).
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { readOr, text, under } from "./depth-reads.ts";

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
  review: z
    .object({
      met: z.boolean(),
      evidence: z.string(),
      // Both are absent from a review of before they were recorded.
      places: z
        .array(z.object({ file: z.string(), line: z.number() }))
        .optional()
        .catch(undefined),
      shown: z.literal(false).optional().catch(undefined),
    })
    .optional(),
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
