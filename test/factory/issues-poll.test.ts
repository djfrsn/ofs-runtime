/**
 * The command of this repository's own poll trigger (`factory/poll/issues.mjs`): which issues
 * become items, and how an issue's text is split into the request and the acceptance criteria.
 * An issue's text reaches an agent, so who may cause that is what these tests hold.
 */
import { describe, expect, it } from "vitest";
import { type Issue, itemsOf, splitBody } from "../../factory/poll/issues.mjs";

function issue(over: Partial<Issue> = {}): Issue {
  return {
    number: 7,
    title: "Refresh the list",
    html_url: "https://example.test/issues/7",
    author_association: "OWNER",
    labels: [{ name: "factory" }],
    body: "The list is stale.\n\n## Acceptance criteria\n\n1. Given a poll, when it ends,\n   then the list shows it.\n2. Given no poll, then nothing changes.\n\n## Notes\n\n1. not a criterion",
    ...over,
  };
}

describe("factory/poll/issues.mjs", () => {
  it("lists a labelled issue of an owner with its criteria", () => {
    expect(itemsOf([issue()])).toEqual([
      {
        key: "issue-7",
        ticket: "I-7",
        request:
          "Refresh the list\n\nThe list is stale.\n\nFrom issue 7: https://example.test/issues/7",
        criteria: [
          "Given a poll, when it ends, then the list shows it.",
          "Given no poll, then nothing changes.",
        ],
      },
    ]);
  });

  it("leaves out an issue written by someone without access, whatever its label", () => {
    for (const who of ["NONE", "CONTRIBUTOR", "FIRST_TIME_CONTRIBUTOR"])
      expect(itemsOf([issue({ author_association: who })])).toEqual([]);
  });

  it("lists a labelled issue of the repository's own workflow, and of no other bot or namesake", () => {
    const by = (login: string, type: string, labels = ["factory"]) =>
      itemsOf([
        issue({ author_association: "NONE", user: { login, type }, labels }),
      ]);
    expect(by("github-actions[bot]", "Bot")).toHaveLength(1);
    expect(by("github-actions[bot]", "Bot", ["bug"])).toEqual([]);
    expect(by("other-app[bot]", "Bot")).toEqual([]);
    expect(by("github-actions", "User")).toEqual([]);
  });

  it("leaves out an issue without the label, and a pull request", () => {
    expect(itemsOf([issue({ labels: [{ name: "bug" }] })])).toEqual([]);
    expect(itemsOf([issue({ pull_request: { url: "x" } })])).toEqual([]);
  });

  it("lists an issue without criteria with none, for the factory to refuse", () => {
    const [item] = itemsOf([issue({ body: "Only a wish." })]);
    expect(item).not.toHaveProperty("criteria");
    expect(item?.request).toContain("Only a wish.");
  });

  it("reads the criteria only from their own section", () => {
    expect(
      splitBody("1. a step\n\n### Acceptance criteria:\n1) one\n"),
    ).toEqual({ text: "1. a step", criteria: ["one"] });
    expect(splitBody(null)).toEqual({ text: "", criteria: [] });
  });
});
