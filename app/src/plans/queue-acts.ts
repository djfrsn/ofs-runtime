/**
 * How the page changes the queue: each act is one command of `ofs queue` (`src/app/act-queue.ts`), in
 * the order they were asked for. An act names the version the page read, so nothing rests on what the
 * reader has not seen; and what it changed is read again before the next one is sent.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import {
  QUEUE_ACT_PATH,
  type QueueAct,
  QueueActed,
} from "../../../src/app/act-queue.ts";
import { ActRefused, mayStart, sendAct, sessionQuery } from "../data/acts.ts";
import { numberText } from "../kit/format.ts";
import { useToast } from "../kit/toast.tsx";
import { useServices } from "../shell/services.ts";
import { type QueueData, queueKey, queueQuery } from "./queue-reads.ts";

/** An act without its factory; its version only where it rests on another read than the queue's. */
export type Change = QueueAct extends infer One
  ? One extends QueueAct
    ? Omit<One, "factory" | "from"> & { readonly from?: number }
    : never
  : never;

interface Said {
  /** What was done. */
  readonly title: string;
  /** Under it: where. */
  readonly word: string;
  /** Beside that: what came along. */
  readonly along?: string | undefined;
  /** After it was taken back. */
  readonly undone?: () => void;
  /** Milliseconds it stays; 0 until a person closes it. */
  readonly timeout?: number;
}

export interface QueueActs {
  /** Whether whoever is at the page may change the queue: true, why not, or undefined until known. */
  readonly may: true | string | undefined;
  /** Makes a change and gives what the server says of it; undefined when it was refused, which is said. */
  readonly act: (change: Change) => Promise<QueueActed | undefined>;
  /** Says what was done, with Undo where the change can be taken back. */
  readonly say: (done: QueueActed, said: Said) => void;
}

const REFUSED = "ofs-queue-refused";
const DONE = "ofs-queue-done";
/** How long Undo is offered. */
const UNDO_MS = 9000;
const NO_ACTS = "This control room's server cannot change the queue.";

export const countText = (count: number, word: string) =>
  `${numberText(count)} ${word}${count === 1 ? "" : "s"}`;

export function useQueueActs(factory: string): QueueActs {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const { data: session } = useQuery(sessionQuery(ask));
  // One after the other: the second rests on what the first left.
  const last = useRef<Promise<unknown>>(Promise.resolve());

  /**
   * What an act rests on: the queue as the page last read it. Undo names its own change and is
   * offered on every page, also long after the queue was read, so it reads the queue first; the
   * server refuses it when that change can no longer be taken back.
   */
  const versionFor = async (act: Change["act"]) => {
    if (act !== "undo")
      return client.getQueryData<QueueData>(queueKey(factory))?.version ?? 0;
    const query = { ...queueQuery(ask, factory), staleTime: 0 };
    return (await client.fetchQuery(query)).version;
  };
  const sendOne = async (change: Change): Promise<QueueActed | undefined> => {
    const { act, ...rest } = change;
    try {
      const from = await versionFor(act);
      return await sendAct(
        { ask, send, client },
        {
          path: `${QUEUE_ACT_PATH}/${act}`,
          body: { factory, from, ...rest },
          said: QueueActed,
        },
      );
    } catch (error) {
      const refused = error instanceof ActRefused;
      toast({
        id: REFUSED,
        state: "fail",
        word: "Not done",
        title: refused ? error.message : "The server's answer cannot be read.",
      });
      return undefined;
    } finally {
      // Also after a refusal: what it rested on is no longer so.
      await Promise.all([
        client.invalidateQueries({ queryKey: queueKey(factory) }),
        client.invalidateQueries({ queryKey: ["plans", factory] }),
      ]);
    }
  };
  const act: QueueActs["act"] = (change) => {
    const next = last.current.then(() => sendOne(change));
    last.current = next;
    return next;
  };
  const say: QueueActs["say"] = (done, said) => {
    const { word, title, along, undone, timeout } = said;
    const { change } = done;
    if (change === null) return;
    // One that stays until a person closes it is not replaced by what is done after it.
    const id = timeout === 0 ? `${DONE}-${factory}-${change}` : DONE;
    const undo = async () => {
      const back = await act({ act: "undo", change });
      if (back === undefined) return;
      toast({ id, state: "ok", title: "Undone", word: title });
      undone?.();
    };
    toast({
      id,
      state: "ok",
      word,
      title,
      ...(along !== undefined && { description: along }),
      timeout: timeout ?? UNDO_MS,
      act: { text: "Undo", onPress: () => void undo() },
    });
  };
  return { may: mayStart(session, NO_ACTS), act, say };
}
