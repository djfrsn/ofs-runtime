/** For the tests of the words of events: one event of a type, and what its row says as one text. */
import { agentName } from "../../kit/agent-mark.tsx";
import { modelName } from "../../kit/model-name.ts";
import type { ListedEventData } from "./depth-reads.ts";
import type { Payload } from "./event-parts.ts";
import { rowOf } from "./event-words.ts";

export const event = (
  type: string,
  payload: Payload = {},
): ListedEventData => ({
  id: "e-1",
  seq: 1,
  type,
  time: "2026-01-15T09:46:10.000Z",
  stage: "implement",
  worker: "lifecycle-worker",
  kind: "other",
  payload,
});

/** The words of a row as one text. */
export const said = (type: string, payload: Payload = {}) =>
  (rowOf(event(type, payload))?.words ?? [])
    .map((word) =>
      "adapter" in word
        ? `${agentName(word.adapter)}, ${modelName(word.model)}`
        : Object.values(word)[0],
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
