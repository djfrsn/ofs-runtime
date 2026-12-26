/** The one place a stage's identifier becomes the name a person reads. */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { StageName } from "./stage-name.tsx";
import { stageName, workerName } from "./stage-words.ts";

afterEach(cleanup);

test.each([
  ["early_result", "Early result"],
  ["unit-tests", "Unit tests"],
  ["implement", "Implement"],
  ["a__b--c", "A b c"],
  ["_private", "Private"],
  ["runCI", "RunCI"],
  ["Review", "Review"],
  ["--", "--"],
  ["", ""],
])("%s reads “%s”", (id, name) => {
  expect(stageName(id)).toBe(name);
});

test("the identifier is the title of the name", () => {
  render(<StageName id="early_result" />);
  expect(screen.getByText("Early result").getAttribute("title")).toBe(
    "early_result",
  );
});

test.each([
  ["lifecycle-worker", "Lifecycle worker"],
  ["@ofs/core/docs-writer", "@ofs/core/docs-writer"],
])("the worker %s reads “%s”", (id, name) => {
  expect(workerName(id)).toBe(name);
});
