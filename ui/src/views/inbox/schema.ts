/**
 * The inbox's response (`GET /api/inbox?answered=&offset=`), parsed where it enters the page.
 * Composed of the page's shared schemas and declared as the server's own type, so the compiler
 * fails here when the two drift apart.
 */
import { z } from "zod";
import type {
  AnsweredGateView,
  CommitView,
  InboxGateView,
  InboxResponse,
} from "../../../../src/ui/server/api-types.ts";
import { gateSchema } from "../../data/schemas.ts";

const commit: z.ZodType<CommitView> = z.object({
  repository: z.string(),
  commit: z.string(),
  stage: z.string().exactOptional(),
  visit: z.number().exactOptional(),
  at: z.string().exactOptional(),
  paths: z.array(z.string()),
  pathCount: z.number(),
});

/** An open gate with what a person reads before answering it. */
const openGate: z.ZodType<InboxGateView> = gateSchema.extend({
  request: z.string(),
  outputs: z.object({ visit: z.number(), outputs: z.unknown() }).nullable(),
  commits: z.array(commit),
  evidence: z.discriminatedUnion("sheet", [
    z.object({ sheet: z.literal(true) }),
    z.object({ sheet: z.literal(false), reason: z.string() }),
  ]),
});

/**
 * An answered gate: a gate without its commands and what it presented, with its answer. It carries
 * no note either — the answer ends the note (`ofs gate note`).
 */
const answeredGate: z.ZodType<AnsweredGateView> = gateSchema
  .omit({ presented: true, mode: true, answerCommands: true, note: true })
  .extend({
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
