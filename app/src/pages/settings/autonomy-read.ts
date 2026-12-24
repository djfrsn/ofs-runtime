/**
 * NOT READ FROM A SERVER YET. What the control room will read of an autonomy policy
 * (`src/ui/server/api/autonomy-types.ts`, which no handler answers), and one mapper for each part
 * that draws it (`kit/assessment.tsx`, `kit/policy.tsx`). Until the runtime keeps these records the
 * parts are fed from made-up answers (`seed-autonomy.ts`) in the workbench alone; no page asks.
 */
import { z } from "zod";
import type { AssessFact, AssessStep, Says } from "../../kit/assessment.tsx";
import { agoText } from "../../kit/format.ts";
import type {
  PolicyMeter,
  PolicyRowData,
  PolicyStat,
} from "../../kit/policy.tsx";

const SaysSchema = z.enum(["no-person", "person"]);
const Fact = z.object({
  name: z.string(),
  holds: z.boolean(),
  detail: z.string(),
});
const Vote = z.object({
  says: SaysSchema,
  reason: z.string(),
  model: z.string(),
  durationMs: z.number(),
});
const Record = z.object({
  labelled: z.number(),
  needed: z.number(),
  noPersonCalls: z.number(),
  misses: z.number(),
  missLimitPercent: z.number(),
  agreed: z.number(),
});
const Step = z.union([z.literal(1), z.literal(2), z.literal(3)]);

const Assessment = z.object({
  gate: z.string(),
  stage: z.string().optional(),
  scorer: z.string(),
  digest: z.string(),
  mode: z.enum(["shadow", "enforce"]),
  says: SaysSchema,
  decidedBy: z.object({ step: Step, name: z.string().optional() }),
  require: z.array(Fact),
  never: z.array(Fact),
  judge: z.object({ votesNeeded: z.number(), votes: z.array(Vote) }).optional(),
  at: z.string(),
  record: Record,
  label: z.object({ answer: z.string(), miss: z.boolean() }).optional(),
});

/** An assessment this version cannot read is left out; the others are still shown. */
const TaskAssessments = z.object({
  assessments: z.array(Assessment.optional().catch(undefined)),
});

export type AssessmentData = z.infer<typeof Assessment>;

export function readAssessments(answer: unknown): readonly AssessmentData[] {
  const read = TaskAssessments.safeParse(answer);
  return read.success
    ? read.data.assessments.filter((one) => one !== undefined)
    : [];
}

const Source = z.object({ file: z.string(), line: z.number() });
const Row = z.object({
  task: z.string(),
  name: z.string(),
  gate: z.string(),
  at: z.string(),
  digest: z.string(),
  counted: z.boolean(),
  decidedBy: z.object({
    step: Step,
    name: z.string().optional(),
    votes: z.string().optional(),
  }),
  says: SaysSchema,
  answer: z.string().optional(),
  miss: z.boolean(),
});

const Policy = z.object({
  gate: z.string(),
  stage: z.string(),
  answers: z.array(z.string()),
  mode: z.enum(["shadow", "enforce"]),
  modeSource: Source,
  gateSource: Source,
  digest: z.string(),
  changedAt: z.string(),
  require: z.array(z.object({ name: z.string(), about: z.string() })),
  never: z.object({
    paths: z.array(z.string()),
    dependencyChange: z.boolean(),
    minDiffLines: z.number().nullable(),
  }),
  judge: z.object({
    scorer: z.string(),
    file: z.string(),
    votes: z.number(),
    model: z.string(),
    rubric: z.string(),
    source: Source,
  }),
  autoMerge: z.boolean(),
  record: Record,
  assessments: z.array(Row),
  total: z.number(),
  replay: z
    .object({
      at: z.string(),
      digest: z.string(),
      tasks: z.number(),
      wouldSkip: z.number(),
      byStep: z.array(
        z.object({
          step: z.union([z.literal(1), z.literal(2)]),
          tasks: z.number(),
          most: z.object({ name: z.string(), tasks: z.number() }).optional(),
        }),
      ),
    })
    .optional(),
});

export type PolicyData = z.infer<typeof Policy>;

/** The policy of a factory, or nothing where the answer is none this version can read. */
export function readPolicy(answer: unknown): PolicyData | undefined {
  const read = Policy.safeParse(answer);
  return read.success ? read.data : undefined;
}

const fact = ({ name, holds, detail }: z.infer<typeof Fact>): AssessFact => ({
  name,
  holds,
  words: detail,
});

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

const votesFor = (assessment: AssessmentData, says: Says) =>
  (assessment.judge?.votes ?? []).filter((vote) => vote.says === says).length;

