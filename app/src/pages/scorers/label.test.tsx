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
import { keysHint, leftWords } from "./label.tsx";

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

test("a label that does not end the walk says when the judge's verdicts come", () => {
  expect(leftWords(3, 20)).toBe(
    "3 more to label. What the judge said shows after the last one.",
  );
  expect(leftWords(0, 20)).toBe(
    "Every task it scored has your label. What the judge said shows once 20 have one.",
  );
});

test("a sample is shown with what the judge read and without its verdict, and says how far the walk is", async () => {
  await open("label");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Label pr-quality",
  );
  const text = main().textContent ?? "";
  expect(text).toContain("14 of 20 labelled");
  // How many the judge failed so far would say what it said of the last one.
  expect(text).not.toContain("the judge failed");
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

test("a key answers, the judge's verdict does not come yet, and the label is sent once", async () => {
  const server = await open("label");
  fireEvent.keyDown(document.body, { key: "1" });
  await pass();
  expect(chosen()).toEqual(["1solidCorrect, in scope, verified."]);
  const text = main().textContent ?? "";
  expect(text).not.toContain("The judge said");
  expect(text).not.toMatch(/You (dis)?agree/);
  expect(text).toContain(
    "5 more to label. What the judge said shows after the last one.",
  );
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

test("the last label gives back what the judge said of every task, with its reasons, until the person is done", async () => {
  await open("label-last");
  expect(main().textContent).toContain("Task 20 of 20");
  const [first] = labels();
  if (first === undefined) throw new Error("no label");
  fireEvent.click(first);
  await pass();
  const said = within(main()).getByRole("region", {
    name: "What the judge said",
  });
  expect(said.textContent).toContain(
    "You are on the judge's side for 9 of 10 tasks it failed and 10 of 10 it passed, kappa 0.90. The scorer is validated.",
  );
  expect(within(said).getAllByText(/^You agree$/)).toHaveLength(19);
  expect(within(said).getAllByText(/^You disagree$/)).toHaveLength(1);
  // Every reason is there without a press.
  expect(
    within(said).getAllByText(/nothing shows recent\.ts was run/),
  ).toHaveLength(10);
  expect(
    within(said).getAllByRole("link", { name: "Open the task" }),
  ).toHaveLength(20);
  fireEvent.click(within(said).getByRole("button", { name: "Done" }));
  await pass();
  expect(
    within(main()).queryByRole("region", { name: "What the judge said" }),
  ).toBeNull();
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
  expect(text).toContain("The walk is over: 20 samples have your label.");
  expect(text).toContain(
    "You are on the judge's side for 8 of 10 tasks it failed and 10 of 10 it passed, kappa 0.71. The scorer is validated.",
  );
  expect(within(main()).queryAllByRole("radio")).toEqual([]);
  // A later label is added to the same record.
  expect(
    within(main()).getByRole("button", { name: "Label one more" }),
  ).toBeDefined();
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
