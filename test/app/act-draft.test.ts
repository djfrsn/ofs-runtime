/**
 * Drafting and publishing a factory file from the control room (docs/ui.md, "Acting from the
 * page"; docs/design/ui-transition.md, section 11.10). Every repository here is a scratch one
 * whose remote is a bare repository in a temporary folder, and `gh` is the tests' fake: nothing
 * is pushed anywhere else, and no pull request is opened anywhere.
 */
import { existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRAFT_CHECK_PATH,
  DRAFT_PUBLISH_PATH,
  DraftChecked,
  DraftPublished,
  type ScorerDraft,
  scorerFile,
  slugError,
} from "../../src/app/act-draft.js";
import { validateFactory } from "../../src/load/index.js";
import { effectiveScorers } from "../../src/measure/scorers.js";
import { gitIn, useTemp, writeFactory } from "../runtime/helpers.js";
import { AGENT, PERSON, refusal, room } from "./act-helpers.js";
import { DRAFT_PR_URL, scratch, type Scratch } from "./draft-scratch.js";

const temp = useTemp();

const DRAFT: ScorerDraft = {
  slug: "change-quality",
  name: "Change quality",
  description: 'Is the change "right": correct, and in scope?',
  rubric:
    "Judge whether the change does what the request asks.\n\n- Nothing else.",
  labels: [
    { value: "solid", score: 1, description: "Correct and in scope." },
    { value: "weak", score: 0 },
  ],
  passingScore: 0.75,
  samplingRate: 50,
  stages: ["implement"],
  model: "judge-model",
};

const body = (s: Scratch, scorer: Partial<ScorerDraft> = {}) => ({
  factory: s.name,
  scorer: { ...DRAFT, ...scorer },
});

/** What the person's working copy is: its branch, its commit and its uncommitted changes. */
const copyOf = (repo: string) => ({
  branch: gitIn(repo, "branch", "--show-current"),
  head: gitIn(repo, "rev-parse", "HEAD"),
  status: gitIn(repo, "status", "--porcelain"),
});

describe("the file a draft builds", () => {
  it("is at the one path the format gives a scorer and loads back to the fields it was built from", async () => {
    const dir = writeFactory(temp("built"), {
      name: "built",
      repositories: [],
    });
    const { path, text } = scorerFile(DRAFT);
    expect(path).toBe("scorers/change-quality/scorer.md");
    expect(slugError(DRAFT.slug)).toBeUndefined();
    expect(slugError("../x")).toContain("Lower-case");
    expect(slugError("new")).toContain("address of this form");
    gitIn(dir, "init", "-q");
    const { writeFileSync, mkdirSync } = await import("node:fs");
    mkdirSync(join(dir, "scorers/change-quality"), { recursive: true });
    writeFileSync(join(dir, path), text);
    const { effective, diagnostics } = await validateFactory(dir);
    expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    if (effective === undefined) throw new Error("the factory did not load");
    const [scorer] = effectiveScorers(effective);
    expect(scorer).toMatchObject({
      slug: DRAFT.slug,
      name: DRAFT.name,
      description: DRAFT.description,
      target: { kind: "stages", stages: ["implement"] },
      labels: [
        { value: "solid", score: 1, description: "Correct and in scope." },
        { value: "weak", score: 0 },
      ],
      passingScore: 0.75,
      samplingRate: 50,
      model: "judge-model",
    });
    expect(scorer?.rubric.trim()).toBe(DRAFT.rubric);
  });
});

