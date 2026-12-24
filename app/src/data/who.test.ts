/** The words for whoever did something to a task, from what the server says of them. */
import { expect, test } from "vitest";
import { doerOf, type Who } from "./who.ts";

const BOT = { kind: "delegate", name: "foreman-bot" };

const CASES: [string, Who, string, string][] = [
  [
    "a person",
    { by: "human", actor: { kind: "person", name: "sam" } },
    "person",
    "sam",
  ],
  ["a person nobody named", { by: "human" }, "person", "a person"],
  ["a name of an older log", { by: "sam" }, "person", "sam"],
  [
    "a delegate for a person",
    { by: "delegate", delegate: "foreman-bot", for: "sam", actor: BOT },
    "delegate",
    "foreman-bot for sam",
  ],
  [
    "a delegate, for whom is not recorded",
    { by: "delegate", actor: BOT },
    "delegate",
    "foreman-bot",
  ],
  ["an agent", { by: "agent" }, "agent", "an agent"],
  ["the runtime", { by: "runtime" }, "runtime", "the factory"],
];

test.each(CASES)("%s", (_name, who, kind, words) => {
  expect(doerOf(who)).toEqual({ kind, words });
});
