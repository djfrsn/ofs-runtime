import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { CheckpointsPane } from "./checkpoint-pane.tsx";

const LONG = "implementation-checkpoint-".repeat(8);

test("a long name of a checkpoint or of a gate is whole in the text and in its title", () => {
  render(
    <CheckpointsPane
      checkpoints={[
        {
          name: `${LONG}stop`,
          place: "after Ship",
          placeKnown: "after ship",
          count: "1 task",
        },
      ]}
      gates={[
        {
          id: "a",
          gate: `${LONG}gate`,
          place: "after Ship",
          rule: "yes",
          why: "An approval answers it.",
        },
      ]}
      source={{ file: "factory.yaml", text: "x-ofs:" }}
    />,
  );
  for (const name of [`${LONG}stop`, `${LONG}gate`]) {
    const shown = screen.getByText(name);
    expect(shown.tagName).toBe("CODE");
    expect(shown.getAttribute("title")).toBe(name);
  }
  expect(
    screen.getByRole("cell", { name: `${LONG}gate after Ship` }),
  ).toBeDefined();
});
