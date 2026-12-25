/**
 * What the Settings page reads: `/api/doctor`, what this machine is set up as, which names no
 * folder of it and holds no value of a variable; `/api/themes`, the themes the server has; of
 * `/api/improve` the two numbers of `x-ofs.improve`; `/api/factory/<id>/landing`, how the
 * factory's file says its changes land; `/api/factory/<id>/source`, the commit in use and the
 * limits of a turn; and of `/api/tasks` those an agent session started. What it changes is sent by
 * `acts.ts`.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { CALLED } from "../../data/title.ts";
import { StartedBy } from "../../data/start.ts";
import { servedThemes } from "../../theme/theme.ts";

const Target = z.object({
  adapter: z.string(),
  model: z.string().optional(),
  modelBy: z.string().optional(),
  reasoningLevel: z.string().optional(),
});

const Agent = z.object({
  type: z.string(),
  program: z.boolean(),
  chosen: z.boolean(),
  setUp: z.boolean(),
  credential: z
    .object({
      used: z.string().optional(),
      metered: z.boolean(),
      notPassed: z.array(z.string()),
    })
    .optional(),
  models: z
    .object({
      by: z.string().optional(),
      implementer: z.string().optional(),
      reviewer: z.string().optional(),
      other: z.string().optional(),
    })
    .optional(),
});

const Role = Target.extend({
  role: z.string(),
  from: z.enum(["config", "default"]),
  escalation: z
    .object({ adapter: z.string().optional(), model: z.string() })
    .optional(),
  candidates: z.array(Target).optional(),
});

const Delegate = z.object({
  name: z.string(),
  gates: z.array(
    z.object({
      factory: z.string(),
      gate: z.string(),
      stage: z.string().optional(),
      answers: z.array(z.string()).optional(),
    }),
  ),
  accept: z.array(z.string()),
  commands: z.array(
    z.object({ factory: z.string(), commands: z.array(z.string()) }),
  ),
});

const Folder = z.discriminatedUnion("in", [
  z.object({ in: z.literal("home"), path: z.string() }),
  z.object({
    in: z.literal("repository"),
    repository: z.string(),
    path: z.string(),
  }),
  z.object({ in: z.literal("elsewhere") }),
]);

const Registered = z.object({
  id: z.string(),
  name: z.string(),
  branch: z.string().optional(),
  folder: Folder,
  limit: z.number().optional(),
});

/** As `src/ui/server/api/doctor-types.ts` gives it; what a newer server adds is left unread. */
const Doctor = z.object({
  now: z.string(),
  config: z.enum(["ok", "invalid"]),
  runtime: z.object({
    version: z.string(),
    home: z.enum(["OFS_HOME", "default"]),
  }),
  runner: z.object({
    alive: z.boolean(),
    pid: z.number().optional(),
    startedAt: z.string().optional(),
    slotsUsed: z.number(),
  }),
  harness: z
    .object({
      type: z.string(),
      source: z.enum(["configured", "env", "detected", "default"]),
      by: z.string().optional(),
      usable: z.boolean(),
    })
    .optional(),
  agents: z.array(Agent),
  roles: z.array(Role),
  otherRoles: Target.optional(),
  limits: z.object({ parallelRuns: z.number() }).optional(),
  delegates: z.array(Delegate),
  factories: z.array(Registered),
});

export type DoctorData = z.infer<typeof Doctor>;
export type AgentData = z.infer<typeof Agent>;
export type RoleData = z.infer<typeof Role>;
export type TargetData = z.infer<typeof Target>;
export type DelegateData = z.infer<typeof Delegate>;
export type RegisteredData = z.infer<typeof Registered>;

export const DOCTOR_PATH = "/api/doctor";

/** A runner that stops writes no event: asked again by time, as the frame asks for the overview. */
const RUNNER_MS = 30_000;

export const doctorQuery = (ask: Ask) =>
  queryOptions({
    queryKey: ["doctor"],
    queryFn: async (): Promise<DoctorData> => {
      const reply = await ask(DOCTOR_PATH);
      if (!reply.ok) throw new Error(`${DOCTOR_PATH} answered ${reply.status}`);
      return Doctor.parse(await reply.json());
    },
    refetchInterval: RUNNER_MS,
  });