/** How the judge voted: "3 of 3 no-person". */
function tally(assessment: AssessmentData): string {
  const { votes = [] } = assessment.judge ?? {};
  return `${votesFor(assessment, "no-person")} of ${votes.length} no-person`;
}

/**
 * The three steps in their order. A step after the one that sent the change to a person was not
 * asked. `full` shows each vote as a card, as a gate's form does; `short` as a line.
 */
export function stepsOf(
  assessment: AssessmentData,
  detail: "full" | "short",
): AssessStep[] {
  const { decidedBy, judge } = assessment;
  const stopped = assessment.says === "person" ? decidedBy.step : 4;
  const state = (step: number) =>
    step < stopped ? "pass" : step === stopped ? "person" : "skipped";
  const votes = judge?.votes ?? [];
  const models = [...new Set(votes.map(({ model }) => model))].join(", ");
  const full = detail === "full";
  const third: AssessStep =
    judge === undefined
      ? { name: "Judge", how: "not asked", state: "skipped", facts: [] }
      : full
        ? {
            name: "Judge",
            how: `${judge.votesNeeded} votes, all must say no-person`,
            state: state(3),
            facts: [],
            chip: { text: tally(assessment), says: assessment.says },
            note: "Reads the policy, the request, the diff and the facts above. Never the agents' own summaries.",
            votes: votes.map((vote, at) => ({
              name: `Vote ${at + 1}`,
              says: vote.says,
              took: seconds(vote.durationMs),
              words: vote.reason,
              by: `${vote.model} · new conversation`,
            })),
          }
        : {
            name: "Judge",
            how: `${tally(assessment)} · ${models}`,
            state: state(3),
            facts: votes.map((vote, at) => ({
              name: `vote ${at + 1}`,
              holds: vote.says === "no-person",
              words: vote.reason,
            })),
          };
  return [
    {
      name: "Preconditions",
      how: full ? "read from the log, no model" : "read from the log",
      state: state(1),
      facts: assessment.require.map(fact),
    },
    {
      name: "Always a person",
      how: full ? "rules over the diff, no model" : "rules over the diff",
      state: state(2),
      facts: assessment.never.map(fact),
    },
    third,
  ];
}

/** Why the policy said what it said, in one sentence under the verdict of a gate that still opens. */
function verdictNote(assessment: AssessmentData): string {
  if (assessment.says === "no-person")
    return "Shadow mode: you're asked anyway. All three steps say no person is needed for this change.";
  const { step, name } = assessment.decidedBy;
  const by = name === undefined ? `step ${step}` : `step ${step} (${name})`;
  return step === 3
    ? `The judge did not agree: ${tally(assessment)}. Any vote for a person means a person.`
    : `Stopped at ${by}: the later steps were not asked.`;
}

/** What `AssessmentPanel` shows of an assessment that only recorded. */
export const panelOf = (assessment: AssessmentData) => ({
  scorer: assessment.scorer,
  gate: assessment.gate,
  says: assessment.says,
  note: verdictNote(assessment),
  steps: stepsOf(assessment, "full"),
  labelled: assessment.record.labelled,
  needed: assessment.record.needed,
  missLimit: assessment.record.missLimitPercent,
});

/** What `NoPersonCard` shows of an assessment that kept its gate closed. */
export const noPersonOf = (assessment: AssessmentData, now: string) => ({
  gate: assessment.gate,
  scorer: assessment.scorer,
  votes: `${votesFor(assessment, "no-person")} of ${assessment.judge?.votes.length ?? 0} votes`,
  ago: ago(assessment.at, now),
  labelled: assessment.record.labelled,
  misses: assessment.record.misses,
  digest: assessment.digest,
  steps: stepsOf(assessment, "short"),
});

/** The assessment that kept a gate of the task closed: an enforcing one that said no person. */
export const keptClosed = (assessments: readonly AssessmentData[]) =>
  assessments.filter(
    ({ mode, says }) => mode === "enforce" && says === "no-person",
  );

/** The assessment to show in the form of an open gate: the last one of that gate that only recorded. */
export const recordedFor = (
  assessments: readonly AssessmentData[],
  gate: string,
) => assessments.findLast((one) => one.gate === gate && one.mode === "shadow");

function ago(at: string, now: string): string {
  const text = agoText(at, now);
  return text === "now" || text === "yesterday" || text === at
    ? text
    : `${text} ago`;
}

const share = (part: number, whole: number) =>
  whole <= 0 ? 0 : Math.round((100 * part) / whole);

/** Whether the record lets the policy keep a gate closed. */
export const isReady = ({ record }: PolicyData) =>
  record.labelled >= record.needed &&
  share(record.misses, record.noPersonCalls) <= record.missLimitPercent;

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** What is still missing, in words. */
function toGo(policy: PolicyData): string {
  const { labelled, needed } = policy.record;
  return labelled >= needed
    ? "enough answers"
    : `${plural(needed - labelled, "more answer")} to a ${policy.gate} gate`;
}

