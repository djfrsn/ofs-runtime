/**
 * What the Evidence view of a task says of its proofs, its decisions and the comparison of its log
 * with its tables, in the frame over its made-up server; its look: `test/browser/next/task-evidence.test.ts`.
 */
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
import type { ProofRunData, VerifyData } from "./evidence-reads.ts";
import {
  fileFacts,
  fileKind,
  integrityWords,
  runWords,
  tookText,
} from "./evidence-words.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main").textContent;

test.each([
  [
    "evidence-proofs",
    "Proofs2 test proofs · 1 screenshot · 3 of 3 criteria proven",
  ],
  [
    "evidence-proofs",
    "Red → greeneach test failed before the change and passes after it",
  ],
  ["evidence-proofs", "AC1test · npm test -- test/index/nightly.test.ts"],
  ["evidence-proofs", "Failsat base 7f3e21a · 38 ms"],
  ["evidence-proofs", "Passesat 91bd0c4 · 41 ms"],
  [
    "evidence-proofs",
    "Test file changed after the proof · flagged, not failed",
  ],
  [
    "evidence-proofs",
    "test/index/fallback.test.ts was modified after the base commit 7f3e21a.",
  ],
  ["evidence-proofs", "Passesviewport 1440x900 at 91bd0c4 · 2s"],
  [
    "evidence-proofs",
    "ScreenshotAC3/search-1440x900.png1440×900 · 47 KB · image/png",
  ],
  ["evidence-proofs", "Open the evidence sheet"],
  [
    "evidence-proofs",
    "Log verifiedMatches412 events · the state rebuilt from the log matches what the runtime reads · checked 2m ago",
  ],
  ["evidence-proofs", "Last check: 0 differencesofs verify"],
  [
    "evidence-lacking",
    "1 test proof · 1 metric · 1 proof by a person · 1 command proof · 0 of 5 criteria proven",
  ],
  ["evidence-lacking", "Timed outat 91bd0c4"],
  [
    "evidence-lacking",
    "FailedThe test passes at the base too: it does not show the change.",
  ],
  ["evidence-lacking", "Not provenNothing reported the metric."],
  [
    "evidence-lacking",
    "Needs a personA person looks at the swap and says so at the gate.",
  ],
  [
    "evidence-lacking",
    "Not collected yetThe runtime has collected nothing for it under the plan.",
  ],
  ["evidence-lacking", "Not in the planThe plan proves nothing for AC5."],
  ["evidence-decisions", "Decisions3 recorded · 2 in force"],
  [
    "evidence-decisions",
    "D1Keep the old index until the new one is whole, then swap.",
  ],
  [
    "evidence-decisions",
    "Recorded atImplement, visit 1 · implement-worker / sonnet",
  ],
  ["evidence-decisions", "Replaced byD3"],
  ["evidence-decisions", "Named atgate plan, gate ship"],
  [
    "evidence-differs",
    "Log differsDiffers412 events · the state rebuilt from the log is not what the runtime reads",
  ],
  ["evidence-differs", "Last check: 2 differences"],
  ["evidence-differs", "statusthe log says completed, the table says running"],
  ["evidence-old-server", "This server does not compare"],
])("%s: the page says “%s”", async (state, words) => {
  await open(state);
  expect(main()).toContain(words);
});

test("the stage a decision was recorded at has its identifier behind its name", async () => {
  await open("evidence-decisions");
  const [where] = screen.getAllByText(/^Implement, visit 1/);
  expect(where?.getAttribute("title")).toBe(
    "implement, visit 1 · implement-worker / sonnet",
  );
});

test("Red → green is said only where every test failed at the base and passes at the head", async () => {
  await open("evidence-lacking");
  // Its test passes at the base too.
  expect(main()).not.toContain("Red → green");
  cleanup();
  await open("evidence-decisions");
  expect(main()).not.toContain("Red → green");
});

test("a task under no proof plan says nothing of proofs, and one with no decision none of decisions", async () => {
  await open("evidence-decisions");
  expect(main()).not.toContain("Proofs");
  expect(main()).not.toContain("evidence sheet");
  cleanup();
  await open("evidence-proofs");
  expect(main()).not.toContain("Decisions");
  // Unopened, no output is read or shown.
  expect(main()).not.toContain("AssertionError");
});

