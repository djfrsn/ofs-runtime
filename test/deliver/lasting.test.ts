/** Which errors of `git` and `gh` stop a delivery at once (docs/delivery.md, "What is tried again"). */
import { describe, expect, it } from "vitest";
import { causeLasts, lastingFix } from "../../src/deliver/lasting.js";

const failed = (stderr: string, code: number | null = 1) => ({
  code,
  stdout: "",
  stderr,
});

describe("lastingFix", () => {
  it.each([
    [
      "GraphQL: Projects (classic) is being deprecated in favor of the new Projects experience. (repository.pullRequest.projectCards)",
      "install a newer one",
    ],
    ["unknown flag: --json", "install a newer one"],
    ["HTTP 403: Resource not accessible by integration", "the right to push"],
    [
      "GraphQL: demo does not have the correct permissions to execute `CreatePullRequest`",
      "the right to push",
    ],
    ["git@github.com: Permission denied (publickey).", "the right to push"],
    ["HTTP 401: Bad credentials", "sign in again"],
    ["HTTP 404: Not Found", "can reach"],
    ["HTTP 422: Validation Failed", "mend what the message says"],
    ["remote: error: GH013: Repository rule violations found", "a rule"],
    [
      " ! [remote rejected] ofs/raise-timeout-t-1 -> ofs/raise-timeout-t-1 (protected branch hook declined)",
      "a rule",
    ],
    [" ! [remote rejected] a -> a (pre-receive hook declined)", "a rule"],
  ])("stops at %j", (text, fix) => {
    expect(lastingFix(failed(text))).toContain(fix);
  });

  it.each([
    // Errors that pass, also when the same text holds one that would stay.
    "HTTP 502: Bad Gateway",
    "HTTP 403: API rate limit exceeded for user ID 1.",
    "HTTP 403: You have exceeded a secondary rate limit",
    "error connecting to api.github.com\ncheck your internet connection",
    "fatal: unable to access 'https://github.com/a/b/': Could not resolve host: github.com",
    "ssh: connect to host github.com port 22: Connection timed out",
    " ! [remote rejected] a -> a (Internal Server Error)",
    // In neither list.
    "something nobody has seen before",
    "pull request create failed: GraphQL: Head sha can't be blank, Base sha can't be blank, No commits between main and ofs/t-1, Head ref must be a branch (createPullRequest)",
    "net/http: TLS handshake timeout",
    "HTTP 403: connect ETIMEDOUT 192.0.2.1:443",
  ])("tries again after %j", (text) => {
    expect(lastingFix(failed(text))).toBeUndefined();
  });

  it("does not judge a program that was killed by its command line, which holds the title", () => {
    const text = "Command failed: gh pr create --title Handle HTTP 403";
    expect(lastingFix(failed(text, null))).toBeUndefined();
  });
});

it("tells the causes that stay from those another turn or try may change", () => {
  expect(causeLasts("gh-missing")).toBe(true);
  expect(causeLasts("remote-moved")).toBe(true);
  expect(causeLasts("bad-key-functions")).toBe(false);
  expect(causeLasts("gh-failed")).toBe(false);
});
