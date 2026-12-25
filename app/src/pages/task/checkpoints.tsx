/**
 * What a task did with the target of an answer (`GET /api/task/<id>/checkpoints`): the lines for a
 * gate that was approved ahead and for a checkpoint it went past, and how far it runs, beside it.
 * The card of one that stopped is `stopped.tsx`. A server that has no such route, or does not answer
 * it, is read as one that names nothing, so the page of a task is the same page without it.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { Ask } from "../../data/reads.ts";
import { CheckpointLine, PreApprovedLine } from "../../kit/gate-lines.tsx";
import { FactCode, FactNote, type FactRow } from "../../kit/record.tsx";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import {
  gateWords,
  isLastStop,
  isPlainTarget,
  passedOf,
  readTaskCheckpoints,
  type TaskCheckpointsData,
  targetWords,
} from "./checkpoint-read.ts";
import type { Entry } from "./entry.ts";
import type { TaskData } from "./reads.ts";
import { gateRows, type Source } from "./rows.ts";

const NONE: TaskCheckpointsData = {
  checkpoints: [],
  preApproved: [],
  reached: [],
};

/** What the server says of the task's checkpoints. Every event of the task makes this stale. */
export const checkpointsQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["task", id, "checkpoints"],
    queryFn: async () => {
      try {
        const reply = await ask(
          `/api/task/${encodeURIComponent(id)}/checkpoints`,
        );
        return reply.ok
          ? (readTaskCheckpoints(await reply.json()) ?? NONE)
          : NONE;
      } catch {
        return NONE;
      }
    },
    retry: false,
    meta: { follows: [{ factory, kind: `task:${id}` }] },
  });

/** The checkpoints of the task on the page, once the server has said; none until then. */
export function useCheckpoints(task: TaskData): TaskCheckpointsData {
  const { ask } = useServices();
  return useQuery(checkpointsQuery(ask, task.factory.id, task.id)).data ?? NONE;
}

/** The rows of the gates approved ahead and of the checkpoints passed, each at its time. */
export const checkpointRows =
  (data: TaskCheckpointsData): Source =>
  () => [
    ...data.preApproved.map((gate) => ({
      at: gate.at,
      entries: [
        { kind: "approved-ahead", id: `ahead/${gate.gateId}`, gate } as const,
      ],
    })),
    ...passedOf(data).map(({ at, name, words }, place) => ({
      at,
      entries: [
        { kind: "passed", id: `passed/${place}/${name}`, name, words } as const,
      ],
    })),
  ];

/** The answered gates of the task without those approved ahead, which nobody answered. */
export function gatesAnswered(data: TaskCheckpointsData, task: TaskData) {
  const ahead = new Set(data.preApproved.map(({ gateId }) => gateId));
  return (task.answeredGates ?? []).filter(({ id }) => !ahead.has(id));
}

/** The rows of those gates: a row of an answer is somebody's. */
export const answeredRows =
  (data: TaskCheckpointsData): Source =>
  (task, now) =>
    gateRows({ ...task, answeredGates: gatesAnswered(data, task) }, now);

/** The line of a gate approved ahead, which leads to the answer that did it, or of a checkpoint passed. */
export function AheadLine(props: {
  readonly entry: Extract<Entry, { kind: "approved-ahead" | "passed" }>;
  readonly task: TaskData;
}) {
  const { entry, task } = props;
  if (entry.kind === "passed")
    return <CheckpointLine name={entry.name} words={entry.words} />;
  const { gate, byGate, to, answerEvent } = entry.gate;
  return (
    <PreApprovedLine
      name={gate}
      at={isLastStop(byGate) ? gateWords(byGate) : <code>{byGate}</code>}
      to={isPlainTarget(to) ? targetWords(to) : <code title={to}>{to}</code>}
      answer={
        answerEvent === undefined
          ? undefined
          : {
              kind: "inside",
              path: taskAddress(task.factory.id, task.id, answerEvent),
            }
      }
    />
  );
}

/**
 * How far the task runs, and the checkpoints it came to on the way there. Nothing for a factory
 * that declares none, and nothing where no answer said how far.
 */
export function checkpointFacts(data: TaskCheckpointsData): FactRow[] {
  const { runTo, stop } = data;
  // Each once: a task can come to one again.
  const reached = [...new Set(data.reached.map((one) => one.checkpoint))];
  if (data.checkpoints.length === 0) return [];
  if (runTo === undefined && reached.length === 0) return [];
  const rows: FactRow[] = [];
  if (runTo !== undefined) {
    const { to, gate } = runTo;
    // A task stopped by one of the two that are no checkpoint has come as far as they say.
    const there =
      stop !== undefined && (isPlainTarget(to) || stop.checkpoint === to)
        ? " · reached"
        : "";
    rows.push({
      label: "Run to",
      value: (
        <>
          {isPlainTarget(to) ? targetWords(to) : <FactCode text={to} />}
          <FactNote text={` · said at ${gateWords(gate)}${there}`} />
        </>
      ),
    });
  }
  rows.push({
    label: "Checkpoints",
    value:
      reached.length === 0 ? (
        <FactNote text="None reached yet" />
      ) : (
        reached.map((name, at) => (
          <span key={name}>
            {at > 0 && ", "}
            <FactCode text={name} />
            {name === stop?.checkpoint ? " stopped here" : " passed"}
          </span>
        ))
      ),
  });
  return rows;
}
