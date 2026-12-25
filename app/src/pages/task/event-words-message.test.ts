/** The words of the events of a person's messages. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

test("a message says who sent it and to whom, with its text whole", () => {
  const message = {
    to: "implementer",
    sessionKey: "t-1:implementer",
    text: "Keep the old name.\nIt is in the docs.",
    by: "delegate",
    actor: { kind: "delegate", name: "foreman", via: "cli" },
  };
  expect(said("message.sent", message)).toBe(
    "Message from foreman to implementer",
  );
  expect(rowOf(event("message.sent", message))?.quote).toBe(message.text);
});

test("a delivery says whether the words came with the prompt or during the turn", () => {
  const sessionKey = "t-1:implementer";
  expect(said("message.delivered", { messages: ["m-1"], sessionKey })).toBe(
    "1 message delivered with the turn's prompt",
  );
  const duringTurnAt = "2026-01-15T12:00:00.000Z";
  expect(
    said("message.delivered", { messages: ["m-1"], sessionKey, duringTurnAt }),
  ).toBe("1 message delivered during the turn");
});