test("Output opens what each run wrote, in place, as text", async () => {
  await open("evidence-proofs");
  const output = screen.getByRole("button", {
    name: "Output of the proof of AC2",
  });
  expect(output.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(output);
  await pass();
  expect(output.getAttribute("aria-expanded")).toBe("true");
  const shown = document.getElementById(
    output.getAttribute("aria-controls") ?? "",
  );
  if (shown === null) throw new Error("nothing is opened");
  expect(shown.textContent).toContain(
    "base · npm test -- test/index/fallback.test.ts",
  );
  // The markup a run wrote is its text: no element is made of it.
  expect(shown.textContent).toContain(
    "<script>document.title = 'ran'</script>",
  );
  expect(shown.querySelector("script")).toBeNull();
  expect(shown.querySelectorAll("pre")).toHaveLength(2);
  // The screenshot's run kept no output: its row has no way to one.
  expect(
    screen.queryByRole("button", { name: "Output of the proof of AC3" }),
  ).toBeNull();
  fireEvent.click(output);
  expect(shown.querySelector("pre")).toBeNull();
});

test("what the evidence does not serve is switched off, and the sheet opens in a tab that cannot reach back", async () => {
  await open("evidence-proofs");
  for (const name of [/^View change/, /^Open full size/])
    expect(
      screen.getByRole("button", { name }).getAttribute("aria-disabled"),
    ).toBe("true");
  const sheet = screen.getByRole("link", { name: /Open the evidence sheet/ });
  expect(sheet.getAttribute("href")).toBe("/api/task/t-proof1/sheet");
  expect(sheet.getAttribute("target")).toBe("_blank");
  expect(sheet.getAttribute("rel")).toBe("noopener noreferrer");
});

test("Verify again asks the server once more, and the card stays as it is meanwhile", async () => {
  await open("evidence-differs");
  const card = screen.getByRole("group", { name: "Integrity" });
  const again = within(card).getByRole("button", { name: /Verify again/ });
  expect(card.textContent).toContain("Log differs");
  fireEvent.click(again);
  expect(card.textContent).toContain("Log differs");
  await pass();
  expect(card.textContent).toContain("Last check: 2 differences");
  expect(again.getAttribute("aria-busy")).toBeNull();
});

const RUN: ProofRunData = {
  label: "head",
  command: "npm test",
  commit: "91bd0c4e2a7f",
  exitCode: 0,
  timedOut: false,
  durationMs: 41,
  output: { event: "", path: "" },
};

test("the words of a run, a file and the comparison", () => {
  expect(runWords(RUN)).toEqual({
    tone: "ok",
    word: "Passes",
    at: "at",
    commit: "91bd0c4",
    took: "41 ms",
  });
  expect(runWords({ ...RUN, label: "base", exitCode: 1 })).toMatchObject({
    tone: "fail",
    word: "Fails",
    at: "at base",
  });
  expect(
    runWords({ ...RUN, label: "setup head", exitCode: null }),
  ).toMatchObject({ word: "Fails", at: "setup head at" });
  expect(runWords({ ...RUN, timedOut: true }).word).toBe("Timed out");
  expect([tookText(999), tookText(1000), tookText(62_000)]).toEqual([
    "999 ms",
    "1s",
    "1m 2s",
  ]);
  expect(["image/png", "video/webm", "text/plain"].map(fileKind)).toEqual([
    "Screenshot",
    "Video",
    "File",
  ]);
  expect(
    fileFacts({ path: "a", mediaType: "video/webm", size: 3_400_000 }),
  ).toBe("3.2 MB · video/webm");
  expect(fileFacts({ path: "a", mediaType: "text/plain", size: 12 })).toBe(
    "12 B · text/plain",
  );
  const now = "2026-01-01T00:10:00Z";
  const verify: VerifyData = {
    checkedAt: "2026-01-01T00:09:40Z",
    events: 1,
    consistent: true,
    differences: [],
  };
  expect(integrityWords(verify, now).text).toBe(
    "1 event · the state rebuilt from the log matches what the runtime reads · checked just now",
  );
  // A check later than the page's own time is of just now, and never of the future.
  expect(
    integrityWords({ ...verify, checkedAt: "2026-01-01T00:11:00Z" }, now).text,
  ).toContain("checked just now");
  expect(integrityWords(undefined, now).title).toBe("Comparing the log");
  expect(integrityWords("failed", now)).toMatchObject({
    title: "The comparison could not be read",
    pill: undefined,
  });
  expect(integrityWords(null, now)).toMatchObject({
    title: "This server does not compare",
    count: "none",
  });
});
