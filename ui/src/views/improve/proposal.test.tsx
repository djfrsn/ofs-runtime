import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test } from "vitest";
import { json } from "../../testing/fakes.ts";
import { DOCS, OPEN, REFUSED, show } from "./show-view.tsx";
import { MARKUP, openProposal, refusedProposal, report } from "./test-data.ts";

beforeEach(() => {
  history.replaceState(null, "", "#/");
});

afterEach(() => {
  history.replaceState(null, "", "#/");
});

test("proposal= opens a proposal from the address; opening and closing one writes it and moves the focus", async () => {
  show("#/improve?factory=f-2&proposal=p-limit-2", [
    [DOCS, json(report())],
    [OPEN, json(openProposal())],
    [REFUSED, json(refusedProposal())],
  ]);
  const panel = await screen.findByRole("region", {
    name: "Proposal p-limit-2",
  });
  expect(document.activeElement).not.toBe(panel);
  const open = screen.getByRole("button", { name: "p-limit-2" });
  expect(open.getAttribute("aria-expanded")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(window.location.hash).toBe("#/improve?factory=f-2");
  expect(screen.queryByRole("region", { name: /^Proposal p-/ })).toBeNull();
  expect(document.activeElement).toBe(open);
  expect(open.getAttribute("aria-expanded")).toBe("false");

  fireEvent.click(screen.getByRole("button", { name: "p-limit-1" }));
  expect(window.location.hash).toBe("#/improve?factory=f-2&proposal=p-limit-1");
  const refused = await screen.findByRole("region", {
    name: "Proposal p-limit-1",
  });
  await waitFor(() => expect(document.activeElement).toBe(refused));

  fireEvent.click(
    screen.getByRole("button", { name: "Read proposal p-limit-2" }),
  );
  expect(window.location.hash).toBe("#/improve?factory=f-2&proposal=p-limit-2");
  await screen.findByRole("region", { name: "Proposal p-limit-2" });
});

test("an opened proposal shows its facts, its changes with links into the timelines, the diff command, the bench and the dismiss command", async () => {
  show("#/improve?factory=f-2&proposal=p-limit-2", [
    [DOCS, json(report())],
    [OPEN, json(openProposal())],
  ]);
  const panel = await screen.findByRole("region", {
    name: "Proposal p-limit-2",
  });
  const inside = within(panel);
  expect(inside.getByText("human via cli — non-interactive")).toBeTruthy();
  expect(
    inside.getByText("foreman · claude-code · fixture-model · at most 3 turns"),
  ).toBeTruthy();
  expect(inside.getByText("Changes (1)")).toBeTruthy();
  expect(inside.getByText("factory.yaml")).toBeTruthy();
  expect(inside.getByRole("link", { name: "e-1" }).getAttribute("href")).toBe(
    "#/task/t-a/e-e-1",
  );
  expect(inside.queryByRole("link", { name: "e-2" })).toBeNull();
  expect(inside.getByText("e-2")).toBeTruthy();
  expect(
    inside.getByText("Changed files: factory.yaml, workers/reviewer/worker.md"),
  ).toBeTruthy();
  expect(
    inside.getByText("git diff fdf22cf...ofs/improve-p-limit-2"),
  ).toBeTruthy();
  expect(inside.getByText(/This page never runs git/)).toBeTruthy();
  // The repository by its name, the diff in its folder, the bench in the folder of the record.
  expect(inside.getByText("docs-site", { selector: "span" })).toBeTruthy();
  expect(inside.getByText("in the repository's folder")).toBeTruthy();
  expect(
    inside.getByText("factories/docs-site-00000002/improve/p-limit-2"),
  ).toBeTruthy();
  expect(
    inside.getByRole("button", {
      name: "Copy: ofs bench smoke --factory docs-site --out bench-current-smoke.md (benchmark of proposal p-limit-2)",
    }),
  ).toBeTruthy();
  expect(
    inside.getByText("ofs improve dismiss p-limit-2 --factory docs-site"),
  ).toBeTruthy();
  expect(
    inside.getByText(
      /^Only a person dismisses a proposal, in their own terminal/,
    ),
  ).toBeTruthy();
  expect(inside.getByText("$0.0463")).toBeTruthy();
});

test("a refused proposal shows the runtime's reasons in its words, and nothing to dismiss or diff", async () => {
  show("#/improve?factory=f-2&proposal=p-limit-1", [
    [DOCS, json(report())],
    [REFUSED, json(refusedProposal())],
  ]);
  const panel = await screen.findByRole("region", {
    name: "Proposal p-limit-1",
  });
  const inside = within(panel);
  const reasons = inside.getByRole("region", {
    name: "Why the runtime refused it",
  });
  expect(
    within(reasons).getByText(
      "the effective maxVisits goes from 5 to 8; a proposal may only lower it",
    ),
  ).toBeTruthy();
  expect(within(reasons).getByText("turn 2")).toBeTruthy();
  expect(within(reasons).getByText("path")).toBeTruthy();
  expect(
    within(reasons).getByText(`a proposal may not change a scorer ${MARKUP}`),
  ).toBeTruthy();
  expect(inside.getByText(/^Nothing was kept/)).toBeTruthy();
  expect(inside.getByText(/There is no diff to read/)).toBeTruthy();
  expect(inside.getByText("refused: no proposal to compare")).toBeTruthy();
  expect(
    inside.getByText("— removed: no turn was accepted", { exact: false }),
  ).toBeTruthy();
  expect(panel.textContent).not.toContain("ofs improve dismiss");
  expect(panel.textContent).not.toContain("git diff");
  expect(
    inside.getByText("The record names no change: nothing was accepted."),
  ).toBeTruthy();
});

test("a diff held by the record is shown as text, its added and removed lines told apart by their sign", async () => {
  const diff = [
    "diff --git a/factory.yaml b/factory.yaml",
    "--- a/factory.yaml",
    "+++ b/factory.yaml",
    "@@ -1,3 +1,3 @@",
    " stages:",
    "-  maxVisits: 5",
    "--- a removed line that starts with two dashes",
    "+  maxVisits: 3",
    `+  note: ${MARKUP}`,
    "",
  ].join("\n");
  const { diffCommand: _c, diffIn: _i, ...rest } = openProposal();
  show("#/improve?factory=f-2&proposal=p-limit-2", [
    [DOCS, json(report())],
    [OPEN, json({ ...rest, diff })],
  ]);
  const block = await screen.findByRole("group", {
    name: "The diff of proposal p-limit-2",
  });
  const lines = [...block.querySelectorAll('[data-slot="diff-line"]')];
  const kinds = lines.map((line) => [
    line.getAttribute("data-kind"),
    line.textContent,
  ]);
  expect(kinds).toEqual([
    ["file", "diff --git a/factory.yaml b/factory.yaml"],
    ["file", "--- a/factory.yaml"],
    ["file", "+++ b/factory.yaml"],
    ["hunk", "@@ -1,3 +1,3 @@"],
    ["context", " stages:"],
    ["remove", "-  maxVisits: 5"],
    ["remove", "--- a removed line that starts with two dashes"],
    ["add", "+  maxVisits: 3"],
    ["add", `+  note: ${MARKUP}`],
  ]);
  expect(block.querySelector("script")).toBeNull();
  expect(screen.getByText(/2 added,/).textContent).toContain(
    "each line keeps its sign",
  );
  expect(screen.queryByText(/This page never runs git/)).toBeNull();
});

test("a dismissed proposal says when, by whom and why; a patch is read with cat", async () => {
  const row = report().proposals[2];
  if (row === undefined) throw new Error("no dismissed proposal");
  const { dismissCommand: _d, ...rest } = openProposal();
  show("#/improve?factory=f-2&proposal=p-plan-1", [
    [DOCS, json(report())],
    [
      "/api/improve/proposal/p-plan-1?factory=f-2",
      json({
        ...rest,
        proposal: row,
        interactive: true,
        diffCommand: "cat proposal.patch",
        diffIn: "record",
        recordFolder: "factories/docs-site-00000002/improve/p-plan-1",
        bench: { commands: ["ofs bench smoke"], note: "the suite is small" },
        events: [],
        dismissed: { at: "not a time", by: "human", reason: "applied by hand" },
      }),
    ],
  ]);
  const panel = await screen.findByRole("region", {
    name: "Proposal p-plan-1",
  });
  const inside = within(panel);
  expect(
    inside.getByText("Dismissed not a time by human: applied by hand"),
  ).toBeTruthy();
  expect(inside.getByText("Patch file")).toBeTruthy();
  expect(
    inside.getByText("human via cli, in an interactive terminal"),
  ).toBeTruthy();
  expect(inside.getByText("cat proposal.patch")).toBeTruthy();
  expect(
    inside.getAllByText("factories/docs-site-00000002/improve/p-plan-1"),
  ).toHaveLength(2);
  expect(inside.getByText("the suite is small")).toBeTruthy();
  expect(inside.getByText("not reported")).toBeTruthy();
  expect(inside.getByText("the record names no event")).toBeTruthy();
});

test("a proposal that cannot be loaded says why, and can be closed", async () => {
  show("#/improve?factory=f-2&proposal=p-none", [[DOCS, json(report())]]);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The proposal could not be loaded");
  expect(alert.textContent).toContain(
    "no route /api/improve/proposal/p-none?factory=f-2",
  );
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(window.location.hash).toBe("#/improve?factory=f-2");
});
