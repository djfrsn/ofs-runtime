import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "./app.tsx";

test("the page has one main region with the product's name as its heading", () => {
  render(<App />);
  const heading = screen.getByRole("heading", { level: 1 });
  expect(heading.textContent).toBe("ofs control room");
  expect(screen.getAllByRole("main")).toHaveLength(1);
});
