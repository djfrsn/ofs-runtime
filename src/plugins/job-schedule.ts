/**
 * When a job is due (docs/plugins.md, "Jobs"), as the runner decides it and as `ofs plugin list`
 * and `doctor` say it. Nothing here starts a plugin.
 */
import { readStore } from "./extension-store.js";
import type { JobState } from "./job-table.js";
import type { JobDeclaration } from "./protocol.js";
import { readLastRun, type PluginBinding } from "./store.js";

const MINUTE_MS = 60_000;
const UNITS = [
  ["d", 24 * 60 * MINUTE_MS],
  ["h", 60 * MINUTE_MS],
  ["m", MINUTE_MS],
] as const;

/** `15m`, `6h` or `1d`, checked when it was declared, in milliseconds. */
function intervalMs(interval: string): number {
  const unit = UNITS.find(([letter]) => interval.endsWith(letter));
  return Number.parseInt(interval, 10) * (unit?.[1] ?? MINUTE_MS);
}

/**
 * Since or from when a job is due, in milliseconds: when the plugin was enabled if it has not
 * been started since, at once if its last run failed or never ended, else an interval after its
 * last start.
 */
export function dueAt(
  job: JobDeclaration,
  state: JobState | undefined,
  enabledAt: string,
): number {
  const enabled = Date.parse(enabledAt);
  if (state === undefined) return enabled;
  const started = Date.parse(state.startedAt);
  if (started < enabled) return enabled;
  const worked = state.endedAt !== undefined && state.error === undefined;
  return worked ? started + intervalMs(job.interval) : started;
}

/** One job of a plugin for one factory, as `ofs plugin list` and `doctor` give it. */
export interface JobReport extends JobDeclaration {
  /** `unfinished`: it runs now, or its runner was stopped before it had answered. */
  readonly outcome: "never" | "worked" | "failed" | "unfinished";
  readonly startedAt?: string;
  readonly endedAt?: string;
  /** Of a run that worked: how long it took to answer. */
  readonly ms?: number;
  /** Of a run that failed: why. */
  readonly error?: string;
  /** When it is due; in the past when it waits for a runner. Absent while the plugin is paused. */
  readonly due?: string;
}

/** The last run of a job: when it was, and how it ended. */
function lastRunOf(
  state: JobState | undefined,
): Omit<JobReport, "id" | "interval"> {
  if (state === undefined) return { outcome: "never" };
  const { startedAt, endedAt, ms, error } = state;
  if (endedAt === undefined) return { outcome: "unfinished", startedAt };
  if (error !== undefined)
    return { outcome: "failed", startedAt, endedAt, error };
  const worked = { outcome: "worked", startedAt, endedAt } as const;
  return ms === undefined ? worked : { ...worked, ms };
}

/**
 * The jobs the plugin registered when it last started for the binding's factory; undefined when it
 * never did. None without the permission: what it registered before it was enabled without
 * `jobs:sync` is not run any more.
 */
export function knownJobs(
  plugin: string,
  { factory, permissions }: PluginBinding,
  env: NodeJS.ProcessEnv,
): readonly JobDeclaration[] | undefined {
  if (!permissions.includes("jobs:sync")) return [];
  return readLastRun(plugin, factory.id, env)?.registered?.jobs;
}

/** How each job of the plugin stands for the binding's factory. */
export function jobReports(
  plugin: string,
  binding: PluginBinding,
  env: NodeJS.ProcessEnv,
): JobReport[] {
  const factory = binding.factory.id;
  const jobs = knownJobs(plugin, binding, env) ?? [];
  if (jobs.length === 0) return [];
  const kept = readStore(factory, env, (store) => ({
    states: store.jobs.of(plugin),
    plugin: store.delivery(plugin),
  }));
  return jobs.map((job) => {
    const state = kept?.states.get(job.id);
    const report = { ...job, ...lastRunOf(state) };
    if (kept?.plugin.pausedAt !== undefined) return report;
    // A plugin that failed is not started before its wait is over, whatever is due.
    const due = Math.max(
      dueAt(job, state, binding.at),
      kept?.plugin.retryAt ?? 0,
    );
    return { ...report, due: new Date(due).toISOString() };
  });
}