/** The themes the server has. It never fails: without an answer the page's own theme is all. */
export const themesQuery = (ask: Ask) =>
  queryOptions({
    queryKey: ["themes"],
    queryFn: () => servedThemes(ask),
  });

const Turn = z.object({
  stallSeconds: z.number(),
  maxSeconds: z.number().optional(),
});

/** As `src/ui/server/api/factory-source-types.ts` gives it. */
const Source = z.object({
  source: z.enum(["checkout", "branch"]),
  branch: z.string().optional(),
  commit: z.string().optional(),
  uncommitted: z.boolean().optional(),
  problem: z.string().optional(),
  turn: Turn.extend({
    stallSet: z.boolean(),
    stages: z.array(Turn.extend({ stage: z.string() })),
  }).optional(),
});

export type SourceData = z.infer<typeof Source>;
export type TurnData = z.infer<typeof Turn>;

export const sourcePath = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}/source`;

/**
 * Where the factory is read from; null where the server does not say. A commit is made without an
 * event: it is read again when the page is opened, and after a change made here.
 */
export const sourceQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["factory-source", factory],
    staleTime: 0,
    queryFn: async (): Promise<SourceData | null> => {
      const reply = await ask(sourcePath(factory));
      if (!reply.ok) return null;
      const found = Source.safeParse(await reply.json());
      return found.success ? found.data : null;
    },
  });

const Tasks = z.object({
  now: z.string(),
  tasks: z.array(
    z.object({
      id: z.string(),
      ...CALLED,
      title: z.string(),
      createdAt: z.string(),
      startedBy: StartedBy,
    }),
  ),
});

export type TasksData = z.infer<typeof Tasks>;

export const tasksPath = (factory: string) =>
  `/api/tasks?factory=${encodeURIComponent(factory)}`;

/** The tasks of the factory with who started each. */
export const startsQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["settings", factory, "starts"],
    queryFn: async (): Promise<TasksData> => {
      const reply = await ask(tasksPath(factory));
      if (!reply.ok) throw new Error(`/api/tasks answered ${reply.status}`);
      return Tasks.parse(await reply.json());
    },
    meta: { follows: [{ factory, kind: "tasks" as const }] },
  });

const Improve = z.object({
  settings: z.object({ minSignals: z.number(), minTasks: z.number() }),
});

export type ImproveSettings = z.infer<typeof Improve>["settings"];

export const improvePath = (factory: string) =>
  `/api/improve?factory=${encodeURIComponent(factory)}`;

/** `x-ofs.improve` of the factory; null where the server does not say. */
export const improveSettingsQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["improve", factory, "settings"],
    queryFn: async (): Promise<ImproveSettings | null> => {
      const reply = await ask(improvePath(factory));
      if (!reply.ok) return null;
      const found = Improve.safeParse(await reply.json());
      return found.success ? found.data.settings : null;
    },
  });

/** What happens first when the target branch is red. */
const Red = z.object({
  line: z.number().optional(),
  does: z.enum(["ask", "revert", "fix", "custom"]).optional().catch(undefined),
  script: z.string(),
  watch: z.object({ automation: z.string(), on: z.boolean() }).optional(),
});

export type RedData = z.infer<typeof Red>;

/** As `src/ui/server/api/landing-types.ts` gives it. A word this page does not know is left out. */
const Landing = z.object({
  problem: z.string().optional(),
  repositories: z.array(z.string()),
  base: z.string().optional(),
  lands: z
    .object({
      line: z.number().optional(),
      by: z
        .enum(["direct", "queue", "merge", "person"])
        .optional()
        .catch(undefined),
    })
    .optional(),
  early: z
    .object({ line: z.number().optional(), wait: z.boolean() })
    .optional(),
  red: Red.optional(),
  tag: z
    .object({ line: z.number().optional(), tag: z.string().optional() })
    .optional(),
  defaultTag: z.string(),
});

export type LandingData = z.infer<typeof Landing>;

export const landingPath = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}/landing`;

/** What the factory's file says of its landing; null where the server does not say. */
export const landingQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["landing", factory],
    queryFn: async (): Promise<LandingData | null> => {
      const reply = await ask(landingPath(factory));
      if (!reply.ok) return null;
      const found = Landing.safeParse(await reply.json());
      return found.success ? found.data : null;
    },
  });
