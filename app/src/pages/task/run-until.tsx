/**
 * How far the answer of a gate sends its task (`GET /api/gate/<id>/run-until`): a row of
 * the question, which is `ofs answer --to`. A person chooses; a delegate is shown what its
 * answer does, with the choice off, since only a person says how far a task runs.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Ask } from "../../data/reads.ts";
import { RunUntil } from "../../kit/checkpoint.tsx";
import { QuestionRow, QuestionText } from "../../kit/question.tsx";
import { stageName } from "../../kit/stage-words.ts";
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

/** The answers that send the task the same ways, and how far they send it. */
interface Sends {
  readonly choices: readonly string[];
  /** The target that was picked for them; `NO_TARGET` until a person picks one. */
  readonly picked: string;
}

/**
 * How far each answer of a gate sends its task: the server's ways, and what the person picked. How
 * far a task runs is a person's to say, so a delegate's answers name no target.
 */
export function useTargets(
  gate: OpenGateData,
  task: TaskData,
  /** The answers this session may give; one empty one at a gate that takes any words. */
  choices: readonly string[],
  delegate: boolean,
) {
  const [picks, setPicks] = useState<ReadonlyMap<string, string>>(new Map());
  const ways = useRunUntil(gate, task);
  /** Answers with the same ways share one choice; one that ends its task has none. */
  const wayOf = (choice: string) => {
    const view = ways && runUntilOf(ways, choice, NO_TARGET);
    return view && JSON.stringify([view.targets, view.steps]);
  };
  const pickOf = (choice: string) =>
    delegate ? NO_TARGET : (picks.get(wayOf(choice) ?? "") ?? NO_TARGET);
  const groups = new Map<string, readonly string[]>();
  for (const choice of choices) {
    const way = wayOf(choice);
    if (way !== undefined)
      groups.set(way, [...(groups.get(way) ?? []), choice]);
  }
  return {
    ways,
    sends: [...groups.values()].map(
      (same): Sends => ({ choices: same, picked: pickOf(same[0] ?? "") }),
    ),
    pick: (choice: string, to: string) =>
      setPicks((was) => new Map(was).set(wayOf(choice) ?? "", to)),
    /** The target an answer goes with: the one picked, where this answer may name it. */
    targetOf: (choice: string) =>
      (ways && runUntilOf(ways, choice, pickOf(choice))?.chosen) ?? NO_TARGET,
  };
}

/** The target as an answer carries it: `to`, and nothing for an answer without one. */
export const toOf = (target: string) =>
  target === NO_TARGET ? {} : { to: target };

/** `ofs answer` with the target: the command the server gives for the answer, and `--to`. */
export const withTarget = (command: string, to: string) =>
  to === NO_TARGET ? command : `${command} --to ${shellWord(to)}`;

const ONLY_A_PERSON =
  "Only a person says how far a task runs. From a person's terminal, for example:";

/** How far the answers send the task, as a row of the question for each choice there is. */
export function RunUntilRows(props: {
  readonly until: ReturnType<typeof useTargets>;
  /** The command that gives an answer, for a session that may not say the target itself. */
  readonly commandOf: (choice: string) => string;
  /** The page answers as a delegate: the choice is off. */
  readonly delegate: boolean;
}) {
  const { ways, sends, pick } = props.until;
  if (ways === undefined) return null;
  if (ways.none !== undefined)
    return (
      <QuestionRow label="Run until" text={ways.none}>
        <QuestionText text={ways.none} />
      </QuestionRow>
    );
  return sends.map(({ choices, picked }) => {
    const [choice = ""] = choices;
    const view = runUntilOf(ways, choice, picked);
    if (view === undefined) return null;
    const example = view.targets.find(
      ({ id, off }) => id !== NO_TARGET && off === undefined,
    );
    return (
      <QuestionRow
        key={choice}
        label="Run until"
        text={view.targets.find(({ id }) => id === view.chosen)?.label}
        // Which answers it goes with, where others go elsewhere.
        end={
          sends.length > 1
            ? `with ${choices.map(stageName).join(", ")}`
            : undefined
        }
      >
        <RunUntil
          {...view}
          locked={
            props.delegate
              ? {
                  why: ONLY_A_PERSON,
                  command:
                    example === undefined
                      ? undefined
                      : withTarget(props.commandOf(choice), example.id),
                }
              : undefined
          }
          onChoose={(to) => pick(choice, to)}
        />
      </QuestionRow>
    );
  });
}
