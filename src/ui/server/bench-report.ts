/**
 * A benchmark run's `report.json`, read defensively for the Measure view. The file may come from
 * another version of the runtime, or be half-written: every field the view shows is read on its
 * own, and a field that is missing or of another kind reads as absent (a text), null (a measure),
 * zero (a count) or empty (a list or an object), never as a reason to refuse the whole report.
 * Only a file that is not a JSON object at all is not a report.
 */
import { z } from "zod";
import type { Json } from "../../model/types.js";
import { benchVerdict } from "./bench-verdict.js";
import {
  flag,
  lenientList,
  lenientObject,
  optionalText as text,
} from "./lenient.js";

/** A finite number, or null. */
const measure = z.number().nullable().catch(null);
/** A finite number, or 0. */
const count = z.number().catch(0);

const usage = lenientObject(z.object({ costUsd: measure }));

const override = lenientObject(
  z.object({
    worker: text,
    model: text,
    harness: lenientObject(z.object({ type: text, model: text })),
  }),
);

const judge = lenientObject(
  z.object({ graded: flag, label: text, notRun: text, usage }),
);

const trial = lenientObject(
  z.object({
    configuration: text,
    task: text,
    trial: count,
    outcome: text,
    ran: flag,
    reason: text,
    durationMs: measure,
    timedOut: flag,
    usage,
    judge,
    checks: lenientList(lenientObject(z.object({ timedOut: flag }))),
    limits: lenientObject(z.object({ agentSeconds: measure })),
  }),
);

const configurationSummary = lenientObject(
  z.object({
    configuration: text,
    overrides: lenientList(override),
    trials: count,
    ran: count,
    pass: count,
    fail: count,
    codePassRate: measure,
    cost: lenientObject(z.object({ reported: count, usd: measure })),
    meanDurationMs: measure,
    notRunReason: text,
  }),
);

const suite = lenientObject(
  z.object({
    name: text,
    slug: text,
    target: lenientObject(z.object({ kind: text, worker: text, stage: text })),
  }),
);

const benchReport = z.object({
  suite,
  configurations: lenientList(z.unknown()),
  tasks: lenientList(lenientObject(z.object({ slug: text, title: text }))),
  trials: lenientList(trial),
  summary: lenientList(configurationSummary),
  trialsPerTask: count,
  startedAt: text,
  endedAt: text,
  judgeModel: text,
  run: lenientObject(
    z.object({
      factory: lenientObject(z.object({ commit: text, branch: text })),
    }),
  ),
  verdict: benchVerdict.optional().catch(undefined),
});

export type BenchReport = z.infer<typeof benchReport>;
export type BenchReportTrial = z.infer<typeof trial>;
export type BenchReportSummary = z.infer<typeof configurationSummary>;
export type BenchReportOverride = z.infer<typeof override>;
export type BenchReportTarget = BenchReport["suite"]["target"];

/** The report in a parsed `report.json`, or undefined when the file holds no JSON object. */
export function readBenchReport(json: Json): BenchReport | undefined {
  const parsed = benchReport.safeParse(json);
  return parsed.success ? parsed.data : undefined;
}

/** A report with nothing in it: what a run whose file cannot be read shows. */
export const EMPTY_REPORT: BenchReport = benchReport.parse({});
