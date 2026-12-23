import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PageCrash } from "./page-crash.tsx";

afterEach(cleanup);

function Throws(): never {
  throw new Error("no rows");
}

test("a page that throws leaves a notice with its fault, and another place draws again", () => {
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  const { rerender } = render(
    <PageCrash at="/a">
      <Throws />
    </PageCrash>,
  );
  expect(screen.getByRole("alert").textContent).toContain("no rows");
  rerender(
    <PageCrash at="/b">
      <p>the other page</p>
    </PageCrash>,
  );
  expect(screen.getByText("the other page")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  quiet.mockRestore();
});
