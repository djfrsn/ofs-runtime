/** What the label walk says and does, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { keysHint } from "./label.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`scorers/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./scorers.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const labels = () => within(main()).getAllByRole("radio");
const chosen = () =>
  labels()
    .filter((label) => label.getAttribute("aria-checked") === "true")
    .map((label) => label.textContent);

test("the keys it names are the keys there are", () => {
  expect(keysHint(1)).toBe("Press 1 to answer");
  expect(keysHint(2)).toBe("Press 1 or 2 to answer");
  expect(keysHint(3)).toBe("Press 1, 2 or 3 to answer");
  expect(keysHint(12)).toBe("Press 1, 2, 3, 4, 5, 6, 7, 8 or 9 to answer");
  expect(keysHint(0)).toBe("");
});

test("a sample is shown with what the judge read and without its verdict, and says how far the walk is", async () => {
  await open("label");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Label pr-quality",
  );
  const text = main().textContent ?? "";
  expect(text).toContain("14 of 20 labelled");
  expect(text).toContain("Of those, the judge failed 6 and passed 8");
  expect(text).toContain("Task 15 of 20");
  expect(text).toContain("What the judge was shown");
  expect(text).toContain("Is the change correct, in scope and verified?");
  expect(text).toContain("Press 1, 2 or 3 to answer");
  expect(text).not.toContain("The judge said");
  expect(labels().map((label) => label.textContent)).toEqual([
    "1solidCorrect, in scope, verified.",
    "2weakWrong or unverified.",
    "3unsureCan't tell from this.",
  ]);
  expect(chosen()).toEqual([]);
  expect(document.title).toContain("Label");
});

test("a key answers, the judge's verdict comes only then, and the label is sent once", async () => {
  const server = await open("label");
  fireEvent.keyDown(document.body, { key: "1" });
  await pass();
  expect(chosen()).toEqual(["1solidCorrect, in scope, verified."]);
  const text = main().textContent ?? "";
  expect(text).toContain("The judge said");
  expect(text).toContain("weak");
  expect(text).toContain("You disagree");
  expect(text).toContain("Saved as your label: sam · in this app.");
  // A second key changes nothing: the answer is in.
  fireEvent.keyDown(document.body, { key: "2" });
  await pass();
  expect(chosen()).toEqual(["1solidCorrect, in scope, verified."]);
  expect(server.sent).toEqual([
    [
      "/api/act/label",
      {
        factory: "storefront-00000001",
        scorer: "pr-quality",
        key: "t-made07/implementer",
        label: "solid",
      },
    ],
  ]);
  expect(
    within(main()).getByRole("link", { name: "Open the task" }),
  ).toHaveProperty("pathname", "/storefront-00000001/tasks/t-made07");
});

test("a click answers too, and a judge that agrees says so", async () => {
  await open("label-agrees");
  const [first] = labels();
  if (first === undefined) throw new Error("no label");
  fireEvent.click(first);
  await pass();
  expect(main().textContent).toContain("You agree");
});

test("a key pressed while writing somewhere is no answer", async () => {
  const server = await open("label");
  const box = document.createElement("input");
  document.body.append(box);
  fireEvent.keyDown(box, { key: "1" });
  await pass();
  box.remove();
  expect(chosen()).toEqual([]);
  expect(server.sent).toEqual([]);
});

test("a label the server refuses is given back to choose again, with the reason and the command", async () => {
  await open("label-refused");
  fireEvent.keyDown(document.body, { key: "2" });
  await pass();
  expect(chosen()).toEqual([]);
  const text = main().textContent ?? "";
  expect(text).toContain("is not defined by scorer PR quality");
  expect(text).toContain("ofs score agreement pr-quality");
  expect(labels().every((label) => !label.hasAttribute("disabled"))).toBe(true);
});

test("a control room that only reads shows the sample, takes no label and gives the command", async () => {
  const server = await open("label-read-only");
  expect(labels().every((label) => label.hasAttribute("disabled"))).toBe(true);
  fireEvent.keyDown(document.body, { key: "1" });
  await pass();
  expect(server.sent).toEqual([]);
  const text = main().textContent ?? "";
  expect(text).toContain("--read-only");
  expect(text).toContain("ofs score agreement pr-quality");
  expect(text).not.toContain("Press 1");
});

test("with every sample labelled it says what the record says", async () => {
  await open("label-done");
  const text = main().textContent ?? "";
  expect(text).toContain("20 of 20 labelled");
  expect(text).toContain("validated");
  expect(text).toContain("All 20 samples of the walk have your label.");
  expect(text).toContain(
    "The judge agrees with you on 90% of 20 labelled, kappa 0.71.",
  );
  expect(within(main()).queryAllByRole("radio")).toEqual([]);
});

test("with fewer verdicts than the validation needs, and with none, it says what to run", async () => {
  await open("label-too-few");
  expect(main().textContent).toContain(
    "Every verdict of this scorer has your label: 2 of the 20 its validation needs.",
  );
  cleanup();
  await open("label-nothing");
  expect(main().textContent).toContain(
    "This scorer has no verdict under its current rubric",
  );
  expect(main().textContent).toContain("ofs score <task> --scorer pr-quality");
});

test("a scorer that is not there says so", async () => {
  await open("label-unknown");
  expect(main().textContent).toContain(
    "This factory has no scorer pr-quality to label",
  );
});

test("a scorer's page leads to its walk", async () => {
  await open("one-not-validated");
  expect(
    within(main()).getByRole("link", { name: "Label its tasks" }),
  ).toHaveProperty("pathname", "/storefront-00000001/scorers/tests-run/label");
});
