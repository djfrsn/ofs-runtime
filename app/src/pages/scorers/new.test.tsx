// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  DRAFT_CHECK_PATH,
  DRAFT_PUBLISH_PATH,
  DraftBody,
  scorerFile,
} from "../../../../src/app/act-draft.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { BLANK, draftOf, errorsOf, keptDraft, previewOf } from "./draft.ts";
import { FILLED } from "./draft-seed.ts";
import { SHOP } from "./seed.ts";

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
const text = () => main().textContent ?? "";
const button = (name: string) => within(main()).getByRole("button", { name });
const field = (name: string) => within(main()).getByRole("textbox", { name });
const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const off = (one: HTMLElement) =>
  one.hasAttribute("disabled") || one.getAttribute("aria-disabled") === "true";
const press = async (name: string) => {
  fireEvent.click(button(name));
  await pass();
};

test("the form's draft: what is wrong with a field, and the file a filled form writes", () => {
  expect(draftOf(BLANK)).toBeUndefined();
  expect(errorsOf(BLANK)).toEqual({
    slug: "A scorer needs a name.",
    rubric: "Say what passes and what fails.",
  });
  expect(errorsOf({ ...FILLED, slug: "Bad Name" })["slug"]).toContain(
    "Lower-case",
  );
  expect(errorsOf({ ...FILLED, slug: "new" })["slug"]).toContain("address");
  expect(errorsOf({ ...FILLED, passingScore: "2" })["passingScore"]).toBe(
    "A number from 0 to 1.",
  );
  const twice = errorsOf({
    ...FILLED,
    labels: [
      { id: "a", value: "pass", score: "1" },
      { id: "b", value: "pass", score: "x" },
    ],
  });
  expect(twice).toEqual({
    "label-b": "Two labels have this name.",
    "score-b": "A number from 0 to 1.",
  });
  const draft = draftOf(FILLED);
  if (draft === undefined) throw new Error("the filled form has no draft");
  // The page previews with the builder the server writes with.
  expect(previewOf(FILLED)).toEqual(scorerFile(draft));
  expect(previewOf(FILLED).path).toBe("scorers/changelog-entry/scorer.md");
  expect(previewOf(FILLED).text).toContain("samplingRate: 25");
  expect(previewOf(BLANK).path).toBe("scorers/<name>/scorer.md");
});

test("New scorer on the Scorers page leads to the form", async () => {
  await open("three");
  const link = within(main()).getByRole("link", { name: "New scorer" });
  expect(link.getAttribute("href")).toMatch(/\/scorers\/new$/);
});

test("the blank form: nothing can be validated or published, and the file is shown as it would be", async () => {
  const server = await open("new");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "New scorer",
  );
  expect(off(button("Validate"))).toBe(true);
  expect(off(button("Publish as a pull request"))).toBe(true);
  expect(text()).toContain("scorers/<name>/scorer.md");
  expect(text()).toContain("New file");
  expect(text()).not.toContain("Error:");
  // What is drawn and not built says so.
  for (const name of [/Open in editor/, /New automation/, /New worker/])
    expect(off(within(main()).getByRole("button", { name }))).toBe(true);
  expect(server.sent).toEqual([]);
});

test("typing fills the file, keeps the draft in this browser, and says what is wrong in place", async () => {
  const server = await open("new");
  type("Name", "Changelog Entry");
  await pass();
  expect(text()).toContain("Lower-case letters, digits and hyphens");
  expect(off(button("Validate"))).toBe(true);
  type("Name", "changelog-entry");
  type("What it grades", "Pass when the changelog has an entry.");
  fireEvent.click(within(main()).getByRole("checkbox", { name: "Implement" }));
  fireEvent.click(within(main()).getByRole("radio", { name: "50%" }));
  await pass();
  expect(text()).toContain("scorers/changelog-entry/scorer.md");
  const file = within(main()).getByRole("region", {
    name: "scorers/changelog-entry/scorer.md",
  }).textContent;
  expect(file).toContain('name: "changelog-entry"');
  expect(file).toContain('- "implement"');
  expect(file).toContain("samplingRate: 50");
  expect(file).toContain("Pass when the changelog has an entry.");
  expect(off(button("Validate"))).toBe(false);
  expect(off(button("Publish as a pull request"))).toBe(true);
  const kept = keptDraft(server.services.openStorage, SHOP.id);
  expect(kept).toMatchObject({
    slug: "changelog-entry",
    samplingRate: "50",
    stages: ["implement"],
  });
  expect(server.sent).toEqual([]);
});

