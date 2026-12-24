/**
 * The gates of a task that did not open (`GET /api/task/<id>/closed-gates`): a line where each
 * would have stood, and its mark on the path. A server that has no such route, or does not answer
 * it, is read as one that names none, so the page of a task is the same page without it.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { useServices } from "../../shell/services.ts";
import type { TaskData } from "./reads.ts";
import type { Source } from "./rows.ts";

const ClosedGate = z.object({
  gate: z.string(),
  stage: z.string().optional(),
  how: z.enum(["openIf", "model"]),
  command: z.string().optional(),
  exitCode: z.number().nullable().optional(),
  reason: z.string().optional(),
  at: z.string(),
});

const Answer = z.object({
  gates: z.array(ClosedGate.optional().catch(undefined)),
});

export type ClosedGateData = z.infer<typeof ClosedGate>;

const NONE: readonly ClosedGateData[] = [];

/** The answer's gates; a gate this version cannot read is left out, and so is an answer it cannot. */
export function readClosedGates(answer: unknown): readonly ClosedGateData[] {
  const read = Answer.safeParse(answer);
  return read.success
    ? read.data.gates.filter((gate) => gate !== undefined)
    : NONE;
}

/** The gates of a task that stayed closed. Every event of the task makes this stale. */
export const closedGatesQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["task", id, "closed-gates"],
    queryFn: async () => {
      try {
        const reply = await ask(
          `/api/task/${encodeURIComponent(id)}/closed-gates`,
        );
        return reply.ok ? readClosedGates(await reply.json()) : NONE;
      } catch {
        return NONE;
      }
    },
    retry: false,
    meta: { follows: [{ factory, kind: `task:${id}` }] },
  });

/** The closed gates of the task on the page, once the server has said; none until then. */
export function useClosedGates(task: TaskData): readonly ClosedGateData[] {
  const { ask } = useServices();
  return useQuery(closedGatesQuery(ask, task.factory.id, task.id)).data ?? NONE;
}

/** What kept a gate closed, in the words after "Not opened". */
export function closedHow(gate: ClosedGateData): ReactNode {
  if (gate.how === "model")
    return gate.reason === undefined || gate.reason.trim() === ""
      ? "the worker decided that no person is needed"
      : `the worker decided: ${gate.reason}`;
  const ended =
    gate.exitCode === null || gate.exitCode === undefined
      ? "did not exit"
      : `exited ${gate.exitCode}`;
  return gate.command === undefined ? (
    `its command ${ended}`
  ) : (
    <>
      <code>{gate.command}</code> {ended}
    </>
  );
}

/** The rows of the gates that stayed closed, each at the time it was decided. */
export const closedGateRows =
  (gates: readonly ClosedGateData[]): Source =>
  () =>
    gates.map((gate, place) => ({
      at: gate.at,
      entries: [
        { kind: "closed", id: `closed/${place}/${gate.gate}`, gate } as const,
      ],
    }));

/** The gates of the path that stayed closed and were not opened later, as `stage/gate`. */
export const closedKeys = (gates: readonly ClosedGateData[]) =>
  new Set(gates.map(({ stage, gate }) => `${stage ?? ""}/${gate}`));
