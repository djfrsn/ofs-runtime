/**
 * The two responses the Improve view reads, parsed where they enter the page. Each schema is
 * declared as producing the server's own type, so the compiler fails here when they drift apart.
 */
import { z } from "zod";
import { factoryRefSchema as factoryRef } from "../../data/schemas.ts";
import type {
  ImproveChangeView,
  ImproveEventRefView,
  ImprovePatternView,
  ImproveProposalResponse,
  ImproveProposalRowView,
  ImproveResponse,
  ImproveRollupMemberView,
  ImproveWhereView,
} from "../../../../src/ui/server/api-types.ts";

const rollupMember: z.ZodType<ImproveRollupMemberView> = z.object({
  id: z.string(),
  label: z.string(),
  count: z.number(),
});

const pattern: z.ZodType<ImprovePatternView> = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.string(),
  stage: z.string().exactOptional(),
  worker: z.string().exactOptional(),
  signals: z.number(),
  tasks: z.number(),
  taskIds: z.array(z.string()),
  candidate: z.boolean(),
  why: z.string().exactOptional(),
  rollup: z
    .object({ members: z.number(), top: z.array(rollupMember) })
    .exactOptional(),
  openProposals: z.array(z.string()),
  proposeCommand: z.string().exactOptional(),
  firstAt: z.string(),
  lastAt: z.string(),
});

const where: z.ZodType<ImproveWhereView> = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("branch"),
    repository: z.string(),
    branch: z.string(),
    base: z.string(),
    commit: z.string().exactOptional(),
  }),
  z.object({ kind: z.literal("patch"), file: z.string() }),
  z.object({ kind: z.literal("none") }),
]);

const proposalRow: z.ZodType<ImproveProposalRowView> = z.object({
  id: z.string(),
  state: z.enum(["open", "merged", "dismissed", "refused"]),
  pattern: z.object({ id: z.string(), label: z.string() }),
  createdAt: z.string(),
  where,
  cost: z.string(),
  summary: z.string(),
});

export const improveSchema: z.ZodType<ImproveResponse> = z.object({
  now: z.string(),
  factories: z.array(factoryRef),
  factory: factoryRef,
  settings: z.object({ minSignals: z.number(), minTasks: z.number() }),
  candidateRule: z.string(),
  signals: z.number(),
  excluded: z.object({
    used: z.number(),
    beforeSince: z.number(),
    otherTasks: z.number(),
  }),
  patterns: z.array(pattern),
  proposals: z.array(proposalRow),
  problem: z.string().exactOptional(),
  unreadable: z
    .object({
      kind: z.enum(["missing", "schema", "identity", "error"]),
      message: z.string(),
    })
    .exactOptional(),
});

const change: z.ZodType<ImproveChangeView> = z.object({
  file: z.string(),
  why: z.string(),
  prevents: z.string(),
});

const eventRef: z.ZodType<ImproveEventRefView> = z.object({
  eventId: z.string(),
  taskId: z.string(),
});

export const improveProposalSchema: z.ZodType<ImproveProposalResponse> =
  z.object({
    now: z.string(),
    factory: factoryRef,
    proposal: proposalRow,
    summary: z.string(),
    by: z.string(),
    channel: z.string(),
    interactive: z.boolean(),
    session: z.object({
      worker: z.string(),
      adapter: z.string(),
      model: z.string(),
      maxTurns: z.number(),
    }),
    changes: z.array(change),
    files: z.array(z.string()),
    events: z.array(eventRef),
    diff: z.string().exactOptional(),
    diffCommand: z.string().exactOptional(),
    diffIn: z.enum(["repository", "record"]).exactOptional(),
    bench: z.object({
      commands: z.array(z.string()),
      note: z.string().exactOptional(),
    }),
    recordFolder: z.string(),
    dismissCommand: z.string().exactOptional(),
    refusals: z.array(
      z.object({ turn: z.number(), rule: z.string(), message: z.string() }),
    ),
    dismissed: z
      .object({
        at: z.string(),
        by: z.string(),
        reason: z.string().exactOptional(),
      })
      .exactOptional(),
  });
