// @module-tag ordinary
/**
 * The conversation of a visit, entry by entry: each result in the form of its kind, what a closed
 * row says, what opens by itself, and what is asked of the server and when. How it looks, and the
 * icons under the pointer: `test/browser/next/task-conversation.test.ts`.
 */
import { cleanup, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { MARKUP, NEWEST } from "./seed-visit-talk.ts";
import {
  InSight,
  json,
  line,
  open,
  opener,
  pass,
  press,
  row,
  body,
  talk,
  unfold,
} from "./talk.testing.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", InSight);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("each kind of result is in its own form when its row is opened (AC1)", async () => {
  await open("visit-talk-kinds");
  await unfold();
  // A change: the lines with their numbers, and how many on the row.
  expect(line("Edited src/settings")).toMatch(
    /\+2 lines put in−1 lines taken away/,
  );
  const change = await press("Edited src/settings");
  expect(
    [...change.querySelectorAll(".kit-change-line")].map((one) => [
      one.getAttribute("data-kind"),
      one.textContent,
    ]),
  ).toContainEqual(["added", expect.stringMatching(/^5\+put in: .*useChoice/)]);
  // The text of a file is code with numbers.
  await press("Read 3 files");
  const file = await press("Read src/settings/Notifications.tsx");
  expect(line("Read src/settings/Notifications.tsx")).toContain("7 lines");
  expect(file.querySelector(".ofs-result-code > div")?.textContent).toBe(
    '1import { flags } from "../flags";',
  );
  // What a search found, by file, with what was searched for marked.
  expect(line("Searched for pushOptIn")).toContain("3 in 3 files");
  const found = await press("Searched for pushOptIn");
  expect(
    [...found.querySelectorAll(".ofs-result-file")].map(
      (one) => one.textContent,
    ),
  ).toEqual([
    "src/flags.ts",
    "src/settings/Notifications.tsx",
    "src/settings/index.ts",
  ]);
  expect(
    [...found.querySelectorAll("mark")].map((one) => one.textContent),
  ).toEqual(["pushOptIn", "pushOptIn", "pushOptIn"]);
  // A picture is asked for by its address, and a press makes it larger.
  const picture = within(
    (await press("take screenshot")) instanceof HTMLElement
      ? row("take screenshot")
      : document.body,
  ).getByRole("button", { name: /^Larger/ });
  expect(picture.querySelector("img")?.getAttribute("src")).toMatch(
    /^\/api\/task\/t-depth3\/conversation\/e-board-turn2\/\d+$/,
  );
  fireEvent.click(picture);
  expect(picture.getAttribute("aria-pressed")).toBe("true");
  // What a command wrote, with its exit code and its time on the row.
  await press("Ran cat day.log");
  expect(line("1 of 214 failed")).toBe(
    "Ran npm test · 1 of 214 failedexit 1·38s",
  );
});

test("a command that wrote nothing is a row and does not open (AC1)", async () => {
  await open("visit-talk-kinds");
  await unfold();
  expect(line("Ran npx eslint .")).toBe("Ran npx eslint .exit 0·4s");
  expect(opener("Ran npx eslint .")?.getAttribute("aria-expanded")).toBeFalsy();
});

test("a tool nobody has seen is shown by what came back: records, one record, text (AC2)", async () => {
  await open("visit-talk-kinds");
  await unfold();
  expect(line("list issues")).toBe("tracker · list issues2 results·1s");
  const list = await press("list issues");
  expect(list.querySelector("dl")?.textContent).toBe("stateopenlabelsettings");
  expect(
    [...list.querySelectorAll("tr")].map((one) =>
      [...one.children].map((cell) => cell.textContent),
    ),
  ).toEqual([
    ["number", "title", "author"],
    ["132", "Settings: push opt-in", "river"],
    ["129", "Settings: the order of the list", "sam"],
  ]);
  const one = await press("get issue");
  expect([...one.querySelectorAll("dl")].at(-1)?.textContent).toContain(
    'priority2labels["settings","push"]',
  );
  const text = await press("Weather station");
  expect(text.textContent).toBe(`ok 21.4C rh=48 ${MARKUP}`);
});

test("markup in a result is its text, and none of it is in the page (AC7)", async () => {
  await open("visit-talk-kinds");
  await unfold();
  const text = await press("Weather station");
  expect(text.textContent).toContain(MARKUP);
  expect(text.querySelector("script, img, b")).toBeNull();
  expect(await json("Weather station")).toContain("<script>");
  expect(body("Weather station")?.querySelector("script, img, b")).toBeNull();
});

test("every row is closed but the newest that failed, which says why (AC3)", async () => {
  await open("visit-talk-kinds");
  const opened = talk()
    .getAllByRole("button", { expanded: true })
    .map((button) => button.querySelector(".ofs-entry-words")?.textContent)
    .filter((words) => words !== undefined);
  expect(opened).toEqual(["Ran npm test · 1 of 214 failed"]);
  expect(line("npm test -- src/settings")).toContain("error: no such folder");
  // Closed by hand it stays closed.
  fireEvent.click(opener("1 of 214 failed") ?? document.body);
  await pass(5000);
  expect(body("1 of 214 failed")).toBeUndefined();
});

test("a refused call shows the rule and the file that sets it (AC3)", async () => {
  await open("visit-talk-kinds");
  const words = "Not allowed: npm install @example/push-notifications";
  expect(line(words)).toBe(
    `${words} · no new packages without a personfactory.yaml`,
  );
  expect((await press(words)).textContent).toBe(
    "Ruleno new packages without a personSet infactory.yaml",
  );
});

