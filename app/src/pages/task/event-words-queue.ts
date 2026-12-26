/** The words of the events of the factory's queue. */
import { plain, quiet, type Say, str } from "./event-parts.ts";

/** Why a lane of the queue got the slot. */
const WHY = new Map([
  ["owed", "owed a slot"],
  ["lent", "lent a free slot"],
  ["reserved", "lent a slot kept for other work"],
]);

export const SAYS_QUEUE = {
  "queue.started": (p) =>
    plain(
      "play",
      "Started by the queue",
      ...(str(p["lane"]) === undefined
        ? []
        : [" from lane ", { strong: str(p["lane"]) ?? "" }]),
      ...quiet(WHY.get(str(p["why"]) ?? ""), str(p["key"])),
    ),
} satisfies Readonly<Record<string, Say>>;