/** The four numbers over the record. */
export function statsOf(policy: PolicyData, now: string): PolicyStat[] {
  const { record } = policy;
  const missed = share(record.misses, record.noPersonCalls);
  return [
    {
      label: "Labelled samples",
      value: String(record.labelled),
      unit: `/ ${record.needed}`,
      note: toGo(policy),
    },
    {
      label: "Misses",
      value: String(record.misses),
      good:
        missed <= record.missLimitPercent
          ? `${missed}% of ${plural(record.noPersonCalls, "no-person call")}`
          : undefined,
      note: `limit ${record.missLimitPercent}% for enforce`,
    },
    {
      label: "Agreement",
      value: `${share(record.agreed, record.labelled)}%`,
      note: `${record.agreed} of ${plural(record.labelled, "label")} match the policy`,
    },
    {
      label: "Policy digest",
      value: policy.digest,
      mono: true,
      note: `changed ${ago(policy.changedAt, now)} · editing resets the record`,
    },
  ];
}

/** The two bars of the record, each against its limit; `small` as a row of settings words them. */
export function metersOf(
  policy: PolicyData,
  size: "large" | "small" = "large",
): PolicyMeter[] {
  const { record } = policy;
  const missed = share(record.misses, record.noPersonCalls);
  const within = missed <= record.missLimitPercent;
  const left = record.needed - record.labelled;
  const small = size === "small";
  return [
    {
      label: small ? "Labelled answers" : "Labelled samples",
      said: small
        ? `${record.labelled} / ${record.needed}`
        : `${record.labelled} of ${record.needed}`,
      share: share(record.labelled, record.needed),
      limit: 100,
      chip:
        left > 0
          ? { text: `${left} to go`, tone: "warn" }
          : { text: "Enough", tone: "ok" },
      note: small
        ? toGo(policy)
        : `Goal: ${record.needed} answers to a ${policy.gate} gate under digest ${policy.digest}`,
    },
    {
      label: "Misses",
      said: small
        ? `${record.misses} of ${record.noPersonCalls}`
        : `${record.misses} of ${plural(record.noPersonCalls, "no-person call")}`,
      // A bar with nothing in it still shows where it starts.
      share: Math.max(1, missed),
      limit: record.missLimitPercent,
      tone: within ? "ok" : "fail",
      chip: within
        ? { text: "Within limit", tone: "ok" }
        : { text: "Over the limit", tone: "fail" },
      note: small
        ? `limit ${record.missLimitPercent}% of no-person calls`
        : `Limit: at most ${record.missLimitPercent}% of no-person calls`,
    },
  ];
}

const STEP_NAMES = { 1: "Step 1", 2: "Step 2", 3: "Judge" } as const;

/** The rows of the record's table. A policy that asked for a person cannot have missed. */
export const rowsOf = (policy: PolicyData, now: string): PolicyRowData[] =>
  policy.assessments.map((row) => ({
    id: `${row.task}/${row.gate}/${row.at}`,
    name: row.name,
    when: ago(row.at, now),
    older: row.counted ? undefined : row.digest,
    gate: row.gate,
    by: [
      STEP_NAMES[row.decidedBy.step],
      row.decidedBy.votes ?? row.decidedBy.name,
    ]
      .filter((part) => part !== undefined)
      .join(" · "),
    says: row.says,
    answer: row.answer,
    miss: row.says === "person" || row.answer === undefined ? null : row.miss,
  }));

/** What `PolicyReplay` shows of the last replay; nothing where there was none. */
export function replayOf(policy: PolicyData, now: string) {
  const { replay } = policy;
  if (replay === undefined) return undefined;
  const need = replay.tasks - replay.wouldSkip;
  const sent = replay.byStep
    .map(({ step, tasks, most }) =>
      most === undefined
        ? `step ${step} sent ${tasks}`
        : `step ${step} sent ${tasks} (${most.tasks === tasks ? "all" : most.tasks} for ${most.name})`,
    )
    .join(", ");
  return {
    tasks: replay.tasks,
    wouldSkip: replay.wouldSkip,
    when: `Last replay ${ago(replay.at, now)} · digest ${replay.digest}`,
    note: `Of the ${need}: ${sent}. The ${replay.wouldSkip} still need the judge's votes.`,
  };
}

/** Where a setting is written: `factory.yaml:83`. Never a path of this machine. */
export const sourceText = (source: { file: string; line: number }) =>
  `${source.file.split("/").at(-1) ?? source.file}:${source.line}`;
