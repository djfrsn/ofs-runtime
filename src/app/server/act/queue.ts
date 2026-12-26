/**
 * Changes the queue of a factory for the page: the body of `POST /api/act/queue/<act>` goes through
 * the functions `ofs queue` calls (`src/queue/`), so both leave the same record but for where it
 * came from. It is made as whoever may start a task there. An agent's change is one of its session,
 * as on the command line: what it does to a draft is news to a person.
 */
import {
  isStep,
  type QueueAct,
  type QueueActed,
  type QueueTarget,
} from "../../act-queue.js";
import { shortId } from "../../../exec/ids.js";
import {
  commitDraft,
  discardDraft,
  renameDraft,
  seeDraft,
} from "../../../queue/drafts.js";
import {
  dropTask,
  moveTasks,
  restoreTask,
  type Target,
} from "../../../queue/edits.js";
import {
  addLane,
  deleteLane,
  orderLanes,
  renameLane,
} from "../../../queue/lanes.js";
import { readFacts } from "../../../queue/read-facts.js";
import { pause } from "../../../queue/pause.js";
import { lookedAt } from "../../../queue/rests.js";
import { giveLaneSlots, giveSlots } from "../../../queue/slot-acts.js";
import {
  changeQueue,
  markSeen,
  QueueChangedError,
  undoChange,
  type Writing,
} from "../../../queue/write.js";
import { RegistryError, selectFactory } from "../../../registry/registry.js";
import { agentSession } from "../../../runtime/agent-marker.js";
import {
  runLimits,
  type SlotsBeside,
  slotsBeside,
} from "../../../runtime/factory-slots.js";
import { LookupError } from "../../../runtime/records.js";
import {
  FactoryNotRunnableError,
  openRuntime,
} from "../../../runtime/runtime.js";
import type { Starter } from "../access.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** The option of `ofs queue move` that says where to. */
function toWords(to: QueueTarget): string[] {
  if (isStep(to)) return [`--${to}`];
  if ("before" in to) return ["--before", to.before];
  return [
    ...(to.lane === undefined ? ["--queue"] : ["--lane", to.lane]),
    ...(to.front ? ["--front"] : []),
  ];
}

const targetOf = (to: QueueTarget): Target =>
  isStep(to) || "before" in to ? to : { lane: to.lane, front: to.front };

/** What `ofs queue pause` and `resume` name; nothing for the whole queue. */
function pausedWords(
  what: Extract<QueueAct, { act: "pause" }>["what"],
): string[] {
  if (what === undefined) return [];
  return "lane" in what ? ["--lane", what.lane] : [what.task];
}

type DraftAct = Extract<
  QueueAct,
  { act: "rename-draft" | "discard-draft" | "commit" | "seen" }
>;

/** The words after `ofs queue draft`. */
function draftWords(body: DraftAct): string[] {
  switch (body.act) {
    case "rename-draft":
      return ["rename", body.draft, body.name];
    case "discard-draft":
      return ["discard", body.draft];
    case "commit":
      return [
        "commit",
        body.draft,
        ...(body.lane === undefined ? [] : ["--lane", body.lane]),
        ...(body.front === true ? ["--front"] : []),
      ];
    case "seen":
      return ["seen", body.draft];
  }
}

/** The words of `ofs queue` that do it, and those that say to what. */
function wordsOf(body: QueueAct): string[] {
  switch (body.act) {
    case "move":
      return ["move", ...body.keys, ...toWords(body.to)];
    case "drop":
    case "restore":
      return [body.act, body.key];
    case "looked-at":
      return ["set", body.key, "--looked-at"];
    case "undo":
      return ["undo", String(body.change)];
    case "pause":
    case "resume":
      return [body.act, ...pausedWords(body.what)];
    case "add-lane":
      return ["lane", "add", body.name];
    case "rename-lane":
      return ["lane", "rename", body.lane, body.name];
    case "order-lanes":
      return ["lane", "order", ...body.lanes];
    case "delete-lane":
      return ["lane", "delete", body.lane];
    case "slots":
      return ["slots", body.what, String(body.slots)];
    case "lane-slots": {
      const given = ["lane", "slots", body.lane, String(body.slots)];
      return body.with === undefined ? given : [...given, "--with", body.with];
    }
    default:
      return ["draft", ...draftWords(body)];
  }
}

function draftDone(writing: Writing, body: DraftAct): QueueActed {
  switch (body.act) {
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

function done(
  writing: Writing,
  body: QueueAct,
  beside: () => SlotsBeside,
): QueueActed {
  switch (body.act) {
    case "move":
      return changeQueue(writing, "move", (queue) =>
        moveTasks(queue, [...new Set(body.keys)], targetOf(body.to)),
      );
    case "drop":
      return changeQueue(writing, "drop", (queue, writer) =>
        dropTask(queue, writer, body.key),
      );
    case "restore":
      return changeQueue(writing, "restore", (queue) =>
        restoreTask(queue, body.key),
      );
    case "looked-at":
      return changeQueue(writing, "set", (queue) => lookedAt(queue, body.key));
    case "undo":
      return undoChange(writing, body.change);
    case "pause":
    case "resume":
      return changeQueue(writing, body.act, (queue, writer) =>
        pause(queue, writer, body.what ?? {}, body.act === "pause"),
      );
    case "add-lane":
      return changeQueue(writing, "add-lane", (queue) =>
        addLane(queue, body.name, shortId("l")),
      );
    case "rename-lane":
      return changeQueue(writing, "rename-lane", (queue) =>
        renameLane(queue, body.lane, body.name),
      );
    case "order-lanes":
      return changeQueue(writing, "order-lanes", (queue) =>
        orderLanes(queue, body.lanes),
      );
    case "delete-lane":
      return changeQueue(writing, "delete-lane", (queue) =>
        deleteLane(queue, body.lane),
      );
    case "slots":
      return changeQueue(writing, "slots", (queue, writer) =>
        giveSlots(queue, writer, { ...body, beside: beside() }),
      );
    case "lane-slots":
      return changeQueue(writing, "slots", (queue) =>
        giveLaneSlots(queue, body.lane, body.slots, body.with),
      );
    default:
      return draftDone(writing, body);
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
    const config = runtime.config();
    const storeOf = (one: typeof entry) => runtime.store(one);
    const limits = runLimits(config, storeOf);
    const writing: Writing = {
      store,
      actor: { ...starter, via: "control-room" },
      session:
        starter.kind === "agent" ? (agentSession(env) ?? "agent") : undefined,
      from: body.from,
      facts: await readFacts({ entry, store, limits }, () => {}),
    };
    return done(writing, body, () => slotsBeside(entry, config, storeOf));
  } catch (error) {
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}
