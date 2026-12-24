/**
 * How far the answer of a gate sends its task (`GET /api/gate/<id>/run-until`): the choice under
 * the gate's answers, which is `ofs answer --to`. A person chooses; a delegate is shown what its
 * answer does, with the choice off, since only a person says how far a task runs.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Ask } from "../../data/reads.ts";
import { RunUntil, RunUntilNone } from "../../kit/checkpoint.tsx";
import { useServices } from "../../shell/services.ts";
import {
  NO_TARGET,
  readRunUntil,
  type RunUntilData,
  runUntilOf,
} from "./checkpoint-read.ts";
import { shellWord } from "./commands.ts";
import type { OpenGateData, TaskData } from "./reads.ts";

/** The ways from a gate. Every event of its task makes this stale; nothing where it cannot be read. */
const runUntilQuery = (ask: Ask, factory: string, task: string, gate: string) =>
  queryOptions({
    queryKey: ["task", task, "run-until", gate],
    queryFn: async (): Promise<RunUntilData | null> => {
      try {
        const reply = await ask(
          `/api/gate/${encodeURIComponent(gate)}/run-until`,
        );
        return reply.ok ? (readRunUntil(await reply.json()) ?? null) : null;
      } catch {
        return null;
      }
    },
    retry: false,
    meta: { follows: [{ factory, kind: `task:${task}` }] },
  });

/** What the server says of the gate's ways, once it has; undefined until then and where it cannot. */
function useRunUntil(
  gate: OpenGateData,
  task: TaskData,
): RunUntilData | undefined {
  const { ask } = useServices();
  const read = useQuery(runUntilQuery(ask, task.factory.id, task.id, gate.id));
  return read.data ?? undefined;
}

/** The target an answer goes with: the one chosen, where this answer may name it. */
function targetOf(
  data: RunUntilData | undefined,
  choice: string,
  chosen: string,
): string {
  if (data === undefined) return NO_TARGET;
  return runUntilOf(data, choice, chosen)?.chosen ?? NO_TARGET;
}

/**
 * The choice of a gate's form: the server's ways, what the person picked, and the target the
 * answer `choice` goes with. How far a task runs is a person's to say, so a delegate's has none.
 */
export function useTarget(
  gate: OpenGateData,
  task: TaskData,
  choice: string,
  delegate: boolean,
) {
  const [picked, pick] = useState(NO_TARGET);
  const ways = useRunUntil(gate, task);
  const target = delegate ? NO_TARGET : targetOf(ways, choice, picked);
  return { ways, picked, pick, target };
}

/** The target as an answer carries it: `to`, and nothing for an answer without one. */
export const toOf = (target: string) =>
  target === NO_TARGET ? {} : { to: target };

/** `ofs answer` with the target: the command the server gives for the answer, and `--to`. */
export const withTarget = (command: string, to: string) =>
  to === NO_TARGET ? command : `${command} --to ${shellWord(to)}`;

const ONLY_A_PERSON =
  "Only a person says how far a task runs. From a person's terminal, for example:";

export function GateRunUntil(props: {
  readonly data: RunUntilData | undefined;
  /** The answer that is chosen; empty at a gate that takes any words. */
  readonly choice: string;
  /** The target that is chosen; `NO_TARGET` until a person picks one. */
  readonly chosen: string;
  /** The command of the chosen answer, for a session that may not say the target itself. */
  readonly command: string;
  /** The page answers as a delegate: the choice is off. */
  readonly delegate: boolean;
  readonly onChoose: (to: string) => void;
}) {
  const { data, delegate } = props;
  if (data === undefined) return undefined;
  if (data.none !== undefined) return <RunUntilNone why={data.none} />;
  const view = runUntilOf(
    data,
    props.choice,
    delegate ? NO_TARGET : props.chosen,
  );
  // An answer that ends its task sends it nowhere.
  if (view === undefined) return undefined;
  const example = view.targets.find(
    ({ id, off }) => id !== NO_TARGET && off === undefined,
  );
  return (
    <RunUntil
      {...view}
      locked={
        delegate
          ? {
              why: ONLY_A_PERSON,
              command:
                example === undefined
                  ? undefined
                  : withTarget(props.command, example.id),
            }
          : undefined
      }
      onChoose={props.onChoose}
    />
  );
}
