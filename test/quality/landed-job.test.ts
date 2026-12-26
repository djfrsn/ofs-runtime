// @module-tag protection
/**
 * The first job of `.github/workflows/ci.yml` on a pull request, `landed`: its step, run as the
 * runner runs it, with a fake `gh`. It says `landed=true` only when the forge answers that the base
 * holds the commit; whatever else happens it says nothing, and then the tests run.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { fakeGh, type GhReply } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";

const Workflow = z.object({
  jobs: z.object({
    landed: z.object({
      outputs: z.object({ landed: z.string() }),
      steps: z.array(z.object({ id: z.string(), run: z.string() })).length(1),
    }),
  }),
});
const { landed } = Workflow.parse(
  parse(
    readFileSync(
      fileURLToPath(new URL("../../.github/workflows/ci.yml", import.meta.url)),
      "utf8",
    ),
  ),
).jobs;

const temp = useTemp();
const COMMIT = "c".repeat(40);
const ASKED = [
  "api",
  `repos/example/demo-app/compare/${COMMIT}...main`,
  "--jq",
  ".behind_by",
];

/** What the step sets, with the forge's answer. */
function says(reply: Omit<GhReply, "match">) {
  const dir = temp("landed-job");
  const output = join(dir, "output");
  writeFileSync(output, "");
  const gh = fakeGh(dir, [{ match: ASKED, ...reply }]);
  const ran = spawnSync("bash", ["-e", "-c", landed.steps[0]?.run ?? ""], {
    encoding: "utf8",
    env: {
      ...process.env,
      ...gh.env,
      GITHUB_OUTPUT: output,
      GITHUB_REPOSITORY: "example/demo-app",
      HEAD_SHA: COMMIT,
      BASE_REF: "main",
    },
  });
  expect(ran.status, ran.stderr).toBe(0);
  expect(gh.calls().map((call) => call.args)).toEqual([ASKED]);
  return readFileSync(output, "utf8");
}

// The job runs on Linux, in the runner's own bash.
describe.skipIf(process.platform === "win32")("the job landed", () => {
  it("says so when the base holds the commit, under the name the other jobs read", () => {
    expect(says({ stdout: "0\n" })).toBe("landed=true\n");
    expect(landed.outputs.landed).toContain(
      `steps.${landed.steps[0]?.id}.outputs.landed`,
    );
  });

  it.each<[string, Omit<GhReply, "match">]>([
    ["the base does not hold it", { stdout: "2\n" }],
    ["the forge does not answer", { stderr: "gh: HTTP 502\n", exitCode: 1 }],
    ["an error comes with a body", { stdout: "0\n", exitCode: 1 }],
    ["the answer is empty", {}],
  ])("says nothing when %s", (_, reply) => {
    expect(says(reply)).toBe("");
  });
});
