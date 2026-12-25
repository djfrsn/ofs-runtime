/**
 * What the page of a trial reads: the trial (`GET /api/bench-trial`), and under it a piece of a long
 * text and some calls of a turn. The answers are those of `src/ui/server/api/bench-trial-types.ts`.
 */
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { readOr } from "../task/depth-reads.ts";

/** Which trial of a run. */
export interface TrialPlace {
  readonly run: string;
  readonly configuration: string;
  readonly task: string;
  /** 1-based. */
  readonly trial: number;
}

const File = z.object({
  repository: z.string(),
  path: z.string(),
  change: z.enum(["changed", "added", "removed", "renamed"]),
  added: z.number(),
  removed: z.number(),
});

const Turn = z.object({
  n: z.number(),
  stage: z.string().optional(),
  harness: z.string().optional(),
  model: z.string().optional(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  said: z.string().optional(),
  prompt: z.number().optional(),
  earlier: z.number().optional(),
  reply: z.number().optional(),
  calls: z.number(),
  error: z.string().optional(),
});

const Check = z.object({
  name: z.string(),
  passed: z.boolean(),
  timedOut: z.boolean(),
  exitCode: z.number().nullable(),
  durationMs: z.number().nullable(),
  tail: z.string(),
});

const Trial = z.object({
  factory: z.object({ id: z.string() }),
  state: z.enum(["waiting", "running", "ended", "never"]),
  outcome: z.string().optional(),
  ran: z.boolean(),
  reason: z.string().optional(),
  outOfTime: z.boolean().optional(),
  startedAt: z.string().optional(),
  durationMs: z.number().optional(),
  costUsd: z.number().optional(),
  costUnknown: z.boolean().optional(),
  cut: z.number(),
  models: z.array(z.string()),
  checks: z.array(Check),
  notes: z.array(z.string()),
  kept: z
    .object({
      files: z.array(File),
      moreFiles: z.number(),
      unread: z.array(z.object({ repository: z.string(), why: z.string() })),
      turns: z.array(Turn),
      noTurn: z.string().optional(),
      exam: z.number().optional(),
    })
    .optional(),
});

export type OneTrialData = z.infer<typeof Trial>;
export type TrialTurn = z.infer<typeof Turn>;
export type TrialKept = NonNullable<OneTrialData["kept"]>;

/** The path of a read of the trial: of itself, or of what is `under` it. */
export function trialPath(
  place: TrialPlace,
  under = "",
  more: Readonly<Record<string, string>> = {},
): string {
  const { run, configuration, task, trial } = place;
  const search = new URLSearchParams({
    run,
    configuration,
    task,
    trial: String(trial),
    ...more,
  });
  return `/api/bench-trial${under}?${search}`;
}

/** Null when the run has no such trial. */
export const trialQuery = (ask: Ask, factory: string, place: TrialPlace) =>
  queryOptions({
    queryKey: ["bench-trial", trialPath(place)],
    queryFn: () => readOr(ask, trialPath(place), Trial),
    meta: { follows: [{ factory, kind: "bench" }] },
  });

const Piece = z.object({
  text: z.string(),
  rest: z.object({ characters: z.number(), from: z.number() }).optional(),
});

/** A long text the trial kept: what its checks wrote, or a text of one turn. */
export type TextPart = "exam" | "prompt" | "earlier" | "reply";

const fromOf = (from: number): Record<string, string> =>
  from === 0 ? {} : { from: String(from) };

/** What a trial kept does not change any more. */
const KEPT = {
  initialPageParam: 0,
  staleTime: Number.POSITIVE_INFINITY,
};

export const trialTextPath = (
  place: TrialPlace,
  part: TextPart,
  turn?: number,
  from = 0,
) =>
  trialPath(place, "/text", {
    part,
    ...(turn !== undefined && { turn: String(turn) }),
    ...fromOf(from),
  });

export const trialTextQuery = (
  ask: Ask,
  place: TrialPlace,
  part: TextPart,
  turn?: number,
) =>
  infiniteQueryOptions({
    ...KEPT,
    queryKey: ["bench-trial-text", trialTextPath(place, part, turn)],
    queryFn: ({ pageParam }) =>
      readOr(ask, trialTextPath(place, part, turn, pageParam), Piece),
    getNextPageParam: (last) => last?.rest?.from,
  });

const Calls = z.object({
  calls: z.array(
    z.object({
      n: z.number(),
      kind: z.string(),
      title: z.string(),
      command: z.string().optional(),
      decision: z.enum(["allowed", "denied"]).optional(),
      reason: z.string().optional(),
      status: z.string().optional(),
      at: z.string().optional(),
      endedAt: z.string().optional(),
    }),
  ),
  rest: z.object({ calls: z.number(), from: z.number() }).optional(),
});

export const trialCallsPath = (place: TrialPlace, turn: number, from = 0) =>
  trialPath(place, "/calls", { turn: String(turn), ...fromOf(from) });

export const trialCallsQuery = (ask: Ask, place: TrialPlace, turn: number) =>
  infiniteQueryOptions({
    ...KEPT,
    queryKey: ["bench-trial-calls", trialCallsPath(place, turn)],
    queryFn: ({ pageParam }) =>
      readOr(ask, trialCallsPath(place, turn, pageParam), Calls),
    getNextPageParam: (last) => last?.rest?.from,
  });
