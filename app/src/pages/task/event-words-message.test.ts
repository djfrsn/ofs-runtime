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
