/**
 * Runs the pull request outcomes example (examples/plugins/pull-request-outcomes) in the test's own
 * process, with a clock the test moves and made-up GitHub answers. What stands around it is the
 * host's own: the check of its declarations and of its answers, and the extension store, from
 * which it reads its records and which keeps them with its checkpoint in one step. As in the host,
 * it is started anew for each delivery and each job, so it remembers nothing in between.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { outcomes } from "../../examples/plugins/pull-request-outcomes/src/outcomes.js";
import type { Json } from "../../src/model/types.js";
import {
  measureNumber,
  type MeasureNumber,
  type TaskValue,
} from "../../src/numbers/index.js";
import { checkDeclarations } from "../../src/plugins/declarations.js";
import {
  ExtensionStore,
  extensionStoreFile,
} from "../../src/plugins/extension-store.js";
import { manifestSchema } from "../../src/plugins/manifest.js";
import { checkQuery } from "../../src/plugins/own-records.js";
import type {
  Declarations,
  JobAnswer,
  MeasureDeclaration,
  MeasureRecord,
  Observation,
  PluginRecord,
  SignalRecord,
} from "../../src/plugins/protocol.js";
import { checkAnswer, checkJobAnswer } from "../../src/plugins/records.js";
import type { PluginContext, PluginJob } from "../../src/plugins/sdk/index.js";
import type { PublishedEvent } from "../../src/published/events.js";
import { present } from "../runtime/helpers.js";
import { type MadeUpGitHub, TOKEN } from "./made-up-github.js";

export const OUTCOMES = "example.pull-request-outcomes";
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** A measure's name without the plugin's id. */
type Name =
  | "opened"
  | "shipped"
  | "abandoned"
  | "request-to-open"
  | "open-to-first-review"
  | "first-review-to-shipped"
  | "reverted";

type Handler = Parameters<PluginContext["events"]["subscribe"]>[1];

/** One start of the plugin: its declarations as the host accepted them, and its functions. */
interface Started {
  readonly declared: Declarations;
  readonly handlers: ReadonlyMap<string, Handler>;
  readonly job: PluginJob;
}

const MANIFEST = manifestSchema.parse(
  JSON.parse(
    readFileSync(
      new URL(
        "../../examples/plugins/pull-request-outcomes/ofs-plugin.json",
        import.meta.url,
      ),
      "utf8",
    ),
  ),
);

interface HostOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly factory: string;
  readonly github: MadeUpGitHub;
  readonly now: number;
}

export class OutcomesHost {
  /** The time, in milliseconds. */
  now: number;
  token = TOKEN;
  address = "https://github.com";
  /** The most events of one delivery, as the runner hands them over. */
  readonly batch = 50;
  private readonly options: HostOptions;
  private readonly store: ExtensionStore;
  private readonly known = new Set<string>();

  constructor(options: HostOptions) {
    this.options = options;
    this.now = options.now;
    mkdirSync(dirname(extensionStoreFile(options.factory, options.env)), {
      recursive: true,
    });
    this.store = ExtensionStore.open(options.factory, options.env);
  }

  close(): void {
    this.store.close();
  }

  start(): Started {
    const handlers = new Map<string, Handler>();
    const jobs: PluginJob[] = [];
    const measures: MeasureDeclaration[] = [];
    const ctx: PluginContext = {
      factory: { id: this.options.factory, name: "made-up" },
      permissions: MANIFEST.permissions,
      settings: { address: this.address },
      credentials: { token: this.token },
      records: {
        read: async (query) =>
          this.store.own.page(
            OUTCOMES,
            // As it arrives in a message: a field that is undefined is left out.
            checkQuery(JSON.parse(JSON.stringify(query ?? {}))),
          ),
      },
      events: {
        subscribe: (type, handler) => void handlers.set(type, handler),
      },
      jobs: { register: (job) => void jobs.push(job) },
      views: { register: () => undefined },
      measures: { register: (measure) => void measures.push(measure) },
    };
    outcomes(ctx, { now: () => this.now, fetch: this.options.github.fetch });
    const declared = checkDeclarations(
      {
        events: [...handlers.keys()],
        jobs: jobs.map(({ id, interval }) => ({ id, interval })),
        views: [],
        measures,
      },
      MANIFEST,
    );
    return { declared, handlers, job: present(jobs[0], "its job") };
  }

