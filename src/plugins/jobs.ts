/**
 * Running the jobs a plugin registered (docs/plugins.md, "Jobs"). In the runner's pass for the
 * plugin, after its deliveries, each job that is due is asked for once with `jobs.run` and the
 * checkpoint it last returned; its records and its next checkpoint are kept in one step.
 *
 * The start of a run is kept before the plugin is asked, so a run that a stopped runner cut short
 * is seen as one that never ended, and is due at once. Its checkpoint is still the one before it.
 */
import { z } from "zod";
import { CredentialError } from "./credentials.js";
import { knownTasks } from "./deliverable.js";
import { messageOf, PluginError } from "./errors.js";
import { dueAt, knownJobs } from "./job-schedule.js";
import type { Pass, PassProcess, Started } from "./pass.js";
import type { JobDeclaration } from "./protocol.js";
import { checkJobAnswer } from "./records.js";

/** A run of a job that failed, as against a plugin that did not start. */
export class JobError extends PluginError {
  readonly job: string;

  constructor(job: string, why: string) {
    super(why);
    this.job = job;
  }
}

const known = ({ id, binding, options }: Pass) =>
  knownJobs(id, binding, options.env);

/** Those that are due. The ones whose last run failed come last, so they hold up no other. */
function dueOf(pass: Pass, jobs: readonly JobDeclaration[]): JobDeclaration[] {
  const states = pass.store.jobs.of(pass.id);
  const failed = (job: JobDeclaration) =>
    states.get(job.id)?.error === undefined ? 0 : 1;
  return jobs
    .filter(
      (job) => dueAt(job, states.get(job.id), pass.binding.at) <= pass.now(),
    )
    .toSorted((a, b) => failed(a) - failed(b));
}

/** When the next job of the plugin is due, in milliseconds; undefined when it has none. */
export function nextJobAt(pass: Pass): number | undefined {
  const jobs = known(pass) ?? [];
  if (jobs.length === 0) return undefined;
  const states = pass.store.jobs.of(pass.id);
  return Math.min(
    ...jobs.map((job) => dueAt(job, states.get(job.id), pass.binding.at)),
  );
}

async function runJob(
  { id, factory, store, options, now }: Pass,
  { plugin, connection, registered }: Started,
  { id: job }: JobDeclaration,
): Promise<void> {
  const checkpoint = store.jobs.of(id).get(job)?.checkpoint ?? null;
  store.jobs.start(id, job, new Date(now()).toISOString());
  try {
    const from = performance.now();
    const answer = await connection.request(
      "jobs.run",
      { job, checkpoint },
      z.json(),
      options.rule.jobMs,
    );
    const ms = Math.round(performance.now() - from);
    const checked = checkJobAnswer(answer, {
      plugin: plugin.manifest,
      views: registered.views,
      tasksAmong: (named) => knownTasks(factory, named, options.env),
    });
    const at = new Date(now()).toISOString();
    const run = { job, checkpoint: checked.checkpoint, at, ms };
    store.commitJob(id, run, checked.records);
  } catch (error) {
    // The runner ended it: nothing the job did.
    if (options.signal.aborted) throw error;
    throw new JobError(job, messageOf(error));
  }
}

/**
 * The plugin, started for the first of the jobs that are due. When a credential's source fails it
 * is that job which has failed; before the plugin ever started, no job of it is known by name.
 */
async function openForJob(
  { id, store, now, options }: Pass,
  child: PassProcess,
  job: JobDeclaration | undefined,
): Promise<Started> {
  try {
    return await child.open();
  } catch (error) {
    // The runner ended the command it waited for: nothing the source did.
    if (options.signal.aborted) throw error;
    if (!(error instanceof CredentialError) || job === undefined) throw error;
    store.jobs.start(id, job.id, new Date(now()).toISOString());
    throw new JobError(job.id, error.message);
  }
}

/** Runs each job of the plugin that is due, one after the other. Throws at the first that fails. */
export async function runJobs(pass: Pass, child: PassProcess): Promise<void> {
  const goesOn = () => !pass.options.signal.aborted && pass.enabled();
  // A plugin that never started for this factory is started to learn which jobs it has.
  const jobs = known(pass);
  const waiting = jobs === undefined ? undefined : dueOf(pass, jobs);
  if (waiting?.length === 0) return;
  if (!goesOn()) return;
  const started = await openForJob(pass, child, waiting?.[0]);
  for (const job of dueOf(pass, started.registered.jobs)) {
    if (!goesOn()) return;
    await runJob(pass, started, job);
  }
}