test("a call that runs shows what it wrote last, and what ended says when its result comes (AC3)", async () => {
  await open("visit-talk-writes");
  const running = row("Running npx playwright test");
  expect(running.getAttribute("data-tone")).toBe("now");
  expect(
    [...running.querySelectorAll(".ofs-result-stretch > div")].map(
      (one) => one.textContent,
    ),
  ).toEqual(NEWEST.split("\n"));
  expect(talk().getByText(/shown once this turn has ended/)).toBeTruthy();
  // The first is of the turn before: its results were removed.
  expect(
    talk()
      .getAllByText("src/flags.ts")
      .map((one) => one.closest("li")?.textContent),
  ).toEqual(["Read src/flags.tsResult not kept", "Read src/flags.ts"]);
});

test("calls of one kind in a row are one row, and each is in it (AC4)", async () => {
  await open("visit-talk-kinds");
  await unfold();
  const reads = await press("Read 3 files");
  expect(
    [...reads.querySelectorAll(".ofs-entry-words")].map(
      (one) => one.textContent,
    ),
  ).toEqual([
    "Read src/settings/Notifications.tsx",
    "Read src/flags.ts",
    "Read docs/specs/push-opt-in.md",
  ]);
});

test("a helper agent is one row, and its conversation opens inside (AC4)", async () => {
  await open("visit-talk-kinds");
  await unfold();
  expect(line("Helper agent")).toBe(
    "Helper agent · Who else reads the flag?2 calls·41s",
  );
  expect(talk().queryByText("src/settings/index.ts")).toBeNull();
  const inside = await press("Helper agent");
  expect(inside.textContent).toMatch(
    /Find every place.*Read src\/settings\/index\.ts.*Ran git log.*Two places do/s,
  );
});

test("a long output has its first and last lines and its error, with a press for the rest (AC5)", async () => {
  await open("visit-talk-kinds");
  const output = body("1 of 214 failed");
  const more = within(row("1 of 214 failed")).getAllByRole("button", {
    name: /more lines$/,
  });
  expect(more.map((button) => button.textContent)).toEqual([
    "9 more lines",
    "6 more lines",
  ]);
  expect(output?.textContent).toMatch(
    /^✓ src\/part-1\/.*FAIL src.*expected "on".*41:18.*✓ src\/part-30\/.*Time {3}37.8s$/s,
  );
  expect(output?.textContent).not.toContain("part-12/");
  fireEvent.click(more[0] ?? document.body);
  expect(output?.textContent).toContain("part-12/");
});

test("View JSON shows the call and its result as they were recorded (AC6)", async () => {
  await open("visit-talk-kinds");
  await unfold();
  const said = JSON.parse(await json("list issues"));
  expect(said).toMatchObject({
    call: { title: "mcp__tracker__list_issues", kind: "other" },
    input: { state: "open", label: "settings" },
    result: { kind: "list", parts: [[{ number: 132 }, { number: 129 }]] },
  });
  // Of several in one row, each of them; and of one with nothing to open too.
  expect(JSON.parse(await json("Read 3 files"))).toHaveLength(3);
  expect(JSON.parse(await json("Ran npx eslint ."))).toMatchObject({
    result: { kind: "output", exitCode: 0, parts: [] },
  });
});

test("a large result is asked for when its row opens, and a part of it is drawn (AC8)", async () => {
  const asked = await open("visit-talk-kinds");
  const talkPaths = asked.filter((path) => /\/conversation\//.test(path));
  const sizes = asked.length;
  expect(line("Ran cat day.log")).toBe("Ran cat day.logexit 0·1s");
  const log = await press("Ran cat day.log");
  const added = asked
    .slice(sizes)
    .filter((path) => /conversation\//.test(path));
  // The result, and what the call was given; neither was asked for before.
  expect(added).toHaveLength(2);
  expect(talkPaths).not.toContain(added[0]);
  expect(log.querySelectorAll(".ofs-result-stretch > div")).toHaveLength(16);
  expect(log.textContent).toContain("8,984 more lines");
});

test("what is not kept says so on its row, and does not open (AC9)", async () => {
  await open("visit-talk-kinds");
  expect(line("Ran npm ci")).toBe("Ran npm ciResult not kept");
  expect(row("Ran npm ci").querySelector("[aria-expanded]")).toBeNull();
  cleanup();
  await open("visit-talk");
  const ends = [
    ...document.querySelectorAll(".ofs-entry:not([data-tone=denied])"),
  ].map((one) => one.querySelector(".ofs-entry-end")?.textContent);
  expect(ends.length).toBeGreaterThan(5);
  expect(ends.every((end) => end?.includes("Result not kept"))).toBe(true);
});

test("a thought is open text in its place, with its mark and its time (AC1)", async () => {
  await open("visit-talk-kinds");
  const items = talk().getAllByRole("listitem");
  const thoughts = items.filter((one) => one.className === "ofs-thought");
  expect(thoughts.map((one) => one.textContent)).toEqual([
    expect.stringMatching(/^The agent thought for 6sThe toggle has to stay/),
    expect.stringMatching(/^The agent thought for 3sNow the picture/),
    expect.stringMatching(/^The agent thought for 9sIt expected/),
  ]);
  for (const one of thoughts)
    expect(one.querySelector('[data-icon="think"]')).toBeTruthy();
  expect(thoughts[2]?.querySelector("strong")?.textContent).toBe(
    "The key is made anew",
  );
  // It stands between what was done before it and after it.
  const words = items.map((one) => one.textContent);
  const place = (text: string) => words.findIndex((one) => one.includes(text));
  expect(place("changed 1 file")).toBeLessThan(place("Now the picture"));
  expect(place("Now the picture")).toBeLessThan(place("take screenshot"));
});
