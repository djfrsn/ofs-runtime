/**
 * Artifact proofs, proven by the runtime in clean checkouts: pass and fail (the other proof
 * types are in types.test.ts).
 */
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { JsonObject } from "../../src/model/types.js";
import {
  evidenceById,
  proofTaskSetup,
  runTask,
  useProofTemp,
} from "./helpers.js";

const t = useProofTemp();
const setup = proofTaskSetup(t);

const crit = (
  id: string,
  proof: JsonObject | null,
  text = `criterion ${id}`,
): JsonObject => ({ id, text, proof });

/**
 * A check command that passes when the artifact holds `text`: node, so that sh and cmd.exe
 * (Windows) run it alike.
 */
const hasInArtifact = (text: string): string =>
  `node -e "const f = require('fs').readFileSync(process.env.OFS_ARTIFACT, 'utf8'); process.exit(f.includes('${text}') ? 0 : 1)"`;

describe("artifact proofs", () => {
  const content = "artifact body\n";
  const digest = createHash("sha256").update(content).digest("hex");

  it("passes by digest and keeps the file", async () => {
    const h = setup(
      {
        criteria: [
          crit("c1", { type: "artifact", path: "dist/out.txt", digest }),
        ],
      },
      { files: { "dist/out.txt": content } },
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const ev = evidenceById(events).get("c1");
    expect(ev?.files).toMatchObject([
      { path: "dist/out.txt", sha256: digest, mediaType: "text/plain" },
    ]);
    expect(ev?.runs).toEqual([]);
  });

  it("fails on a digest mismatch", async () => {
    const h = setup(
      {
        criteria: [
          crit("c1", { type: "artifact", path: "dist/out.txt", digest }),
        ],
      },
      { files: { "dist/out.txt": "other\n" } },
    );
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.reason).toContain("not " + digest);
  });

  it("passes or fails by a check command", async () => {
    const pass = setup(
      {
        criteria: [
          crit("c1", {
            type: "artifact",
            path: "dist/out.txt",
            run: hasInArtifact("body"),
          }),
        ],
      },
      { files: { "dist/out.txt": content } },
    );
    expect((await runTask(pass)).outcome.status).toBe("completed");
    const fail = setup(
      {
        criteria: [
          crit("c1", {
            type: "artifact",
            path: "dist/out.txt",
            run: hasInArtifact("nothing"),
          }),
        ],
      },
      { files: { "dist/out.txt": content } },
    );
    const { events } = await runTask(fail);
    expect(evidenceById(events).get("c1")?.status).toBe("failed");
  });

  it("fails when the file is not in the head commit", async () => {
    const h = setup({
      criteria: [
        crit("c1", { type: "artifact", path: "dist/none.txt", digest }),
      ],
    });
    const { events } = await runTask(h);
    expect(evidenceById(events).get("c1")?.reason).toBe(
      "dist/none.txt is not in the head commit",
    );
  });
});
