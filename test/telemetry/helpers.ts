/** What the tests of `ofs trace` share. */
import { expect } from "vitest";
import { z } from "zod";
import { OWNERS } from "../../src/telemetry/owners.js";
import { cli, parseJson } from "../runtime/helpers.js";

const TraceSpan = z.looseObject({
  id: z.string(),
  parent: z.string().optional(),
  name: z.string(),
  layer: z.enum(["factory", "runtime"]),
  startedAt: z.number(),
  durationMs: z.number().optional(),
  end: z.string().optional(),
  facts: z
    .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
    .optional(),
});

const TraceJson = z.object({
  task: z.string(),
  state: z.string(),
  wallMs: z.number(),
  owners: z.record(z.enum(OWNERS), z.number()),
  notRecordedMs: z.number(),
  spans: z.array(TraceSpan),
  withoutDetail: z.array(z.string()),
  dropped: z.number(),
  unreadable: z.literal(true).optional(),
});
export type TraceJson = z.infer<typeof TraceJson>;

/** `ofs trace <task> --json`, with the parts adding up to the time on the clock. */
export async function traceIn(home: string, id: string): Promise<TraceJson> {
  const ran = await cli(["trace", id, "--json"], { home });
  expect(ran.code, ran.err).toBe(0);
  const trace = parseJson(TraceJson, ran.out);
  const { owners, notRecordedMs, wallMs } = trace;
  const all = Object.values(owners).reduce((sum, ms) => sum + ms, 0);
  expect(all + notRecordedMs).toBe(wallMs);
  return trace;
}

/** The names of what ran inside the span, in the order it began. */
export const inside = (trace: TraceJson, id: string): string[] =>
  trace.spans.filter(({ parent }) => parent === id).map(({ name }) => name);
