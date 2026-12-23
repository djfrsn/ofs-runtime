/**
 * What the first-run pages read: what this machine is set up as (`GET /api/doctor`), and one
 * factory with what it lacks to run here (`GET /api/factory/<id>`). Each schema names the fields
 * these pages use and no more. Nothing here is asked again by time: an act, and the button that
 * checks again, say when.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../data/reads.ts";

const Agent = z.object({
  type: z.string(),
  program: z.boolean(),
  chosen: z.boolean(),
  setUp: z.boolean(),
});

const Machine = z.object({
  config: z.enum(["ok", "invalid"]),
  runtime: z.object({
    version: z.string(),
    home: z.enum(["OFS_HOME", "default"]),
  }),
  runner: z.object({ alive: z.boolean(), pid: z.number().optional() }),
  harness: z
    .object({
      type: z.string(),
      source: z.enum(["configured", "env", "detected", "default"]),
      by: z.string().optional(),
      usable: z.boolean(),
    })
    .optional(),
  agents: z.array(Agent),
  roles: z.array(
    z.object({
      role: z.string(),
      adapter: z.string(),
      model: z.string().optional(),
    }),
  ),
  factories: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type Machine = z.infer<typeof Machine>;
export type Agent = z.infer<typeof Agent>;

const Edge = z.object({ to: z.string() });

const Stage = z.object({
  name: z.string(),
  scope: z.string(),
  kind: z.enum(["leaf", "scope"]),
  worker: z.string(),
  gates: z.array(z.object({ name: z.string() })),
  to: z.array(Edge),
});

const Scope = z.object({
  name: z.string(),
  worker: z.string(),
  start: z.array(Edge),
  stages: z.array(z.string()),
  depth: z.number(),
});

const Factory = z.object({
  factory: z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().optional(),
  }),
  blueprint: z
    .object({ scopes: z.array(Scope), stages: z.array(Stage) })
    .optional(),
  diagnostics: z.array(
    z.object({ severity: z.enum(["error", "warning"]), message: z.string() }),
  ),
  readiness: z.object({
    canRun: z.boolean(),
    unmappedRoles: z
      .array(z.object({ role: z.string(), workers: z.array(z.string()) }))
      .default([]),
    missingAdapters: z
      .array(z.object({ adapter: z.string(), workers: z.array(z.string()) }))
      .default([]),
    missingCheckouts: z
      .array(z.object({ repository: z.string(), reason: z.string() }))
      .default([]),
    renamed: z
      .object({ registeredAs: z.string(), nowNamed: z.string() })
      .optional(),
    other: z.array(z.string()).default([]),
  }),
});
export type Factory = z.infer<typeof Factory>;
export type Blueprint = NonNullable<Factory["blueprint"]>;

/** The repositories of each factory, as the overview names them. */
const Cards = z.object({
  factories: z.array(
    z.object({ id: z.string(), repositories: z.array(z.string()) }),
  ),
});

async function read<Schema extends z.ZodType>(
  ask: Ask,
  path: string,
  schema: Schema,
): Promise<z.infer<Schema>> {
  const reply = await ask(path);
  if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
  return schema.parse(await reply.json());
}

/** Read again after every act of these pages. */
export const SETUP_KEY = "setup";

export const machineQuery = (ask: Ask) =>
  queryOptions({
    queryKey: [SETUP_KEY, "machine"],
    queryFn: () => read(ask, "/api/doctor", Machine),
  });

export const factoryQuery = (ask: Ask, id: string) =>
  queryOptions({
    queryKey: [SETUP_KEY, "factory", id],
    queryFn: () => read(ask, `/api/factory/${encodeURIComponent(id)}`, Factory),
  });

/** The repositories a factory declares, by name; undefined for a factory the overview has not. */
export const repositoriesQuery = (ask: Ask, id: string) =>
  queryOptions({
    queryKey: [SETUP_KEY, "repositories", id],
    queryFn: async () =>
      (await read(ask, "/api/overview", Cards)).factories.find(
        (one) => one.id === id,
      )?.repositories ?? null,
  });
