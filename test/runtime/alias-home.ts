/**
 * A home whose log has turns from before the agent's model was recorded: their events name what
 * the worker asked for. For the command that corrects them and for the script that writes its file.
 */
import { join } from "node:path";
import type { NewEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import type { Store } from "../../src/exec/store.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { personEnv, writeFactory } from "./helpers.js";

export interface AliasHome {
  home: string;
  /** The factory's id. */
  factory: string;
  /** The tasks, in the order they were made. */
  work: string;
  judged: string;
}

/** Writes one task's sessions and turns, in the shape the executor gives them. */
function writer(store: Store, taskId: string, tick: () => void) {
  const append = (event: NewEvent, model?: string) => {
    tick();
    store.append(taskId, [event], {
      runId: rootRunId(taskId),
      stage: "implement",
      worker: "implementer",
      adapter: "claude-code",
      ...(model !== undefined && { model }),
    });
  };
  const keyOf = (worker: string) => `${taskId}:${worker}`;
  return {
    started: (worker: string, sessionId: string) =>
      append({
        type: "session.started",
        payload: { sessionKey: keyOf(worker), sessionId, replayed: false },
      }),
    loaded: (worker: string, sessionId: string) =>
      append({
        type: "session.configured",
        payload: {
          kind: "stage",
          sessionKey: keyOf(worker),
          sessionId,
          action: "load",
        },
      }),
    turn: (
      worker: string,
      model: string,
      costUsd: number,
      kind: "stage" | "judge" = "stage",
    ) =>
      append(
        {
          type: "turn.completed",
          payload: {
            kind,
            sessionKey: keyOf(worker),
            attempt: 1,
            prompt: store.putText("Do the work."),
            reply: store.putText("Done."),
            toolCalls: 0,
            usage: { costUsd },
          },
        },
        model,
      ),
    /** The stored transcript of a turn, which names its session where no event does. */
    transcript: (worker: string, sessionId: string) =>
      store.insertTurn({
        taskId,
        sessionKey: keyOf(worker),
        sessionId,
        kind: "judge",
        attempt: 1,
        prompt: "Judge it.",
        text: "Good.",
        toolCalls: [],
        resumed: false,
      }),
  };
}

/**
 * `work` has two turns of `s-one` under `opus` with a load between them (recorded $2, then the
 * session's total, $5) and one of `s-two` under `sonnet` ($0.40). `judged` has a judge's turn under
 * `haiku` ($0.05), whose session `s-judge` only the stored transcript names, and a turn of `s-new`
 * whose event names a version ($1). With `unnamed`, `judged` has one more judge's turn under
 * `haiku`, in the conversation `lost`, whose session nothing names.
 */
export async function aliasHome(
  temp: (prefix: string) => string,
  { unnamed = false } = {},
): Promise<AliasHome> {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const files = writeFactory(join(temp("factory"), "aliases"), {
    name: "alias-factory",
    repositories: [],
  });
  const { factory } = await registerFactory(files, { env });
  let at = Date.parse("2026-03-02T09:00:00.000Z");
  const runtime = openRuntime({ env, now: () => at });
  const tick = () => {
    at += 60_000;
  };
  try {
    const { executor, store } = await runtime.prepare(factory);
    const work = executor.createTask("Add a gift message").id;
    const one = writer(store, work, tick);
    one.started("implementer", "s-one");
    one.turn("implementer", "opus", 2);
    one.started("reviewer", "s-two");
    one.turn("reviewer", "sonnet", 0.4);
    one.loaded("implementer", "s-one");
    one.turn("implementer", "opus", 5);
    const judged = executor.createTask("Round the totals").id;
    const two = writer(store, judged, tick);
    two.started("implementer", "s-new");
    two.turn("implementer", "claude-opus-5-6", 1);
    two.transcript("judge", "s-judge");
    two.turn("judge", "haiku", 0.05, "judge");
    if (unnamed) two.turn("lost", "haiku", 0.05, "judge");
    return { home, factory: factory.id, work, judged };
  } finally {
    await runtime.close();
  }
}
