/**
 * What the Workers page reads. The workers are the map's (`/api/factory/<id>`), which the Blueprint
 * reads too: nothing is asked for twice in another form. What each worker did in 30 days is the
 * numbers' split by worker (`/api/numbers`), the tasks are the task list's (`/api/tasks`), and a
 * worker's file is the factory's own (`/api/factory/<id>/file`). A schema names only the fields
 * that are used here.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";

const Stage = z.object({
  name: z.string(),
  description: z.string().optional(),
  kind: z.enum(["leaf", "scope"]),
  worker: z.string(),
  conversation: z.string().optional(),
  icon: z.string().optional(),
  tint: z.string().optional(),
  review: z.unknown().optional(),
});

const Worker = z.object({
  id: z.string(),
  local: z.boolean(),
  role: z.string(),
  description: z.string().optional(),
  declaredRole: z.string().optional(),
  roleMapped: z.boolean().optional(),
  adapter: z.string(),
  model: z.string(),
  reasoningLevel: z.string().optional(),
  sharedBase: z.string().optional(),
  runs: z.array(z.string()),
});

const Rule = z.object({
  action: z.enum(["allow", "deny"]),
  from: z.string(),
  kinds: z.array(z.string()).optional(),
  location: z.string().optional(),
  commands: z.array(z.string()).optional(),
  tools: z.array(z.string()).optional(),
  paths: z.array(z.string()).optional(),
  under: z.array(z.string()).optional(),
  reason: z.string().optional(),
});

const Diagnostic = z.object({
  code: z.string(),
  severity: z.string(),
  message: z.string(),
  file: z.string().optional(),
});

const FactoryMap = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  factory: z.object({ id: z.string(), name: z.string() }),
  blueprint: z.object({ stages: z.array(Stage) }).optional(),
  workers: z.array(Worker),
  permissions: z
    .object({ default: z.enum(["allow", "deny"]), rules: z.array(Rule) })
    .optional(),
  diagnostics: z.array(Diagnostic),
});

const Measure = z.object({ value: z.number().nullable() });

const Numbers = z.object({
  groups: z.array(
    z.object({
      /** The worker's id. */
      key: z.string(),
      /** Every task of it that ended in the range, however it ended. */
      tasks: z.number(),
      cost: z.object({
        /** Of the completed tasks that reported a cost, which are the tasks behind it. */
        median: Measure.extend({ tasks: z.array(z.string()) }),
        /**
         * Turns of the completed tasks that reported no cost, and the tasks they are of: where one
         * of those is behind the median, the median is a lower bound.
         */
        turnsNotReported: Measure.extend({ tasks: z.array(z.string()) }),
      }),
    }),
  ),
});

const Tasks = z.object({
  now: z.string(),
  tasks: z.array(
    z.object({
      id: z.string(),
      name: z.string().optional(),
      title: z.string(),
      status: z.string(),
      stage: z.string().optional(),
      createdAt: z.string(),
      statusSince: z.string().optional(),
      cost: z.object({ usd: z.number().nullable() }),
    }),
  ),
});

const File = z.object({
  name: z.string(),
  lines: z.number(),
  text: z.string(),
});

export type MapData = z.infer<typeof FactoryMap>;
export type WorkerData = z.infer<typeof Worker>;
export type StageData = z.infer<typeof Stage>;
export type RuleData = z.infer<typeof Rule>;
export type NumbersData = z.infer<typeof Numbers>;
export type TasksData = z.infer<typeof Tasks>;
export type TaskData = TasksData["tasks"][number];
export type FileData = z.infer<typeof File>;

/** A file the server does not show, with what it said of it. */
export class Refused extends Error {
  readonly status: number;
  constructor(status: number, said: string) {
    super(said);
    this.status = status;
  }
}

async function read<T>(
  ask: Ask,
  path: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const reply = await ask(path);
  if (!reply.ok) {
    const said = z
      .object({ error: z.string() })
      .safeParse(await reply.json().catch(() => null));
    throw new Refused(
      reply.status,
      said.success ? said.data.error : `${path} answered ${reply.status}`,
    );
  }
  return schema.parse(await reply.json());
}

const factoryPath = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}`;

/** The factory's files change without an event: they are read again when the page is opened. */
export const mapQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["workers", factory],
    queryFn: () => read(ask, factoryPath(factory), FactoryMap),
  });

/** What each worker did in the last 30 days: a task is its last stage turn's worker's. */
export const numbersQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["workers", factory, "numbers"],
    queryFn: () =>
      read(
        ask,
        `/api/numbers?factory=${encodeURIComponent(factory)}&range=30d&split=worker`,
        Numbers,
      ),
    meta: { follows: [{ factory, kind: "tasks" as const }] },
  });

export const tasksQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["workers", factory, "tasks"],
    queryFn: () =>
      read(ask, `/api/tasks?factory=${encodeURIComponent(factory)}`, Tasks),
    meta: { follows: [{ factory, kind: "tasks" as const }] },
  });

/** The file a worker of this factory is written in, by its name among the factory's files. */
export const workerFile = (worker: string) => `workers/${worker}/worker.md`;

export const fileQuery = (ask: Ask, factory: string, name: string) =>
  queryOptions({
    queryKey: ["workers", factory, "file", name],
    queryFn: () =>
      read(
        ask,
        `${factoryPath(factory)}/file?name=${encodeURIComponent(name)}`,
        File,
      ),
    // A file that is refused is refused again: asking once more says nothing new.
    retry: false,
  });
