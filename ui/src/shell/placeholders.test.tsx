import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { NotBuilt } from "./placeholders.tsx";

test("a view that is not built yet says so plainly", () => {
  render(<NotBuilt view="numbers" />);
  expect(
    screen.getByRole("heading", { level: 1, name: "Numbers: not built yet" }),
  ).toBeTruthy();
});