describe("checking a draft", () => {
  it("validates the factory with the file and touches nothing: not the folder, not the repository", async () => {
    const s = await scratch(temp, "draft-check");
    const before = copyOf(s.repo);
    const r = await room(s.home);
    const sent = await r.act(DRAFT_CHECK_PATH, body(s));
    expect(sent.status, sent.body).toBe(200);
    const checked = DraftChecked.parse(JSON.parse(sent.body));
    expect(checked).toMatchObject({
      path: "scorers/change-quality/scorer.md",
      exists: false,
      valid: true,
    });
    expect(existsSync(join(s.repo, "scorers"))).toBe(false);
    expect(copyOf(s.repo)).toEqual(before);
    expect(sent.body).not.toContain(s.repo);
  });

  it("says what is wrong with a draft, in place: a stage the blueprint does not have, labels that all pass", async () => {
    const s = await scratch(temp, "draft-wrong");
    const r = await room(s.home);
    const sent = await r.act(
      DRAFT_CHECK_PATH,
      body(s, {
        stages: ["no-such-stage"],
        labels: [
          { value: "a", score: 1 },
          { value: "b", score: 1 },
        ],
      }),
    );
    expect(sent.status, sent.body).toBe(200);
    const checked = DraftChecked.parse(JSON.parse(sent.body));
    expect(checked.valid).toBe(false);
    const own = checked.diagnostics.filter((d) => !d.before);
    expect(own.map((d) => d.code)).toEqual(
      expect.arrayContaining([
        "scorers/unknown-stage",
        "scorers/no-failing-label",
      ]),
    );
    for (const d of own)
      expect(d.file).toBe("scorers/change-quality/scorer.md");
    expect(sent.body).not.toContain(s.repo);
    // Nor the copy that was validated, which is in the home and is gone.
    expect(sent.body).not.toContain("check-");
    expect(sent.body).not.toContain(tmpdir());
    const left = readdirSync(join(s.home, "factories")).flatMap((id) => {
      const drafts = join(s.home, "factories", id, "drafts");
      return existsSync(drafts) ? readdirSync(drafts) : [];
    });
    expect(left).toEqual([]);
  });

  it("refuses a body that names a path or carries a file, a name the page keeps, and a session that is nobody", async () => {
    const s = await scratch(temp, "draft-refused");
    const r = await room(s.home);
    for (const bad of [
      { ...body(s), path: "factory.yaml" },
      { ...body(s), text: "---\n---\n" },
      body(s, { slug: "../../etc" }),
      body(s, { slug: "new" }),
      body(s, { name: "two\nlines" }),
    ])
      expect((await r.act(DRAFT_CHECK_PATH, bad)).status).toBe(400);
    const readOnly = await room(s.home, PERSON, { readOnly: true });
    const refused = await readOnly.act(DRAFT_CHECK_PATH, body(s));
    expect(refused.status).toBe(403);
  });
});

