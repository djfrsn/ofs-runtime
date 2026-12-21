// @vitest-environment node
import { expect, test } from "vitest";
import { z } from "zod";
import type {
  CostView,
  InboxGateView,
  TaskRowView,
} from "../../../src/ui/server/api-types.ts";
import {
  costSchema,
  factoryRefSchema,
  gateSchema,
  taskStatusSchema,
} from "./schemas.ts";

const COST: CostView = {
  usd: null,
  reported: 0,
  estimatedUsd: null,
  estimated: 0,
  notReported: 2,
  inputTokens: 1200,
  outputTokens: null,
};

const GATE = {
  factory: { id: "f-1", name: "storefront" },
  id: "g-1",
  taskId: "t-1",
  taskTitle: "Add a cart",
  stage: "review",
  gate: "approve",
  question: "Ship it?",
  presented: "the diff",
  expectedOutputs: "",
  mode: "requested",
  openedAt: "2026-03-08T11:00:00Z",
  answerCommands: ["ofs answer g-1 yes"],
};

test("a view composes its row from the shared pieces, and the compiler holds it to the API's type", () => {
  const row: z.ZodType<TaskRowView> = z.object({
    factory: factoryRefSchema,
    id: z.string(),
    title: z.string(),
    status: taskStatusSchema,
    stage: z.string().exactOptional(),
    createdAt: z.string(),
    statusSince: z.string().exactOptional(),
    finishedAt: z.string().exactOptional(),
    cost: costSchema,
    rework: z.number(),
  });
  const value = {
    factory: { id: "f-1", name: "storefront" },
    id: "t-1",
    title: "Add a cart",
    status: "failed",
    createdAt: "2026-03-08T10:00:00Z",
    cost: COST,
    rework: 0,
  };
  expect(row.parse(value)).toEqual(value);
  expect(row.safeParse({ ...value, status: "lost" }).success).toBe(false);
  expect(row.safeParse({ ...value, cost: { ...COST, usd: "1" } }).success).toBe(
    false,
  );
});

test("the inbox's gate is a gate with more", () => {
  const inboxGate: z.ZodType<InboxGateView> = gateSchema.extend({
    request: z.string(),
    outputs: z.object({ visit: z.number(), outputs: z.unknown() }).nullable(),
    commits: z.array(
      z.object({
        repository: z.string(),
        commit: z.string(),
        paths: z.array(z.string()),
        pathCount: z.number(),
      }),
    ),
    evidence: z.discriminatedUnion("sheet", [
      z.object({ sheet: z.literal(true) }),
      z.object({ sheet: z.literal(false), reason: z.string() }),
    ]),
  });
  const value = {
    ...GATE,
    request: "Add a cart",
    outputs: null,
    commits: [],
    evidence: { sheet: true },
  };
  expect(inboxGate.parse(value)).toEqual(value);
  expect(gateSchema.parse(GATE)).toEqual(GATE);
  expect(gateSchema.safeParse({ ...GATE, mode: "other" }).success).toBe(false);
  expect(gateSchema.safeParse({ ...GATE, answers: undefined }).success).toBe(
    false,
  );
});
