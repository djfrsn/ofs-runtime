/**
 * The checkpoints a factory's file declares (`GET /api/factory/<id>/checkpoints`): what the panel
 * beside the drawing shows of them, and where the drawing marks each. A server that has no such
 * route, or does not answer it, is read as one that names none: the page is then as without any.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import type { CheckpointRow, GateRule } from "../../kit/checkpoint-pane.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { gateId, stageId } from "./layout/layout.ts";
import { plural } from "./model.ts";

const Checkpoints = z.object({
  checkpoints: z.array(
    z.object({
      name: z.string(),
      after: z.string(),
      gate: z.string().optional(),
      before: z.string().optional(),
      tasks: z.number(),
    }),
  ),
  gates: z.array(
    z.object({
      gate: z.string(),
      stage: z.string(),
      answer: z.string().optional(),
    }),
  ),
  source: z.object({ file: z.string(), text: z.string() }).optional(),
});

export type CheckpointsData = z.infer<typeof Checkpoints>;

/** The answer as read; null where it is none this version can read, and where it names none. */
export function readCheckpoints(answer: unknown): CheckpointsData | null {
  const read = Checkpoints.safeParse(answer);
  return read.success && read.data.checkpoints.length > 0 ? read.data : null;
}

/** They are in the factory's files, as the map is: read again when the page is opened. */
export const checkpointsQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["blueprint", factory, "checkpoints"],
    queryFn: async () => {
      try {
        const reply = await ask(
          `/api/factory/${encodeURIComponent(factory)}/checkpoints`,
        );
        return reply.ok ? readCheckpoints(await reply.json()) : null;
      } catch {
        return null;
      }
    },
    retry: false,
  });

/** Where a checkpoint stands, with its stages called by `naming`. */
function placeOf(
  { after, gate, before }: CheckpointsData["checkpoints"][number],
  naming: (stage: string) => string,
): string {
  const behind = gate === undefined ? "" : ` and its gate ${gate}`;
  const ahead = before === undefined ? "" : ` · before ${naming(before)}`;
  return `after ${naming(after)}${behind}${ahead}`;
}

/** The panel's lists. */
export const paneOf = (data: CheckpointsData) => ({
  checkpoints: data.checkpoints.map(
    (checkpoint): CheckpointRow => ({
      name: checkpoint.name,
      place: placeOf(checkpoint, stageName),
      placeKnown: placeOf(checkpoint, String),
      count: plural(checkpoint.tasks, "task"),
    }),
  ),
  gates: data.gates.map(
    ({ gate, stage, answer }): GateRule => ({
      id: gateId(stage, gate),
      gate,
      place: `after ${stageName(stage)}`,
      rule: answer === undefined ? "no" : "yes",
      why:
        answer === undefined
          ? "The file names no answer for it: it asks a person."
          : `An approval that runs past it answers ${answer}.`,
    }),
  ),
  source: data.source,
});

/**
 * The names of the checkpoints at each thing of the drawing, by its id: at the last gate of the
 * stage, which a task leaves the stage by, or at the stage itself where it has none.
 */
export function marksOf(
  data: CheckpointsData | null | undefined,
): ReadonlyMap<string, readonly string[]> {
  const marks = new Map<string, string[]>();
  for (const { name, after, gate } of data?.checkpoints ?? []) {
    const id = gate === undefined ? stageId(after) : gateId(after, gate);
    marks.set(id, [...(marks.get(id) ?? []), name]);
  }
  return marks;
}
