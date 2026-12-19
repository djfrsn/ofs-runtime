import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { CommandBox } from "./command.tsx";

test("a command wraps at its spaces and breaks a word only when the word alone is too wide", () => {
  const { container } = render(
    <CommandBox command="ofs run --factory web-app /a/very/long/path/that/does/not/fit" />,
  );
  const text = container.querySelector('[data-slot="command-text"]');
  const classes = text?.className.split(" ") ?? [];
  expect(classes).toContain("wrap-anywhere");
  expect(classes).not.toContain("break-all");
});