describe("publishing a draft", () => {
  it("commits the one file on a branch from the target branch, pushes it and opens a pull request, and leaves the person's working copy as it was", async () => {
    const s = await scratch(temp, "draft-publish");
    // The person is on a branch of their own with work that is not committed.
    gitIn(s.repo, "checkout", "-q", "-b", "my-work");
    const { writeFileSync } = await import("node:fs");
    writeFileSync(join(s.repo, "notes.txt"), "mine\n");
    const before = copyOf(s.repo);
    const r = await room(s.home, { ...PERSON, ...s.gh.env });
    const sent = await r.act(DRAFT_PUBLISH_PATH, body(s));
    expect(sent.status, sent.body).toBe(200);
    const published = DraftPublished.parse(JSON.parse(sent.body));
    expect(published).toMatchObject({
      path: "scorers/change-quality/scorer.md",
      branch: "ofs/draft-scorer-change-quality",
      base: "main",
      pushed: true,
      pullRequest: DRAFT_PR_URL,
    });
    expect(published.note).toBeUndefined();
    // The working copy: the same branch, the same commit, the same uncommitted file, no scorer.
    expect(copyOf(s.repo)).toEqual(before);
    expect(existsSync(join(s.repo, "scorers"))).toBe(false);
    // The remote: the branch, one commit on main, that adds the one file with the built text.
    const remote = s.remote ?? "";
    const branch = `refs/heads/${published.branch}`;
    expect(gitIn(remote, "rev-parse", branch)).toBe(published.commit);
    expect(gitIn(remote, "rev-parse", `${branch}~1`)).toBe(
      gitIn(remote, "rev-parse", "refs/heads/main"),
    );
    expect(gitIn(remote, "diff", "--name-status", `${branch}~1`, branch)).toBe(
      "A\tscorers/change-quality/scorer.md",
    );
    expect(
      gitIn(remote, "show", `${branch}:scorers/change-quality/scorer.md`),
    ).toBe(scorerFile(DRAFT).text.trim());
    expect(gitIn(remote, "log", "-1", "--format=%B", branch)).toContain(
      "Drafted in the control room by sam",
    );
    // main is where it was: nothing is merged.
    expect(gitIn(remote, "rev-parse", "refs/heads/main")).toBe(before.head);
    // One call of gh: the pull request, from the branch to main.
    const calls = s.gh.calls().map(({ args }) => args);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual(
      expect.arrayContaining([
        "pr",
        "create",
        "--head",
        published.branch,
        "--base",
        "main",
      ]),
    );
    // No worktree of the runtime is left behind.
    expect(gitIn(s.repo, "worktree", "list").split("\n")).toHaveLength(1);
    expect(sent.body).not.toContain(s.repo);
    expect(sent.body).not.toContain(remote);

    // A second publish of the same name is refused: the branch is there.
    const again = await r.act(DRAFT_PUBLISH_PATH, body(s));
    expect(again.status).toBe(409);
    expect(refusal(again).error).toContain("already exists");
    expect(again.body).not.toContain(s.repo);
  });

  it("without a remote leaves the branch in the repository and says so", async () => {
    const s = await scratch(temp, "draft-local", { remote: false });
    const before = copyOf(s.repo);
    const r = await room(s.home, { ...PERSON, ...s.gh.env });
    const sent = await r.act(DRAFT_PUBLISH_PATH, body(s));
    expect(sent.status, sent.body).toBe(200);
    const published = DraftPublished.parse(JSON.parse(sent.body));
    expect(published).toMatchObject({ pushed: false, base: "main" });
    expect(published.pullRequest).toBeUndefined();
    expect(published.note).toContain("has no remote");
    expect(gitIn(s.repo, "rev-parse", published.branch)).toBe(published.commit);
    expect(copyOf(s.repo)).toEqual(before);
    expect(s.gh.calls()).toEqual([]);
  });

  it("without gh pushes the branch and says that no pull request was opened", async () => {
    const s = await scratch(temp, "draft-no-gh", { gh: false });
    const r = await room(s.home, { ...PERSON, ...s.gh.env });
    const sent = await r.act(DRAFT_PUBLISH_PATH, body(s));
    expect(sent.status, sent.body).toBe(200);
    const published = DraftPublished.parse(JSON.parse(sent.body));
    expect(published.pushed).toBe(true);
    expect(published.pullRequest).toBeUndefined();
    expect(published.note).toContain("No pull request was opened");
    expect(gitIn(s.remote ?? "", "rev-parse", published.branch)).toBe(
      published.commit,
    );
  });

  it("refuses a draft the factory does not validate with, and a scorer that is there, and leaves no branch", async () => {
    const s = await scratch(temp, "draft-invalid");
    const r = await room(s.home, { ...PERSON, ...s.gh.env });
    const invalid = await r.act(
      DRAFT_PUBLISH_PATH,
      body(s, { stages: ["no-such-stage"] }),
    );
    expect(invalid.status, invalid.body).toBe(422);
    expect(refusal(invalid).error).toContain("does not validate");
    expect(gitIn(s.repo, "branch", "--list", "ofs/*")).toBe("");
    expect(gitIn(s.remote ?? "", "branch", "--list", "ofs/*")).toBe("");
    expect(s.gh.calls()).toEqual([]);
    expect(invalid.body).not.toContain(s.repo);
  });

  it("is a person's act: a delegate and a read-only control room are refused, and nothing is made", async () => {
    const s = await scratch(temp, "draft-agent");
    const asAgent = await room(s.home, { ...AGENT, ...s.gh.env });
    expect((await asAgent.act(DRAFT_PUBLISH_PATH, body(s))).status).toBe(403);
    const readOnly = await room(
      s.home,
      { ...PERSON, ...s.gh.env },
      {
        readOnly: true,
      },
    );
    expect((await readOnly.act(DRAFT_PUBLISH_PATH, body(s))).status).toBe(403);
    expect(gitIn(s.repo, "branch", "--list", "ofs/*")).toBe("");
    expect(s.gh.calls()).toEqual([]);
  });
});
