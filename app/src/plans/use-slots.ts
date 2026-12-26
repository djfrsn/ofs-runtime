/**
 * The slots as they are changed on the page. A number a reader has asked for is drawn at once, and the
 * bar when the server has it; of several steps that wait for an answer only the last one is sent.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { sessionQuery } from "../data/acts.ts";
import type { SlotLines } from "../kit/slots-bar.tsx";
import { useServices } from "../shell/services.ts";
import type { Change, QueueActs } from "./queue-acts.ts";
import { type QueueData, queueKey } from "./queue-reads.ts";
import {
  keptIn,
  type OtherWork,
  slotsOf,
  slotsSaid,
  type Trade,
} from "./slots-model.ts";

type Wanted = Extract<Change, { act: "slots" | "lane-slots" }>;

/** What of the slots a change sets: a later one of the same takes its place. */
const setsOf = (change: Wanted): string =>
  change.act === "slots"
    ? change.what
    : ["lane", change.lane, change.with ?? ""].join("\n");

const isTrade = (change: Wanted): change is Wanted & Trade =>
  change.act === "lane-slots" && change.with !== undefined;

const NOT_A_PERSON = "Only a person sets how many tasks run at once";

/** Sends each change after the one before it, and holds what is asked for until it is so. */
function useWanted(factory: string, acts: QueueActs) {
  const client = useQueryClient();
  const [wanted, want] = useState<ReadonlyMap<string, Wanted>>(new Map());
  const [said, say] = useState("");
  const waits = useRef(new Map<string, Wanted>());
  const last = useRef<Promise<void>>(Promise.resolve());

  const sendNext = async (sets: string) => {
    const change = waits.current.get(sets);
    waits.current.delete(sets);
    if (change === undefined) return;
    const done = await acts.act(change);
    if (!waits.current.has(sets))
      want((now) => new Map([...now].filter(([one]) => one !== sets)));
    const queue = client.getQueryData<QueueData>(queueKey(factory));
    const slots = queue && slotsOf(queue);
    if (done !== undefined && slots !== undefined) say(slotsSaid(slots));
  };
  const give = (change: Wanted) => {
    const sets = setsOf(change);
    want((now) => new Map(now).set(sets, change));
    const isAsked = waits.current.has(sets);
    waits.current.set(sets, change);
    if (!isAsked) last.current = last.current.then(() => sendNext(sets));
  };
  return { wanted, said, give };
}

export function useSlots(factory: string, queue: QueueData, acts: QueueActs) {
  const { ask } = useServices();
  const { data: session } = useQuery(sessionQuery(ask));
  const { wanted, said, give } = useWanted(factory, acts);
  /** Where a line is dragged to at this moment. */
  const [drag, move] = useState<Trade>();
  const asked = [...wanted.values()];
  const data = slotsOf(queue, [
    ...asked.filter(isTrade),
    ...(drag === undefined ? [] : [drag]),
  ]);
  if (data === undefined) return undefined;

  const may = acts.may === true;
  const askedFor = (sets: string, now: number) =>
    wanted.get(sets)?.slots ?? now;
  const kept = {
    benchmarks: askedFor("benchmarks", data.kept.benchmarks),
    automations: askedFor("automations", data.kept.automations),
    repairs: askedFor("repairs", data.kept.repairs),
  };
  const total = askedFor("total", data.total);
  const tradeAt = (at: number, slots: number): Trade | undefined => {
    const [lane, other] = data.lanes.slice(at, at + 2);
    return lane && other && { lane: lane.name, with: other.name, slots };
  };
  const lines: SlotLines = {
    onMove: (at, slots) => move(tradeAt(at, slots)),
    onDrop: (at, slots) => {
      const trade = tradeAt(at, slots);
      move(undefined);
      if (trade !== undefined) give({ act: "lane-slots", ...trade });
    },
    onLeave: () => move(undefined),
  };
  const isPerson = session?.acts.kind === "person";
  const lanes = queue.lanes.length;
  return {
    said,
    bar: data.bar,
    lines: may && lanes > 1 ? lines : undefined,
    own: data.own,
    may,
    total: {
      value: total,
      /** One is left for tasks. */
      least: keptIn(kept) + 1,
      off: may
        ? isPerson
          ? undefined
          : NOT_A_PERSON
        : (acts.may ?? "Asking who this control room acts as"),
      set: (slots: number) => give({ act: "slots", what: "total", slots }),
    },
    kept,
    tasks: total - keptIn(kept),
    keep: (what: OtherWork, slots: number) =>
      give({ act: "slots", what, slots }),
    /** What a lane has; without `set` for who may not change it, and for the only one, which has all. */
    laneOf: (lane: string) => ({
      slots: askedFor(
        setsOf({ act: "lane-slots", lane, slots: 0 }),
        data.lanes.find(({ name }) => name === lane)?.slots ?? 0,
      ),
      most: data.tasks,
      set:
        may && lanes > 1
          ? (slots: number) => give({ act: "lane-slots", lane, slots })
          : undefined,
    }),
  };
}

export type Slots = NonNullable<ReturnType<typeof useSlots>>;
