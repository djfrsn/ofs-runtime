/** The words of the events of a task's documents. */
import { expect, test } from "vitest";
import { said } from "./event-said.ts";

test("a document that could not be written for the agent says which and why", () => {
  expect(
    said("document.not_written", {
      visit: 1,
      name: "drawing.html",
      reason: "ENOSPC: no space left on device",
    }),
  ).toBe(
    "Document not written for the agent drawing.html · ENOSPC: no space left on device",
  );
});