  /** Delivers events as the host does, in batches. Gives the most records one event brought. */
  async deliver(events: readonly PublishedEvent[]): Promise<number> {
    let most = 0;
    for (let at = 0; at < events.length; at += this.batch) {
      const batch = events.slice(at, at + this.batch);
      const { handlers, declared } = this.start();
      const records: PluginRecord[] = [];
      for (const event of batch) {
        this.known.add(event.task.id);
        const given = [(await handlers.get(event.type)?.(event)) ?? []].flat();
        most = Math.max(most, given.length);
        records.push(...given);
      }
      const kept = checkAnswer(
        { records },
        { plugin: MANIFEST, declared, events: batch },
      );
      this.store.commit(
        OUTCOMES,
        { cursor: "c", events: batch.length, ms: 1, skipped: [] },
        kept,
      );
    }
    return most;
  }

  /** What the job kept last. */
  checkpoint(): Json {
    return this.store.jobs.of(OUTCOMES).get("look")?.checkpoint ?? null;
  }

  /** Runs the job and does not keep what it answers: as when the runner is stopped before that. */
  async runUnkept(): Promise<JobAnswer> {
    return this.start().job.run(this.checkpoint());
  }

  /** One run of the job, checked and kept as the host does. Gives how many records it answered. */
  async run(): Promise<number> {
    const { declared, job } = this.start();
    const at = new Date(this.now).toISOString();
    this.store.jobs.start(OUTCOMES, job.id, at);
    const answer = await job.run(this.checkpoint());
    const { records, checkpoint } = checkJobAnswer(
      JSON.parse(JSON.stringify(answer)),
      {
        plugin: MANIFEST,
        declared,
        tasksAmong: (named) =>
          new Set(named.filter((task) => this.known.has(task))),
      },
    );
    this.store.commitJob(
      OUTCOMES,
      { job: job.id, checkpoint, at, ms: 1 },
      records,
    );
    return records.length;
  }

  /**
   * Runs the job each quarter of an hour until a run neither says anything new nor gets any
   * further. Gives how many records each answered.
   */
  async runAll(): Promise<number[]> {
    const counts: number[] = [];
    let before: string;
    do {
      if (counts.length > 100) throw new Error("the job never comes to rest");
      before = JSON.stringify(this.checkpoint());
      counts.push(await this.run());
      this.now += 15 * MINUTE;
    } while (
      counts.at(-1) !== 0 ||
      before !== JSON.stringify(this.checkpoint())
    );
    return counts;
  }

  private records(): readonly PluginRecord[] {
    return this.store.records({ plugin: OUTCOMES }).map((one) => one.record);
  }

  /** The record of a measure for a task. */
  value(name: Name, task: string): MeasureRecord | undefined {
    return this.measures(name).find((record) => record.task === task);
  }

  private measures(name: Name): MeasureRecord[] {
    return this.records().filter(
      (record): record is MeasureRecord =>
        record.record === "measure" && record.measure === `${OUTCOMES}/${name}`,
    );
  }

  /** The number of a measure over every task, as Metrics makes it. */
  number(name: Name): MeasureNumber {
    const { declared } = this.start();
    const measure = present(
      declared.measures?.find(({ id }) => id === `${OUTCOMES}/${name}`),
      name,
    );
    const entries = this.measures(name).map(
      ({ task, time, value }): TaskValue => ({
        task,
        at: Date.parse(time),
        value: value ?? null,
      }),
    );
    return measureNumber(entries, measure.aggregate, {
      from: 0,
      to: Number.MAX_SAFE_INTEGER,
    });
  }

  /** What it gave `ofs improve`, oldest first. */
  signals(): SignalRecord[] {
    return this.records().filter(
      (record): record is SignalRecord => record.record === "signal",
    );
  }

  /** The rows of a task's timeline, oldest first. */
  rows(task: string): Observation[] {
    return this.records().filter(
      (record): record is Observation =>
        record.record === "observation" && record.task === task,
    );
  }
}

const envelope = (type: string, task: string, time: string) => ({
  id: `${type}/1/${task}/${time}`,
  time,
  factory: { id: "made-up", name: "made-up" },
  task: { id: task },
});

/** The request of a task. */
export const created = (task: string, time: string): PublishedEvent => ({
  ...envelope("task.created", task, time),
  type: "task.created",
  version: 1,
  started: {},
});

/** A delivery of `owner/name#number` by a task. */
export function delivered(
  task: string,
  time: string,
  pull: string,
  revision = 1,
): PublishedEvent {
  const [repository = "", number = ""] = pull.split("#");
  return {
    ...envelope("task.delivered", task, time),
    type: "task.delivered",
    version: 1,
    delivery: { id: `d/${task}/${pull}`, revision },
    pullRequest: {
      url: `https://github.com/${repository}/pull/${number}`,
      number: Number(number),
    },
    repository,
    headCommit: "0".repeat(40),
    targetBranch: "main",
  };
}
