import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { RunningTurn } from "./running-turn.tsx";

test("the separator before what the turn is about stays with the text before it", () => {
  const { container } = render(
    <RunningTurn
      turn={{
        kind: "stage",
        sessionKey: "s-1",
        attempt: 2,
        stage: "implement",
        worker: "implementer",
        startedAt: "2026-03-08T11:00:00Z",
        runtimeAlive: true,
      }}
      now="2026-03-08T12:00:00Z"
    />,
  );
  const parts = [...(container.firstElementChild?.children ?? [])];
  const [, first, note] = parts;
  expect(first?.textContent).toMatch(/ago\) ·$/);
  expect(note?.textContent).toBe("stage implement · attempt 2 · implementer");
});