test("a kept draft is there again; it is validated, then published, and the browser keeps it no longer", async () => {
  const server = await open("new-filled");
  expect(field("Name")).toHaveProperty("value", "changelog-entry");
  expect(off(button("Publish as a pull request"))).toBe(true);
  await press("Validate");
  expect(text()).toContain("The factory validates with this file.");
  expect(server.sent).toHaveLength(1);
  const [path, body] = server.sent[0] ?? [];
  expect(path).toBe(DRAFT_CHECK_PATH);
  // What is sent is the fields and the factory: no path and no text of a file.
  const sent = DraftBody.parse(body);
  expect(sent.factory).toBe(SHOP.id);
  expect(sent.scorer).toEqual(draftOf(FILLED));
  expect(off(button("Publish as a pull request"))).toBe(false);
  await press("Publish as a pull request");
  expect(server.sent.map(([to]) => to)).toEqual([
    DRAFT_CHECK_PATH,
    DRAFT_PUBLISH_PATH,
  ]);
  expect(text()).toContain(
    "Committed scorers/changelog-entry/scorer.md on the branch ofs/draft-scorer-changelog-entry, from main.",
  );
  expect(text()).toContain("The runtime does not merge it.");
  const pr = within(main()).getByRole("link", {
    name: /Open the pull request/,
  });
  expect(pr.getAttribute("href")).toBe(
    "https://github.com/example/shop/pull/41",
  );
  expect(within(main()).queryByRole("button", { name: "Validate" })).toBeNull();
  expect(keptDraft(server.services.openStorage, SHOP.id)).toEqual(BLANK);
});

test("a change after validating asks for it again before anything is published", async () => {
  await open("new-filled");
  await press("Validate");
  expect(off(button("Publish as a pull request"))).toBe(false);
  type("Description", "Another description.");
  await pass();
  expect(text()).not.toContain("The factory validates with this file.");
  expect(off(button("Publish as a pull request"))).toBe(true);
});

test("what the factory gets wrong with the draft is said where it is, and nothing is published", async () => {
  const server = await open("new-invalid");
  await press("Validate");
  const findings = within(main()).getByRole("list", { name: "Findings" });
  expect(findings.textContent).toContain("scorers/unknown-stage");
  expect(findings.textContent).toContain(
    "scorers/changelog-entry/scorer.md /stages/0",
  );
  // What the factory had before is not listed as the draft's.
  expect(findings.textContent).not.toContain("blueprint/end-unreachable");
  expect(text()).toContain(
    "does not validate without this file either: 1 error",
  );
  expect(off(button("Publish as a pull request"))).toBe(true);
  expect(server.sent).toHaveLength(1);
});

test("a file that is there is never written over", async () => {
  await open("new-exists");
  await press("Validate");
  expect(text()).toContain(
    "The factory already has scorers/changelog-entry/scorer.md.",
  );
  expect(off(button("Publish as a pull request"))).toBe(true);
});

test("without a remote it says that the branch was left and no pull request opened", async () => {
  await open("new-local");
  await press("Validate");
  await press("Publish as a pull request");
  expect(text()).toContain("has no remote");
  expect(text()).not.toContain("The branch is pushed.");
  expect(
    within(main()).queryByRole("link", { name: /Open the pull request/ }),
  ).toBeNull();
});

test("a refusal is said with its command, and the draft stays", async () => {
  const server = await open("new-refused");
  await press("Validate");
  expect(text()).toContain("already exists in the factory's repository");
  expect(text()).toContain("ofs validate");
  expect(keptDraft(server.services.openStorage, SHOP.id)).toEqual(FILLED);
});

test("a control room that only reads shows the draft and the command, and sends nothing", async () => {
  const server = await open("new-read-only");
  expect(text()).toContain("--read-only");
  expect(text()).toContain("ofs validate");
  // It is not told what publishing does: it cannot publish.
  expect(text()).toContain("shows the draft and changes nothing");
  expect(text()).not.toContain("Publishing commits");
  expect(off(button("Validate"))).toBe(true);
  expect(off(button("Publish as a pull request"))).toBe(true);
  fireEvent.click(button("Validate"));
  await pass();
  expect(server.sent).toEqual([]);
});

test("a delegate may validate and may not publish", async () => {
  const server = await open("new-delegate");
  expect(text()).toContain("Only a person publishes a factory file");
  expect(text()).toContain("can validate the draft. It cannot publish it.");
  expect(text()).not.toContain("Publishing commits");
  await press("Validate");
  expect(text()).toContain("The factory validates with this file.");
  expect(off(button("Publish as a pull request"))).toBe(true);
  expect(server.sent.map(([to]) => to)).toEqual([DRAFT_CHECK_PATH]);
});

test("a factory whose files do not load gives no stage to pick", async () => {
  await open("new-no-stages");
  expect(text()).toContain("The factory's blueprint gives no stage to pick.");
  expect(within(main()).queryByRole("checkbox")).toBeNull();
});
