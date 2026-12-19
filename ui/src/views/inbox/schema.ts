/**
 * The inbox's response (`GET /api/inbox?answered=&offset=`), parsed where it enters the page.
 * Declared as the server's own type, so the compiler fails here when the two drift apart.
 */
import { z } from "zod";
import type {
  AnsweredGateView,
  CommitView,
  FactoryRefView,
  InboxGateView,
  InboxResponse,
} from "../../../../src/ui/web/api-types.ts";

const factoryRef: z.ZodType<FactoryRefView> = z.object({
  id: z.string(),
  name: z.string(),
});

const commit: z.ZodType<CommitView> = z.object({
  repository: z.string(),
  commit: z.string(),
  stage: z.string().exactOptional(),
  visit: z.number().exactOptional(),
  at: z.string().exactOptional(),
  paths: z.array(z.string()),
  pathCount: z.number(),
});

const openGate: z.ZodType<InboxGateView> = z.object({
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
  request: z.string(),
  outputs: z.object({ visit: z.number(), outputs: z.unknown() }).nullable(),
  commits: z.array(commit),
  evidence: z.discriminatedUnion("sheet", [
    z.object({ sheet: z.literal(true) }),
    z.object({ sheet: z.literal(false), reason: z.string() }),
  ]),
});

const answeredGate: z.ZodType<AnsweredGateView> = z.object({
  factory: factoryRef,
  id: z.string(),
  taskId: z.string(),
  taskTitle: z.string(),
  stage: z.string(),
  gate: z.string(),
  question: z.string(),
  answers: z.array(z.string()).exactOptional(),
  expectedOutputs: z.string(),
  openedAt: z.string(),
  answeredAt: z.string().exactOptional(),
  choice: z.string().exactOptional(),
  text: z.string().exactOptional(),
  by: z.string().exactOptional(),
  channel: z.string().exactOptional(),
  interactive: z.boolean().exactOptional(),
});

export const inboxSchema: z.ZodType<InboxResponse> = z.object({
  now: z.string(),
  open: z.array(openGate),
  answered: z.array(answeredGate),
  answeredTotal: z.number(),
  answeredNext: z.number().exactOptional(),
});
