/**
 * The server's JSON, parsed once where it enters the page. Each schema is declared as producing
 * the API's own type (`api-types.ts`, owned by the server), so the compiler fails here when the
 * two drift apart, and a response that does not match is an error the page shows, never a
 * value it trusts.
 */
import { z } from "zod";
import type {
  CostView,
  FactoryCardView,
  FactoryProblemView,
  FactoryRefView,
  FailedTaskView,
  GateView,
  InboxCountResponse,
  LiveAppend,
  MachineView,
  OverviewResponse,
} from "../../../src/ui/web/api-types.ts";

const factoryRef: z.ZodType<FactoryRefView> = z.object({
  id: z.string(),
  name: z.string(),
});

const cost: z.ZodType<CostView> = z.object({
  usd: z.number().nullable(),
  reported: z.number(),
  notReported: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
});

const gate: z.ZodType<GateView> = z.object({
  factory: factoryRef,
  id: z.string(),
  taskId: z.string(),
  taskTitle: z.string(),
  stage: z.string(),
  gate: z.string(),
  question: z.string(),
  presented: z.string(),
  expectedOutputs: z.string(),
  answers: z.array(z.string()).exactOptional(),
  mode: z.enum(["requested", "completion"]),
  openedAt: z.string(),
  answerCommands: z.array(z.string()),
});

const failedTask: z.ZodType<FailedTaskView> = z.object({
  factory: factoryRef,
  id: z.string(),
  title: z.string(),
  failureReason: z.string().exactOptional(),
  since: z.string().exactOptional(),
});

const factoryCard: z.ZodType<FactoryCardView> = z.object({
  id: z.string(),
  name: z.string(),
  repositories: z.array(z.string()),
  counts: z.object({
    queued: z.number(),
    running: z.number(),
    waiting_gate: z.number(),
    completed: z.number(),
    failed: z.number(),
    cancelled: z.number(),
  }),
  openGates: z.number(),
  cost: z.object({ today: cost, week: cost }),
  fresh: z.boolean().exactOptional(),
});

const factoryProblem: z.ZodType<FactoryProblemView> = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["missing", "schema", "identity", "error"]),
  message: z.string(),
});

const machine: z.ZodType<MachineView> = z.object({
  slotsUsed: z.number(),
  limit: z.number(),
  runtimeAlive: z.boolean(),
});

export const overviewSchema: z.ZodType<OverviewResponse> = z.object({
  now: z.string(),
  machine,
  gates: z.array(gate),
  failed: z.array(failedTask),
  factories: z.array(factoryCard),
  problems: z.array(factoryProblem),
  registered: z.number(),
  queued: z.number(),
});

export const inboxCountSchema: z.ZodType<InboxCountResponse> = z.object({
  now: z.string(),
  open: z.number(),
  failed: z.number(),
  needsYou: z.number(),
});

export const liveAppendSchema: z.ZodType<LiveAppend> = z.object({
  factoryId: z.string(),
  seq: z.number(),
  taskId: z.string(),
  type: z.string(),
});

/** The body of an error response: `{ "error": "..." }`. */
export const errorBodySchema = z.object({ error: z.string() });
