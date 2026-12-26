/**
 * Changes the queue of a factory for the page: the body of `POST /api/act/queue/<act>` goes through
 * the functions `ofs queue` calls (`src/queue/`), so both leave the same record but for where it
 * came from. It is made as whoever may start a task there. An agent's change is one of its session,
 * as on the command line: what it does to a draft is news to a person.
 */
import type { QueueAct, QueueActed } from "../../act-queue.js";
import {
  commitDraft,
  discardDraft,
  renameDraft,
  seeDraft,
} from "../../../queue/drafts.js";
import { dropTask, moveTasks, restoreTask } from "../../../queue/edits.js";
import { readFacts } from "../../../queue/read-facts.js";
import {
  changeQueue,
  markSeen,
  QueueChangedError,
  undoChange,
  type Writing,
} from "../../../queue/write.js";
import { RegistryError, selectFactory } from "../../../registry/registry.js";
import { agentSession } from "../../../runtime/agent-marker.js";
import { LookupError } from "../../../runtime/records.js";
import {
  FactoryNotRunnableError,
  openRuntime,
} from "../../../runtime/runtime.js";
import type { Starter } from "../access.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** The words of `ofs queue` that do it, and those that say to what. */
function wordsOf(body: QueueAct): string[] {
  switch (body.act) {
    case "move": {
      const to =
        body.to instanceof Object
          ? ["--before", body.to.before]
          : [`--${body.to}`];
      return ["move", ...body.keys, ...to];
    }
    case "drop":
    case "restore":
      return [body.act, body.key];
    case "undo":
      return ["undo", String(body.change)];
    case "rename-draft":
      return ["draft", "rename", body.draft, body.name];
    case "discard-draft":
      return ["draft", "discard", body.draft];
    case "commit":
      return [
        "draft",
        "commit",
        body.draft,
        ...(body.lane === undefined ? [] : ["--lane", body.lane]),
        ...(body.front === true ? ["--front"] : []),
      ];
    case "seen":
      return ["draft", "seen", body.draft];
  }
}

function done(writing: Writing, body: QueueAct): QueueActed {
  switch (body.act) {
    case "move":
      return changeQueue(writing, "move", (queue) =>
        moveTasks(queue, [...new Set(body.keys)], body.to),
      );
    case "drop":
      return changeQueue(writing, "drop", (queue, writer) =>
        dropTask(queue, writer, body.key),
      );
    case "restore":
      return changeQueue(writing, "restore", (queue) =>
        restoreTask(queue, body.key),
      );
    case "undo":
      return undoChange(writing, body.change);
    case "rename-draft":
      return changeQueue(writing, "rename-draft", (queue) =>
        renameDraft(queue, body.draft, body.name),
      );
    case "discard-draft":
      return changeQueue(writing, "discard-draft", (queue, writer) =>
        discardDraft(queue, writer, body.draft),
      );
    case "commit":
      return changeQueue(writing, "commit", (queue, writer) =>
        commitDraft(queue, writer, body.draft, {
          ...(body.lane !== undefined && { lane: body.lane }),
          front: body.front === true,
        }),
      );
    case "seen":
      return markSeen(writing, (queue) => seeDraft(queue, body.draft));
  }
}

function refusalOf(error: unknown, command: string, home: string): ActRefused {
  if (error instanceof QueueChangedError)
    return new ActRefused(
      409,
      "it was changed since this page read it, so nothing was done: look at it again",
      command,
    );
  // The first line alone: the lines after it list every factory with its folder.
  if (error instanceof RegistryError)
    return new ActRefused(404, error.message.split("\n", 1)[0] ?? "", command);
  if (error instanceof LookupError || error instanceof FactoryNotRunnableError)
    return new ActRefused(422, pathless(error.message, home), command);
  return new ActRefused(
    500,
    "the queue could not be changed; the command says why in a terminal",
    command,
  );
}

/** Makes the change of `body` as `starter`, on the machine whose environment is `env`. */
export async function changeQueueFor(
  env: NodeJS.ProcessEnv,
  starter: Starter | { reason: string },
  body: QueueAct,
): Promise<QueueActed> {
  const command = shell([
    "ofs",
    "queue",
    ...wordsOf(body),
    "--factory",
    body.factory,
  ]);
  if ("reason" in starter) throw new ActRefused(403, starter.reason, command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const entry = await selectFactory({ env, factory: body.factory });
    const store = runtime.store(entry);
    const { limits } = runtime.config();
    const writing: Writing = {
      store,
      actor: { ...starter, via: "control-room" },
      session:
        starter.kind === "agent" ? (agentSession(env) ?? "agent") : undefined,
      from: body.from,
      facts: await readFacts({ entry, store, limits }, () => {}),
    };
    return done(writing, body);
  } catch (error) {
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}
