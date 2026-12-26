/**
 * What the Blueprint reads: the map of one factory, as its files are (`/api/factory/<id>`), then
 * where its tasks are (`/api/factory/<id>/live`), and for a chosen stage the tasks that entered it
 * last (`?stage=`). The drawing needs the first alone; the other two fill places that are held
 * for them. A schema names the fields that are used here.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { CALLED } from "../../data/title.ts";

const Edge = z.object({
  to: z.string(),
  when: z.string().optional(),
  /** It is taken when the condition of no other held. */
  fallback: z.boolean().optional(),
});

const Gate = z.object({
  name: z.string(),
  opens: z.enum(["always", "when", "openIf", "requested"]),
  when: z.string().optional(),
  openIf: z.string().optional(),
  prompt: z.string(),
  outputs: z.string(),
  answers: z.array(z.string()).optional(),
  /** Its answer decides where the task goes. */
  picksRoute: z.boolean().optional(),
  // A name, looked up where it is drawn: one this page does not know yet is drawn as none.
  icon: z.string().optional(),
  tint: z.string().optional(),
});

const Stage = z.object({
  name: z.string(),
  displayName: z.string().optional(),
  description: z.string().optional(),
  scope: z.string(),
  kind: z.enum(["leaf", "scope"]),
  worker: z.string(),
  adapter: z.string(),
  model: z.string(),
  reasoningLevel: z.string().optional(),
  session: z.enum(["inline", "child"]),
  conversation: z.enum(["worker", "fresh"]),
  maxVisits: z.number(),
  maxAttempts: z.number(),
  gates: z.array(Gate),
  checks: z.array(
    z.object({ name: z.string(), run: z.string(), timeoutSeconds: z.number() }),
  ),
  to: z.array(Edge),
  /** The ways the runtime itself may take, beside `to`. */
  otherRoutes: z
    .array(
      z.object({
        by: z.enum(["limit", "rework", "replan"]),
        to: z.string(),
        when: z.string(),
      }),
    )
    .optional(),
  prompt: z.string(),
  inputs: z.string().optional(),
  outputs: z.string().optional(),
  review: z.object({ maxDiffBytes: z.number() }).optional(),
  icon: z.string().optional(),
  tint: z.string().optional(),
  /** The name of the group it is drawn in, as the factory's file gives it. */
  group: z.string().optional(),
  /** Set for a review stage: its reviewer is chosen for each task. */
  reviewers: z.unknown().optional(),
  proofPlan: z.object({ gate: z.string() }).optional(),
  collectsEvidence: z.boolean().optional(),
  importedFrom: z.string().optional(),
});

const Scope = z.object({
  name: z.string(),
  worker: z.string(),
  start: z.array(Edge),
  stages: z.array(z.string()),
  depth: z.number(),
});

const Diagnostic = z.object({
  code: z.string(),
  severity: z.enum(["error", "warning"]),
  message: z.string(),
  file: z.string().optional(),
  pointer: z.string().optional(),
});

const FactoryMap = z.object({
  factory: z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
  }),
  /** Absent when the factory's files do not load or do not validate. */
  blueprint: z
    .object({ scopes: z.array(Scope), stages: z.array(Stage) })
    .optional(),
  components: z.array(
    z.object({ kind: z.string(), ref: z.string(), version: z.string() }),
  ),
  diagnostics: z.array(Diagnostic),
  // What this machine lacks to run the factory. Each list is optional: an older server says less.
  readiness: z.object({
    canRun: z.boolean(),
    unmappedRoles: z
      .array(z.object({ role: z.string(), workers: z.array(z.string()) }))
      .default([]),
    missingAdapters: z
      .array(z.object({ adapter: z.string(), workers: z.array(z.string()) }))
      .default([]),
    missingCheckouts: z
      .array(
        z.object({
          repository: z.string(),
          reason: z.string(),
          command: z.string(),
        }),
      )
      .default([]),
    renamed: z
      .object({ registeredAs: z.string(), nowNamed: z.string() })
      .optional(),
    other: z.array(z.string()).default([]),
  }),
});

const Status = z.string();

const Live = z.object({
  now: z.string(),
  stages: z.record(
    z.string(),
    z.object({
      here: z.number(),
      entries: z.number(),
      tasks: z.number().optional(),
    }),
  ),
  positions: z.array(
    z.object({
      id: z.string(),
      ...CALLED,
      title: z.string(),
      status: Status,
      stage: z.string(),
      since: z.string().optional(),
    }),
  ),
  visits: z.array(
    z.object({
      taskId: z.string(),
      ...CALLED,
      title: z.string(),
      status: Status,
      visit: z.number(),
      at: z.string(),
    }),
  ),
});

export type FactoryMapData = z.infer<typeof FactoryMap>;
export type BlueprintData = NonNullable<FactoryMapData["blueprint"]>;
export type StageData = z.infer<typeof Stage>;
export type GateData = z.infer<typeof Gate>;
export type DiagnosticData = z.infer<typeof Diagnostic>;
export type LiveData = z.infer<typeof Live>;

async function read<T>(
  ask: Ask,
  path: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const reply = await ask(path);
  if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
  return schema.parse(await reply.json());
}

const pathOf = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}`;

/** The factory's files change without an event: the map is read again when the page is opened. */
export const mapQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["blueprint", factory],
    queryFn: () => read(ask, pathOf(factory), FactoryMap),
  });

/** Where the tasks are, and how often each stage was entered. */
export const liveQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["blueprint", factory, "live"],
    queryFn: () => read(ask, `${pathOf(factory)}/live`, Live),
    meta: { follows: [{ factory, kind: "tasks" }] },
  });

/** The tasks that entered `stage` last. */
export const visitsQuery = (ask: Ask, factory: string, stage: string) =>
  queryOptions({
    queryKey: ["blueprint", factory, "visits", stage],
    queryFn: async () => {
      const path = `${pathOf(factory)}/live?stage=${encodeURIComponent(stage)}`;
      return (await read(ask, path, Live)).visits;
    },
    meta: { follows: [{ factory, kind: "tasks" }] },
  });
